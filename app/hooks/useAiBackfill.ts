/**
 * Runs the AI backfill (`app/ai/backfill.ts`) in one tab at a time, while
 * nobody is using the app, nothing is uploading or indexing, and the device
 * isn't on battery power.
 *
 * The tabs share a Web Lock that the others wait for, so when the working tab
 * closes the next one takes over. Settings → AI & privacy reaches the working
 * tab over a `BroadcastChannel` (`wakeBackfill`).
 *
 * With the One Space switch on, each pass ends by reading the drive's text
 * with its model (`app/ai/space-backfill.ts`), and a finished upload starts one,
 * so new text waits for an idle moment and not for the next pass.
 */
import { useEffect } from 'react'
import {
  attemptStore,
  BACKFILL_LOCK,
  downloadCandidate,
  drainBackfill,
  featureLock,
  fetchBackfillCandidate,
  isBackfillIdle,
  isBackfillReady,
  wakeBackfill,
  type BackfillDeps,
  type BackfillMessage,
} from '@/ai/backfill'
import { detectAiDevice } from '@/ai/capabilities'
import { aiFeatures } from '@/ai/registry'
import { drainSpaceText, fetchPendingSpaceText, saveSpaceText } from '@/ai/space-backfill'
import { getAiGates, setAiGates } from '@/machines/indexing/ai-gates'
import { isIndexingIdle, onUploadsIndexed, runFeatureNow } from '@/machines/indexing/client'
import { isOneSpaceOn } from '@/utils/space'
import { isConnectionTooSlow } from '@/utils/thumbnail-backfill'
import { aiQueueDepth } from '@/workers/ai-queue'

/** How often idleness is checked while waiting for it. */
const CHECK_EVERY_MS = 2_000

/** Between two passes: files from other devices, a model stored meanwhile. */
const REPEAT_EVERY_MS = 15 * 60_000

const INPUT_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchmove'] as const

/**
 * Follows the Battery API's `charging` flag; null where the browser has none or
 * refuses it (a permissions policy). The manager is live, so `charging()` is
 * always current.
 */
function watchCharging(): { charging: () => boolean | null } {
  let battery: { charging: boolean } | null = null
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean }> }
  nav.getBattery?.().then(
    (found) => {
      battery = found
    },
    () => {}
  )
  return { charging: () => battery?.charging ?? null }
}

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

/** Remembers a wake-up that comes while nobody waits for one. */
function createAlarm() {
  let rung = false
  let onRing = () => {}
  return {
    ring() {
      rung = true
      onRing()
    },
    /** Resolves after `ms`, or at once when it rang since the last `reset`. */
    async wait(ms: number, signal: AbortSignal) {
      if (rung) return
      const timer = new AbortController()
      const ringing = new Promise<void>((resolve) => {
        onRing = resolve
      })
      await Promise.race([sleep(ms, AbortSignal.any([signal, timer.signal])), ringing])
      timer.abort()
    },
    reset() {
      rung = false
    },
  }
}

async function keepDraining(
  deps: BackfillDeps,
  alarm: ReturnType<typeof createAlarm>,
  signal: AbortSignal
): Promise<void> {
  for (;;) {
    alarm.reset()
    const { connection } = navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string }
    }
    if (navigator.onLine && !isConnectionTooSlow(connection)) {
      try {
        const ran = await drainBackfill(deps, signal)
        if (ran > 0) console.info(`[ai backfill] done: ${ran} file(s)`)
        if (isOneSpaceOn() && (await detectAiDevice()).webgpu) {
          const read = await drainSpaceText(
            {
              waitUntilIdle: deps.waitUntilIdle,
              next: fetchPendingSpaceText,
              embed: async (passages) =>
                (await import('@/workers/space-text.ai')).embedSpacePassages(passages),
              save: saveSpaceText,
            },
            signal
          )
          if (read > 0) console.info(`[one space] read ${read} passage(s)`)
        }
      } catch (error) {
        signal.throwIfAborted()
        console.warn('[ai backfill] stopped, trying again later', error)
      }
    }
    await alarm.wait(REPEAT_EVERY_MS, signal)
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

    const power = watchCharging()
    const alarm = createAlarm()
    const channel = new BroadcastChannel(BACKFILL_LOCK)
    channel.onmessage = ({ data }: MessageEvent<BackfillMessage>) => {
      if (data.gates) setAiGates(data.gates)
      alarm.ring()
    }

    // Through the channel, because the working tab may be another one.
    const stopWatchingUploads = onUploadsIndexed(() => {
      if (isOneSpaceOn()) wakeBackfill()
    })

    const deps: BackfillDeps = {
      features: aiFeatures,
      gates: getAiGates,
      waitUntilIdle: async () => {
        signal.throwIfAborted()
        const isIdle = () => {
          const { waiting, running } = aiQueueDepth()
          return isBackfillIdle({
            sinceInputMs: Date.now() - lastInputAt,
            aiWaiting: waiting,
            aiRunning: running,
            indexingIdle: isIndexingIdle(),
            charging: power.charging(),
          })
        }
        while (!isIdle()) await sleep(CHECK_EVERY_MS, signal)
      },
      isReady: isBackfillReady,
      next: fetchBackfillCandidate,
      download: downloadCandidate,
      needsOcr: async (file) =>
        (await (await import('@/utils/media-metadata')).extractMediaMetadata(file)).needsOcr === true,
      run: (feature, input) =>
        navigator.locks.request(featureLock(feature.id), () => runFeatureNow(feature, input, 'backfill')),
      attempts: attemptStore(localStorage),
    }

    navigator.locks
      .request(BACKFILL_LOCK, { signal }, () => keepDraining(deps, alarm, signal))
      .catch((error: unknown) => {
        if (!signal.aborted) console.error('[ai backfill]', error)
      })
    return () => {
      controller.abort()
      stopWatchingUploads()
      channel.close()
    }
  }, [])
}
