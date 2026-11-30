/**
 * Caption machine tests.
 *
 * Both actors are stubbed, so these check which ending each answer lands in,
 * that a saved caption's passages are handed out for embedding, and that only
 * the save retries — not the caption model or the server, which have their
 * own coverage (`caption-text.test.ts`, `search-index-access.test.ts`).
 */
import { describe, it, expect } from 'vitest'
import { createActor, fromPromise, toPromise } from 'xstate'
import { captionMachine } from '../caption.machine'
import type { CaptionResult } from '@/workers/caption.ai'
import type { SearchChunkDraft } from '../indexing.types'

const image = () => new File(['x'], 'photo.jpg', { type: 'image/jpeg' })

const captioned = (caption: string | null): CaptionResult => ({
  status: 'captioned',
  caption,
  raw: caption ?? '',
  timing: { decodeMs: 10, prepareMs: 20, generateMs: 1500, outputTokens: 40 },
  totalMs: 1617,
})

type SaveInput = { itemId: string; caption: string; durationMs: number | null }
type SaveResult = { saved: boolean; chunks: SearchChunkDraft[] }

function start(
  caption: () => Promise<CaptionResult>,
  save: (input: SaveInput) => Promise<SaveResult> = async () => ({ saved: true, chunks: [] }),
) {
  const chunks: SearchChunkDraft[][] = []
  const failures: string[] = []
  const saves: SaveInput[] = []
  const saveStub = fromPromise(({ input }) => {
    saves.push(input as SaveInput)
    return save(input as SaveInput)
  })
  const actor = createActor(
    captionMachine.provide({
      actors: {
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        captionImageInBrowser: fromPromise(caption) as any,
        // eslint-disable-next-line no-restricted-syntax -- test stub standing in for a child machine or actor, only the events this test sends exist
        saveCaptionToServer: saveStub as any,
      },
      delays: { retryDelay: 0 },
    }),
    { input: { itemId: 'i1', file: image() } },
  )
  actor.on('captionChunks', (e) => chunks.push(e.chunks))
  actor.on('failed', (e) => failures.push(e.reason))
  actor.start()
  return { actor, chunks, failures, saves }
}

describe('captionMachine', () => {
  it('saves the caption with its duration, hands out its passages, ends captioned', async () => {
    const passage = [{ id: 'c1', content: 'A boy sitting on a rock.' }]
    const { actor, chunks, saves } = start(
      async () => captioned('A boy sitting on a rock.'),
      async () => ({ saved: true, chunks: passage }),
    )
    expect(await toPromise(actor)).toEqual({ itemId: 'i1', outcome: 'captioned' })
    expect(saves).toEqual([{ itemId: 'i1', caption: 'A boy sitting on a rock.', durationMs: 1617 }])
    expect(chunks).toEqual([passage])
  })

  it('ends kept, embedding nothing, when the item already had a description', async () => {
    const { actor, chunks } = start(
      async () => captioned('A boy sitting on a rock.'),
      async () => ({ saved: false, chunks: [] }),
    )
    expect((await toPromise(actor)).outcome).toBe('kept')
    expect(chunks).toEqual([])
  })

  it('ends skipped, saving nothing, when this browser cannot caption', async () => {
    const { actor, saves } = start(async () => ({ status: 'unavailable', reason: 'no-shader-f16' }))
    expect((await toPromise(actor)).outcome).toBe('skipped')
    expect(saves).toEqual([])
  })

  it('ends skipped when the model said too little to keep', async () => {
    const { actor, saves } = start(async () => captioned(null))
    expect((await toPromise(actor)).outcome).toBe('skipped')
    expect(saves).toEqual([])
  })

  it('ends failed and announces it when the model breaks, without retrying it', async () => {
    let calls = 0
    const { actor, failures } = start(async () => {
      calls++
      throw new Error('[Device] is lost.')
    })
    expect((await toPromise(actor)).outcome).toBe('failed')
    expect(failures).toEqual(['[Device] is lost.'])
    expect(calls).toBe(1)
  })

  it('retries the save twice, then ends failed', async () => {
    const { actor, saves, failures } = start(
      async () => captioned('A boy sitting on a rock.'),
      async () => {
        throw new Error('save caption failed: 503')
      },
    )
    expect((await toPromise(actor)).outcome).toBe('failed')
    expect(saves).toHaveLength(3)
    expect(failures).toEqual(['save caption failed: 503'])
  })

  it('recovers when a retried save succeeds', async () => {
    let calls = 0
    const { actor } = start(
      async () => captioned('A boy sitting on a rock.'),
      async () => {
        if (++calls === 1) throw new Error('save caption failed: 503')
        return { saved: true, chunks: [] }
      },
    )
    expect((await toPromise(actor)).outcome).toBe('captioned')
  })
})
