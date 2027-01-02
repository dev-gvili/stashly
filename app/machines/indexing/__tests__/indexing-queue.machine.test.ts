/**
 * Indexing queue tests — scheduling only.
 *
 * The metadata, embed and OCR machines are replaced with stubs the test
 * finishes by hand, so these check how many jobs run at once, in what order,
 * what each finished file leaves for the deferred lane, that a paused lane
 * starts nothing, and how metadata saves are collected for the one page
 * reload per batch.
 */
import { describe, it, expect, vi } from 'vitest'
import { createActor, setup, emit } from 'xstate'
import {
  indexingQueueMachine,
  INDEXING_CONCURRENCY,
  DEFERRED_CONCURRENCY,
} from '../indexing-queue.machine'
import { setAiGates } from '../ai-gates'

// legacy: pending removal. These tests cover the legacy ocr/caption jobs the
// queue still spawns, so the registry switch is pinned off here (OCR is on by
// default now). The registry path is tested in indexing-queue.features.test.ts.
vi.mock('@/ai/registry-switch', () => ({ isRegistryFeatureEnabled: () => false }))
import type {
  CaptionEmitted,
  CaptionInput,
  EmbedInput,
  IndexItemEmitted,
  IndexItemInput,
  IndexItemOutput,
  OcrEmitted,
  OcrInput,
  SearchChunkDraft,
} from '../indexing.types'

/** What each stubbed metadata run hands back, by item id; default: nothing to defer. */
let outputs: Record<string, Partial<IndexItemOutput>> = {}

/** Stands in for the metadata machine: runs until the test sends FINISH. */
const stubItemMachine = setup({
  types: {
    context: {} as IndexItemInput,
    input: {} as IndexItemInput,
    output: {} as IndexItemOutput,
    emitted: {} as IndexItemEmitted,
    events: {} as { type: 'FINISH' } | { type: 'SAVE_METADATA' },
  },
}).createMachine({
  context: ({ input }) => input,
  initial: 'working',
  output: ({ context }) => ({
    itemId: context.itemId,
    outcome: 'indexed',
    needsVectors: false,
    needsOcr: false,
    file: context.file,
    ...outputs[context.itemId],
  }),
  states: {
    working: {
      on: {
        SAVE_METADATA: {
          actions: emit(({ context }) => ({
            type: 'metadataSaved' as const,
            itemId: context.itemId,
          })),
        },
        FINISH: 'done',
      },
    },
    done: { type: 'final' },
  },
})

/** Stands in for the embed machine: runs until FINISH. */
const stubEmbedMachine = setup({
  types: {
    context: {} as EmbedInput,
    input: {} as EmbedInput,
    events: {} as { type: 'FINISH' },
  },
}).createMachine({
  context: ({ input }) => input,
  initial: 'working',
  states: { working: { on: { FINISH: 'done' } }, done: { type: 'final' } },
})

/** Stands in for the OCR machine: PAGE hands out a page's chunks, FINISH ends it. */
const stubOcrMachine = setup({
  types: {
    context: {} as OcrInput,
    input: {} as OcrInput,
    emitted: {} as OcrEmitted,
    events: {} as
      | { type: 'FINISH' }
      | { type: 'PAGE'; chunks: SearchChunkDraft[] },
  },
}).createMachine({
  context: ({ input }) => input,
  initial: 'working',
  states: {
    working: {
      on: {
        PAGE: {
          actions: emit(({ context, event }) => ({
            type: 'pageChunks' as const,
            itemId: context.itemId,
            chunks: event.chunks,
          })),
        },
        FINISH: 'done',
      },
    },
    done: { type: 'final' },
  },
})

/** Stands in for the caption machine: CHUNKS hands out the caption's passages, FINISH ends it. */
const stubCaptionMachine = setup({
  types: {
    context: {} as CaptionInput,
    input: {} as CaptionInput,
    emitted: {} as CaptionEmitted,
    events: {} as
      | { type: 'FINISH' }
      | { type: 'CHUNKS'; chunks: SearchChunkDraft[] },
  },
}).createMachine({
  context: ({ input }) => input,
  initial: 'working',
  states: {
    working: {
      on: {
        CHUNKS: {
          actions: emit(({ context, event }) => ({
            type: 'captionChunks' as const,
            itemId: context.itemId,
            chunks: event.chunks,
          })),
        },
        FINISH: 'done',
      },
    },
    done: { type: 'final' },
  },
})

const fileFor = (itemId: string) =>
  new File(['x'], `${itemId}.txt`, { type: 'text/plain' })
const chunk = (id: string) => [{ id, content: id }]

function startQueue() {
  outputs = {}
  const actor = createActor(
    indexingQueueMachine.provide({
      actors: {
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        indexingItem: stubItemMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        embed: stubEmbedMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        ocr: stubOcrMachine as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        caption: stubCaptionMachine as any,
      },
    })
  )
  actor.start()
  return actor
}

