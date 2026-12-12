/**
 * Earmark's calls to the server, from the browser. Plain `fetch`, never a
 * fetcher, so the page's loaders don't re-run while a file is indexed.
 */
import type { SoundMatch } from '@/types/stash.types'
import { retryAsync, SERVER_WRITE_RETRY } from '../../retry'

/** A server answer that retrying won't change: a 4xx. */
export class EarmarkRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'EarmarkRequestError'
  }
}

/** Retry 5xx and network errors, never a 4xx (no access, a bad batch). */
const retryUnlessRefused = (error: unknown) =>
  !(error instanceof EarmarkRequestError && error.status < 500)

/**
 * A float32 with the 9 significant digits that bring it back exactly, as a
 * number. A float32 widened to a double prints up to 17 digits, which nearly
 * doubles a batch's body for precision the `vector` column (float4) drops.
 */
export function shortFloat32(value: number): number {
  return Number(value.toPrecision(9))
}

export interface MomentInput {
  tStart: number
  tEnd: number
  vector: Float32Array
}

/**
 * POST /api/items `save_audio_moments`: stores one batch of a file's sound
 * vectors. `replace` drops the file's older moments first (the first batch of
 * a run). Retried on 5xx.
 *
 * @returns How many moments the server stored.
 * @throws {EarmarkRequestError} On a 4xx (no write access, a refused batch).
 */
export async function saveMoments(
  {
    itemId,
    moments,
    replace,
  }: { itemId: string; moments: readonly MomentInput[]; replace: boolean },
  signal: AbortSignal
): Promise<number> {
  const payload = JSON.stringify(
    moments.map(({ tStart, tEnd, vector }) => ({
      tStart,
      tEnd,
      vector: Array.from(vector, shortFloat32),
    }))
  )
  return retryAsync(
    async () => {
      const body = new FormData()
      body.append('intent', 'save_audio_moments')
      body.append('itemId', itemId)
      body.append('moments', payload)
      body.append('replace', String(replace))
      const res = await fetch('/api/items', { method: 'POST', body, signal })
      const data = (await res.json().catch(() => null)) as {
        saved?: number
        error?: string
      } | null
      if (!res.ok)
        throw new EarmarkRequestError(
          data?.error ?? `save sound moments failed: ${res.status}`,
          res.status
        )
      return data?.saved ?? 0
    },
    { ...SERVER_WRITE_RETRY, signal, shouldRetry: retryUnlessRefused }
  )
}

/**
 * How old a stored file's signed URL may get before Earmark asks for a new
 * one. `download_urls` signs for 10 minutes; a batch that starts within 5 has
 * the rest to finish its reads.
 */
export const SOURCE_REFRESH_MS = 5 * 60_000

/** Whether a source's signed URL is old enough to swap for a fresh one. A blob never is. */
export function sourceIsStale(
  source: { kind: 'blob' } | { kind: 'url' },
  sourcedAt: number,
  now: number
): boolean {
  return source.kind === 'url' && now - sourcedAt >= SOURCE_REFRESH_MS
}

/**
 * A signed GET URL for the item's stored file, through `download_urls`, which
 * checks read access. For a run that has no `File` in memory (the button).
 *
 * @throws {EarmarkRequestError} When the file is missing or not readable.
 */
export async function storedFileUrl(
  itemId: string,
  signal: AbortSignal
): Promise<string> {
  return retryAsync(
    async () => {
      const body = new FormData()
      body.append('intent', 'download_urls')
      body.append('selectedItems', itemId)
      const res = await fetch('/api/items', { method: 'POST', body, signal })
      const data = (await res.json().catch(() => null)) as {
        files?: { url?: string }[]
        error?: string
      } | null
      const url = data?.files?.[0]?.url
      if (!res.ok || !url)
        throw new EarmarkRequestError(
          data?.error ?? `file URL failed: ${res.status}`,
          res.status
        )
      return url
    },
    { ...SERVER_WRITE_RETRY, signal, shouldRetry: retryUnlessRefused }
  )
}

/** Files a sound search shows at most. */
export const SOUND_SEARCH_TAKE = 20

/**
 * POST /api/search/items `sound_search`: the files whose sound is closest to a
 * CLAP text vector. Only the vector leaves the browser, never the words. Not
 * retried: a search is replaced by the next one typed.
 *
 * @throws {EarmarkRequestError} When the server refuses or fails the search.
 */
export async function requestSoundSearch(
  vector: Float32Array,
  signal?: AbortSignal
): Promise<SoundMatch[]> {
  const body = new FormData()
  body.append('intent', 'sound_search')
  body.append('vector', JSON.stringify(Array.from(vector, shortFloat32)))
  body.append('take', String(SOUND_SEARCH_TAKE))
  const res = await fetch('/api/search/items', { method: 'POST', body, signal })
  const data = (await res.json().catch(() => null)) as {
    items?: SoundMatch[]
    error?: string
  } | null
  if (!res.ok || !data?.items)
    throw new EarmarkRequestError(data?.error ?? `sound search failed: ${res.status}`, res.status)
  return data.items
}
