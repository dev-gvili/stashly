// Same word split and distance as docs/measurements/whisper-bench/bench.mjs, plus counts and the wrong words.
export const words = (s) => s.toLowerCase().normalize('NFKC').replace(/[\u0591-\u05c7]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
export function wer(ref, hyp) {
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
