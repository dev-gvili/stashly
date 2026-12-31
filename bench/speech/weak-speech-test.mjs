// How fast this computer can turn speech into text: Telegram's TinyASR on the processor, and our Whisper
// (large-v3-turbo, q4f16) on the graphics chip. Same recordings as docs/measurements/whisper-bench.
//
//   node weak-speech-test.mjs --keep-awake
//
// Start the same command again after sleep, a crash or an interruption: finished parts are kept.
//   --status       print what is measured so far        --clean   delete everything it made
//   --max-hours=8  give up waiting after this long      --browser=<path>
//
// Nothing is shown: a hidden Chrome or Edge with its own temporary profile. Sound is off.
// It runs a part only when nobody has used the computer for a while and other programs are quiet,
// looks again every 2 seconds, and ends the browser at once when someone is back or something heavy
// starts. It reads only the time since the last input, processor load and mains power: never which
// programs run, their windows or files. It installs nothing and changes no settings.
// --keep-awake is the temporary request a video player makes. It ends with this program, however
// that happens. The screen may still turn off.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3)
const has = (n) => process.argv.includes(`--${n}`)
const FAKE = has('fake') // development only: no Windows calls
const HOME = path.join(arg('home') ?? process.env.LOCALAPPDATA ?? os.tmpdir(), 'stashly-weak-speech-test')
const FILES = path.join(HOME, 'files'), PROFILE = path.join(HOME, 'browser'), STATE = path.join(HOME, 'result.json'), LOCK = path.join(HOME, 'running')
const IDLE_TO_START_S = +(arg('idle') ?? 180), IDLE_TO_STAY_S = 5, OTHERS_MAX = 35, MAX_HOURS = +(arg('max-hours') ?? 8), MIN_FREE_GB = 2
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.error(new Date().toTimeString().slice(0, 8), ...a)

