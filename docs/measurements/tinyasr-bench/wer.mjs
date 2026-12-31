/** Words as they are compared: no case, marks or punctuation. The same split as the Whisper test's, so the numbers compare. */
const split = (text) =>
  text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[\u0591-\u05c7]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)

/** Words wrong in 100: changed, missing and added words, by the shortest way from `said` to `written`. */
export function wer(said, written) {
  const a = split(said)
  const b = split(written)
  let row = Uint32Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = new Uint32Array(b.length + 1)
    next[0] = i
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    row = next
  }
  return +((100 * row[b.length]) / a.length).toFixed(1)
}
