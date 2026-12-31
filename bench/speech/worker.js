// Both models in a worker, as an app would run them.
const sec = (ms) => Math.round(ms / 10) / 100
onmessage = async ({ data: o }) => { try { postMessage({ done: { audioS: sec(o.x.length / 16), ...(await (o.engine === 'tiny' ? tiny(o) : whisper(o))) } }) } catch (e) { postMessage({ error: String((e && e.stack) || e).slice(0, 600) }) } }

// The owner's settings: pieces of 60 s, 30 s windows inside, 5 s stride.
async function whisper({ x, lang, device, dtype, threads, repo, rev, base }) {
  const t = await import(base + '/lib/transformers.min.js')
  t.env.allowLocalModels = false; t.env.useBrowserCache = false; t.env.remoteHost = base + '/hf/'
  t.env.backends.onnx.wasm.wasmPaths = base + '/lib/'; t.env.backends.onnx.wasm.numThreads = threads
  let a = performance.now()
  const p = await t.pipeline('automatic-speech-recognition', repo, { revision: rev, device, dtype: { encoder_model: dtype, decoder_model_merged: dtype } })
  const loadS = sec(performance.now() - a), M = 16000 * 60, words = [], pieces = []
  postMessage({ note: { loadS } })
  a = performance.now(); let firstS
  for (let i = 0; i < x.length; i += M) {
    if (x.length - i < 1600) break
    const s = performance.now(), r = await p(x.slice(i, i + M), { language: lang, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 })
    words.push(r.text.trim()); pieces.push(sec(performance.now() - s)); firstS ??= pieces[0]
    postMessage({ note: { piece: pieces.length, s: pieces.at(-1), text: r.text.trim() } })
  }
  return { loadS, firstPieceS: firstS, fullS: sec(performance.now() - a), pieces, text: words.join(' ') }
}

async function tiny({ x: pcm, lang, base, beam = 0 }) {
  const get = async (f) => { const r = await fetch(`${base}/tiny/${f}`); if (!r.ok) throw new Error(`${f}: ${r.status}`); return r }
  const unzip = async (f) => new Uint8Array(await new Response((await get(f)).body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
  const env = { env: { now: () => performance.now() / 1000 } }
  let e, relaxed = true
  try { e = (await WebAssembly.instantiate(await (await get('tinyasr-relaxed.wasm')).arrayBuffer(), env)).instance.exports } catch { relaxed = false; e = (await WebAssembly.instantiate(await (await get('tinyasr.wasm')).arrayBuffer(), env)).instance.exports }
  const mem = () => new Uint8Array(e.memory.buffer), put = (b) => { const p = e.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length] }
  const str = (p) => { if (!p) return null; const m = mem(); let q = p; while (m[q]) q++; return new TextDecoder().decode(m.slice(p, q)) }
  const files = await Promise.all([unzip(lang === 'he' ? 'he.tzf.gz' : 'en-ru-uk.tzf.gz'), unzip('silero_vad.onnx.gz')])
  let a = performance.now()
  const [m, v] = files.map(put), err = e.tinyasr_alloc(512); mem()[err] = 0
  const model = e.tinyasr_load(...m, ...v, err, 512); if (!model) throw new Error(str(err)); e.tinyasr_dealloc(...m); e.tinyasr_dealloc(...v)
  const loadS = sec(performance.now() - a), l = put(new TextEncoder().encode(lang + '\0')), f = e.tinyasr_file_new(model, l[0], beam, err, 512)
  if (!f) throw new Error(str(err))
  const words = []; let firstS; a = performance.now()
  const drain = () => { for (let r; (r = e.tinyasr_file_next(f)); ) { firstS ??= sec(performance.now() - a); words.push(...JSON.parse(str(r))) } }
  for (let i = 0; i < pcm.length; i += 80000) { const c = pcm.subarray(i, i + 80000), p = e.tinyasr_alloc(c.length * 4); new Float32Array(e.memory.buffer, p, c.length).set(c); e.tinyasr_file_push(f, p, c.length); e.tinyasr_dealloc(p, c.length * 4); drain() }
  e.tinyasr_file_finish(f); drain()
  return { loadS, firstTextS: firstS, fullS: sec(performance.now() - a), relaxed, modelMemoryMB: Math.round(e.memory.buffer.byteLength / 1e6), text: words.map((w) => (w.join ? '' : ' ') + w.text).join('').trim() }
}
