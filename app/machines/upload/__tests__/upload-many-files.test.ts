import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActor, fromPromise, type Actor } from 'xstate'
import { uploadMachine } from '../upload.machine'
import { dbMachine } from '../../db/db.machine'
import { fileMachine } from '../../reviset/file.machine'
import type {
  CreateMultipartUploadInput,
  CreateMultipartUploadOutput,
} from '@/machines/multipart/s3.mulipart.utils'

/**
 * A huge drop. The manager used to start a machine for every file the moment it
 * was added, so 10,000 files froze the page for 42 s before a byte left
 * (measured in Chrome, 2026-12-31). A file now gets its machine only with its
 * slot; until then it waits in the manager, which shows, pauses and cancels it.
 *
 * S3 is replaced: `finish(id)` ends a file's create call, nothing else does.
 */
const user = {
  id: 'usr_many',
  createdAt: new Date(),
  updatedAt: new Date(),
  email: 'many-files@test.local',
  emailVerified: true,
  name: 'Many files',
  bucket: 'stashly-test',
  subscriptionId: 'sub_test',
  storagePlanId: 'plan_test',
  driveId: 'drv_test',
  rootId: 'item_root',
}

function mediaFile(id: string) {
  return {
    id,
    key: `item_root/${id}/${id}.md`,
    uploadPath: `item_root/${id}.md`,
    file: new File(['x'], `${id}.md`, { type: 'text/markdown' }),
    status: 'pending' as const,
    progress: {
      percentage: 0,
      timeLeft: { hours: 0, minutes: 0, seconds: 0 },
      speed: { value: 0, unit: 'KB/s' as const },
    },
  }
}

let actor: Actor<typeof uploadMachine>
afterEach(() => actor.stop())

/** A manager whose files stop at their create call, in the order they started. */
function startManager(maxConcurrentUploads?: number) {
  const started: string[] = []
  const refuse = new Map<string, () => void>()
  const machine = uploadMachine.provide({
    actors: {
      fileMachine: fileMachine.provide({
        actors: {
          createMultipartUpload: fromPromise<CreateMultipartUploadOutput, CreateMultipartUploadInput>(({ input }) => {
            const id = input.key.split('/')[1]
            started.push(id)
            return new Promise((_, reject) => refuse.set(id, () => reject(new Error('refused'))))
          }),
        },
      }),
      // Rows are never asked for from a server here: a file's row is reported by the test.
      dbMachine: dbMachine.provide({ actors: { hash: fromPromise<{ hash?: string }, { mediaFileId: string }>(() => new Promise(() => {})) } }),
    },
  })
  actor = createActor(machine).start()
  // eslint-disable-next-line no-restricted-syntax -- partial event or config, only the fields this case reads
  actor.send({ type: 'upload.config', config: { user, maxConcurrentUploads } } as any)
  const add = (...ids: string[]) => {
    for (const id of ids) actor.send({ type: 'upload.add', mediaFile: mediaFile(id), skipQuotaCheck: true })
  }
  const status = (id: string) => actor.getSnapshot().context.mediaFiles.get(id)?.status
  /** Ends a file that holds a slot: its create is refused, which frees the slot. */
  const end = async (id: string) => {
    await vi.waitFor(() => expect(refuse.has(id)).toBe(true))
    refuse.get(id)!()
    await vi.waitFor(() => expect(status(id)).toBe('failed'))
  }
  return { started, add, status, end }
}

describe('10,000 files added at once', () => {
  it('prepares no more than the 100 that may upload, and still lists every file', async () => {
    const { started, add } = startManager()
    add(...Array.from({ length: 10_000 }, (_, i) => `f${i}`))
    expect(Object.keys(actor.getSnapshot().children).length).toBeLessThanOrEqual(100)

    await vi.waitFor(() => expect(started).toHaveLength(100))
    expect(started).toEqual(Array.from({ length: 100 }, (_, i) => `f${i}`))
    const { mediaFiles, queues } = actor.getSnapshot().context
    expect(mediaFiles.size).toBe(10_000)
    expect(queues.active.size).toBe(100)
    expect(Object.keys(actor.getSnapshot().children)).toHaveLength(100)
  }, 60_000)
})

/**
 * The panel and the thumbnail runner read these instead of walking every file
 * on every event, so they have to match what the files themselves say.
 */
