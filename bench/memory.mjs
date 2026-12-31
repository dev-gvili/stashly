// node bench/memory.mjs '<json array of scenarios>', in the folder of the build to measure.
//   { set, page, cpu, line, times, snapshot: 'uploaded'|'settled', dump, secs }
// Prints one MEMORY line per scenario, all in MB. Nothing asks the page for anything but a counter
// while it uploads: the numbers come from the system (/proc). `rss` is memory of the process's own.
import { execFileSync, spawn } from 'node:child_process'
import { createWriteStream, readFileSync, readdirSync, rmSync } from 'node:fs'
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

/** What each part of Chrome says it holds, for the page's process. */
async function dump(browser) {
  const cdp = await browser.newBrowserCDPSession()
  const events = []
  cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value))
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['disabled-by-default-memory-infra'], memoryDumpConfig: {} } })
  await cdp.send('Tracing.requestMemoryDump', { levelOfDetail: 'detailed' })
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r))
  await cdp.send('Tracing.end')
  await done
  await cdp.detach()
  const best = events.filter((e) => e.ph === 'v' && e.args?.dumps?.allocators)
  const size = (a, k) => parseInt(a[k]?.attrs?.size?.value ?? '0', 16) / 1e6
  const parts = best.map(({ pid, args }) => {
    const a = args.dumps.allocators
    const roots = Object.keys(a).filter((k) => !k.includes('/') || /^(v8\/(main|workers?)(\/isolate_\w+)?|partition_alloc\/partitions\/\w+|blink_gc\/main)$/.test(k))
    return { pid, parts: roots.map((k) => [k.replace(/0x\w+/, ''), size(a, k)]).filter(([, mb]) => mb > 3).sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, mb]) => `${k} ${mb.toFixed(0)}`) }
  })
  return parts.sort((x, y) => y.parts.length - x.parts.length)[0]?.parts
}

async function snapshot(cdp, name) {
  const file = path.join(BENCH, `${name}.heapsnapshot`)
  const out = createWriteStream(file)
  const add = ({ chunk }) => out.write(chunk)
  cdp.on('HeapProfiler.addHeapSnapshotChunk', add)
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  cdp.off('HeapProfiler.addHeapSnapshotChunk', add)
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
  const browser = await chromium.launch({ args: ['--disable-features=BackForwardCache'] })
  const root = read(`/proc/${process.pid}/task/${process.pid}/children`).trim().split(/\s+/).map(Number).find((k) => /chrom|headless/.test(read(`/proc/${k}/cmdline`)))
  let sampler
  try {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8080', viewport: s.phone ? { width: 390, height: 800 } : { width: 1280, height: 800 } })
    await ctx.addCookies(['', '__Secure-'].map((p) => ({ name: `${p}better-auth.session_token`, value: user.cookie, domain: 'localhost', path: '/', httpOnly: true, secure: p !== '', sameSite: 'Lax' })))
    await ctx.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http'), (r) => r.abort())
    await ctx.addInitScript(() => {
      const count = (window.__count = { rows: 0, read: 0 })
      const real = window.fetch.bind(window)
      window.fetch = async (u, i) => {
        const kind = String(u?.url ?? u).includes('/api/items') && i?.body instanceof FormData ? i.body.get('intent') : null
        const res = await real(u, i)
        if (kind === 'create_upload_item') count.rows++
        if (kind === 'save_media_metadata') count.read++
        return res
      }
    })
    const page = await ctx.newPage()
    await page.goto(s.page === 'folder' ? `/${user.id}/stash/folders/${user.folderId}?layout=grid&take=100` : `/${user.id}/stash?layout=grid&take=100`, { timeout: 60_000 })
    await page.locator('[data-sidebar="sidebar"]').first().waitFor({ state: 'visible', timeout: 60_000 })
    const button = page.getByRole('button', { name: 'New and upload', exact: true })
    const area = page.locator('[data-testid="upload-drop-area"]')
    for (let i = 0; i < 8 && !(await area.isVisible()); i++) {
      await button.click()
      await area.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {})
    }
    await sleep(4000)
    const cdp = await ctx.newCDPSession(page)
    if (s.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: s.cpu })
    await cdp.send('Performance.enable')
    let list = processes(root)

    /** After the browser has thrown away what nothing uses. */
    const checkpoint = async (at) => {
      await cdp.send('HeapProfiler.collectGarbage')
      const { metrics } = await cdp.send('Performance.getMetrics')
      list = processes(root)
      const m = { at, heap: +(metrics.find((x) => x.name === 'JSHeapUsedSize').value / 1e6).toFixed(1), rss: memory(list, 'RssAnon'), pss: memory(list, 'Pss', 'smaps_rollup') }
      if (s.dump) m.parts = await dump(browser).catch((e) => String(e).slice(0, 200))
      if (s.snapshot?.includes(at.replace(/\d+$/, ''))) await snapshot(cdp, `${s.set}-${at}`)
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
    const count = () => page.evaluate(() => window.__count)
    const took = []
    const peaks = []
    for (let k = 1; k <= (s.times ?? 1); k++) {
      const from = Date.now()
      await area.locator('input[webkitdirectory]').first().setInputFiles(path.join(BENCH, 'files', s.set, 'drop'), { timeout: 300_000 })
      const until = async (field, secs) => {
        const end = Date.now() + secs * 1000
        while (Date.now() < end) {
          if ((await count())[field] >= files * k) return true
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
    await Promise.race([browser.close(), sleep(8000)])
    store.kill('SIGKILL')
    app.kill('SIGKILL')
    await sleep(800)
  }
}

const scenarios = JSON.parse(process.argv[2])
for (const [n, s] of scenarios.entries()) for (let i = 0; i < (s.runs ?? 1); i++) await run(s, n * 10 + i)
process.exit(0)