type Queue = ReturnType<typeof startQueue>

const enqueue = (q: Queue, itemId: string) =>
  q.send({ type: 'enqueue', job: { itemId, file: fileFor(itemId) } })
const runningIds = (q: Queue) =>
  Array.from(q.getSnapshot().context.running.keys())
const queuedIds = (q: Queue) =>
  q.getSnapshot().context.queue.map((j) => j.itemId)
const send = (q: Queue, itemId: string, type: 'FINISH' | 'SAVE_METADATA') =>
  q.getSnapshot().context.running.get(itemId)!.send({ type })
const deferredRunning = (q: Queue) =>
  Array.from(q.getSnapshot().context.deferredRunning.keys())
const deferredQueued = (q: Queue) =>
  q.getSnapshot().context.deferred.map((j) => j.key)
const finishDeferred = (q: Queue, key: string) =>
  q.getSnapshot().context.deferredRunning.get(key)!.send({ type: 'FINISH' })

describe('indexingQueue — metadata lane', () => {
  it(`runs ${INDEXING_CONCURRENCY} files at a time and queues the rest`, () => {
    const q = startQueue()
    for (const id of ['a', 'b', 'c', 'd']) enqueue(q, id)

    expect(runningIds(q)).toEqual(['a', 'b'])
    expect(queuedIds(q)).toEqual(['c', 'd'])
  })

  it('starts the oldest queued file when one finishes', () => {
    const q = startQueue()
    for (const id of ['a', 'b', 'c', 'd']) enqueue(q, id)
    send(q, 'a', 'FINISH')

    expect(runningIds(q)).toEqual(['b', 'c'])
    expect(queuedIds(q)).toEqual(['d'])
  })

  it('ignores a second enqueue for a file already running or queued', () => {
    const q = startQueue()
    for (const id of ['a', 'b', 'c']) enqueue(q, id)
    enqueue(q, 'a')
    enqueue(q, 'c')

    expect(runningIds(q)).toEqual(['a', 'b'])
    expect(queuedIds(q)).toEqual(['c'])
  })

  it('collects metadata saves once per file until the page reloads', () => {
    const q = startQueue()
    enqueue(q, 'a')
    enqueue(q, 'b')
    send(q, 'a', 'SAVE_METADATA')
    send(q, 'a', 'SAVE_METADATA')
    send(q, 'b', 'SAVE_METADATA')

    expect(q.getSnapshot().context.metadataSaved).toEqual(['a', 'b'])

    q.send({ type: 'revalidationDone' })
    expect(q.getSnapshot().context.metadataSaved).toEqual([])
  })

  it('keeps reading metadata while the deferred lane is paused', () => {
    const q = startQueue()
    q.send({ type: 'pauseDeferred' })
    for (const id of ['a', 'b', 'c']) enqueue(q, id)
    send(q, 'a', 'FINISH')

    expect(runningIds(q)).toEqual(['b', 'c'])
  })
})

describe('indexingQueue — image captions', () => {
  const enqueueImage = (q: Queue, itemId: string, type = 'image/jpeg') =>
    q.send({ type: 'enqueue', job: { itemId, file: new File(['x'], `${itemId}.jpg`, { type }) } })

  it('captions a finished image in the deferred lane', () => {
    setAiGates({ caption: true })
    const q = startQueue()
    q.send({ type: 'pauseDeferred' })
    enqueueImage(q, 'img')
    send(q, 'img', 'FINISH')

    expect(deferredQueued(q)).toEqual(['caption-img'])
    q.send({ type: 'resumeDeferred' })
    expect(deferredRunning(q)).toEqual(['caption-img'])
  })

  it("turns a saved caption's passages into an embed job", () => {
    setAiGates({ caption: true })
    const q = startQueue()
    enqueueImage(q, 'img')
    send(q, 'img', 'FINISH')
    const caption = q.getSnapshot().context.deferredRunning.get('caption-img')!
    caption.send({ type: 'CHUNKS', needsVectors: true })

    expect(deferredRunning(q)).toEqual(['caption-img', 'embed-img'])
  })

  it('captions nothing when the Caption switch is off', () => {
    setAiGates({ caption: false })
    try {
      const q = startQueue()
      enqueueImage(q, 'img')
      send(q, 'img', 'FINISH')
      expect(deferredQueued(q)).toEqual([])
      expect(deferredRunning(q)).toEqual([])
    } finally {
      setAiGates({ caption: true })
    }
  })

  it('captions no SVG, non-image or failed file', () => {
    setAiGates({ caption: true })
    const q = startQueue()
    outputs = { bad: { outcome: 'failed' } }
    enqueueImage(q, 'svg', 'image/svg+xml')
    enqueueImage(q, 'bad')
    send(q, 'svg', 'FINISH')
    send(q, 'bad', 'FINISH')
    enqueue(q, 'txt')
    send(q, 'txt', 'FINISH')

    expect(deferredQueued(q)).toEqual([])
    expect(deferredRunning(q)).toEqual([])
  })
})

