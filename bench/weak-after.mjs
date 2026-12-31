// How fast this computer can read text for search by meaning, and whether that slows an upload.
//
//   node weak-reading-test.mjs --keep-awake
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
const HOME = path.join(arg('home') ?? process.env.LOCALAPPDATA ?? os.tmpdir(), 'stashly-weak-reading-test')
const FILES = path.join(HOME, 'files'), PROFILE = path.join(HOME, 'browser'), STATE = path.join(HOME, 'result.json'), LOCK = path.join(HOME, 'running')
const IDLE_TO_START_S = +(arg('idle') ?? 180), IDLE_TO_STAY_S = 5, OTHERS_MAX = 35, MAX_HOURS = +(arg('max-hours') ?? 8), MIN_FREE_GB = 2
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const log = (...a) => console.error(new Date().toTimeString().slice(0, 8), ...a)

// Most useful first. Each saves its result as it ends; `limitS` ends one that hangs.
const PARTS = [
  { id: 'device', limitS: 60 },
  { id: 'graphics-text', limitS: 240, model: 'q4' },
  { id: 'upload-alone', limitS: 90, model: null },
  { id: 'upload-and-graphics', limitS: 200, model: 'q4' },
  { id: 'upload-and-graphics-half', limitS: 200, model: 'q4' },
  { id: 'processor-text', limitS: 240, model: 'q8' },
  { id: 'processor-text-q4', limitS: 300, model: 'q4-processor' }, // the file that fits the graphics chip's
  { id: 'upload-and-processor', limitS: 200, model: 'q8' },
  { id: 'upload-and-processor-quarter', limitS: 200, model: 'q8' },
  { id: 'upload-alone-again', limitS: 90, model: null },
  { id: 'graphics-for-3-minutes', limitS: 330, model: 'q4' },
]
const REPO = 'Xenova/all-mpnet-base-v2', REV = 'e086c5e0b3a57b0ce46dd6d9c0662948860b35f3' // the app's pin
const CDN = 'https://cdn.jsdelivr.net/npm/'
const DOWNLOADS = [
  [`${CDN}@huggingface/transformers@4.3.2/dist/transformers.min.js`, 'lib/transformers.min.js'],
  ...['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm'].map((f) => [`${CDN}onnxruntime-web@1.31.0-dev.20260914-8d85527a0/dist/${f}`, `lib/${f}`]),
  ...['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model_q4.onnx', 'onnx/model_quantized.onnx'].map((f) => [`https://huggingface.co/${REPO}/resolve/${REV}/${f}`, `hf/${REPO}/resolve/${REV}/${f}`]),
]

