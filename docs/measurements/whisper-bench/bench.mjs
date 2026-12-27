// Whisper on a weak device: load time, speed, accuracy and memory in a real browser.
// Usage: node bench.mjs <path to a checkout with playwright-core> [--smoke] [--part=<part>]
// Everything it downloads goes to one temp folder, which it deletes at the end.
// Where one command can't run for long, use one part per command. A part keeps the
// downloads for the next one: detector, small, turbo (run each model twice), then clean.
// The part `long` compares three ways to cut 5 minutes of speech, with large-v3-turbo only.
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.argv[2]
const SMOKE = process.argv.includes('--smoke')
const PART = process.argv.find((a) => a.startsWith('--part='))?.slice(7)
const TMP = path.join(os.tmpdir(), 'stashly-whisper-bench')
const FILES = path.join(TMP, 'files')
const TJS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/'
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/'
const HF = 'https://huggingface.co/'
const ECAPA = `${HF}jiangzhuo9357/lang-id-voxlingua107-ecapa-onnx-int8/resolve/5088cde9e2fe60759b69ab506a83e78e0f0dacf3/`
const ALL_MODELS = SMOKE
  ? [{ name: 'base q8 (smoke, CPU)', repo: 'onnx-community/whisper-base', rev: '27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c', enc: 'q8', dec: 'q8', device: 'wasm' }]
  : [
      { name: 'small q4', repo: 'onnx-community/whisper-small', rev: '36050c46d777d46dc4b5f43f6d90574fc38f8732', enc: 'q4', dec: 'q4', device: 'webgpu' },
      { name: 'large-v3-turbo q4f16', repo: 'onnx-community/whisper-large-v3-turbo', rev: '360ebcde2559d60bb474678be3c1de9ef347d01a', enc: 'q4f16', dec: 'q4f16', device: 'webgpu' },
    ]
