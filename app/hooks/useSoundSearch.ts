/**
 * Earmark's search: the files whose sound matches the search page's query. It
 * runs beside the text search on every query, with no prefix to type.
 *
 * The words are turned into a CLAP text vector in the browser
 * (`embedSoundQuery`, on WASM, outside the AI queue), translated to English
 * first when they're in Hebrew, and only the vector is posted. Debounced like
 * the text search; a newer query aborts the one in flight, so a slow first
 * model download never paints results for words the user has since changed.
 */
import { useEffect, useState } from 'react'
import { requestSoundSearch } from '@/ai/features/earmark/api'
import type { ModelDownload } from '@/ai/model-cache'
import type { SoundMatch } from '@/types/stash.types'
import {
  embedSoundQuery,
  type EarmarkQueryStage,
} from '@/workers/earmark-query.ai'

/** Same pause as the text search before a query runs. */
export const SOUND_SEARCH_DEBOUNCE_MS = 250

export type SoundSearchState =
  | { status: 'idle' }
  /** Turning the words into a vector; `download` while a model is still arriving. */
  | {
      status: 'reading'
      download: ({ stage: EarmarkQueryStage } & ModelDownload) | null
    }
  | { status: 'ready'; results: SoundMatch[]; english: string | null }
  | { status: 'error'; message: string }

/**
 * The last results stay on screen while a newer query runs, so the group
 * doesn't blink out on every keystroke; they're replaced once the new ones
 * arrive. Only a first-time model download (`reading` with `download`) or an
 * error takes their place.
 *
 * @param words The query; null or empty runs nothing.
 *
 * @example
 * const sound = useSoundSearch(searchable ? query : null)
 * if (sound.status === 'ready') sound.results.map(...)
 */
export function useSoundSearch(words: string | null): SoundSearchState {
  const [state, setState] = useState<SoundSearchState>({ status: 'idle' })

  useEffect(() => {
    if (!words) {
      setState({ status: 'idle' })
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const { vector, english } = await embedSoundQuery(words, {
            signal,
            onProgress: (stage, progress) => {
              if (!signal.aborted)
                setState({
                  status: 'reading',
                  download: { stage, ...progress },
                })
            },
          })
          if (signal.aborted) return
          const results = await requestSoundSearch(vector, signal)
          if (!signal.aborted) setState({ status: 'ready', results, english })
        } catch (error) {
          if (signal.aborted) return
          const message = error instanceof Error ? error.message : String(error)
          console.warn('[sound search] failed:', message)
          setState({ status: 'error', message })
        }
      })()
    }, SOUND_SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [words])

  return state
}
