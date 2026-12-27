/**
 * Measures One Space's text model on this computer's own graphics, in the
 * background (docs/one-space-plan.md, phase 3):
 *
 *   npx tsx scripts/weak-device-test/run.ts
 *
 * No window opens. It builds a small page around the app's own model client,
 * opens it in a hidden Chrome or Edge with a temporary profile, downloads the
 * model (207 MB) and reads real Hebrew text. It needs no database, server or
 * .env. The temporary folder, model included, is deleted at the end. The result
 * goes to .claude/evidence/weak-device/, which git ignores.
 *
 * Options: --browser=<path>, and --flag=<browser flag>, as often as needed.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { build } from 'vite'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../..')
/** Nothing heard from the page for this long: the graphics or the download is stuck. */
const SILENCE_LIMIT_MS = 10 * 60_000

interface Report {
  step: string
  at: number
  [key: string]: unknown
}
interface MemorySample {
  at: number
  gpuMB: number
}

const option = (name: string) =>
  process.argv.filter((arg) => arg.startsWith(`--${name}=`)).map((arg) => arg.slice(name.length + 3))

function findBrowser(): string {
  const roots = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], process.env['LOCALAPPDATA']]
  const windows = roots.flatMap((root) =>
    root
      ? [path.join(root, 'Google/Chrome/Application/chrome.exe'), path.join(root, 'Microsoft/Edge/Application/msedge.exe')]
      : []
  )
  const others = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome']
  const found = [...option('browser'), ...windows, ...others].find((file) => existsSync(file))
  if (!found) throw new Error('No Chrome or Edge found. Name one with --browser=<path>')
  return found
}

/**
 * Graphics memory of our own browser only, about once a second. The class names
 * are the same in every Windows language, unlike the performance counters' names.
 */
function watchMemory(profile: string, samples: MemorySample[]): ChildProcess | null {
  if (process.platform !== 'win32') return null
  const script = `
    while ($true) {
      $ids = @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*--type=gpu-process*' -and $_.CommandLine -like '*${path.basename(profile)}*' } | ForEach-Object { $_.ProcessId })
      foreach ($id in $ids) {
        $sum = (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory | Where-Object { $_.Name -like "pid_$($id)_*" } | Measure-Object -Property TotalCommitted -Sum).Sum
        if ($sum) { Write-Output $sum }
      }
      Start-Sleep -Milliseconds 1000
    }`
  const watcher = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  )
  watcher.on('error', () => console.warn('Graphics memory could not be read, so it will be missing.'))
  createInterface({ input: watcher.stdout }).on('line', (line) => {
    const bytes = Number(line)
    if (bytes > 0) samples.push({ at: Date.now(), gpuMB: Math.round(bytes / 1024 ** 2) })
  })
  return watcher
}

/** The app's own path aliases. Vite applies tsconfig's only to files it includes, and scripts/ isn't. */
function appAliases() {
  const { config } = ts.readConfigFile(path.join(REPO, 'tsconfig.json'), ts.sys.readFile)
  const paths = config.compilerOptions.paths as Record<string, string[]>
  return Object.entries(paths)
    .filter(([from, [to]]) => from.endsWith('/*') && to!.endsWith('/*'))
    // The longest first: `@/ai/*` before `@/*`.
    .sort(([a], [b]) => b.length - a.length)
    .map(([from, [to]]) => ({ find: from.slice(0, -2), replacement: path.join(REPO, to!.slice(0, -2)) }))
}

const buildPage = (outDir: string) =>
  build({
    configFile: false,
    envDir: false,
    root: HERE,
    logLevel: 'error',
    publicDir: false,
    resolve: { alias: appAliases() },
    worker: { format: 'es' },
    build: { outDir, emptyOutDir: true, target: 'esnext', chunkSizeWarningLimit: 100_000 },
  })

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.wasm': 'application/wasm',
}

