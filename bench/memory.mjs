// node bench/memory.mjs '<json array of scenarios>', in the folder of the build to measure.
//   { set, page, cpu, line, times, snapshot: 'uploaded'|'settled', dump, secs }
// Prints one MEMORY line per scenario, all in MB. Nothing asks the page for anything but a counter
// while it uploads: the numbers come from the system (/proc). `rss` is memory of the process's own.
// Chrome is driven directly, not through Playwright, whose network tracking alone keeps up to 200 MB
// of the page's requests in the page's process.
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { explain } from './snapshot.mjs'

const E = process.env
const BENCH = path.resolve(E.BENCH ?? 'bench')
const SIDE = E.SIDE ?? 'here'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const read = (f) => { try { return readFileSync(f, 'utf8') } catch { return '' } }

function processes(root) {
  const pids = [root]
  for (const pid of pids)
    try {
      for (const t of readdirSync(`/proc/${pid}/task`)) pids.push(...read(`/proc/${pid}/task/${t}/children`).trim().split(/\s+/).filter(Boolean).map(Number))
    } catch {}
  return pids.map((pid) => {
    const cmd = read(`/proc/${pid}/cmdline`)
    return { pid, type: cmd.match(/--utility-sub-type=(\w+)/)?.[1] ?? cmd.match(/--type=([\w-]+)/)?.[1] ?? 'browser' }
  })
}
/** MB per kind of process: the page's own is `renderer`. */
function memory(list, field, file = 'status') {
  const by = {}
  for (const { pid, type } of list) {
    const kb = Number(read(`/proc/${pid}/${file}`).match(new RegExp(`^${field}:\\s+(\\d+)`, 'm'))?.[1] ?? 0)
    by[type] = (by[type] ?? 0) + kb / 1000
  }
  const all = Object.values(by).reduce((a, b) => a + b, 0)
  return { all: Math.round(all), page: Math.round(by.renderer ?? 0), rest: Math.round(all - (by.renderer ?? 0)) }
}

/** A line to Chrome: `send(method, params, sessionId)`. */
async function connect(port) {
  let info
  for (let i = 0; i < 100 && !info; i++) {
    info = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => null)
    if (!info) await sleep(100)
  }
  const ws = new WebSocket(info.webSocketDebuggerUrl)
  await new Promise((r, no) => ((ws.onopen = r), (ws.onerror = no)))
  let next = 1
  const waiting = new Map()
  const listeners = new Set()
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data)
    if (m.id) {
      const [ok, no] = waiting.get(m.id)
      waiting.delete(m.id)
      if (m.error) no(new Error(m.error.message))
      else ok(m.result)
    } else for (const l of listeners) l(m.method, m.params)
  }
  return {
    send: (method, params = {}, sessionId) => new Promise((ok, no) => {
      const id = next++
      waiting.set(id, [ok, no])
      ws.send(JSON.stringify({ id, method, params, sessionId }))
    }),
    on: (l) => (listeners.add(l), () => listeners.delete(l)),
    close: () => ws.close(),
  }
}

/** What each part of Chrome says it holds, for the page's process. */
async function dump(chrome) {
  const events = []
  let end
  const done = new Promise((r) => (end = r))
  const off = chrome.on((method, p) => {
    if (method === 'Tracing.dataCollected') events.push(...p.value)
    if (method === 'Tracing.tracingComplete') end()
  })
  await chrome.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], memoryDumpConfig: {} } })
  await chrome.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' })
  await chrome.send('Tracing.end')
  await done
  off()
  const best = events.filter((e) => e.ph === 'v' && e.args?.dumps?.allocators)
  const size = (a, k) => parseInt(a[k]?.attrs?.size?.value ?? '0', 16) / 1e6
  const parts = best.map(({ pid, args }) => {
    const a = args.dumps.allocators
    const roots = Object.keys(a).filter((k) => !k.includes('/') || /^(v8\/(main|workers?)(\/isolate_\w+)?|partition_alloc\/partitions\/\w+|blink_gc\/main)$/.test(k))
    return { pid, parts: roots.map((k) => [k.replace(/0x\w+/, ''), size(a, k)]).filter(([, mb]) => mb > 3).sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, mb]) => `${k} ${mb.toFixed(0)}`) }
  })
  return parts.sort((x, y) => y.parts.length - x.parts.length)[0]?.parts
}