// Most useful first. Each saves its result as it ends; `limitS` ends one that hangs.
const PARTS = [
  { id: 'device', limitS: 60 },
  { id: 'tiny-he', limitS: 300, engine: 'tiny', clip: 'he' }, // 64 s of Hebrew
  { id: 'tiny-en', limitS: 300, engine: 'tiny', clip: 'en' },
  { id: 'whisper-he', limitS: 900, engine: 'whisper', clip: 'he', device: 'webgpu', dtype: 'q4f16' },
  { id: 'whisper-en', limitS: 900, engine: 'whisper', clip: 'en', device: 'webgpu', dtype: 'q4f16' },
  { id: 'tiny-he-long', limitS: 900, engine: 'tiny', clip: 'he-long' }, // 5 minutes
  { id: 'tiny-en-long', limitS: 900, engine: 'tiny', clip: 'en-long' },
  { id: 'tiny-he-careful', limitS: 600, engine: 'tiny', clip: 'he', beam: 16 }, // looks further before it settles on a word
]
const REPO = 'onnx-community/whisper-large-v3-turbo', REV = '360ebcde2559d60bb474678be3c1de9ef347d01a' // the plan's pin
const CDN = 'https://cdn.jsdelivr.net/npm/', TINY = 'https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/'
const CLIPS = 'https://raw.githubusercontent.com/dev-gvili/stashly/dd827146d06c97f13fe1a175d01b0a4e5d4c5ecc/docs/measurements/whisper-bench/'
// The last value is the file's SHA-256, checked after the download.
const SMALL = [
  [TINY + 'web/tinyasr-relaxed.wasm', 'tiny/tinyasr-relaxed.wasm', '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'],
  [TINY + 'web/tinyasr.wasm', 'tiny/tinyasr.wasm', 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'],
  [TINY + 'models/he.tzf.gz', 'tiny/he.tzf.gz', 'dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365'],
  [TINY + 'models/en-ru-uk.tzf.gz', 'tiny/en-ru-uk.tzf.gz', '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'],
  [TINY + 'models/silero_vad.onnx.gz', 'tiny/silero_vad.onnx.gz', '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'],
  ...['he.ogg', 'en.ogg', 'he-long.ogg', 'en-long.ogg', 'clips.json'].map((f) => [CLIPS + f, 'clips/' + f]),
]
const WHISPER = [
  [`${CDN}@huggingface/transformers@4.3.2/dist/transformers.min.js`, 'lib/transformers.min.js'],
  ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'].map((f) => [`${CDN}onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/${f}`, `lib/${f}`]),
  ...['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_q4f16.onnx', 'onnx/decoder_model_merged_q4f16.onnx'].map((f) => [`https://huggingface.co/${REPO}/resolve/${REV}/${f}`, `hf/${REPO}/resolve/${REV}/${f}`]),
]

// ── what the page does ──────────────────────────────────────────────────────
const PAGE = "<!doctype html><meta charset=utf-8><title>test</title><script type=module>\n// ?engine=device|whisper|tiny &clip=he|en|he-long|en-long &device=webgpu|wasm &dtype=q4f16 &threads=1 &max=<seconds>\nconst q=new URLSearchParams(location.search),clip=q.get('clip'),engine=q.get('engine')\nconst post=(d)=>fetch('/report',{method:'POST',body:JSON.stringify(d)})\nasync function pcm(k){const c=new OfflineAudioContext(1,16000,16000);const x=(await c.decodeAudioData(await(await fetch(`/clips/${k}.ogg`)).arrayBuffer())).getChannelData(0).slice();return q.get('max')?x.slice(0,+q.get('max')*16000):x}\nasync function device(){const a=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});return{webgpu:!!a,vendor:a?.info.vendor,architecture:a?.info.architecture,description:a?.info.description,software:a?.info.isFallbackAdapter,f16:!!a?.features.has('shader-f16'),maxBufferMB:a?Math.round(a.limits.maxBufferSize/1048576):null,memoryGB:navigator.deviceMemory,threads:navigator.hardwareConcurrency,isolated:crossOriginIsolated,browser:navigator.userAgent}}\nasync function run(){if(engine==='device')return device()\n  const x=await pcm(clip),w=new Worker('/worker.js',{type:'module'})\n  return new Promise((ok,no)=>{w.onerror=(e)=>no(new Error(e.message||'worker failed'));w.onmessage=({data})=>data.error?no(new Error(data.error)):data.done?ok(data.done):post({note:data.note});w.postMessage({x,engine,lang:clip.slice(0,2),device:q.get('device'),dtype:q.get('dtype'),threads:+(q.get('threads')||1),repo:q.get('repo'),rev:q.get('rev'),beam:+(q.get('beam')||0),base:location.origin},[x.buffer])})}\nrun().then(r=>post({done:true,result:r}),e=>post({done:true,failed:String(e&&e.message||e).slice(0,600)}))\n</script>\n"
// Both models in a worker, as an app would run them.
const WORKER = "// Both models in a worker, as an app would run them.\nconst sec = (ms) => Math.round(ms / 10) / 100\nonmessage = async ({ data: o }) => { try { postMessage({ done: { audioS: sec(o.x.length / 16), ...(await (o.engine === 'tiny' ? tiny(o) : whisper(o))) } }) } catch (e) { postMessage({ error: String((e && e.stack) || e).slice(0, 600) }) } }\n\n// The owner's settings: pieces of 60 s, 30 s windows inside, 5 s stride.\nasync function whisper({ x, lang, device, dtype, threads, repo, rev, base }) {\n  const t = await import(base + '/lib/transformers.min.js')\n  t.env.allowLocalModels = false; t.env.useBrowserCache = false; t.env.remoteHost = base + '/hf/'\n  t.env.backends.onnx.wasm.wasmPaths = base + '/lib/'; t.env.backends.onnx.wasm.numThreads = threads\n  let a = performance.now()\n  const p = await t.pipeline('automatic-speech-recognition', repo, { revision: rev, device, dtype: { encoder_model: dtype, decoder_model_merged: dtype } })\n  const loadS = sec(performance.now() - a), M = 16000 * 60, words = [], pieces = []\n  postMessage({ note: { loadS } })\n  a = performance.now(); let firstS\n  for (let i = 0; i < x.length; i += M) {\n    if (x.length - i < 1600) break\n    const s = performance.now(), r = await p(x.slice(i, i + M), { language: lang, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 })\n    words.push(r.text.trim()); pieces.push(sec(performance.now() - s)); firstS ??= pieces[0]\n    postMessage({ note: { piece: pieces.length, s: pieces.at(-1), text: r.text.trim() } })\n  }\n  return { loadS, firstPieceS: firstS, fullS: sec(performance.now() - a), pieces, text: words.join(' ') }\n}\n\nasync function tiny({ x: pcm, lang, base, beam = 0 }) {\n  const get = async (f) => { const r = await fetch(`${base}/tiny/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r }\n  const unzip = async (f) => new Uint8Array(await new Response((await get(f)).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())\n  const env = { env: { now: () => performance.now() / 1000 } }\n  let e, relaxed = true\n  try { e = (await WebAssembly.instantiate(await (await get('tinyasr-relaxed.wasm')).arrayBuffer(), env)).instance.exports } catch { relaxed = false; e = (await WebAssembly.instantiate(await (await get('tinyasr.wasm')).arrayBuffer(), env)).instance.exports }\n  const mem = () => new Uint8Array(e.memory.buffer), put = (b) => { const p = e.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length] }\n  const str = (p) => { if (!p) return null; const m = mem(); let q = p; while (m[q]) q++; return new TextDecoder().decode(m.slice(p, q)) }\n  const files = await Promise.all([unzip(lang === 'he' ? 'he.tzf.gz' : 'en-ru-uk.tzf.gz'), unzip('silero_vad.onnx.gz')])\n  let a = performance.now()\n  const [m, v] = files.map(put), err = e.tinyasr_alloc(512); mem()[err] = 0\n  const model = e.tinyasr_load(...m, ...v, err, 512); if (!model) throw new Error(str(err)); e.tinyasr_dealloc(...m); e.tinyasr_dealloc(...v)\n  const loadS = sec(performance.now() - a), l = put(new TextEncoder().encode(lang + '\\0')), f = e.tinyasr_file_new(model, l[0], beam, err, 512)\n  if (!f) throw new Error(str(err))\n  const words = []; let firstS; a = performance.now()\n  const drain = () => { for (let r; (r = e.tinyasr_file_next(f)); ) { firstS ??= sec(performance.now() - a); words.push(...JSON.parse(str(r))) } }\n  for (let i = 0; i < pcm.length; i += 80000) { const c = pcm.subarray(i, i + 80000), p = e.tinyasr_alloc(c.length * 4); new Float32Array(e.memory.buffer, p, c.length).set(c); e.tinyasr_file_push(f, p, c.length); e.tinyasr_dealloc(p, c.length * 4); drain() }\n  e.tinyasr_file_finish(f); drain()\n  return { loadS, firstTextS: firstS, fullS: sec(performance.now() - a), relaxed, modelMemoryMB: Math.round(e.memory.buffer.byteLength / 1e6), text: words.map((w) => (w.join ? '' : ' ') + w.text).join('').trim() }\n}\n"
// Same word split and distance as docs/measurements/whisper-bench/bench.mjs, plus counts and the wrong words.
const words = (s) => s.toLowerCase().normalize('NFKC').replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
function wer(ref, hyp) {
  const a = words(ref), b = words(hyp)
  const d = Array.from({ length: a.length + 1 }, (_, i) => { const r = new Uint32Array(b.length + 1); r[0] = i; return r })
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i][j - 1] + 1, d[i - 1][j] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  let i = a.length, j = b.length; const ops = []; let sub = 0, del = 0, ins = 0
  while (i || j) {
    if (i && j && a[i - 1] === b[j - 1] && d[i][j] === d[i - 1][j - 1]) { i--; j-- }
    else if (i && j && d[i][j] === d[i - 1][j - 1] + 1) { ops.push(`${a[i - 1]}→${b[j - 1]}`); sub++; i--; j-- }
    else if (i && d[i][j] === d[i - 1][j] + 1) { ops.push(`-${a[i - 1]}`); del++; i-- }
    else { ops.push(`+${b[j - 1]}`); ins++; j-- }
  }
  const x = a.join(' '), y = b.join(' ')
  let row = Array.from({ length: y.length + 1 }, (_, k) => k)
  for (let p = 1; p <= x.length; p++) { const n = [p]; for (let q = 1; q <= y.length; q++) n[q] = Math.min(n[q - 1] + 1, row[q] + 1, row[q - 1] + (x[p - 1] === y[q - 1] ? 0 : 1)); row = n }
  return { wer: +(100 * d[a.length][b.length] / a.length).toFixed(1), cer: +(100 * row[y.length] / x.length).toFixed(1), refWords: a.length, sub, del, ins, ops: ops.reverse() }
}