describe('indexingQueue — deferred lane', () => {
  it("embeds a finished file's chunks, then OCRs it when it is a scanned PDF", () => {
    const q = startQueue()
    q.send({ type: 'pauseDeferred' })
    outputs = { a: { needsVectors: true, needsOcr: true } }
    enqueue(q, 'a')
    send(q, 'a', 'FINISH')

    expect(deferredQueued(q)).toEqual(['embed-a', 'ocr-a'])
    expect(deferredRunning(q)).toEqual([])
  })

  it('queues nothing for a file with no chunks and no OCR, or one that failed', () => {
    const q = startQueue()
    outputs = { b: { outcome: 'failed', needsVectors: true, needsOcr: true } }
    enqueue(q, 'a')
    enqueue(q, 'b')
    send(q, 'a', 'FINISH')
    send(q, 'b', 'FINISH')

    expect(deferredQueued(q)).toEqual([])
    expect(deferredRunning(q)).toEqual([])
  })

  it('starts nothing while paused, then starts oldest first on resume', () => {
    const q = startQueue()
    q.send({ type: 'pauseDeferred' })
    outputs = {
      a: { needsVectors: true },
      b: { needsVectors: true },
      c: { needsVectors: true },
    }
    for (const id of ['a', 'b', 'c']) enqueue(q, id)
    for (const id of ['a', 'b']) send(q, id, 'FINISH')
    send(q, 'c', 'FINISH')

    expect(deferredRunning(q)).toEqual([])

    q.send({ type: 'resumeDeferred' })
    expect(deferredRunning(q)).toEqual(['embed-a', 'embed-b'])
    expect(deferredQueued(q)).toEqual(['embed-c'])
  })

  it(`runs ${DEFERRED_CONCURRENCY} deferred jobs at a time while running`, () => {
    const q = startQueue()
    outputs = {
      a: { needsVectors: true },
      b: { needsVectors: true },
      c: { needsVectors: true },
    }
    for (const id of ['a', 'b', 'c']) enqueue(q, id)
    for (const id of ['a', 'b']) send(q, id, 'FINISH')
    send(q, 'c', 'FINISH')

    expect(deferredRunning(q)).toEqual(['embed-a', 'embed-b'])

    finishDeferred(q, 'embed-a')
    expect(deferredRunning(q)).toEqual(['embed-b', 'embed-c'])
  })

  it('lets a running job finish when paused, but starts no new one', () => {
    const q = startQueue()
    outputs = { a: { needsVectors: true }, b: { needsVectors: true }, c: { needsVectors: true } }
    for (const id of ['a', 'b', 'c']) enqueue(q, id)
    for (const id of ['a', 'b']) send(q, id, 'FINISH')
    send(q, 'c', 'FINISH')
    q.send({ type: 'pauseDeferred' })
    finishDeferred(q, 'embed-a')

    expect(deferredRunning(q)).toEqual(['embed-b'])
    expect(deferredQueued(q)).toEqual(['embed-c'])
  })

  it("embeds an OCR's saved pages, one job at a time and one waiting", () => {
    const q = startQueue()
    outputs = { s: { needsOcr: true } }
    enqueue(q, 's')
    send(q, 's', 'FINISH')
    expect(deferredRunning(q)).toEqual(['ocr-s'])

    const ocr = q.getSnapshot().context.deferredRunning.get('ocr-s')!
    for (const page of ['p1', 'p2', 'p3']) ocr.send({ type: 'PAGE', chunks: chunk(page) })
    expect(deferredRunning(q)).toEqual(['ocr-s', 'embed-s'])
    expect(deferredQueued(q)).toEqual(['embed-s'])

    // A slot is free, but the item's embed job still runs: the next one waits.
    ocr.send({ type: 'FINISH' })
    expect(deferredRunning(q)).toEqual(['embed-s'])

    finishDeferred(q, 'embed-s')
    expect(deferredRunning(q)).toEqual(['embed-s'])
    expect(deferredQueued(q)).toEqual([])
  })
})

describe('indexingQueue — memory', () => {
  it('lets go of every finished machine, and of the text it read', () => {
    const q = startQueue()
    outputs = { a: { needsVectors: true, needsOcr: true } }
    enqueue(q, 'a')
    send(q, 'a', 'FINISH')
    expect(Object.keys(q.getSnapshot().children)).toEqual(['embed-a', 'ocr-a'])

    finishDeferred(q, 'embed-a')
    finishDeferred(q, 'ocr-a')
    expect(Object.keys(q.getSnapshot().children)).toEqual([])
  })
})
