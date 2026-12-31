/** A row is 48 px plus the 8 px `space-y-2` gap (measured in the panel). */
export const ROW_PITCH = 56
/** A failed row is 80 px plus the gap: two more lines, for the reason. */
export const FAILED_ROW_PITCH = 88
/** Rows mounted beyond the visible ones on each side, so scrolling shows no gap. */
const OVERSCAN = 4

/**
 * Which rows of the upload list to mount, and the space the others take up
 * above and below. Heights are known, never measured: a 650-file batch would
 * pay for each measurement.
 *
 * @example
 * // 100 good files, at the top of a 160 px list
 * uploadRowWindow(ids, new Set(), 0, 160) // → { first: 0, last: 7, above: 0, below: 5208 }
 */
export function uploadRowWindow(
  ids: readonly string[],
  failed: ReadonlySet<string>,
  scrollTop: number,
  viewport: number
) {
  // No failed row, so every row is as tall: nothing to add up. The list draws
  // again for every group of a 10,000-file drop.
  if (failed.size === 0) {
    const from = Math.min(ids.length, Math.floor(scrollTop / ROW_PITCH))
    const to = Math.min(ids.length, Math.ceil((scrollTop + viewport) / ROW_PITCH))
    const first = Math.max(0, from - OVERSCAN)
    const last = Math.min(ids.length, to + OVERSCAN)
    return { first, last, above: first * ROW_PITCH, below: (ids.length - last) * ROW_PITCH }
  }

  const pitch = (id: string) => (failed.has(id) ? FAILED_ROW_PITCH : ROW_PITCH)
  // The first row that reaches into view, and the first one below it.
  let top = 0
  let from = 0
  while (from < ids.length && top + pitch(ids[from]) <= scrollTop) top += pitch(ids[from++])
  let to = from
  while (to < ids.length && top < scrollTop + viewport) top += pitch(ids[to++])

  const first = Math.max(0, from - OVERSCAN)
  const last = Math.min(ids.length, to + OVERSCAN)
  const height = (start: number, end: number) =>
    ids.slice(start, end).reduce((sum, id) => sum + pitch(id), 0)
  return { first, last, above: height(0, first), below: height(last, ids.length) }
}
