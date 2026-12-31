// A second score that forgives writing the same word another way: full or short Hebrew spelling (ו, י), one word or two,
// digits or number words, British or American spelling, and "um".
import { words } from './wer.mjs'
const NUM = { אפס: 0, אחד: 1, אחת: 1, שתיים: 2, שתי: 2, שני: 2, שניים: 2, שלוש: 3, שלושה: 3, ארבע: 4, ארבעה: 4, חמש: 5, חמישה: 5, שש: 6, שישה: 6, שבע: 7, שבעה: 7, שמונה: 8, תשע: 9, תשעה: 9, עשר: 10, עשרה: 10, עשרים: 20, שלושים: 30, ארבעים: 40, חמישים: 50, שישים: 60, שבעים: 70, שמונים: 80, תשעים: 90, מאה: 100, אלף: 1000,
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000 }
const FILL = new Set(['um', 'uh', 'umm', 'uhm', 'mm', 'hmm', 'mmhmm', 'hm', 'ah', 'er', 'eh', 'אה', 'אהה', 'אמ', 'אממ', 'אהם'])
const key = (w) => w in NUM ? String(NUM[w]) : /[א-ת]/.test(w) ? w[0] + w.slice(1).replace(/[וי]/g, '').replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ') : w.replace(/our/g, 'or').replace(/is(e|es|ed|ing|ation)$/, 'iz$1').replace(/tre$/, 'ter')
const keys = (s) => words(s).filter((w) => !FILL.has(w)).map(key)
export function loose(ref, hyp) {
  const a = keys(ref), b = keys(hyp), d = Array.from({ length: a.length + 1 }, (_, i) => { const r = new Uint32Array(b.length + 1); r[0] = i; return r })
  for (let j = 0; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    let m = Math.min(d[i][j - 1] + 1, d[i - 1][j] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    if (i > 1 && a[i - 2] + a[i - 1] === b[j - 1]) m = Math.min(m, d[i - 2][j - 1])
    if (j > 1 && b[j - 2] + b[j - 1] === a[i - 1]) m = Math.min(m, d[i - 1][j - 2])
    d[i][j] = m
  }
  return { n: a.length, e: d[a.length][b.length] }
}
