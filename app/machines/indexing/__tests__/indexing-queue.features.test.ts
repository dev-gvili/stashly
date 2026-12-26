/**
 * Queue ↔ registry wiring: a registered feature that applies and is switched
 * on becomes a deferred job, and the chunks it emits become an embed job. The
 * registry list and the migration switch are mocked, so the test needs neither
 * a real feature nor localStorage. The exception is the test with the
 * real list and the real defaults, which checks what an upload queues as shipped.
 * The metadata machine is a stub the test finishes by hand, like in
 * `indexing-queue.machine.test.ts`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createActor, setup } from 'xstate'
import type { AiFeature } from '@/ai/feature'

const hoisted = vi.hoisted(() => ({
  features: [] as AiFeature[],
  enabled: new Set<string>(),
}))

vi.mock('@/ai/registry', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/ai/registry')>()),
  get aiFeatures() {
    return hoisted.features
  },
}))
vi.mock('@/ai/registry-switch', () => ({
  isRegistryFeatureEnabled: (id: string) => hoisted.enabled.has(id),
}))

import { indexingQueueMachine } from '../indexing-queue.machine'
import { setAiGates } from '../ai-gates'
import type { IndexItemInput, IndexItemOutput } from '../indexing.types'

/** Stands in for the metadata machine: runs until the test sends FINISH. */
const stubItemMachine = setup({
  types: {
    context: {} as IndexItemInput,
    input: {} as IndexItemInput,
    output: {} as IndexItemOutput,
    events: {} as { type: 'FINISH' },
  },
}).createMachine({
  context: ({ input }) => input,
  initial: 'working',
  output: ({ context }) => ({
    itemId: context.itemId,
    outcome: 'indexed',
    chunks: [],
    needsOcr: false,
    file: context.file,
  }),
  states: { working: { on: { FINISH: 'done' } }, done: { type: 'final' } },
})

/** Stands in for the embed, OCR and caption machines: runs until the test ends. */
const stubWorkMachine = setup({}).createMachine({
  initial: 'working',
  states: { working: {} },
})

const png = () => new File(['x'], 'a.png', { type: 'image/png' })

/** A queue with one file enqueued and its metadata step finished. */
function queueWithFinishedFile({ paused = false } = {}) {
  const q = createActor(
    indexingQueueMachine.provide({
      actors: {
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
        indexingItem: stubItemMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
        embed: stubWorkMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
        ocr: stubWorkMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
        caption: stubWorkMachine as any,
      },
    })
  )
  q.start()
  if (paused) q.send({ type: 'pauseDeferred' })
  q.send({ type: 'enqueue', job: { itemId: 'img', file: png() } })
  q.getSnapshot().context.running.get('img')!.send({ type: 'FINISH' })
  return q
}

const deferredKeys = (q: ReturnType<typeof queueWithFinishedFile>) => [
  ...q.getSnapshot().context.deferredRunning.keys(),
  ...q.getSnapshot().context.deferred.map((job) => job.key),
]

const feature = (overrides: Partial<AiFeature> = {}): AiFeature => ({
  id: 'demo',
  appliesTo: () => true,
  run: async ({ emitChunks }) => {
    emitChunks([{ id: 'c1', content: 'hello' }])
    return 'done'
  },
  ...overrides,
})

describe('indexingQueue — registry features', () => {
  beforeEach(() => {
    hoisted.features = []
    hoisted.enabled = new Set()
    setAiGates({ caption: false, index: false })
  })

  it('queues nothing for a registered feature that is not switched on', () => {
    hoisted.features = [feature()]
    expect(deferredKeys(queueWithFinishedFile())).toEqual([])
  })

  it('runs a registered, switched-on feature that applies', () => {
    hoisted.features = [feature()]
    hoisted.enabled = new Set(['demo'])
    expect(deferredKeys(queueWithFinishedFile())).toContain('demo-img')
  })

  it('skips a feature whose appliesTo says no', () => {
    hoisted.features = [feature({ appliesTo: () => false })]
    hoisted.enabled = new Set(['demo'])
    expect(deferredKeys(queueWithFinishedFile())).toEqual([])
  })

  it('skips a feature whose AI & privacy switch is off', () => {
    hoisted.features = [feature({ gate: 'caption' })]
    hoisted.enabled = new Set(['demo'])
    expect(deferredKeys(queueWithFinishedFile())).toEqual([])
  })

  it("turns the feature's emitted chunks into an embed job", async () => {
    hoisted.features = [feature()]
    hoisted.enabled = new Set(['demo'])
    const q = queueWithFinishedFile()
    await vi.waitFor(() => {
      expect(deferredKeys(q).some((key) => key.startsWith('embed-img-'))).toBe(true)
    })
  })

  it('leaves legacy caption running when the registry is off for it', () => {
    setAiGates({ caption: true })
    expect(deferredKeys(queueWithFinishedFile())).toEqual(['caption-img'])
  })

  it('hands caption to the registry (no legacy job) when it is switched on', () => {
    setAiGates({ caption: true })
    hoisted.enabled = new Set(['caption'])
    expect(deferredKeys(queueWithFinishedFile())).toEqual([])
  })

  it('queues one registry job and no legacy one for an image, with the real features and defaults', async () => {
    const registry = await vi.importActual<typeof import('@/ai/registry')>('@/ai/registry')
    const { DEFAULT_REGISTRY_FEATURES } =
      await vi.importActual<typeof import('@/ai/registry-switch')>('@/ai/registry-switch')
    hoisted.features = [...registry.aiFeatures]
    hoisted.enabled = new Set(DEFAULT_REGISTRY_FEATURES)
    setAiGates({ caption: true, index: true })
    // Paused, so the job stays in the lane: its kind tells the two paths apart,
    // while its key is `caption-img` on both.
    const { deferred } = queueWithFinishedFile({ paused: true }).getSnapshot().context
    expect(deferred.map(({ kind, key }) => ({ kind, key }))).toEqual([
      { kind: 'feature', key: 'caption-img' },
    ])
  })

  it('runNow puts a button press ahead of waiting jobs and reports its output', async () => {
    hoisted.features = [feature()]
    const q = createActor(
      indexingQueueMachine.provide({
        actors: {
          // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
          indexingItem: stubItemMachine as any,
          // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine, only the events this test sends exist
          embed: stubWorkMachine as any,
        },
      })
    )
    q.start()
    q.send({ type: 'pauseDeferred' })
    q.send({
      type: 'deferred.added',
    })
    // Something already waiting in the paused lane.
    q.send({ type: 'deferred.chunks', itemId: 'older', chunks: [{ id: 'c0', content: 'x' }] })
    const outputs: unknown[] = []
    q.send({
      type: 'deferred.runNow',
      job: {
        kind: 'feature',
        key: 'demo-img-manual',
        job: {
          feature: feature(),
          itemId: 'img',
          file: png(),
          needsOcr: false,
          trigger: 'manual',
          onDone: (output) => outputs.push(output),
        },
      },
    })
    expect(q.getSnapshot().context.deferred[0]?.key).toBe('demo-img-manual')

    q.send({ type: 'resumeDeferred' })
    await vi.waitFor(() => expect(outputs).toHaveLength(1))
    expect(outputs[0]).toMatchObject({ itemId: 'img', featureId: 'demo', outcome: 'done' })
  })
})
