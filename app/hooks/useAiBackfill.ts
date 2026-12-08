/**
 * Runs the AI backfill (`app/ai/backfill.ts`) in one tab at a time, while
 * nobody is using the app and nothing is uploading or indexing.
 *
 * The tabs share a Web Lock that the others wait for, so when the working tab
 * closes the next one takes over.
 */
import { useEffect } from 'react'
import {
  attemptStore,
  downloadCandidate,
  drainBackfill,
  fetchBackfillCandidate,
  isBackfillReady,
  type BackfillDeps,
} from '@/ai/backfill'
import { aiFeatures } from '@/ai/registry'
import { getAiGates } from '@/machines/indexing/ai-gates'
import { isIndexingIdle, runFeatureNow } from '@/machines/indexing/client'
import { isConnectionTooSlow } from '@/utils/thumbnail-backfill'
import { aiQueueDepth } from '@/workers/ai-queue'

const LOCK = 'stashly:ai-backfill'

/** How long since the last input before the app counts as idle. */
const IDLE_AFTER_MS = 30_000

/** How often idleness is checked while waiting for it. */
const CHECK_EVERY_MS = 2_000

/** Between two passes: files from other devices, a model stored meanwhile. */
const REPEAT_EVERY_MS = 15 * 60_000

const INPUT_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'] as const

/** Resolves after `ms`; rejects when `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function keepDraining(deps: BackfillDeps, signal: AbortSignal): Promise<void> {
  for (;;) {
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
    if (navigator.onLine && !isConnectionTooSlow(connection)) {
      try {
        const ran = await drainBackfill(deps, signal)
        if (ran > 0) console.info(`[ai backfill] done: ${ran} file(s)`)
      } catch (error) {
        signal.throwIfAborted()
        console.warn('[ai backfill] stopped, trying again later', error)
      }
    }
    await sleep(REPEAT_EVERY_MS, signal)
  }
}

/**
 * Mount once, in the signed-in layout.
 *
 * @example
 * useAiBackfill()
 */
export function useAiBackfill(): void {
  useEffect(() => {
    // Every browser with WebGPU has Web Locks.
    if (!navigator.gpu || !navigator.locks) return
    const controller = new AbortController()
    const { signal } = controller

    let lastInputAt = Date.now()
    const onInput = () => {
      lastInputAt = Date.now()
    }
    for (const type of INPUT_EVENTS) {
      window.addEventListener(type, onInput, { capture: true, passive: true, signal })
    }

    const deps: BackfillDeps = {
      features: aiFeatures,
      gates: getAiGates,
      waitUntilIdle: async () => {
        signal.throwIfAborted()
        const isIdle = () => {
          const { waiting, running } = aiQueueDepth()
          return Date.now() - lastInputAt >= IDLE_AFTER_MS && waiting === 0 && !running && isIndexingIdle()
        }
        while (!isIdle()) await sleep(CHECK_EVERY_MS, signal)
      },
      isReady: isBackfillReady,
      next: fetchBackfillCandidate,
      download: downloadCandidate,
      needsOcr: async (file) =>
        (await (await import('@/utils/media-metadata')).extractMediaMetadata(file)).needsOcr === true,
      run: (feature, input) => runFeatureNow(feature, input, 'backfill'),
      attempts: attemptStore(localStorage),
    }

    navigator.locks
      .request(LOCK, { signal }, () => keepDraining(deps, signal))
      .catch((error: unknown) => {
        if (!signal.aborted) console.error('[ai backfill]', error)
      })
    return () => controller.abort()
  }, [])
}
