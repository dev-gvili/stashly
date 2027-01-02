/**
 * Transcribe's calls to the server, from the browser. Plain `fetch`, never a
 * fetcher, so the page's loaders don't re-run while a recording is written.
 */
import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'
import type { SpeechProgress } from '@/types/api.types'
import type { SpeechPassage } from '@/utils/speech'
import { madeBy, type AiModelUse } from '../../results'
import { retryAsync, SERVER_WRITE_RETRY } from '../../retry'

/** A server answer that retrying won't change: a 4xx. */
export class SpeechRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'SpeechRequestError'
  }
}

const retry = (signal: AbortSignal) => ({
  ...SERVER_WRITE_RETRY,
  signal,
  shouldRetry: (error: unknown) =>
    !(error instanceof SpeechRequestError && error.status < 500),
})

async function ask<T>(what: string, request: () => Promise<Response>) {
  const res = await request()
  const answer = (await res.json().catch(() => null)) as
    (T & { error?: string }) | null
  if (!res.ok || !answer)
    throw new SpeechRequestError(
      answer?.error ?? `${what} failed: ${res.status}`,
      res.status
    )
  return answer
}

/**
 * GET /api/items `speech_progress`: how far the item's speech has been written.
 *
 * @throws {SpeechRequestError} On a 4xx (no write access).
 */
export function speechProgress(
  itemId: string,
  signal: AbortSignal
): Promise<SpeechProgress> {
  const params = new URLSearchParams({ intent: 'speech_progress', itemId })
  return retryAsync(
    () =>
      ask<SpeechProgress>('speech progress', () =>
        fetch(`/api/items?${params}`, { signal })
      ),
    retry(signal)
  )
}

/**
 * POST /api/items `save_speech`: stores the next stretch of a recording's text.
 * `after` is where the text saved so far ends. Safe to retry: the server
 * answers a save it already has with the same rows.
 *
 * @returns The stored passages, to embed.
 * @throws {SpeechRequestError} On a 4xx: 409 when another tab writes this recording.
 */
export async function saveSpeech(
  input: {
    itemId: string
    after: number | null
    passages: readonly SpeechPassage[]
    done: boolean
    models: AiModelUse[]
  },
  signal: AbortSignal
): Promise<SearchChunkDraft[]> {
  const { chunks } = await retryAsync(() => {
    const body = new FormData()
    body.append('intent', 'save_speech')
    body.append('itemId', input.itemId)
    if (input.after !== null) body.append('after', String(input.after))
    body.append('passages', JSON.stringify(input.passages))
    body.append('done', String(input.done))
    body.append('madeBy', JSON.stringify(madeBy('transcribe', input.models)))
    return ask<{ chunks: SearchChunkDraft[] }>('save speech', () =>
      fetch('/api/items', { method: 'POST', body, signal })
    )
  }, retry(signal))
  return chunks
}