async function snapshot(chrome, session, name) {
  const file = path.join(BENCH, `${name}.heapsnapshot`)
  const out = createWriteStream(file)
  const off = chrome.on((method, p) => method === 'HeapProfiler.addHeapSnapshotChunk' && out.write(p.chunk))
  await chrome.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false }, session)
  off()
  await new Promise((r) => out.end(r))
  try {
    const { total, tree, kinds } = explain(file)
    console.log(`HOLDS ${SIDE} ${name}, ${total} MB\n  ${tree.join('\n  ')}\n  -- by kind\n  ${kinds.join('\n  ')}`)
  } catch (e) {
    console.log('HOLDS-FAILED', name, String(e).slice(0, 300))
  }
  rmSync(file, { force: true })
}

async function run(s, n) {
  const seedId = `${Date.now()}`.slice(-9) + n
  const user = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', `${BENCH}/seed.mts`, seedId], { encoding: 'utf8' }).trim().split('\n').pop())
  const store = spawn('node', [`${BENCH}/storage.mjs`], { env: { ...E, LINE_MBIT: s.line ? String(s.line) : '' }, stdio: 'inherit' })
  const app = spawn('node', ['server.js'], { env: { ...E, PORT: '8080', NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'inherit'] })
  for (let i = 0; i < 100; i++) {
    if (await fetch('http://localhost:8080/api/health').then((r) => r.ok, () => false)) break
    await sleep(300)
  }
  const profile = mkdtempSync(path.join(tmpdir(), 'chrome-'))
  const child = spawn(chromium.executablePath(), ['--headless=new', '--no-sandbox', '--no-first-run', '--remote-debugging-port=9333', `--user-data-dir=${profile}`, '--disable-features=BackForwardCache', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', `--window-size=${s.phone ? '390,800' : '1280,900'}`, 'about:blank'], { stdio: 'ignore' })
  const root = child.pid
  let sampler
  let chrome
  try {
    chrome = await connect(9333)
    await chrome.send('Storage.setCookies', { cookies: ['', '__Secure-'].map((p) => ({ name: `${p}better-auth.session_token`, value: user.cookie, domain: 'localhost', path: '/', httpOnly: true, secure: p !== '', sameSite: 'Lax' })) })
    const { targetId } = await chrome.send('Target.createTarget', { url: `http://localhost:8080/${user.id}/stash${s.page === 'folder' ? `/folders/${user.folderId}` : ''}?layout=grid&take=100` })
    const { sessionId: tab } = await chrome.send('Target.attachToTarget', { targetId, flatten: true })
    const js = async (expression, byValue = true) => {
      const r = await chrome.send('Runtime.evaluate', { expression, returnByValue: byValue, awaitPromise: true }, tab)
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return byValue ? r.result.value : r.result.objectId
    }
    const when = async (expression, secs = 60) => {
      for (let i = 0; i < secs * 5; i++) {
        if (await js(expression).catch(() => false)) return
        await sleep(200)
      }
      throw new Error(`never: ${expression}`)
    }
    const input = `document.querySelector('[data-testid="upload-drop-area"] input[webkitdirectory]')`
    await when(`Boolean(document.querySelector('[data-sidebar="sidebar"]'))`)
    for (let i = 0; i < 8 && !(await js(`Boolean(${input})`)); i++) {
      await js(`[...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent).trim() === 'New and upload')?.click()`)
      await when(`Boolean(${input})`, 3).catch(() => {})
    }
    await when(`Boolean(${input})`, 1)
    await js(`{
      const count = (window.__count = { rows: 0, read: 0 })
      const real = window.fetch.bind(window)
      window.fetch = async (u, i) => {
        const kind = String(u?.url ?? u).includes('/api/items') && i?.body instanceof FormData ? i.body.get('intent') : null
        const res = await real(u, i)
        if (kind === 'create_upload_item') count.rows++
        if (kind === 'save_media_metadata') count.read++
        return res
      }
      0
    }`)
    await sleep(4000)
    if (s.cpu) await chrome.send('Emulation.setCPUThrottlingRate', { rate: s.cpu }, tab)
    let list = processes(root)

    /** After the browser has thrown away what nothing uses. */
    const checkpoint = async (at) => {
      await chrome.send('HeapProfiler.collectGarbage', {}, tab)
      const { usedSize } = await chrome.send('Runtime.getHeapUsage', {}, tab)
      list = processes(root)
      const m = { at, heap: +(usedSize / 1e6).toFixed(1), rss: memory(list, 'RssAnon'), pss: memory(list, 'Pss', 'smaps_rollup') }
      if (s.dump) m.parts = await dump(chrome).catch((e) => String(e).slice(0, 200))
      if (s.snapshot?.includes(at.replace(/\d+$/, ''))) await snapshot(chrome, tab, `${s.set}-${at}`)
      return m
    }
    const files = readdirSync(path.join(BENCH, 'files', s.set, 'drop')).length
    const points = [await checkpoint('start')]
    const curve = []
    let peak = { all: 0, page: 0, rest: 0 }
    const t0 = Date.now()
    let ticks = 0
    sampler = setInterval(() => {
      if (ticks++ % 20 === 0) list = processes(root)
      const m = memory(list, 'RssAnon')
      peak = { all: Math.max(peak.all, m.all), page: Math.max(peak.page, m.page), rest: Math.max(peak.rest, m.rest) }
      if (ticks % 40 === 0) curve.push([Math.round((Date.now() - t0) / 1000), m.page, m.all])
    }, 500)
    const count = () => js('window.__count')
    const took = []
    const peaks = []
    for (let k = 1; k <= (s.times ?? 1); k++) {
      const from = Date.now()
      await chrome.send('DOM.setFileInputFiles', { files: [path.join(BENCH, 'files', s.set, 'drop')], objectId: await js(input, false) }, tab)
      const until = async (field, secs) => {
        const end = Date.now() + secs * 1000
        let last = -1
        let since = Date.now()
        while (Date.now() < end) {
          const n = (await count())[field]
          if (n >= files * k) return true
          if (n !== last) ((last = n), (since = Date.now()))
          else if (field === 'read' && Date.now() - since > 8000) return false
          await sleep(300)
        }
        return false
      }
      const all = await until('rows', s.secs ?? 900)
      took.push(all ? +((Date.now() - from) / 1000).toFixed(1) : null)
      const readBy = (await count()).read
      peaks.push(peak)
      points.push({ ...(await checkpoint(`uploaded${k}`)), read: readBy })
      const drained = await until('read', s.set.startsWith('large') ? 5 : 600)
      points.push({ ...(await checkpoint(`read${k}`)), after: Math.round((Date.now() - from) / 1000), drained })
      await sleep(25_000)
      points.push(await checkpoint(`settled${k}`))
    }
    clearInterval(sampler)
    console.log('MEMORY ' + JSON.stringify({ side: SIDE, ...s, files, took, peakDuring: peaks, peak, points, curve: curve.filter((_, i) => i % Math.max(1, Math.ceil(curve.length / 10)) === 0) }))
  } catch (e) {
    console.log('MEMORY-FAILED', SIDE, JSON.stringify(s), String(e).slice(0, 900))
  } finally {
    clearInterval(sampler)
    chrome?.close()
    child.kill('SIGKILL')
    await sleep(500)
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
    store.kill('SIGKILL')
    app.kill('SIGKILL')
    await sleep(800)
  }
}

const scenarios = JSON.parse(process.argv[2])
for (const [n, s] of scenarios.entries()) for (let i = 0; i < (s.runs ?? 1); i++) await run(s, n * 10 + i)
process.exit(0)
