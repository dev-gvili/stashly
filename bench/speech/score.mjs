import { readFileSync } from 'node:fs'
import { wer } from './wer.mjs'
import { loose } from './loose.mjs'
const by = {}
for (const e of JSON.parse(readFileSync(process.argv[2], 'utf8'))) { const w = wer(e.ref, e.text), l = loose(e.ref, e.text), k = (by[e.set] ??= { name: e.name, set: e.set, words: 0, errors: 0, looseWords: 0, looseErrors: 0, s: 0 }); k.words += w.refWords; k.errors += w.sub + w.del + w.ins; k.looseWords += l.n; k.looseErrors += l.e; k.s += e.took; console.log('ONE', e.name, e.set, e.clip, w.wer, +(100 * l.e / l.n).toFixed(1)) }
for (const k of Object.values(by)) console.log('SUM', JSON.stringify({ engine: 'extra', ...k, wer: +(100 * k.errors / k.words).toFixed(1), loose: +(100 * k.looseErrors / k.looseWords).toFixed(1), s: Math.round(k.s) }))