// ── state ───────────────────────────────────────────────────────────────────
const readState = () => { try { return JSON.parse(readFileSync(STATE, 'utf8')) } catch { return { parts: {}, interrupted: [] } } }
const state = readState()
const save = () => { writeFileSync(STATE + '.new', JSON.stringify(state, null, 1)); renameSync(STATE + '.new', STATE) }
const report = () => console.log(JSON.stringify(state, null, 1))

if (has('status')) { report(); process.exit(0) }
const removeAll = () => rmSync(HOME, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
if (existsSync(LOCK) && alive(+readFileSync(LOCK, 'utf8'))) { console.log('Already running.'); process.exit(0) }
if (has('clean')) { removeAll(); console.log('Deleted.'); process.exit(0) }
mkdirSync(FILES, { recursive: true })
writeFileSync(LOCK, String(process.pid))
try { os.setPriority(os.constants.priority.PRIORITY_LOW) } catch {}

// ── the computer: idle time, others' load, power. One hidden PowerShell, which also holds the stay-awake request ──
const now = { idleS: 0, othersPct: 100, mains: true, at: 0 }
let browser = null, watcher = null, finishing = false
function watch() {
  if (FAKE) { setInterval(() => { try { Object.assign(now, JSON.parse(readFileSync(path.join(HOME, 'fake.json'), 'utf8'))) } catch { Object.assign(now, { idleS: 999, othersPct: 3, mains: true }) } now.at = Date.now() }, 500); return }
  const script = `
$ErrorActionPreference='SilentlyContinue'
Add-Type @'
using System;using System.Runtime.InteropServices;
public static class W{[StructLayout(LayoutKind.Sequential)]public struct L{public uint s;public uint t;}
[DllImport("user32.dll")]public static extern bool GetLastInputInfo(ref L l);
[DllImport("kernel32.dll")]public static extern uint SetThreadExecutionState(uint f);
[DllImport("kernel32.dll")]public static extern bool GetSystemTimes(out long i,out long k,out long u);
public static double Idle(){var l=new L();l.s=8;if(!GetLastInputInfo(ref l))return -1;return unchecked((uint)Environment.TickCount-l.t)/1000.0;}
public static long[] Times(){long i,k,u;GetSystemTimes(out i,out k,out u);return new long[]{i,k+u};}}
'@
Add-Type -AssemblyName System.Windows.Forms
$node=${process.pid};$cores=[Environment]::ProcessorCount
function Mine{ $all=Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId;$ids=@{$node=1;$PID=1};do{$n=$ids.Count;foreach($p in $all){if($ids[[int]$p.ParentProcessId]){$ids[[int]$p.ProcessId]=1}}}while($ids.Count -ne $n);,@($ids.Keys) }
$mine=Mine;$i=0;$prev=[W]::Times();$cpu=@{}
while(Get-Process -Id $node){
  ${has('keep-awake') ? '[void][W]::SetThreadExecutionState([uint32]2147483649)' : ''}
  Start-Sleep -Milliseconds 2000
  $n=@(Get-Process).Count;if($i % 4 -eq 0 -or $n -ne $was){$mine=Mine};$was=$n;$i++
  $t=[W]::Times();$total=$t[1]-$prev[1];$busy=$total-($t[0]-$prev[0]);$prev=$t;$own=0
  foreach($p in Get-Process -Id $mine){$c=$p.TotalProcessorTime.Ticks;if($cpu.ContainsKey($p.Id)){$own+=[Math]::Max(0,$c-$cpu[$p.Id])}elseif(((Get-Date)-$p.StartTime).TotalSeconds -lt 6){$own+=$c};$cpu[$p.Id]=$c}
  $others=if($total -gt 0){[Math]::Max(0,100*($busy-$own)/$total)}else{0}
  $m=[System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus
  [Console]::Out.WriteLine(('{0:0.0} {1:0} {2}' -f [W]::Idle(),$others,$m).Replace(',','.'));[Console]::Out.Flush()
}`
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
  createInterface({ input: watcher.stdout }).on('line', (l) => {
    const [idle, others, power] = l.trim().split(' ')
    if (!Number.isFinite(+idle) || +idle < 0) return
    Object.assign(now, { idleS: +idle, othersPct: +others, mains: power !== 'Offline', at: Date.now() })
  })
  watcher.on('exit', () => { watcher = null; now.at = 0; if (!finishing) setTimeout(watch, 5000) })
}
let busySamples = 0
/** Why a part must not run now, or null. Not knowing counts as a reason. */
function blocked(starting) {
  if (Date.now() - now.at > 15_000) return 'the idle check is not answering'
  if (!now.mains) return 'on battery'
  if (now.idleS < (starting ? IDLE_TO_START_S : IDLE_TO_STAY_S)) return 'someone is using it'
  busySamples = now.othersPct > OTHERS_MAX ? busySamples + 1 : 0
  if (busySamples >= (starting ? 1 : 2)) return 'other programs are busy'
  if (starting && os.freemem() < MIN_FREE_GB * 2 ** 30) return 'little free memory'
  return null
}

// ── browser and server ──────────────────────────────────────────────────────
function findBrowser() {
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
  const all = [arg('browser'), ...roots.map((r) => path.join(r, 'Google/Chrome/Application/chrome.exe')), ...roots.map((r) => path.join(r, 'Microsoft/Edge/Application/msedge.exe'))].filter(Boolean)
  const found = all.find((f) => existsSync(f))
  if (!found) throw new Error('No Chrome or Edge found')
  return found
}
function endBrowser() {
  const b = browser; browser = null
  if (!b || b.exitCode !== null) return
  if (process.platform === 'win32') spawn('taskkill', ['/PID', String(b.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
  else b.kill('SIGKILL')
}
let onReport = () => {}
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
async function handle(req, res) {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-methods', 'GET'); res.setHeader('access-control-max-age', '600')
  const { pathname } = new URL(req.url, 'http://x')
  if (req.method === 'OPTIONS') return res.end()
  if (req.method === 'POST') { let b = ''; for await (const d of req) b += d; res.end(); return onReport(JSON.parse(b)) }
  if (pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end(PAGE) }
  if (pathname === '/worker.js') { res.setHeader('content-type', 'text/javascript'); return res.end(WORKER) }
  const rel = decodeURIComponent(pathname).replace('/resolve/main/', `/resolve/${REV}/`), file = path.join(FILES, rel)
  if (!file.startsWith(FILES + path.sep) || !existsSync(file)) { res.statusCode = 404; return res.end() }
  res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream'); res.end(readFileSync(file))
}
const listen = () => new Promise((r) => { const s = http.createServer((q, a) => handle(q, a).catch(() => a.destroy())).listen(0, '127.0.0.1', () => r(s)) })

async function runPart(part, port) {
  rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  const wall = Date.now(), mono = performance.now(), notes = []
  browser = spawn(findBrowser(), [...(FAKE ? [] : ['--headless=new', `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--mute-audio', '--enable-unsafe-webgpu']), `http://127.0.0.1:${port}/?${new URLSearchParams({ engine: part.engine ?? 'device', clip: part.clip ?? '', device: part.device ?? '', dtype: part.dtype ?? '', threads: 1, beam: part.beam ?? 0, repo: REPO, rev: REV })}`], { windowsHide: true, stdio: 'ignore' })
  let lastTick = Date.now(), lowestFreeGB = os.freemem() / 2 ** 30
  const startFreeGB = lowestFreeGB
  const result = await new Promise((done) => {
    onReport = (m) => (m.done ? done(m.failed ? { failed: m.failed } : { result: m.result }) : notes.push(m))
    browser.on('error', (e) => done({ failed: e.message }))
    browser.on('exit', (c) => setTimeout(() => done({ failed: `the browser ended by itself (${c})` }), 500))
    const timer = setInterval(() => {
      const t = Date.now()
      if (t - lastTick > 10_000) return stop({ interrupted: 'the computer slept' }) // a real clock: timers stand still in sleep
      lastTick = t; lowestFreeGB = Math.min(lowestFreeGB, os.freemem() / 2 ** 30)
      const why = blocked(false)
      if (why) return stop({ interrupted: why })
      if (os.freemem() < 0.7 * 2 ** 30) return stop({ failed: 'free memory ran low' })
      if (t - wall > part.limitS * 1000) stop({ failed: `took over ${part.limitS} s` })
    }, 1000)
    const stop = (r) => { clearInterval(timer); endBrowser(); done(r) }
    part.clear = () => clearInterval(timer)
  })
  part.clear(); onReport = () => {}; endBrowser(); await sleep(1000)
  return { ...result, ...(result.result ? {} : { notes }), seconds: Math.round((performance.now() - mono) / 1000), at: new Date().toISOString(), extraMemoryGB: +(startFreeGB - lowestFreeGB).toFixed(2) }
}

// ── main ────────────────────────────────────────────────────────────────────
const deadline = Date.now() + MAX_HOURS * 3600_000
async function waitUntilFree() {
  let said = ''
  for (;;) {
    const why = blocked(true)
    if (!why) return
    if (why !== said) log('waiting:', (said = why))
    if (Date.now() > deadline) throw new Error('gave up waiting')
    await sleep(3000)
  }
}
async function download(list) {
  for (const [url, rel, sha] of FAKE ? [] : list) {
    const file = path.join(FILES, rel)
    if (existsSync(file)) continue
    mkdirSync(path.dirname(file), { recursive: true })
    for (let tries = 1; ; tries++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(600_000) })
        if (!res.ok) throw new Error(`${res.status} for ${url}`)
        await pipeline(Readable.fromWeb(res.body), createWriteStream(file + '.part'))
        const want = Number(res.headers.get('content-length'))
        if (want && !res.headers.get('content-encoding') && statSync(file + '.part').size !== want) throw new Error('short download')
        if (sha && createHash('sha256').update(readFileSync(file + '.part')).digest('hex') !== sha) throw new Error('not the tested file: ' + rel)
        renameSync(file + '.part', file); break
      } catch (e) { if (tries === 3) throw e; await sleep(5000) }
    }
  }
}
const cleanUp = () => { finishing = true; endBrowser(); watcher?.kill(); rmSync(LOCK, { force: true }) }
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { cleanUp(); process.exit(1) })
process.on('uncaughtException', (e) => { log(String(e)); cleanUp(); process.exit(1) })

let code = 0
try {
  state.computer ??= { system: `${os.type()} ${os.release()}`, processor: os.cpus()[0]?.model.trim(), threads: os.cpus().length, memoryGB: Math.round(os.totalmem() / 2 ** 30) }
  state.keepAwake = has('keep-awake'); state.finished = false; delete state.stopped; save()
  const disk = statfsSync(HOME)
  if (disk.bavail * disk.bsize < 3 * 2 ** 30) throw new Error('less than 3 GB of free disk')
  watch()
  if (!FAKE) findBrowser()
  const servers = [await listen()], port = servers[0].address().port
  await sleep(FAKE ? 700 : 4000)
  await waitUntilFree(); log('downloading TinyASR (about 80 MB, once)'); await download(SMALL)
  for (const part of PARTS) {
    while (!state.parts[part.id]) {
const d = state.parts.device?.result
      if (part.engine === 'whisper' && d && (!d.webgpu || !d.f16 || d.software)) { state.parts[part.id] = { skipped: 'the graphics chip cannot run these files' }; save(); break }
      if (part.engine === 'whisper') { await waitUntilFree(); await download(WHISPER) } // about 600 MB, once
      await waitUntilFree(); log('part', part.id)
      const r = await runPart(part, port)
      if (r.interrupted) {
        state.interrupted.push({ part: part.id, why: r.interrupted, othersPct: now.othersPct, after: r.seconds, at: r.at }); log('interrupted:', r.interrupted)
        if (state.interrupted.filter((i) => i.part === part.id).length >= 6) state.parts[part.id] = { skipped: 'interrupted 6 times' }
      } else {
        if (r.result?.text !== undefined) { const ref = JSON.parse(readFileSync(path.join(FILES, 'clips/clips.json'), 'utf8'))[part.clip].text, { ops, ...w } = wer(ref, r.result.text); Object.assign(r, w, { timesFasterThanSpeech: +(r.result.audioS / r.result.fullS).toFixed(1) }) }
        state.parts[part.id] = r
      }
      save()
    }
  }
  state.finished = true; servers.forEach((s) => { s.closeAllConnections(); s.close() })
} catch (e) { state.stopped = String(e.message ?? e); code = 1 }
cleanUp(); await sleep(1500); save()
// The downloads go only when everything is measured. The small result file stays until --clean.
if (state.finished) for (const d of [FILES, PROFILE]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
report(); process.exit(code)
