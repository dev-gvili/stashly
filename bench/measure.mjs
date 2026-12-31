// node bench/measure.mjs '<json array of scenarios>'; run in the folder of the build to measure.
//   { set, count, page: 'stash'|'folder', how: 'folder'|'files'|'drop', cpu, line, secs, profile }
// BENCH points at this folder's files when the build is somewhere else. Prints one MEASURE line each.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'

const E = process.env
const BENCH = path.resolve(E.BENCH ?? 'bench')
const SIDE = E.SIDE ?? 'here'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const storage = async () => (await fetch('http://127.0.0.1:9202')).json()
const quantile = (list, p) => (list.length ? [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))] : null)
const seconds = (ms) => (ms == null ? null : +(ms / 1000).toFixed(1))
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])).sort()

/** The browser's memory as the system counts it, all its processes together. */
function memoryMB(root) {
  const pids = [root]
  for (const pid of pids)
    try {
      for (const t of readdirSync(`/proc/${pid}/task`)) pids.push(...readFileSync(`/proc/${pid}/task/${t}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number))
    } catch {}
  let kb = 0
  for (const pid of pids)
    try {
      kb += Number(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)[1])
    } catch {}
  return Math.round(kb / 1000)
}

async function tracer() {
  const pnpm = 'node_modules/.pnpm'
  const pkg = readdirSync(pnpm).find((d) => d.startsWith('@jridgewell+trace-mapping'))
  const { TraceMap, originalPositionFor } = await import(path.resolve(pnpm, pkg, 'node_modules/@jridgewell/trace-mapping/dist/trace-mapping.mjs'))
  const maps = new Map()
  /** The app's own line for a place in a built file. */
  return (url, line, column) => {
    const file = `build/client/assets/${url.split('/').pop()}`
    let at = {}
    if (url && existsSync(`${file}.map`)) {
      if (!maps.has(file)) maps.set(file, new TraceMap(readFileSync(`${file}.map`, 'utf8')))
      at = originalPositionFor(maps.get(file), { line: +line + 1, column: +column })
    }
    return { name: at.name, where: `${(at.source ?? url).split('/').slice(-3).join('/')}:${at.line ?? ''}` }
  }
}

/** The slowest frames, and the scripts that ran in them. */
async function blamed(frames) {
  const trace = await tracer()
  const texts = new Map()
  const place = (url, position) => {
    if (!url) return ''
    const file = `build/client/assets/${url.split('/').pop()}`
    if (!existsSync(file)) return url.slice(-60)
    if (!texts.has(file)) texts.set(file, readFileSync(file, 'utf8'))
    const before = texts.get(file).slice(0, position)
    const line = before.split('\n').length - 1
    const { name, where } = trace(url, line, position - (before.lastIndexOf('\n') + 1))
    return `${name ?? ''} ${where}`
  }
  return [...frames].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([at, ms, layout, scripts]) =>
    `${ms} ms at ${(at / 1000).toFixed(1)} s, layout ${layout}: ` +
    scripts.map(([invoker, url, position, took, forced, fn]) => `${took} (forced layout ${forced}) ${String(invoker).slice(0, 60)} ${fn} ${place(url ?? '', position)}`).join(' + '))
}

/** Where the page's time went, by the app's own source lines. */
async function top(profile) {
  const trace = await tracer()
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]))
  const self = new Map()
  profile.samples.forEach((id, i) => {
    const c = nodes.get(id).callFrame
    const key = [c.functionName, c.url, c.lineNumber, c.columnNumber].join('|')
    self.set(key, (self.get(key) ?? 0) + profile.timeDeltas[i] / 1000)
  })
  return [...self].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([key, ms]) => {
    const [fn, url, line, column] = key.split('|')
    const { name, where } = trace(url, line, column)
    return `${Math.round(ms)} ms ${name ?? fn} ${where}`
  })
}

/** What Chrome's own main thread did in its longest tasks. */
function longest(trace) {
  const events = JSON.parse(trace).traceEvents
  const main = events.filter((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain').map((e) => `${e.pid}/${e.tid}`)
  const spans = events.filter((e) => e.ph === 'X' && main.includes(`${e.pid}/${e.tid}`) && e.dur)
  const tasks = spans.filter((e) => /RunTask$/.test(e.name) && e.dur > 50_000).sort((a, b) => b.dur - a.dur).slice(0, 6)
  return tasks.map((t) => {
    const by = new Map()
    for (const e of spans) if (e !== t && e.pid === t.pid && e.ts >= t.ts && e.ts + e.dur <= t.ts + t.dur) {
      const key = `${e.name} ${e.args?.data?.functionName ?? e.args?.info?.mojo_interface_tag ?? e.args?.src_func ?? ''}`
      const was = by.get(key) ?? [0, 0]
      by.set(key, [was[0] + e.dur, was[1] + 1])
    }
    const marks = events.filter((e) => e.pid === t.pid && /^(ResourceFinish|ResourceReceiveResponse|ResourceReceivedData|ResourceSendRequest|V8\.|v8\.|MinorGC|MajorGC|BlinkGC)/.test(e.name) && e.ts >= t.ts - 20_000 && e.ts <= t.ts + t.dur + 20_000)
    const requests = new Map(events.filter((e) => e.name === 'ResourceSendRequest').map((e) => [e.args.data.requestId, e.args.data.url]))
    const near = [...new Set(marks.map((e) => `${e.name} ${String(e.args?.data?.url ?? requests.get(e.args?.data?.requestId) ?? e.args?.fileName ?? '').slice(-70)} ${e.args?.data?.encodedDataLength ?? e.args?.data?.decodedBodyLength ?? ''}`))].slice(0, 14)
    return `${Math.round(t.dur / 1000)} ms (its own processor time ${Math.round((t.tdur ?? 0) / 1000)}) at ${((t.ts - Math.min(...spans.slice(0, 1).map((x) => x.ts))) / 1e6).toFixed(1)} s, near: ${near.join('; ')} ## ${t.args?.src_file ?? ''} ${t.args?.src_func ?? ''} ${JSON.stringify(t.args).slice(0, 160)}: ` +
      [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 8).map(([k, [d, c]]) => `${k} ${Math.round(d / 1000)} ms ×${c}`).join(' | ')
  })
}

async function run(s, n) {
  const seedId = `${Date.now()}`.slice(-9) + n
  const user = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', `${BENCH}/seed.mts`, seedId], { encoding: 'utf8' }).trim().split('\n').pop())
  const line = s.line ? String(s.line) : ''
  const store = spawn('node', [`${BENCH}/storage.mjs`], { env: { ...E, LINE_MBIT: line }, stdio: 'inherit' })
  const app = spawn('node', ['server.js'], { env: { ...E, PORT: '8080', NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'inherit'] })
  for (let i = 0; i < 100; i++) {
    if (await fetch('http://localhost:8080/api/health').then((r) => r.ok, () => false)) break
    await sleep(300)
  }
  const browser = await chromium.launch({ args: ['--js-flags=--expose-gc', '--disable-features=BackForwardCache'] })
  const pid = (() => {
    const kids = readFileSync(`/proc/${process.pid}/task/${process.pid}/children`, 'utf8').trim().split(/\s+/).map(Number)
    return kids.find((k) => /chrom|headless/.test(readFileSync(`/proc/${k}/cmdline`, 'utf8')))
  })()
  const said = {}
  try {
    const ctx = await browser.newContext({ baseURL: 'http://localhost:8080', viewport: { width: 1280, height: 800 } })
    await ctx.addCookies(['', '__Secure-'].map((p) => ({ name: `${p}better-auth.session_token`, value: user.cookie, domain: 'localhost', path: '/', httpOnly: true, secure: p !== '', sameSite: 'Lax' })))
    await ctx.route((u) => !['localhost', '127.0.0.1'].includes(u.hostname) && u.protocol.startsWith('http'), (r) => r.abort())
    await ctx.addInitScript({ path: `${BENCH}/page.js` })
    const page = await ctx.newPage()
    page.on('pageerror', (e) => (said[`page ${String(e).slice(0, 160)}`] = 1))
    page.on('console', (m) => m.type() === 'error' && (said[m.text().slice(0, 160)] = (said[m.text().slice(0, 160)] ?? 0) + 1))
    await page.goto(s.page === 'folder' ? `/${user.id}/stash/folders/${user.folderId}?layout=grid&take=100` : `/${user.id}/stash?layout=grid&take=100`, { timeout: 60_000 })
    await page.locator('[data-sidebar="sidebar"]').first().waitFor({ state: 'visible', timeout: 60_000 })
    const button = page.getByRole('button', { name: 'New and upload', exact: true })
    const area = page.locator('[data-testid="upload-drop-area"]')
    for (let i = 0; i < 8 && !(await area.isVisible()); i++) {
      await button.click()
      await area.waitFor({ state: 'visible', timeout: 3000 }).catch(() => {})
    }
    await sleep(3000)

    const cdp = await ctx.newCDPSession(page)
    if (s.cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: s.cpu })
    const dir = path.join(BENCH, 'files', s.set, 'drop')
    const files = walk(dir)
    const want = Math.min(s.count ?? files.length, files.length)
    await cdp.send('Performance.enable')
    const heap = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      const { metrics } = await cdp.send('Performance.getMetrics')
      return Math.round(metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1e6)
    }
    const heapBefore = await heap()
    if (s.profile) {
      await cdp.send('Profiler.enable')
      await cdp.send('Profiler.setSamplingInterval', { interval: 2000 })
      if (!s.profileAt) await cdp.send('Profiler.start')
    }
    if (s.trace) await browser.startTracing(page, { categories: ['toplevel', 'devtools.timeline', 'loading', 'v8', 'blink', 'v8.wasm'] })
    const { t0, w0 } = await page.evaluate((want) => {
      const M = window.__M
      Object.assign(M, { long: [], blame: [], frames: [], calls: {}, bad: 0, loads: 0, rowsMax: 0, cardsMax: 0, listedAt: null, want })
            M.t0 = performance.now()
      return { t0: M.t0, w0: Date.now() }
    }, want)
    const picking = (async () => {
      if (s.how === 'drop' || s.how === 'loose') {
        const box = await area.boundingBox()
        const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 12) }
        const data = { items: [], files: s.how === 'drop' ? [dir] : files, dragOperationsMask: 1 }
        for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...at, data })
      } else if (s.how === 'files') await area.locator('input[type=file]:not([webkitdirectory])').first().setInputFiles(files, { timeout: 300_000 })
      else await area.locator('input[webkitdirectory]').first().setInputFiles(dir, { timeout: 300_000 })
    })().catch((e) => (said[`pick ${String(e).slice(0, 200)}`] = 1))

    const seen = { firstByte: null, end: null, memory: 0, active: 0, profile: null }
    const trace = []
    let profiling = Boolean(s.profile) && !s.profileAt
    while (Date.now() - w0 < s.secs * 1000) {
      await sleep(1000)
      const now = (Date.now() - w0) / 1000
      const st = await storage()
      if (st.firstByte && seen.firstByte === null) seen.firstByte = (st.firstByte - w0) / 1000
      if (s.profileAt && !profiling && !seen.profile && now > s.profileAt) {
        await cdp.send('Profiler.start')
        profiling = true
        seen.profiledFrom = now
      }
      if (profiling && now > (seen.profiledFrom ?? 0) + (s.profileFor ?? 60)) {
        seen.profile = await top((await cdp.send('Profiler.stop')).profile)
        profiling = false
      }
      const rows = await Promise.race([page.evaluate(() => window.__M.calls.create_upload_item?.length ?? 0).catch(() => null), sleep(4000).then(() => null)])
      trace.push([Math.round(now), rows, Math.round(st.sent / 1e6)])
      if (s.memory && trace.length % 10 === 0) seen.memory = Math.max(seen.memory, memoryMB(pid))
      if (rows >= want) {
        seen.end ??= now
        if (now > seen.end + (s.tail ?? 5)) break
      }
    }
    await Promise.race([picking, sleep(1000)])
    if (s.trace) console.log(`TASKS ${SIDE} ${s.set} ${s.how}\n  ` + longest((await browser.stopTracing()).toString()).join('\n  '))
    if (profiling) seen.profile = await top((await cdp.send('Profiler.stop')).profile)
    const M = await page.evaluate(() => {
      const { long, blame, frames, calls, bad, rowsMax, cardsMax, listedAt, loads } = window.__M
      const bar = document.querySelector('[role=progressbar][aria-label="Files uploaded"]')
      return { long, blame, frames, calls, bad, rowsMax, cardsMax, listedAt, loads, now: performance.now(), done: bar?.getAttribute('aria-valuenow'), total: bar?.getAttribute('aria-valuemax') }
    })
    const st = await storage()
    const listed = M.listedAt ?? Infinity
    const during = M.long.filter(([at]) => at >= t0 && at <= listed).map((l) => l[1])
    const after = M.long.filter(([at]) => at > listed).map((l) => l[1])
    const lastRow = Math.max(0, ...(M.calls.create_upload_item ?? []).map(([at, ms]) => at + ms))
    const meta = M.calls.save_media_metadata ?? []
    const sql = (q) => execFileSync('psql', [E.DATABASE_URL, '-Atc', q], { encoding: 'utf8' }).trim()
    const stalls = (list) => ({ n: list.length, max: Math.max(0, ...list), p95: quantile(list, 0.95), sumS: seconds(list.reduce((a, b) => a + b, 0)) })
    const steady = trace.filter(([t]) => t > (seen.firstByte ?? 0) + 10)
    console.log(
      'MEASURE ' +
        JSON.stringify({
          side: SIDE, ...s, profile: undefined, want,
          listedS: seconds(M.listedAt === null ? null : M.listedAt - t0),
          firstByteS: seen.firstByte === null ? null : +seen.firstByte.toFixed(1),
          allRowsS: seen.end === null ? null : +((lastRow - t0) / 1000).toFixed(1),
          stallsDrop: stalls(during), stallsUpload: stalls(after),
          frameMax: Math.max(0, ...M.frames.map((f) => f[1])),
          rows: M.calls.create_upload_item?.length ?? 0, panel: `${M.done}/${M.total}`,
          MBps: steady.length > 1 ? +((steady.at(-1)[2] - steady[0][2]) / (steady.at(-1)[0] - steady[0][0])).toFixed(2) : null,
          listRowsDrawn: M.rowsMax, cardsDrawn: M.cardsMax, pageLoads: M.loads, refused: M.bad,
          resolveCalls: M.calls.resolve_upload_folders?.length ?? 0,
          metaByLastRow: meta.filter(([at, ms]) => at + ms <= lastRow).length, meta: meta.length,
          hashes: +sql(`select count(f.hash) from "File" f join "Item" i on i.id=f."itemId" where i."ownerId"='${user.id}'`),
          puts: st.puts, heapMB: [heapBefore, await heap()], browserMB: Math.max(seen.memory, memoryMB(pid)),
          said: Object.entries(said).slice(0, 4),
          trace: trace.filter((_, i) => i % Math.max(5, Math.ceil(trace.length / 12)) === 4),
        })
    )
    console.log(`BLAME ${SIDE} ${s.set} ${s.how} ${s.page}\n  ` + (await blamed(M.blame)).join('\n  '))
    if (seen.profile) console.log(`PROFILE ${SIDE} ${s.set}\n  ` + seen.profile.join('\n  '))
    if (s.control) {
      // The same pick on a page with nothing on it: what the browser itself takes.
      const empty = await ctx.newPage()
      const cdp2 = await ctx.newCDPSession(empty)
      await empty.setContent('<input type="file" multiple webkitdirectory>')
      if (s.cpu) await cdp2.send('Emulation.setCPUThrottlingRate', { rate: s.cpu })
      await empty.evaluate(() => {
        window.long = []
        new PerformanceObserver((l) => window.long.push(...l.getEntries().map((e) => Math.round(e.duration)))).observe({ type: 'longtask' })
        document.querySelector('input').onchange = () => (window.changed = true)
      })
      await empty.locator('input').setInputFiles(dir, { timeout: 120_000 })
      await empty.waitForFunction(() => window.changed)
      await sleep(1000)
      console.log(`CONTROL ${want} files on an empty page, cpu ${s.cpu ?? 1}: long tasks ${JSON.stringify(await empty.evaluate(() => window.long))}`)
    }
    if (n === 0) await page.screenshot({ path: `${BENCH}/shot-${SIDE}-${s.set}.png` }).catch(() => {})
  } catch (e) {
    console.log('MEASURE-FAILED', SIDE, JSON.stringify(s), String(e).slice(0, 900), JSON.stringify(said))
  } finally {
    await Promise.race([browser.close(), sleep(8000)])
    store.kill('SIGKILL')
    app.kill('SIGKILL')
    await sleep(800)
  }
}

const scenarios = JSON.parse(process.argv[2])
for (const [n, s] of scenarios.entries()) await run(s, n)
process.exit(0)
