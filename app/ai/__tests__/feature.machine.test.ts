import { describe, expect, it } from 'vitest'
import { createActor, waitFor } from 'xstate'
import { defineAiFeature, type AiFeature } from '../feature'
import { featureMachine, type FeatureEmitted } from '../feature.machine'

const file = new File(['x'], 'a.png', { type: 'image/png' })

const jobFor = (feature: AiFeature, trigger: 'upload' | 'manual' = 'upload') => ({
  feature,
  itemId: 'item-1',
  file,
  needsOcr: false,
  trigger,
})

function start(feature: AiFeature, trigger: 'upload' | 'manual' = 'upload') {
  const actor = createActor(featureMachine, { input: jobFor(feature, trigger) })
  const emitted: FeatureEmitted[] = []
  actor.on('*', (e) => emitted.push(e as FeatureEmitted))
  actor.start()
  return { actor, emitted }
}

describe('featureMachine', () => {
  it("ends done with the feature's own outcome name", async () => {
    const { actor } = start(
      defineAiFeature({ id: 'demo', appliesTo: () => true, run: async () => 'captioned' })
    )
    const snap = await waitFor(actor, (s) => s.status === 'done')
    expect(snap.value).toBe('done')
    expect(snap.output).toEqual({ itemId: 'item-1', featureId: 'demo', outcome: 'captioned' })
  })

  it('hands out each emitChunks call as a chunks event, before it ends', async () => {
    const { actor, emitted } = start(
      defineAiFeature({
        id: 'pages',
        appliesTo: () => true,
        run: async ({ emitChunks }) => {
          emitChunks([{ id: 'c1', content: 'page 1' }])
          await Promise.resolve()
          emitChunks([{ id: 'c2', content: 'page 2' }])
          return 'transcribed'
        },
      })
    )
    await waitFor(actor, (s) => s.status === 'done')
    expect(emitted).toEqual([
      { type: 'chunks', itemId: 'item-1', chunks: [{ id: 'c1', content: 'page 1' }] },
      { type: 'chunks', itemId: 'item-1', chunks: [{ id: 'c2', content: 'page 2' }] },
    ])
  })

  it('ends failed and emits failed with the reason when run throws', async () => {
    const { actor, emitted } = start(
      defineAiFeature({
        id: 'broken',
        appliesTo: () => true,
        run: async () => {
          throw new Error('no WebGPU')
        },
      })
    )
    const snap = await waitFor(actor, (s) => s.status === 'done')
    expect(snap.value).toBe('failed')
    expect(snap.output?.outcome).toBe('failed')
    expect(snap.output?.failureReason).toBe('no WebGPU')
    expect(emitted).toEqual([
      { type: 'failed', itemId: 'item-1', featureId: 'broken', reason: 'no WebGPU' },
    ])
  })

  it('gives run the item, the file, needsOcr, an abort signal and emitChunks', async () => {
    let seen: Record<string, unknown> = {}
    const { actor } = start(
      defineAiFeature({
        id: 'probe',
        appliesTo: () => true,
        run: async (run) => {
          seen = run as unknown as Record<string, unknown>
          return 'ok'
        },
      })
    )
    await waitFor(actor, (s) => s.status === 'done')
    expect(seen.itemId).toBe('item-1')
    expect(seen.file).toBe(file)
    expect(seen.needsOcr).toBe(false)
    expect(seen.trigger).toBe('upload')
    expect(seen.signal).toBeInstanceOf(AbortSignal)
    expect(typeof seen.emitChunks).toBe('function')
  })

  it('hands run the trigger it was started with', async () => {
    let seen = ''
    const { actor } = start(
      defineAiFeature({
        id: 'who',
        appliesTo: () => true,
        run: async ({ trigger }) => {
          seen = trigger
          return 'ok'
        },
      }),
      'manual'
    )
    await waitFor(actor, (s) => s.status === 'done')
    expect(seen).toBe('manual')
  })

  it('passes a returned { outcome, data } through as the output', async () => {
    const { actor } = start(
      defineAiFeature({
        id: 'rich',
        appliesTo: () => true,
        run: async () => ({ outcome: 'captioned', data: { description: 'A cat.' } }),
      })
    )
    const snap = await waitFor(actor, (s) => s.status === 'done')
    expect(snap.output).toEqual({
      itemId: 'item-1',
      featureId: 'rich',
      outcome: 'captioned',
      data: { description: 'A cat.' },
    })
  })
})
