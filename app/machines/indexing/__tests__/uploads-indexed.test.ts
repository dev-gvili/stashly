/**
 * When uploaded files are done indexing, which is what starts One Space's
 * reading of new text (`useAiBackfill`). Runs the tab's real queue on a real
 * file, and the real channel that reaches the working tab.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BACKFILL_LOCK, wakeBackfill } from '@/ai/backfill'
import type { AiFeature } from '@/ai/feature'
import {
  enqueueIndexing,
  indexingQueue,
  isIndexingIdle,
  onUploadsIndexed,
  pauseDeferredIndexing,
  resumeDeferredIndexing,
  runFeatureNow,
} from '../client'

// A zip has no text or metadata to save, so it needs no worker and no server.
const zip = () => new File([new Uint8Array([0x50, 0x4b, 5, 6, ...Array(18).fill(0)])], 'a.zip', { type: 'application/zip' })
const metadataDone = () =>
  vi.waitFor(() => {
    const { queue, running } = indexingQueue.getSnapshot().context
    expect(queue.length + running.size).toBe(0)
  })

let stop = () => {}
afterEach(() => {
  stop()
  resumeDeferredIndexing()
})

describe('onUploadsIndexed', () => {
  it('calls once when a batch of uploads is indexed, and again for the next one', async () => {
    const onDone = vi.fn()
    stop = onUploadsIndexed(onDone)
    for (const id of ['item_1', 'item_2', 'item_3']) enqueueIndexing(id, zip())
    expect(onDone).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
    expect(isIndexingIdle()).toBe(true)

    enqueueIndexing('item_4', zip())
    await vi.waitFor(() => expect(onDone).toHaveBeenCalledTimes(2))
  })

  it('waits while an upload is still moving bytes', async () => {
    const onDone = vi.fn()
    stop = onUploadsIndexed(onDone)
    pauseDeferredIndexing()
    enqueueIndexing('item_5', zip())
    await metadataDone()
    expect(onDone).not.toHaveBeenCalled()
    resumeDeferredIndexing()
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('ignores a feature that ran without an upload, or every backfill pass would start another', async () => {
    const onDone = vi.fn()
    stop = onUploadsIndexed(onDone)
    const feature = { id: 'probe', appliesTo: () => true, run: async () => ({ outcome: 'done' }) } as unknown as AiFeature
    await runFeatureNow(feature, { itemId: 'item_6', file: zip() }, 'backfill')
    await vi.waitFor(() => expect(isIndexingIdle()).toBe(true))
    expect(onDone).not.toHaveBeenCalled()
  })

  it('reaches the working tab, this one or another', async () => {
    const working = new BroadcastChannel(BACKFILL_LOCK)
    const heard = new Promise((resolve) => {
      working.onmessage = ({ data }) => resolve(data)
    })
    stop = onUploadsIndexed(() => wakeBackfill())
    enqueueIndexing('item_7', zip())
    expect(await heard).toEqual({})
    working.close()
  })
})
