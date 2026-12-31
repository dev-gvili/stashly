// One part on a Linux test computer: node ci.mjs <engine> <clip> <device> <dtype> <threads> <gpu flags name> [max seconds]
// Accuracy only: there is no graphics chip here, so no time says anything about the app.
import { spawn, execSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LIB, TINY_FILES, WHISPER, whisperFiles } from './models.mjs'
import { wer } from './wer.mjs'
const HERE = path.dirname(fileURLToPath(import.meta.url)), FILES = path.join(os.tmpdir(), 'speech-files')
const [engine, clip, device, dtype, threads, gpu, max = ''] = process.argv.slice(2)
const FLAGS = { none: [], swiftshader: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'], lavapipe: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-vulkan=native', '--use-angle=vulkan', '--disable-vulkan-surface', '--enable-dawn-features=allow_unsafe_apis', '--disable-gpu-watchdog'] }
for (const [url, rel, sha] of engine === 'tiny' ? TINY_FILES : [...LIB, ...whisperFiles(dtype)]) {
  const f = path.join(FILES, rel); mkdirSync(path.dirname(f), { recursive: true })
  if (!existsSync(f)) execSync(`curl -sSfL --retry 3 -o '${f}' '${url}'`)
  const h = createHash('sha256'); for await (const c of createReadStream(f)) h.update(c)
  const got = h.digest('hex'); if (sha && sha !== got) throw new Error(`${rel}: not the tested file`)
  console.log(rel, statSync(f).size, got)
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
let finish; const finished = new Promise((r) => (finish = r)), t0 = Date.now()
const server = http.createServer(async (req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace('/resolve/main/', `/resolve/${WHISPER.rev}/`)
  if (req.method === 'POST') { let b = ''; for await (const d of req) b += d; res.end(); const m = JSON.parse(b); if (m.done) finish(m); else console.log(Math.round((Date.now() - t0) / 1000) + ' s', JSON.stringify(m.note)); return }
  const f = p === '/' ? path.join(HERE, 'page.html') : p === '/worker.js' || p.startsWith('/clips/') ? path.join(HERE, p) : path.join(FILES, p)
  if (p.includes('..') || !existsSync(f)) return res.writeHead(404).end()
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] ?? 'application/octet-stream', 'content-length': statSync(f).size, 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); createReadStream(f).pipe(res)
}).listen(0, '127.0.0.1', () => {
  const q = new URLSearchParams({ engine, clip, device, dtype, threads, max, ...WHISPER })
  const b = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--no-first-run', '--mute-audio', `--user-data-dir=${path.join(os.tmpdir(), 'p' + Date.now())}`, ...FLAGS[gpu], `http://127.0.0.1:${server.address().port}/?${q}`], { stdio: ['ignore', 'ignore', 'pipe'] })
  let err = ''; b.stderr.on('data', (d) => { err = (err + d).slice(-3000) })
  b.on('exit', (c) => setTimeout(() => finish({ failed: `browser ended (${c})`, err }), 1000)); finished.then((m) => { if (m.failed) console.log(err.slice(-1500)); b.kill('SIGKILL') })
})
const m = await finished, ref = JSON.parse(readFileSync(path.join(HERE, 'clips/clips.json'), 'utf8'))[clip]?.text
const out = { engine, model: process.env.MODEL || 'openai', rev: WHISPER.rev, clip, device, dtype, threads, gpu, max, ...(m.result ?? { failed: m.failed }) }
if (out.text !== undefined && !max) Object.assign(out, wer(ref, out.text))
console.log('RESULT ' + JSON.stringify(out)); writeFileSync('result.json', JSON.stringify(out)); process.exit(m.failed ? 1 : 0)
