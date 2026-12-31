// node tune.mjs <tiny|whisper> <data dir> <sets, comma separated or a prefix*> <settings, comma separated>
// Accuracy of each way of running a model. Whisper here is the app's own files (q4f16) and library, on the processor.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { gunzipSync } from 'node:zlib'
import { existsSync, mkdirSync } from 'node:fs'
import os from 'node:os'
import { TINY_FILES, WHISPER } from './models.mjs'
import { wer, words } from './wer.mjs'
import { loose } from './loose.mjs'
const [engine, DIR, sets, settings] = process.argv.slice(2), SR = 16000
const part = (process.env.PART ?? '0/1').split('/').map(Number)
const everything = JSON.parse(readFileSync(path.join(DIR, 'index.json'), 'utf8')), talk = everything.filter((e) => e.set === 'he-talk').map((e) => e.name).sort()
// Half of the videos are for choosing settings, the other half only for the final score.
for (const e of everything) if (e.set === 'he-talk') { e.file = `he-talk-${e.name}`; e.set = talk.indexOf(e.name) % 2 ? 'he-talk-test' : 'he-talk-dev' }
const index = everything.filter((e) => sets.split(',').some((s) => (s.endsWith('*') ? e.set.startsWith(s.slice(0, -1)) : e.set === s))).filter((_, i) => i % part[1] === part[0])
const load = (e) => { const b = readFileSync(path.join(DIR, `${e.file ?? `${e.set}-${e.name}`}.f32`)); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const rms = (x) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length) }
// Loudness: the speech (loudest half of the half-second blocks) to about -20 dB, never clipping.
function level(x) { const B = SR / 2, r = []; for (let i = 0; i + B <= x.length; i += B) r.push(rms(x.subarray(i, i + B))); r.sort((a, b) => b - a); const s = r.slice(0, Math.ceil(r.length / 2)).reduce((a, b) => a + b, 0) / Math.ceil(r.length / 2); let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); const g = Math.min(.1 / (s || 1), .97 / (p || 1)); return x.map((v) => v * g) }
// Rides the volume: each moment to about -20 dB by the loudest 0.1 s within 1.5 s around it, never lifting what is
// more than 40 dB below the recording's own loud parts (room noise). For quiet speakers next to loud ones.
function ride(x) {
  const H = SR / 50, n = Math.ceil(x.length / H), e = new Float32Array(n); for (let i = 0; i < n; i++) e[i] = rms(x.subarray(i * H, Math.min(x.length, i * H + SR / 10)))
  const top = [...e].sort((a, b) => b - a)[Math.floor(n * .02)] || 1, g = new Float32Array(n), R = 75
  for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.max(0, i - R); k < Math.min(n, i + R); k++) m = Math.max(m, e[k]); g[i] = Math.min(.14 / Math.max(m, top * .01, 1e-6), 100) }
  const s = new Float32Array(n); for (let i = 0; i < n; i++) { let a = 0, c = 0; for (let k = Math.max(0, i - 15); k < Math.min(n, i + 15); k++) { a += Math.log(g[k]); c++ } s[i] = Math.exp(a / c) }
  return x.map((v, i) => { const p = i / H, k = Math.floor(p), w = s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (p - k); return Math.max(-1, Math.min(1, v * w)) })
}
// Cuts at the quietest 0.2 s between `min` and `max` seconds, so no word is split.
function cuts(x, min, max) { const o = []; let i = 0; while (x.length - i > max * SR) { let best = Infinity, at = 0; for (let k = i + min * SR; k < i + max * SR; k += SR / 50) { const v = rms(x.subarray(k, k + SR / 5)); if (v <= best) { best = v; at = k + SR / 10 } } o.push(x.slice(i, at)); i = at } o.push(x.slice(i)); return o }
const stretch = (x, f) => { const y = new Float32Array(Math.floor(x.length * f)); for (let i = 0; i < y.length; i++) { const p = i / f, k = Math.floor(p); y[i] = x[k] + ((x[k + 1] ?? x[k]) - x[k]) * (p - k) } return y }
const TITLE = { mindset: 'לשבור את תקרת הזכוכית - ד"ר מירה חניק על מיינדסט של נשים מצליחות' }
let run
if (engine === 'tiny') {
  const F = path.join(os.tmpdir(), 'speech-files')
  for (const [u, r] of TINY_FILES) { const f = path.join(F, r); mkdirSync(path.dirname(f), { recursive: true }); if (!existsSync(f)) execSync(`curl -sSfL --retry 3 -o '${f}' '${u}'`) }
  const x = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path.join(F, 'tiny/tinyasr-relaxed.wasm'))), { env: { now: () => performance.now() / 1000 } }).exports
  const mem = () => new Uint8Array(x.memory.buffer), put = (b) => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return p }, cs = (s) => put(new TextEncoder().encode(s + '\0'))
  const str = (p) => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return new TextDecoder().decode(m.slice(p, e)) }
  const err = x.tinyasr_alloc(512), M = {}
  const model = (f) => (M[f] ??= (() => { const a = gunzipSync(readFileSync(path.join(F, 'tiny', f))), v = gunzipSync(readFileSync(path.join(F, 'tiny/silero_vad.onnx.gz'))); return x.tinyasr_load(put(a), a.length, put(v), v.length, err, 512) })())
  const once = (pcm, lang, o, title) => {
    if (o.level) pcm = level(pcm); if (o.ride) pcm = ride(pcm)
    if (o.slow) pcm = stretch(pcm, o.slow)
    const f = x.tinyasr_file_new(model(lang === 'he' ? 'he.tzf.gz' : 'en-ru-uk.tzf.gz'), cs(lang), o.beam ?? 0, err, 512), w = []
    if (!f) throw Error(str(err))
    if (o.title && title) x.tinyasr_file_set_context(f, cs(title), 0, 0, o.title === true ? 0 : o.title)
    const drain = () => { for (let r; (r = x.tinyasr_file_next(f)); ) w.push(...JSON.parse(str(r))) }
    for (let i = 0; i < pcm.length; i += 80000) { const c = pcm.subarray(i, i + 80000), p = x.tinyasr_alloc(c.length * 4); new Float32Array(x.memory.buffer, p, c.length).set(c); x.tinyasr_file_push(f, p, c.length); x.tinyasr_dealloc(p, c.length * 4); drain() }
    x.tinyasr_file_finish(f); drain(); x.tinyasr_file_free(f)
    return w
  }
  // Wide search sometimes skips words it is unsure of. `both` hears the audio twice and puts back what only the quick pass wrote.
  run = (pcm, lang, o, title) => {
    let w = once(pcm, lang, o, title)
    if (o.both) {
      const g = once(pcm, lang, { ...o, beam: 1 }, title), free = (q) => !w.some((v) => v.start < q.end + .1 && v.end > q.start - .1), add = []
      for (let i = 0; i < g.length; ) { let j = i; while (j < g.length && free(g[j])) j++; if (j - i >= o.both) add.push(...g.slice(i, j)); i = j + 1 }
      w = [...w, ...add].sort((a, b) => a.start - b.start)
    }
    return w.map((q) => (q.join ? '' : ' ') + q.text).join('').trim()
  }
} else {
  const t = await import('@huggingface/transformers'); const { gzipSync } = await import('node:zlib')
  const a = performance.now(), p = await t.pipeline('automatic-speech-recognition', WHISPER.repo, { revision: WHISPER.rev, device: 'cpu', dtype: { encoder_model: process.env.DTYPE ?? 'q4f16', decoder_model_merged: process.env.DTYPE ?? 'q4f16' } })
  console.log('loaded', Math.round((performance.now() - a) / 1000), 's')
  const tok = p.tokenizer, id = (s) => tok.convert_tokens_to_ids ? tok.convert_tokens_to_ids([s])[0] : tok.model.tokens_to_ids.get(s)
  run = async (pcm, lang, o, title) => {
    if (o.level) pcm = level(pcm); if (o.ride) pcm = ride(pcm)
    const base = { language: lang, task: 'transcribe', ...(o.rep && { repetition_penalty: o.rep }), ...(o.ts && { return_timestamps: true }) }, out = []
    if (!o.cut) { for (let i = 0; i < pcm.length; i += 60 * SR) if (pcm.length - i > 1600) out.push((await p(pcm.slice(i, i + 60 * SR), { ...base, chunk_length_s: 30, stride_length_s: 5 })).text.trim()); return out.join(' ') }
    for (const c of cuts(pcm, o.cut[0], o.cut[1])) {
      const g = { ...base }; let pre = []
      const hint = o.prompt === 'title' ? title : o.prompt === 'last' ? out.at(-1)?.split(' ').slice(-30).join(' ') : o.prompt?.[lang]
      if (hint) { pre = [id('<|startofprev|>'), ...tok.encode(' ' + hint, { add_special_tokens: false })]; g.decoder_input_ids = [...pre, id('<|startoftranscript|>'), id(`<|${lang}|>`), id('<|transcribe|>'), id('<|notimestamps|>')]; delete g.language; delete g.task }
      const say = async (extra) => {
        const f = await p.processor(c), r = await p.model.generate({ inputs: f.input_features, ...g, ...extra })
        const from = id('<|notimestamps|>'), all = (r.sequences ?? r)[0].tolist().map(Number).filter((k) => k <= from); return tok.decode(g.decoder_input_ids ? all.slice(g.decoder_input_ids.length) : all, { skip_special_tokens: true }).trim()
      }
      let s = await say({}); const b = Buffer.from(s); if (o.retry && b.length / gzipSync(b).length > 2.4) { console.log('retry', s.slice(0, 80)); s = await say({ no_repeat_ngram_size: 4 }) }
      out.push(s)
    }
    return out.join(' ')
  }
}
const PROMPT = { he: 'שלום, זאת הקלטה בעברית, עם פיסוק מלא ועם מילים כמו WhatsApp ו-YouTube.', en: 'Hello, this is a recording in English, with full punctuation.' }
const S = {
  tiny: { base: {}, beam1: { beam: 1 }, beam8: { beam: 8 }, beam16: { beam: 16 }, beam32: { beam: 32 }, level: { level: 1 }, ride: { ride: 1 }, 'beam16-ride': { beam: 16, ride: 1 }, both: { both: 1 }, 'both-ride': { both: 1, ride: 1 }, both2: { both: 2 }, 'both2-ride': { both: 2, ride: 1 }, 'beam1-ride': { beam: 1, ride: 1 }, 'beam8-ride': { beam: 8, ride: 1 }, 'beam8-level': { beam: 8, level: 1 }, slow5: { slow: 1.05 }, slow10: { slow: 1.1 }, fast5: { slow: .95 }, title: { title: true }, 'title-strong': { title: 3 }, 'beam16-title': { beam: 16, title: true } },
  whisper: { base: {}, cut: { cut: [15, 29] }, 'cut-short': { cut: [8, 16] }, 'cut-ride': { cut: [15, 29], ride: 1 }, 'cut-ride-prompt': { cut: [15, 29], ride: 1, prompt: PROMPT }, 'cut-ride-last': { cut: [15, 29], ride: 1, prompt: 'last' }, 'cut-ride-retry': { cut: [15, 29], ride: 1, retry: 1 }, 'cut-short-ride-retry': { cut: [8, 16], ride: 1, retry: 1 }, 'cut-short-ride': { cut: [8, 16], ride: 1 }, 'cut-level': { cut: [15, 29], level: 1 }, 'cut-prompt': { cut: [15, 29], prompt: PROMPT }, 'cut-last': { cut: [15, 29], prompt: 'last' }, 'cut-title': { cut: [15, 29], prompt: 'title' }, 'cut-retry': { cut: [15, 29], retry: 1 }, 'cut-rep': { cut: [15, 29], rep: 1.1 }, ts: { ts: 1 }, 'cut-ride-ts': { cut: [15, 29], ride: 1, ts: 1, retry: 1 }, 'cut-ts': { cut: [15, 29], ts: 1, retry: 1 } },
}[engine]
const all = []
for (const name of settings.split(',')) {
  const by = {}; if (!S[name]) throw Error('no setting ' + name)
  for (const e of index) {
    if (/title/.test(name) && !TITLE[e.name]) continue
    const pcm = load(e), t = performance.now(), text = await run(pcm, e.lang, S[name], TITLE[e.name]), s = (performance.now() - t) / 1000
    const w = wer(e.text, text), l = loose(e.text, text), k = (by[e.set] ??= { set: e.set, n: 0, e: 0, ln: 0, le: 0, audio: 0, s: 0 })
    k.n += w.refWords; k.e += w.sub + w.del + w.ins; k.ln += l.n; k.le += l.e; k.audio += e.s; k.s += s
    all.push({ name, set: e.set, clip: e.name, wer: w.wer, loose: +(100 * l.e / l.n).toFixed(1), s: +s.toFixed(1), text })
    console.log('CLIP', name, e.set, e.name, w.wer, +(100 * l.e / l.n).toFixed(1), s.toFixed(1) + 's', process.env.SHOW ? text : '')
  }
  for (const k of Object.values(by)) console.log('SUM', JSON.stringify({ engine, model: engine === 'tiny' ? 'tiny' : process.env.MODEL ?? 'openai', name, set: k.set, words: k.n, errors: k.e, looseWords: k.ln, looseErrors: k.le, wer: +(100 * k.e / k.n).toFixed(1), loose: +(100 * k.le / k.ln).toFixed(1), audioS: Math.round(k.audio), s: Math.round(k.s) }))
}
writeFileSync('tune.json', JSON.stringify(all))