describe('the counts the manager keeps', () => {
  /** The same answers the slow way, from the files. */
  function counted() {
    const { mediaFiles, dismissed } = actor.getSnapshot().context
    const count = (files: { status: string }[]) => {
      const counts: Record<string, number> = { total: files.length }
      for (const { status } of files) counts[status] = (counts[status] ?? 0) + 1
      return counts
    }
    const all = [...mediaFiles.values()]
    const shown = all.filter((f) => !dismissed.has(f.id))
    return {
      all: count(all),
      shown: count(shown),
      ids: shown.map((f) => f.id).reverse(),
      failed: shown.filter((f) => f.status === 'failed' || f.status === 'itemFailed').map((f) => f.id),
    }
  }
  const nonZero = (counts: Record<string, number>) => Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0))
  const check = (after: string) => {
    const { counts, listed } = actor.getSnapshot().context
    const expected = counted()
    expect(nonZero(counts), after).toEqual(expected.all)
    expect(nonZero(listed.counts), after).toEqual(expected.shown)
    expect(listed.ids, after).toEqual(expected.ids)
    expect([...listed.failed], after).toEqual(expected.failed)
  }

  it('match the files after every kind of change', async () => {
    const { add, end } = startManager(2)
    add('a', 'b')
    actor.send({ type: 'upload.add.batch', mediaFiles: ['c', 'd', 'e', 'f'].map(mediaFile), skipQuotaCheck: true })
    check('adding')
    actor.send({ type: 'upload.pause', mediaFileId: 'e' })
    check('pausing')
    actor.send({ type: 'upload.abort', mediaFileId: 'f' })
    check('cancelling')
    await end('a')
    check('failing')
    actor.send({ type: 'upload.started', mediaFileId: 'b' })
    check('starting')
    actor.send({ type: 'upload.done', mediaFile: { ...mediaFile('b'), status: 'done' } })
    check('uploading the last byte')
    actor.send({ type: 'upload.dismiss', mediaFileId: 'b' })
    check('dismissing')
    actor.send({ type: 'upload.createItem.success', mediaFileId: 'b' })
    check('writing the row of a dismissed file')
    actor.send({ type: 'upload.done', mediaFile: { ...mediaFile('c'), status: 'done' } })
    actor.send({ type: 'upload.createItem.error', mediaFileId: 'c', error: 'no row' })
    check('a refused row')
    actor.send({ type: 'upload.dismiss', mediaFileId: 'a' })
    check('dismissing a failed file')
  })
})

describe('a file still waiting for its turn', () => {
  it('is cancelled at once, and never starts', async () => {
    const { started, add, status, end } = startManager(1)
    add('first', 'second', 'third')
    actor.send({ type: 'upload.abort', mediaFileId: 'second' })
    expect(status('second')).toBe('aborted')

    await end('first')
    await vi.waitFor(() => expect(started).toContain('third'))
    expect(started).toEqual(['first', 'third'])
  })

  it('is passed over while paused, and takes its place again when resumed', async () => {
    const { started, add, status, end } = startManager(1)
    add('first', 'second', 'third', 'fourth')
    actor.send({ type: 'upload.pause', mediaFileId: 'second' })
    expect(status('second')).toBe('paused')

    await end('first')
    await vi.waitFor(() => expect(started).toEqual(['first', 'third']))
    actor.send({ type: 'upload.resume', mediaFileId: 'second' })
    expect(status('second')).toBe('pending')

    await end('third')
    await vi.waitFor(() => expect(started).toEqual(['first', 'third', 'second']))
  })

  it('starts at once when resumed while a slot is free', async () => {
    const { started, add, end } = startManager(1)
    add('first', 'second')
    actor.send({ type: 'upload.pause', mediaFileId: 'second' })
    await end('first')
    expect(started).toEqual(['first'])
    actor.send({ type: 'upload.resume', mediaFileId: 'second' })
    await vi.waitFor(() => expect(started).toEqual(['first', 'second']))
  })
})

describe('a file whose row was written', () => {
  it('is handed over once, and leaves no machine behind', () => {
    const { add } = startManager(1)
    add('first')
    actor.send({ type: 'upload.done', mediaFile: { ...mediaFile('first'), status: 'done' } })
    expect(Object.keys(actor.getSnapshot().children)).toEqual(['create-item-first'])
    const handedOver: string[] = []
    actor.on('file.created', ({ mediaFile }) => handedOver.push(`${mediaFile.id} ${mediaFile.status}`))
    actor.send({ type: 'upload.createItem.success', mediaFileId: 'first' })
    expect(Object.keys(actor.getSnapshot().children)).toEqual([])
    expect(handedOver).toEqual(['first itemCreated'])
  })
})
