/**
 * How long a slice works before the page gets its turn. A task over 50 ms is a
 * visible stall, and a phone takes about four times as long over the same work.
 */
const SLICE_MS = 8

/**
 * Lets the page draw and answer the person, then carries on. A message, not a
 * timer: a hidden tab runs timers once a second.
 */
export function nextTurn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

/**
 * Runs `work` on every item in order, giving the page a turn every few
 * milliseconds, so a list of any length never holds it. Slices are cut by time,
 * not by count, because the same work costs a phone far more.
 *
 * @param afterSlice - Runs after each slice but the last, before the page's
 *   turn: hand over here what is ready, and the rest when this resolves.
 *
 * @example
 * // The total size of 10,000 files, each one read from the disk
 * let total = 0
 * await inTurns(files, (file) => void (total += file.size))
 */
export async function inTurns<T>(
  items: Iterable<T>,
  work: (item: T) => void | Promise<void>,
  afterSlice?: () => void | Promise<void>
): Promise<void> {
  let start = performance.now()
  for (const item of items) {
    const pending = work(item)
    if (pending) await pending
    if (performance.now() - start < SLICE_MS) continue
    await afterSlice?.()
    await nextTurn()
    start = performance.now()
  }
}