const PARTS = ['detector', 'small', 'turbo', 'long', 'clean']
const MODELS = PART === 'long' ? ALL_MODELS.slice(-1) : PART ? ALL_MODELS.filter((m) => m.name.includes(PART)) : ALL_MODELS
const SUFFIX = { q4: '_q4', q4f16: '_q4f16', q8: '_quantized' }
const RUN_LIMIT_MS = (PART === 'long' ? 25 : PART ? 7 : 12) * 60_000
const log = (...a) => console.error(new Date().toISOString().slice(11, 19), ...a)
const freeGB = () => +(os.freemem() / 2 ** 30).toFixed(2)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function cpuBusy(ms) {
  const snap = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y); return [a[0] + c.times.idle, a[1] + t] }, [0, 0])
  const [i, t] = snap(); await sleep(ms); const [i2, t2] = snap()
  return Math.round(100 * (1 - (i2 - i) / (t2 - t)))
}
async function download(url, rel) {
  const file = path.join(FILES, rel)
  if (existsSync(file)) return file
  mkdirSync(path.dirname(file), { recursive: true })
  const res = await fetch(url)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${res.status} for ${url}`)
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file + '.part'))
  const want = Number(res.headers.get('content-length'))
  if (want && !res.headers.get('content-encoding') && statSync(file + '.part').size !== want) throw new Error(`short download: ${url}`)
  renameSync(file + '.part', file)
  return file
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
function serve() {
  const roots = [['/hf/', FILES + '/hf/'], ['/lib/', FILES + '/lib/'], ['/ecapa/', FILES + '/ecapa/'], ['/clips/', HERE + '/']]
  const server = http.createServer((req, res) => {
    // The library reads config.json from `main` whatever revision is pinned: give it the pinned file.
    let url = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    for (const m of MODELS) url = url.replace(`/hf/${m.repo}/resolve/main/`, `/hf/${m.repo}/resolve/${m.rev}/`)
    const hit = roots.find(([p]) => url.startsWith(p))
    const file = url === '/' ? path.join(HERE, 'page.html') : hit && !url.includes('..') ? path.join(hit[1], url.slice(hit[0].length)) : null
    if (!file || !existsSync(file)) { res.writeHead(404).end(); return }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'content-length': statSync(file).size, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' })
    createReadStream(file).pipe(res)
  })
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)))
}
const words = (s) => s.toLowerCase().normalize('NFKC').replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
function wordErrors(ref, hyp) {
  const a = words(ref), b = words(hyp); let row = b.map((_, i) => i + 1); row.unshift(0)
  for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next }
  return +(100 * row[b.length] / a.length).toFixed(1)
}

const result = { when: new Date().toISOString(), os: `${os.type()} ${os.release()}`, cpu: os.cpus()[0].model.trim(), threads: os.cpus().length, ramGB: +(os.totalmem() / 2 ** 30).toFixed(1), models: [] }
let server, browser
try {
  if (PART && !PARTS.includes(PART)) throw new Error(`unknown part, use one of: ${PARTS.join(', ')}`)
  if (PART === 'clean') throw new Error('cleaned')
  if (!ROOT) throw new Error('give the path of a checkout that has playwright-core')
  mkdirSync(TMP, { recursive: true })
  const disk = statfsSync(TMP)
  result.before = { freeRamGB: freeGB(), cpuBusyPercent: await cpuBusy(5000), freeDiskGB: +((disk.bavail * disk.bsize) / 2 ** 30).toFixed(1) }
  log('before', JSON.stringify(result.before))
  if (result.before.freeDiskGB < 4) throw new Error('NOT RUN: less than 4 GB of free disk')
  if (result.before.freeRamGB < 2.5) throw new Error('NOT RUN: less than 2.5 GB of free memory')
  if (result.before.cpuBusyPercent > 50) throw new Error('NOT RUN: the computer is busy, so timings would be wrong')

  const req = createRequire(path.join(path.resolve(ROOT), 'package.json'))
  let pw
  try { pw = req('playwright-core') } catch { pw = createRequire(req.resolve('playwright'))('playwright-core') }

  log('downloading the library and the language detector')
  await download(TJS + 'transformers.min.js', 'lib/transformers.min.js')
  for (const f of ['ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) await download(ORT + f, 'lib/' + f)
  await download(ECAPA + 'onnx/model.onnx', 'ecapa/model.onnx')
  await download(ECAPA + 'labels.txt', 'ecapa/labels.txt')
  for (const m of MODELS) {
    const t = Date.now(); let bytes = 0
    for (const f of ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', `onnx/encoder_model${SUFFIX[m.enc]}.onnx`, `onnx/decoder_model_merged${SUFFIX[m.dec]}.onnx`]) {
      const rel = `${m.repo}/resolve/${m.rev}/${f}`
      const file = await download(HF + rel, 'hf/' + rel)
      if (!file) throw new Error(`missing ${rel}`)
      bytes += statSync(file).size
    }
    m.downloadMB = Math.round(bytes / 1e6); m.downloadS = Math.round((Date.now() - t) / 1000)
    log(m.name, m.downloadMB, 'MB in', m.downloadS, 's')
  }

  const refs = JSON.parse(readFileSync(path.join(HERE, 'clips.json'), 'utf8'))
  server = await serve()
  const origin = `http://127.0.0.1:${server.address().port}/`
  // A new browser for every run, so one model's memory or a lost GPU can't affect the next.
  const inBrowser = async (name, fn) => {
    await sleep(3000)
    const start = freeGB(); let low = start
    let limit
    const timer = setInterval(() => { low = Math.min(low, freeGB()) }, 500)
    try {
      browser = await pw.chromium.launch(SMOKE ? {} : { channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] })
      const page = await (await browser.newContext()).newPage()
      const errors = []; page.on('pageerror', (e) => errors.push(String(e).slice(0, 300))); page.on('crash', () => errors.push('page crashed'))
      await page.goto(origin); await page.waitForFunction('window.ready')
      const value = await Promise.race([fn(page), new Promise((_, no) => { limit = setTimeout(() => no(new Error(`stopped after ${RUN_LIMIT_MS / 60_000} minutes`)), RUN_LIMIT_MS) })])
      return { ...value, ...(errors.length && { errors }), extraRamGB: +(start - low).toFixed(2) }
    } catch (e) {
      log(name, 'FAILED', String(e).slice(0, 300))
      return { failed: String(e).slice(0, 500), extraRamGB: +(start - low).toFixed(2) }
    } finally { clearInterval(timer); clearTimeout(limit); await browser?.close().catch(() => {}); browser = null }
  }

  result.gpu = await inBrowser('device', async (p) => ({ adapter: await p.evaluate('device()') }))
  log('gpu', JSON.stringify(result.gpu))
  if (!SMOKE && (!result.gpu.adapter || result.gpu.adapter.fallback)) throw new Error('NOT RUN: Chrome gives no real graphics card here')
  if (!PART || PART === 'detector') {
    result.ecapa = await inBrowser('ecapa', (p) => p.evaluate('ecapa()'))
    log('ecapa', JSON.stringify(result.ecapa))
  }
  if (PART === 'long') for (const m of MODELS) {
    const r = await inBrowser('long', async (p) => { p.on('console', (c) => log(c.text())); return p.evaluate(([x, s]) => window.long(x, s), [m, SMOKE ? 75 : 0]) })
    for (const k of ['he', 'en']) for (const way of Object.values(r[k]?.ways ?? {})) way.wordErrorPercent = wordErrors(refs[k + '-long'].text, way.text)
    result.long = { name: m.name, downloadMB: m.downloadMB, ...r }
  } else for (const m of MODELS) for (const run of SMOKE || PART ? [1] : [1, 2]) {
    log(m.name, 'run', run)
    const r = await inBrowser(m.name, (p) => p.evaluate((x) => window.whisper(x), m))
    for (const k of ['he', 'en']) if (r[k]) r[k].wordErrorPercent = wordErrors(refs[k].text, r[k].text)
    result.models.push({ name: m.name, run, downloadMB: m.downloadMB, downloadS: m.downloadS, ...r })
    log(JSON.stringify({ ...r, he: r.he && { ...r.he, text: undefined, firstText: undefined }, en: r.en && { ...r.en, text: undefined, firstText: undefined } }))
  }
  result.after = { cpuBusyPercent: await cpuBusy(5000) }
} catch (e) {
  result.stopped = String(e.message ?? e)
} finally {
  await browser?.close().catch(() => {})
  server?.closeAllConnections?.(); server?.close()
  if (!PART || PART === 'clean') rmSync(TMP, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 })
  result.tempFolderDeleted = !existsSync(TMP)
  console.log(JSON.stringify(result, null, 1))
}