// ── what the page does ──────────────────────────────────────────────────────
const PAGE = String.raw`<!doctype html><meta charset=utf-8><title>test</title><script type=module>
const q=new URLSearchParams(location.search),part=q.get('part'),port2=+q.get('port2')
const post=(d)=>fetch('/report',{method:'POST',body:JSON.stringify(d)})
const med=a=>[...a].sort((x,y)=>x-y)[a.length>>1],pct=(a,p)=>[...a].sort((x,y)=>x-y)[Math.min(a.length-1,Math.floor(a.length*p))]
const W="the city council met on tuesday to discuss a plan for the old harbor where three families still repair wooden boats each winter and sell them in spring to people who sail along the coast before the storms arrive from the north".split(' ')
const passage=()=>{let s='';while(s.length<1500)s+=W[Math.random()*W.length|0]+' ';return s}
// The model runs in a worker, as in the app.
const code="let ex;onmessage=async({data:{id,texts,load}})=>{try{if(load){const t=await import(load.base+'/lib/transformers.min.js');t.env.allowLocalModels=false;t.env.useBrowserCache=false;t.env.remoteHost=load.base+'/hf/';t.env.backends.onnx.wasm.wasmPaths=load.base+'/lib/';t.env.backends.onnx.wasm.numThreads=1;const o={revision:load.rev};const[k,m]=await Promise.all([t.AutoTokenizer.from_pretrained(load.repo,o),t.AutoModel.from_pretrained(load.repo,{...o,device:load.device,dtype:load.dtype})]);ex=new t.FeatureExtractionPipeline({task:'feature-extraction',model:m,tokenizer:k});return postMessage({id,ok:1})}const r=await ex(texts,{pooling:'mean',normalize:true});postMessage({id,ok:1,dims:r.dims,first:Array.from(r.data.slice(0,3))})}catch(e){postMessage({id,error:String(e&&e.message||e).slice(0,400)})}}"
let w,n=0;const call=(d)=>new Promise((ok,no)=>{const id=++n;const h=({data})=>{if(data.id!==id)return;w.removeEventListener('message',h);data.error?no(new Error(data.error)):ok(data)};w.addEventListener('message',h);w.postMessage({id,...d})})
const load=async(device,dtype)=>{w=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})),{type:'module'});const t=performance.now();await call({load:{base:location.origin,repo:'${REPO}',rev:'${REV}',device,dtype}});return Math.round(performance.now()-t)}
const read=async(k)=>{const t=performance.now();const r=await call({texts:Array.from({length:k},passage)});return[performance.now()-t,r]}
const q4=()=>load('webgpu','q4'),q8=()=>load('wasm','q8')
async function speed(sizes){const out={};for(const k of sizes){const first=(await read(k))[0];const a=[];for(let i=0;i<(first>8000?1:4);i++)a.push((await read(k))[0]);out['together'+k]={firstMs:Math.round(first),medianMs:Math.round(med(a)),msPerPassage:Math.round(med(a)/k)};await post({note:'speed',k,...out['together'+k]});if(first>20000)break}return out}
// Twelve parts of 5 MB at once, as the app sends them, to a local server that takes 100 Mbit/s.
async function upload(seconds,share,batch){const bytes=new Uint8Array(5<<20);for(let i=0;i<bytes.length;i+=65536)crypto.getRandomValues(bytes.subarray(i,i+65536));const blob=new Blob([bytes]);let sent=0,stop=false,frames=[],last=performance.now(),raf=0
  const frame=()=>{const t=performance.now();frames.push(t-last);last=t;if(!stop)raf=requestAnimationFrame(frame)};raf=requestAnimationFrame(frame)
  let ticks=[],tl=performance.now();const iv=setInterval(()=>{const t=performance.now();ticks.push(t-tl);tl=t},25)
  const ac=new AbortController(),t0=performance.now()
  const go=async(host)=>{while(!stop){try{await fetch(host+'/part',{method:'PUT',body:blob,signal:ac.signal});sent+=blob.size}catch{return}}}
  for(let i=0;i<12;i++)go(i%2?location.origin:'http://127.0.0.1:'+port2)
  let passages=0;const lat=[];const reading=(async()=>{if(!w)return;await new Promise(r=>setTimeout(r,3000));while(!stop){const[ms]=await read(batch);passages+=batch;lat.push(ms);if(share<1)await new Promise(r=>setTimeout(r,ms*(1-share)/share))}})()
  const s0=await(await fetch('/bytes')).json();await new Promise(r=>setTimeout(r,seconds*1000));const s1=await(await fetch('/bytes')).json();const T=(performance.now()-t0)/1000
  stop=true;ac.abort();clearInterval(iv);cancelAnimationFrame(raf);await reading.catch(()=>{});return{seconds,MBps:+((s1.bytes-s0.bytes)/1e6/((s1.at-s0.at)/1000)).toFixed(2),passages,passagesPerS:+(passages/T).toFixed(2),biteMs:lat.length?Math.round(med(lat)):null,frameP95:Math.round(pct(frames,.95)||0),frameMax:Math.round(Math.max(0,...frames)),frames:frames.length,timerP99:Math.round(pct(ticks,.99)),timerMax:Math.round(Math.max(...ticks))}}
const parts={
 'device':async()=>{const a=await navigator.gpu?.requestAdapter();return{webgpu:!!a,vendor:a?.info.vendor,architecture:a?.info.architecture,software:a?.info.isFallbackAdapter,f16:a?.features.has('shader-f16'),maxBufferMB:a?Math.round(a.limits.maxBufferSize/1048576):null,memoryGB:navigator.deviceMemory,threads:navigator.hardwareConcurrency,browser:navigator.userAgent}},
 'graphics-text':async()=>({loadMs:await q4(),...await speed([1,4,8,16])}),
 'processor-text':async()=>({loadMs:await q8(),...await speed([1,4])}),
 'processor-text-q4':async()=>({loadMs:await load('wasm','q4'),...await speed([1])}),
 'upload-alone':()=>upload(45,1,1),'upload-alone-again':()=>upload(45,1,1),
 'upload-and-graphics':async()=>{await q4();await read(8);return upload(60,1,8)},
 'upload-and-graphics-half':async()=>{await q4();await read(1);return upload(60,.5,1)},
 'upload-and-processor':async()=>{await q8();await read(1);return upload(60,1,1)},
 'upload-and-processor-quarter':async()=>{await q8();await read(1);return upload(60,.25,1)},
 'graphics-for-3-minutes':async()=>{await q4();const t0=performance.now(),byMinute=[];while(performance.now()-t0<180000){const m=Math.floor((performance.now()-t0)/60000);(byMinute[m]??=[]).push((await read(8))[0])}return{msPerPassageByMinute:byMinute.map(a=>Math.round(med(a)/8))}}}
parts[part]().then(r=>post({done:true,result:r}),e=>post({done:true,failed:String(e&&e.message||e).slice(0,500)}))
</script>`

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
let busySamples = 0, counted = 0
/** Why a part must not run now, or null. Not knowing counts as a reason. */
function blocked(starting) {
  if (Date.now() - now.at > 15_000) return 'the idle check is not answering'
  if (!now.mains) return 'on battery'
  if (now.idleS < (starting ? IDLE_TO_START_S : IDLE_TO_STAY_S)) return 'someone is using it'
  if (now.othersPct <= OTHERS_MAX) busySamples = 0
  else if (now.at !== counted) busySamples++ // a reading is new every 2 s, this looks every second
  counted = now.at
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
const RATE = 100 * 125_000 // bytes a second
let bytes = 0, tokens = 0, refilled = performance.now(), onReport = () => {}
const waiting = []
setInterval(() => {
  const t = performance.now(); tokens = Math.min(tokens + ((t - refilled) / 1000) * RATE, RATE * 0.05); refilled = t
  while (waiting.length && tokens > 0) { const [n, go] = waiting.shift(); tokens -= n; bytes += n; go() }
}, 5).unref()
const TYPES = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
async function handle(req, res) {
  res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-methods', 'PUT'); res.setHeader('access-control-max-age', '600')
  const { pathname } = new URL(req.url, 'http://x')
  if (req.method === 'OPTIONS') return res.end()
  if (req.method === 'PUT') { for await (const d of req) await new Promise((go) => waiting.push([d.length, go])); return res.end() }
  if (req.method === 'POST') { let b = ''; for await (const d of req) b += d; res.end(); return onReport(JSON.parse(b)) }
  if (pathname === '/bytes') return res.end(JSON.stringify({ bytes, at: Date.now() }))
  if (pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end(PAGE) }
  const rel = decodeURIComponent(pathname).replace('/resolve/main/', `/resolve/${REV}/`), file = path.join(FILES, rel)
  if (!file.startsWith(FILES + path.sep) || !existsSync(file)) { res.statusCode = 404; return res.end() }
  res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream'); res.end(readFileSync(file))
}
const listen = () => new Promise((r) => { const s = http.createServer((q, a) => handle(q, a).catch(() => a.destroy())).listen(0, '127.0.0.1', () => r(s)) })

async function runPart(part, port, port2) {
  rmSync(PROFILE, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  const wall = Date.now(), mono = performance.now(), notes = []
  browser = spawn(findBrowser(), [...(FAKE ? [] : ['--headless=new', `--user-data-dir=${PROFILE}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--mute-audio', '--enable-unsafe-webgpu']), `http://127.0.0.1:${port}/?part=${part.id}&port2=${port2}`], { windowsHide: true, stdio: 'ignore' })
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
async function download() {
  for (const [url, rel] of FAKE ? [] : DOWNLOADS) {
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
  if (disk.bavail * disk.bsize < 2 * 2 ** 30) throw new Error('less than 2 GB of free disk')
  watch()
  if (!FAKE) findBrowser()
  const servers = [await listen(), await listen()], [port, port2] = servers.map((s) => s.address().port)
  await sleep(FAKE ? 700 : 4000)
  await waitUntilFree(); log('downloading (about 270 MB, once)'); await download()
  for (const part of PARTS) {
    while (!state.parts[part.id]) {
      if (part.model === 'q4' && state.parts.device?.result && !state.parts.device.result.webgpu) { state.parts[part.id] = { skipped: 'no WebGPU here' }; save(); break }
      await waitUntilFree(); log('part', part.id)
      const r = await runPart(part, port, port2)
      if (r.interrupted) {
        state.interrupted.push({ part: part.id, why: r.interrupted, othersPct: now.othersPct, after: r.seconds, at: r.at }); log('interrupted:', r.interrupted)
        if (state.interrupted.filter((i) => i.part === part.id).length >= 6) state.parts[part.id] = { skipped: 'interrupted 6 times' }
      } else state.parts[part.id] = r
      save()
    }
  }
  state.finished = true; servers.forEach((s) => { s.closeAllConnections(); s.close() })
} catch (e) { state.stopped = String(e.message ?? e); code = 1 }
cleanUp(); await sleep(1500); save()
// The downloads go only when everything is measured. The small result file stays until --clean.
if (state.finished) for (const d of [FILES, PROFILE]) rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
report(); process.exit(code)