async function main() {
  // The browser inherits it, so whoever uses the computer goes first.
  os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL)

  const browser = findBrowser()
  const temp = await mkdtemp(path.join(os.tmpdir(), 'stashly-weak-device-'))
  const site = path.join(temp, 'site')
  // Its name is unique, which is how the memory watch finds our browser alone.
  const profile = path.join(temp, `profile-${path.basename(temp)}`)
  const reports: Report[] = []
  const memory: MemorySample[] = []
  const children: ChildProcess[] = []
  let finish: (failure: string | null) => void = () => {}
  const finished = new Promise<string | null>((resolve) => (finish = resolve))
  let silence: NodeJS.Timeout | undefined
  const heard = () => {
    clearTimeout(silence)
    silence = setTimeout(() => finish(`Nothing heard for ${SILENCE_LIMIT_MS / 60_000} minutes`), SILENCE_LIMIT_MS)
  }

  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')
    if (req.method === 'POST' && pathname === '/report') {
      let body = ''
      for await (const chunk of req) body += chunk
      res.writeHead(204).end()
      const report = JSON.parse(body) as Report
      reports.push(report)
      const { step, at: _at, ...rest } = report
      console.log(`${step}: ${JSON.stringify(rest)}`)
      heard()
      if (step === 'done') finish(null)
      if (step === 'failed') finish(String(report.error))
      return
    }
    const file = path.join(site, pathname === '/' ? 'index.html' : pathname)
    try {
      if (!file.startsWith(site + path.sep)) throw new Error('Outside the test page')
      const content = await readFile(file)
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(content)
    } catch {
      res.writeHead(404).end()
    }
  })

  let failure: string | null = null
  try {
    console.log('Building the test page…')
    await buildPage(site)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo

    const hidden = spawn(
      browser,
      [
        '--headless=new',
        `--user-data-dir=${profile}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-extensions',
        '--disable-sync',
        '--mute-audio',
        ...option('flag'),
        `http://127.0.0.1:${port}/`,
      ],
      { windowsHide: true, stdio: 'ignore' }
    )
    children.push(hidden)
    hidden.on('error', (err) => finish(err.message))
    hidden.on('exit', (code) => finish(`The browser ended by itself (${code})`))
    const watcher = watchMemory(profile, memory)
    if (watcher) children.push(watcher)
    console.log('Testing in a hidden browser. The model download comes first.')
    heard()
    failure = await finished
  } catch (err) {
    failure = err instanceof Error ? err.message : String(err)
  } finally {
    clearTimeout(silence)
    for (const child of children) child.kill()
    server.closeAllConnections()
    server.close()
  }

  // A step's memory is the highest sample between the step before it and its own report.
  const steps = reports.map((report, i) => {
    const from = reports[i - 1]?.at ?? 0
    const during = memory.filter(({ at }) => at > from && at <= report.at).map(({ gpuMB }) => gpuMB)
    return { ...report, peakGpuMB: during.length > 0 ? Math.max(...during) : null }
  })
  const result = {
    finished: failure === null,
    failure,
    system: `${os.platform()} ${os.release()}`,
    processor: os.cpus()[0]?.model ?? null,
    ramGB: Math.round(os.totalmem() / 1024 ** 3),
    steps,
  }
  const outDir = path.join(REPO, '.claude/evidence/weak-device')
  await mkdir(outDir, { recursive: true })
  const outFile = path.join(outDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  await writeFile(outFile, JSON.stringify(result, null, 2))
  // Windows lets go of the profile a moment after the browser ends.
  await rm(temp, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }).catch(() =>
    console.warn(`Could not delete ${temp}. It can be deleted by hand.`)
  )

  console.log(JSON.stringify(result, null, 2))
  console.log(`\n${failure === null ? 'Finished' : `Stopped: ${failure}`}. Saved to ${outFile}`)
  process.exitCode = failure === null ? 0 : 1
}

void main()
