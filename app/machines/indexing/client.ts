/**
 * The indexing queue for this tab, and the functions that drive it.
 *
 * Module scope, like the thumbnail manager, so a file keeps indexing after the
 * component that queued it unmounts or the route changes.
 */
import { keepModelsStored } from '@/ai/model-cache'
import { createActor } from 'xstate'
import type { AiFeature } from '@/ai/feature'
import type { FeatureOutput } from '@/ai/feature.machine'
import { featureJobKey } from '@/ai/registry'
import { indexingQueueMachine } from './indexing-queue.machine'

export const indexingQueue = createActor(indexingQueueMachine, {
  id: 'indexingQueue',
})

indexingQueue.start()

/**
 * Debug handle for the app's own queue instance. Importing this module from the
 * devtools console gets a second copy under Vite, which nothing feeds; use
 * `window.__indexingQueue` instead.
 */
if (typeof window !== 'undefined') {
  ;(window as unknown as { __indexingQueue?: unknown }).__indexingQueue =
    indexingQueue
}

/**
 * Queues an uploaded file for search indexing.
 *
 * Call it once the file's `Item` row exists (`itemCreated`), with the `File`
 * that was uploaded. A second call for the same item while it is queued or
 * running is ignored.
 *
 * @param itemId - The new item's id.
 * @param file - The uploaded file, still in memory.
 *
 * @example
 * if (mediaFile.status === 'itemCreated') enqueueIndexing(mediaFile.id, mediaFile.file)
 */
export function enqueueIndexing(itemId: string, file: File): void {
  indexingQueue.send({ type: 'enqueue', job: { itemId, file } })
}

/**
 * Holds back the GPU work (vectors and OCR) while an upload moves bytes.
 * Jobs keep queueing; running ones finish; none is started.
 *
 * @example
 * if (uploading) pauseDeferredIndexing()
 */
export function pauseDeferredIndexing(): void {
  indexingQueue.send({ type: 'pauseDeferred' })
}

/**
 * Lets the GPU work (vectors and OCR) run again, oldest first. The upload
 * runner calls it once uploads have been idle for a moment.
 *
 * @example
 * resumeLater.call(resumeDeferredIndexing, DEFERRED_RESUME_DELAY_MS)
 */
export function resumeDeferredIndexing(): void {
  indexingQueue.send({ type: 'resumeDeferred' })
}

/**
 * Tells the queue the page has reloaded, so the metadata saves it collected
 * no longer need a reload.
 *
 * @example
 * revalidator.revalidate()
 * markIndexingRevalidated()
 */
export function markIndexingRevalidated(): void {
  indexingQueue.send({ type: 'revalidationDone' })
}

/** Button-press runs in flight, by job key: a second press shares the first run. */
const runsNow = new Map<string, Promise<FeatureOutput>>()

/**
 * Runs one AI feature on a file now, ahead of the waiting indexing jobs, and
 * resolves with how it ended (`outcome`, `data`, and `failureReason` when it
 * failed). It rides the same deferred lane as upload-time work, so the one
 * GPU job at a time rule holds. The lane is paused while an upload moves
 * bytes, so a press made then starts when uploads go idle.
 *
 * A second call for the same feature and item while one is in flight returns
 * the first run's promise.
 *
 * @param trigger - `backfill` for a file saved earlier, when nobody is waiting.
 *
 * @example
 * const { outcome, data } = await runFeatureNow(captionFeature, { itemId, file })
 */
export function runFeatureNow(
  feature: AiFeature,
  input: { itemId: string; file: File; needsOcr?: boolean },
  trigger: 'manual' | 'backfill' = 'manual'
): Promise<FeatureOutput> {
  const key = `${featureJobKey(feature, input.itemId)}-${trigger}`
  const running = runsNow.get(key)
  if (running) return running
  // Someone just asked for a model: the moment to ask the browser to keep it.
  if (feature.models && trigger === 'manual') void keepModelsStored()
  const promise = new Promise<FeatureOutput>((resolve) => {
    indexingQueue.send({
      type: 'deferred.runNow',
      job: {
        kind: 'feature',
        key,
        job: {
          feature,
          itemId: input.itemId,
          file: input.file,
          needsOcr: input.needsOcr ?? false,
          trigger,
          onDone: resolve,
        },
      },
    })
  }).finally(() => runsNow.delete(key))
  runsNow.set(key, promise)
  return promise
}

/**
 * Whether the queue has nothing to do and may use the GPU: no file or job
 * waiting or running, and no upload holding the deferred lane back.
 */
export function isIndexingIdle(): boolean {
  const snapshot = indexingQueue.getSnapshot()
  const { queue, running, deferred, deferredRunning } = snapshot.context
  return (
    queue.length + running.size + deferred.length + deferredRunning.size === 0 &&
    snapshot.matches({ deferred: 'running' })
  )
}

/**
 * Calls `onDone` each time the queue runs out of work after indexing uploaded
 * files, OCR included: their text is all saved then. Runs of a button or the
 * backfill don't count.
 *
 * @returns Stops the calls.
 *
 * @example
 * const stop = onUploadsIndexed(() => wakeBackfill())
 */
export function onUploadsIndexed(onDone: () => void): () => void {
  let hadUploads = false
  const subscription = indexingQueue.subscribe(({ context: { queue, running } }) => {
    // Only uploads pass through these two.
    if (queue.length + running.size > 0) hadUploads = true
    else if (hadUploads && isIndexingIdle()) {
      hadUploads = false
      onDone()
    }
  })
  return () => subscription.unsubscribe()
}
