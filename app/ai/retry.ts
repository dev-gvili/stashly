/**
 * Shared retry for a feature's server writes. Reading a file or running a
 * model does not go through this: one that failed once won't on a second try.
 */

export interface RetryOptions {
  /** Retries after the first attempt. */
  retries: number
  /** Pause before each retry: long enough to outlast a 5xx blip. */
  delayMs: number
  /** Stops waiting and rethrows when aborted. */
  signal?: AbortSignal
  /** False rethrows at once: for an answer retrying won't change (a 403). Default: retry. */
  shouldRetry?: (error: unknown) => boolean
}

/** The default for a server write: twice more, 800 ms apart (the indexing convention). */
export const SERVER_WRITE_RETRY = { retries: 2, delayMs: 800 } as const

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done, { once: true })
  })
}

/**
 * Calls `fn`, and on a throw calls it again up to `retries` more times.
 * Rethrows the last error; an aborted signal ends the retries at once.
 *
 * @example
 * await retryAsync(() => postCaption(input, signal), { ...SERVER_WRITE_RETRY, signal })
 */
export async function retryAsync<T>(
  fn: () => Promise<T>,
  { retries, delayMs, signal, shouldRetry }: RetryOptions
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn()
    } catch (error) {
      if (attempt >= retries || signal?.aborted || shouldRetry?.(error) === false) throw error
      await sleep(delayMs, signal)
      if (signal?.aborted) throw error
    }
  }
}
