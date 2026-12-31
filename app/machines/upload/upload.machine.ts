import {
  assign,
  setup,
  assertEvent,
  enqueueActions,
  sendTo,
  emit,
  raise,
} from 'xstate'
// The per-file actor lives in `reviset/`, not in this folder — the
// `upload/file.machine.ts` sibling was an unused draft and has been deleted.
import { fileMachine } from '../reviset/file.machine'
import { dbMachine } from '@/machines/db/db.machine'
import type {
  MediaFile,
  UploadManagerData,
  UploadManagerEmitted,
  UploadManagerEvents,
} from '@/types/machine.types'
import { config, mediafile, status, uploadProgress } from '@/schemas/machine.schemas'
import type { User } from '@/services/auth.types'
import { startFileHash } from '@/utils/file-hash'

/**
 * Files prepared in one go when slots are free: a file machine and its first
 * request each. The rest of the limit follows a page turn later, because
 * preparing all 100 at once is itself a stall on a slow computer.
 */
const STARTS_PER_TURN = 10

/** Starts more after the page has drawn. One timer, however many ask for it. */
const startNextTurn = [
  { type: 'upload.queues.pending.start' },
  { id: 'startWaitingFiles', delay: 0 },
] as const

type UploadCounts = UploadManagerData['counts']
const noFiles = Object.fromEntries(
  [...status.options, 'total'].map((name) => [name, 0])
) as UploadCounts

/** Made anew for every manager: its Map and Sets are changed in place. */
const initialData = (): UploadManagerData => ({
  config: {
    user: undefined as unknown as User & {
      bucket: string
      subscriptionId: string
      storagePlanId: string
      driveId: string
      rootId: string
    },
    // Same as the schema default, which `upload.config` writes over this value.
    maxConcurrentUploads: 100,
    maxFileSize: 10000000000,
  },
  mediaFiles: new Map(),
  fileActors: new Map(),
  queues: {
    active: new Set(),
    skipped: new Set(),
    completed: new Set(),
    pending: new Map(),
  },
  counts: noFiles,
  listed: { ids: [], failed: new Set(), counts: noFiles },
  error: undefined,
  isVisible: false,
  dismissed: new Set(),
})

const hasFailed = (file?: MediaFile) =>
  file?.status === 'failed' || file?.status === 'itemFailed'

/** Counts a file under its new status, and no longer under the one before. */
function recount(counts: UploadCounts, after?: MediaFile, before?: MediaFile): UploadCounts {
  const next = { ...counts }
  if (after) next[after.status]++
  if (before) next[before.status]--
  next.total += Number(Boolean(after)) - Number(Boolean(before))
  return next
}

/**
 * Stores a file's new record, and answers what else changed with it.
 *
 * Every event of every file comes through here, so nothing may walk or copy
 * the whole list: the Map is changed in place and the counts move by one.
 * Copying the Map and recounting 10,000 files per event held the page for
 * seconds at a time.
 *
 * @example
 * return putFile(context, { ...mediaFile, status: 'uploading' })
 */
function putFile(context: UploadManagerData, file: MediaFile): Partial<UploadManagerData> {
  const before = context.mediaFiles.get(file.id)
  context.mediaFiles.set(file.id, file)
  if (!before || before.status === file.status) return {}

  const counts = recount(context.counts, file, before)
  if (context.dismissed.has(file.id)) return { counts }
  const { ids, failed } = context.listed
  return {
    counts,
    listed: {
      ids,
      failed: hasFailed(file) ? new Set(failed).add(file.id) : failed,
      counts: recount(context.listed.counts, file, before),
    },
  }
}

const uploadMachine = setup({
  types: {
    context: {} as UploadManagerData,
    events: {} as UploadManagerEvents,
    emitted: {} as UploadManagerEmitted,
  },
  actors: {
    fileMachine,
    dbMachine,
  },
  actions: {
    updateConfig: enqueueActions(({ enqueue, context, event }) => {
      assertEvent(event, 'upload.config')
      // Never throw here: this machine is mounted on every page, and an error
      // stops the actor and crashes every component reading it. An account
      // with a field missing leaves uploads off (`useUpload` adds nothing
      // without a configured user); the layout tells the person.
      let parsedConfig = config.safeParse({
        ...event.config,
        user: event.config.user,
      })
      if (!parsedConfig.success) return
      enqueue.assign({
        config: {
          ...context.config,
          ...parsedConfig.data,
        },
      })
    }),
    addToSkippedQueue: enqueueActions(({ enqueue, context, event }) => {
      assertEvent(event, 'upload.add')
      let mediaFile = mediafile.parse(event.mediaFile)
      enqueue.assign({
        queues: {
          ...context.queues,
          skipped: context.queues.skipped.add(mediaFile?.id),
        },
      })
    }),
    /**
     * Lists files and puts them in the waiting line. Nothing is prepared for a
     * file here: its machine, its hash and its requests come with its slot
     * (`startWaitingFiles`), so adding 10,000 files costs 10,000 records.
     * They come from `toMediaFile`, so they are not parsed again.
     */
    addFiles: assign(({ context, event }) => {
      assertEvent(event, ['upload.add', 'upload.add.batch'])
      const added = event.type === 'upload.add' ? [event.mediaFile] : event.mediaFiles
      const ids: string[] = []
      const counts = { ...context.counts }
      const listedCounts = { ...context.listed.counts }
      for (const file of added) {
        const { id, status } = file
        if (context.mediaFiles.has(id)) continue
        context.mediaFiles.set(id, { ...file, ownerId: context.config?.user?.id })
        context.queues.pending.set(id, { skipQuotaCheck: event.skipQuotaCheck })
        for (const count of [counts, listedCounts]) {
          count[status]++
          count.total++
        }
        ids.push(id)
      }
      return {
        counts,
        listed: {
          ids: ids.reverse().concat(context.listed.ids),
          failed: context.listed.failed,
          counts: listedCounts,
        },
      }
    }),
    /**
     * Gives free slots to the files waiting longest, a few per page turn. This
     * is where a file gets everything it needs to upload: at most
     * `maxConcurrentUploads` files are ever prepared at once. A paused file is
     * passed over and keeps its place.
     */
    startWaitingFiles: enqueueActions(({ context, enqueue, self }) => {
      const parsed = config.safeParse(context.config)
      if (!parsed.success) return
      const { active, pending } = context.queues
      const free = parsed.data.maxConcurrentUploads! - active.size
      const starting: MediaFile[] = []
      for (const id of pending.keys()) {
        if (starting.length >= Math.min(free, STARTS_PER_TURN)) break
        const file = context.mediaFiles.get(id)!
        if (file.status === 'pending') starting.push(file)
      }
      if (starting.length === 0) return

      enqueue.assign(({ spawn }) => {
        const fileActors = new Map(context.fileActors)
        const nowActive = new Set(active)
        for (const mediaFile of starting) {
          const actor = spawn('fileMachine', {
            id: mediaFile.id,
            systemId: mediaFile.id,
            input: {
              user: context.config.user,
              manager: self,
              mediaFile,
              skipQuotaCheck: pending.get(mediaFile.id)?.skipQuotaCheck,
            },
          })
          //@ts-ignore - TypeScript is having trouble inferring the type of the actor here, so we use a type assertion to bypass it. We know that the actor will be of the correct type based on how we spawn it.
          fileActors.set(mediaFile.id, actor)
          nowActive.add(mediaFile.id)
          pending.delete(mediaFile.id)
        }
        return { fileActors, queues: { ...context.queues, active: nowActive } }
      })
      for (const { id, file } of starting) {
        // Off the main thread, and never waited for: the upload doesn't need it.
        enqueue(() => startFileHash(id, file))
        enqueue.sendTo(id, { type: 'start' })
      }
      if (free > starting.length && pending.size > starting.length) {
        enqueue.raise(...startNextTurn)
      }
    }),
    startNextTurn: raise(...startNextTurn),
    updateProgress: assign(({ context, event }) => {
      assertEvent(event, 'progress.change')
      let mediafileId = event.mediaFileId
      let mediaFile = uploadProgress.parse(event.progress)
      let mediafileToUpdate = context.mediaFiles.get(mediafileId)
      mediafileToUpdate!['progress'] = event.progress
      context.mediaFiles.set(mediafileId, mediafileToUpdate!)
      return context
    }),
    markAsAborted: assign(({ context, event }) => {
      assertEvent(event, 'upload.aborted')
      return putFile(context, mediafile.parse(event.mediaFile))
    }),
    /** Pauses, resumes or cancels a file that has no machine yet to tell. */
    changeWaitingFile: assign(
      ({ context, event }, params: { status: 'pending' | 'paused' | 'aborted' }) => {
        assertEvent(event, ['upload.abort', 'upload.pause', 'upload.resume'])
        if (params.status === 'aborted') context.queues.pending.delete(event.mediaFileId)
        return putFile(context, {
          ...context.mediaFiles.get(event.mediaFileId)!,
          status: params.status,
        })
      }
    ),
    /**
     * The file machine ended in `error` before its bytes were stored: the
     * quota check, the multipart create or the complete was refused. Keep the
     * reason so the panel can show it, and the progress this manager holds.
     */
    markAsFailed: assign(({ context, event }) => {
      assertEvent(event, 'upload.failed')
      let mediaFile = mediafile.parse(event.mediaFile)
      let current = context.mediaFiles.get(mediaFile.id)
      return putFile(context, {
        ...mediaFile,
        progress: current?.progress ?? mediaFile.progress,
        status: 'failed',
        error: event.error,
      })
    }),
    removeFromActiveQueue: assign(({ context, event }) => {
      assertEvent(event, ['upload.aborted', 'upload.done', 'upload.failed'])
      const mediaFile = mediafile.parse(event.mediaFile)
      const newActiveQueue = new Set(context.queues.active)
      newActiveQueue.delete(mediaFile.id)
      return {
        queues: {
          ...context.queues,
          active: newActiveQueue,
        },
      }
    }),
    removeFromUploads: enqueueActions(({ context, event, enqueue }) => {
      assertEvent(event, ['upload.aborted', 'upload.done', 'upload.failed'])
      const mediaFile = mediafile.parse(event.mediaFile)
      enqueue.stopChild(mediaFile.id)

      enqueue.assign({
        fileActors: new Map(
          [...context.fileActors.entries()].filter(
            ([id]) => id !== mediaFile.id
          )
        ),
      })
    }),
    sendAbortUpload: enqueueActions(({ event, enqueue }) => {
      assertEvent(event, 'upload.abort')
      enqueue.sendTo(event.mediaFileId, {
        type: 'abort',
      })
    }),
    sendPauseUpload: enqueueActions(({ event, enqueue }) => {
      assertEvent(event, 'upload.pause')
      enqueue.sendTo(event.mediaFileId, { type: 'pause' })
    }),
    sendResumeUpload: enqueueActions(({ event, enqueue }) => {
      assertEvent(event, 'upload.resume')
      enqueue.sendTo(event.mediaFileId, { type: 'resume' })
    }),
    markAsDone: assign(({ context, event }) => {
      assertEvent(event, 'upload.done')
      return putFile(context, mediafile.parse(event.mediaFile))
    }),
    /**
     * Pause and resume carry the file machine's own `mediaFile`, and that copy
     * has never held real progress: `@multipart.upload.progress` is forwarded
     * straight to this manager and stored only here, so the file machine's
     * `context.mediaFile.progress` sits at its initial 0 for the whole upload.
     * Replacing the record wholesale therefore snapped the bar back to 0 until
     * the next progress event arrived — the flicker on resume. Merge instead,
     * and keep the progress this manager already has.
     */
    markAsPaused: assign(({ context, event }) => {
      assertEvent(event, 'upload.paused')
      let mediaFile = mediafile.parse(event.mediaFile)
      let current = context.mediaFiles.get(mediaFile.id)
      return putFile(context, {
        ...mediaFile,
        progress: current?.progress ?? mediaFile.progress,
      })
    }),
    markAsResumed: assign(({ context, event }) => {
      assertEvent(event, 'upload.resumed')
      let mediaFile = mediafile.parse(event.mediaFile)
      let current = context.mediaFiles.get(mediaFile.id)
      return putFile(context, {
        ...mediaFile,
        progress: current?.progress ?? mediaFile.progress,
      })
    }),
    markAsStarted: assign(({ context, event }) => {
      assertEvent(event, 'upload.started')
      let mediafileToUpdate = mediafile.parse(
        context.mediaFiles.get(event.mediaFileId)
      )
      return putFile(context, { ...mediafileToUpdate, status: 'uploading' })
    }),
    sendEventToQueue: sendTo(
      'queue',
      ({ event }) => event // Cast to any because the event type might be broad
    ),
    toggleVisibility: assign(({ context }) => {
      return {
        ...context,
        isVisible: !context.isVisible,
      }
    }),
    /**
     * Hands the finished upload to a `dbMachine` of its own.
     *
     * Spawned rather than invoked, so that one file's failure cannot end the
     * queue — which is exactly what the promise actor this replaces did. It
     * ended its `catch` with `throw err`, and an unhandled rejection in a
     * spawned actor stops the parent: measured on XState 5.33, this machine
     * went from `active` to `error` and silently dropped every event after it,
     * so the first file that could not get a row cost the whole batch theirs.
     * `dbMachine` answers with an event on every path instead.
     */
    triggerItemCreation: enqueueActions(({ context, event, enqueue, self }) => {
      assertEvent(event, 'upload.done')
      const id = `create-item-${event.mediaFile.id}`

      enqueue.spawnChild('dbMachine', { id, input: { replayTo: self } })
      enqueue.sendTo(id, {
        type: '@db.item.create',
        mediaFile: event.mediaFile,
        user: context.config.user,
      })
    }),
    /** A row's machine has answered: without this, one stayed per uploaded file. */
    stopItemCreation: enqueueActions(({ event, enqueue }) => {
      assertEvent(event, ['upload.createItem.success', 'upload.createItem.error'])
      enqueue.stopChild(`create-item-${event.mediaFileId}`)
    }),
    markItemCreationError: assign(({ context, event }) => {
      assertEvent(event, 'upload.createItem.error')
      const mediaFile = context.mediaFiles.get(event.mediaFileId)
      if (!mediaFile) return {}
      return putFile(context, {
        ...mediaFile,
        // Leaving `status` at `done` is what made this silent: nothing in
        // the upload UI reads `error`, so a file with no row still rendered
        // as finished and the user had no way to know it was lost.
        status: 'itemFailed',
        error: event.error,
      })
    }),
    markAsItemCreated: enqueueActions(({ context, event, enqueue }) => {
      assertEvent(event, 'upload.createItem.success')
      const current = context.mediaFiles.get(event.mediaFileId)
      if (!current) return
      const mediaFile = { ...current, status: 'itemCreated' as const }
      enqueue.assign(putFile(context, mediaFile))
      enqueue.emit({ type: 'file.created', mediaFile })
    }),
    /**
     * Hands new rows to the pages listening (`useCreatedItems`), which insert
     * them instead of reloading the folder (tech-debt item 45). Emitted, not
     * kept: a page that mounts later loads them from its loader, and a
     * 10,000-file upload would otherwise hold every row in memory.
     */
    emitCreatedItems: emit(({ event }) => {
      assertEvent(event, ['upload.createItem.success', 'upload.items.created'])
      const items =
        event.type === 'upload.items.created'
          ? event.items
          : event.item
            ? [event.item]
            : []
      return { type: 'items.created' as const, items }
    }),
    dismissFile: assign(({ context, event }) => {
      assertEvent(event, 'upload.dismiss')
      const { mediaFileId } = event
      if (context.dismissed.has(mediaFileId)) return {}
      const { ids, failed, counts } = context.listed
      return {
        dismissed: new Set(context.dismissed).add(mediaFileId),
        listed: {
          ids: ids.filter((id) => id !== mediaFileId),
          failed: new Set([...failed].filter((id) => id !== mediaFileId)),
          counts: recount(counts, undefined, context.mediaFiles.get(mediaFileId)),
        },
      }
    }),
    setThumbnail: assign(({ context, event }) => {
      assertEvent(event, 'upload.thumbnail')
      const mediaFile = context.mediaFiles.get(event.mediaFileId)
      if (!mediaFile) return {}
      return putFile(context, { ...mediaFile, thumbnail: event.thumbnail })
    }),
  },
  guards: {
    /** Whether the file still waits for a slot: the manager handles it itself. */
    isWaiting: ({ context, event }) => {
      assertEvent(event, ['upload.abort', 'upload.pause', 'upload.resume'])
      return context.queues.pending.has(event.mediaFileId)
    },
    inActiveQueue: ({ context, event }) => {
      assertEvent(event, 'upload.add')
      let mediaFile = mediafile.parse(event.mediaFile)
      return context.queues.active.has(mediaFile.id)
    },
  },
}).createMachine({
  /** @xstate-layout N4IgpgJg5mDOIC5QFcAOAbA9gQwgYjS1wDoBjTAOwDMBLKAbQAYBdRUVTWGgFxsrZAAPRAGYAjADZiExgA4A7CMaKJAFlkAmeQBoQAT0RiNAX2O7COCGUrcATpnTowt4jQhO8qe1FtxYZAAtsChgmViQQDi5efgjhBCMpJVk1AFZJEQ0xSTFdAwQszWIFCQ1GDTUU+VNzDEtrCjsHJxc3DwsSbAAjTFtuMIEonj4KAXijeWL5WUZU1VVGGSyxVLzEMoViERTCxnnZbNUakA6rckb7R2dXdzACOpJUbGRYMAGIoZjRuMMK6VV5KoVrIAJxzVLpVb6QwgkFiYog0p7VQiQEiCQSY6nBpNK6tW73IhWXywZAAWzeLEGnGGsVA4yyxCymSUkgkslSs1kawSoKkCwkYhBciUiw0IixDzONkuLRu7SlxBJ5Mg73YNK+Y1+smKqlSiL17M0yh5YhmjGIcMF2whYhE9tSkqJONl1zad2xTxeqqpHw1Iy1CXtxSU8kBElSYfFHNN8lmxFUFSMqhBKLBCid9XOuLl7sJ9V8ZMwADdKeF1dEAz8EkLiGJVEsRHCAeJVKaZCDLejlBUIxoNLDMyRs678QrnQBHZBgaf+VBgCgQGghYi4CBqyL+ulCRApYiMOGpAeLVOycQ6aEJdKqBMN2bCyMc1KYswnRUj5pugnYtcbz5V+lEDDfdGFAsDwNA3JL3rM1LQhYU9kyYUsiHaULk-McPUVX8xHLTdK23eJhX3DQ5gWCphWmBtTRZBMI00WQDlkFMX1qZ0PzxeUsOdWAngAdwoP8t2+QCEg0HUUgkOMJCtI9mIvfIjC0S15EjeQIybdT5DEVCXQwrj8xIWBuGwPohIIkSdxrC0jwbIwzwqSMAVNMR40YyQU1hZiPN0jjc2-bCej6H08P-QjDDcp8hSY8phTbS8QSUYhI0RER9QkEQGyOV9sT8r9x3qYzTO4ELqQswM7Rvft1D1RMpPRBTdzS-dQScxhJD5Vi33YmV9LzbEIEoMsytpSzxki20QRi494vyDKRDrM9Uk0TS4xSXzes4-rFSXWAyRoWBYHM0aKsyODUrBfUtFmCQeVSVFpES58FGFe0gQ29CtoC9jfGwEqAEkSrJYhSVIUg-GOzVq1BJkQVIqatM0LJbsveYNCZRg0qTeRUxRDEPpzfLuKzX6AaB4hnHsWxIYAqzXPhCF7wyoFkhBRqEEyqRtMyxQEO09QCdHAzsW4AJyS6ChsBodAafCsSb3tO1sjtFIDjtHlSPhftOdit7ylkQW+u+rMsFeWWxtECFiiyZC+VZdn+xWBMxDRNQWwHEwcvfTb-IKkhKd6c3AzS1JraFfXUvah3MgtcNOXalMSl04saDAPjiACNwIAXQyrBTtPiG4TAoCgJwg+rAdJhxtQ40yGQD1m9YIXRgd0lRFmwXxr3nXz9OU64Lo-bz1P06Lkuy99CsTortniGrgFMYqUDUw1zkW6W8VlojPZTFfChMGz+AIlOEaodEgBaIUeXUhMEKPLQFHEuFDbxU-afiAcQIg7-63bBaOSkooMoAIjx2hfr7MAb85az3UmaLSQJAStQ1uJBa6JSiSFIjIPU4Drig3BodKBFsEDpHhK5JszEZCghSHMDWQoW5b1UqRe6ChHTdyzD7a4AdbCEMDCQusmMpp3ioRGRuBRK7JQUGrBsUlN7JxHjwmeGsgQ3itDMXsewZjVDYSQXuGcs4LgUaJMMq87RMnUI7FicwtFsXqLo-uNBB6QL9OVasKYq6MwhOiTIWgV6Xk1qHRBFjERWN3sYIAA */
  id: 'upload',
  type: 'parallel',
  context: initialData,
  on: {
    'upload.config': {
      actions: 'updateConfig',
    },
  },
  states: {
    controller: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            'progress.change': {
              actions: 'updateProgress',
            },
            'upload.abort': [
              {
                guard: 'isWaiting',
                actions: { type: 'changeWaitingFile', params: { status: 'aborted' } },
              },
              { actions: 'sendAbortUpload' },
            ],
            'upload.pause': [
              {
                guard: 'isWaiting',
                actions: { type: 'changeWaitingFile', params: { status: 'paused' } },
              },
              { actions: 'sendPauseUpload' },
            ],
            'upload.resume': [
              {
                // A slot may be free with only paused files left to take it.
                guard: 'isWaiting',
                actions: [
                  { type: 'changeWaitingFile', params: { status: 'pending' } },
                  'startWaitingFiles',
                ],
              },
              { actions: 'sendResumeUpload' },
            ],
            'upload.resumed': {
              actions: 'markAsResumed',
            },
            'upload.paused': {
              actions: 'markAsPaused',
            },
            'upload.remove': {
              actions: 'removeFromUploads',
            },
            'upload.queues.pending.start': {
              actions: 'startWaitingFiles',
            },
            'upload.add': [
              {
                guard: 'inActiveQueue',
                actions: 'addToSkippedQueue',
              },
              { actions: ['addFiles', 'startNextTurn'] },
            ],
            'upload.add.batch': {
              actions: ['addFiles', 'startNextTurn'],
            },
            'upload.aborted': {
              actions: [
                'removeFromActiveQueue',
                'markAsAborted',
                'removeFromUploads',
                'startWaitingFiles',
              ],
            },
            'upload.failed': {
              actions: [
                'markAsFailed',
                'removeFromActiveQueue',
                'removeFromUploads',
                'startWaitingFiles',
              ],
            },
            'upload.started': {
              actions: 'markAsStarted',
            },
            'upload.done': {
              actions: [
                'markAsDone',
                'removeFromActiveQueue',
                'removeFromUploads',
                'startWaitingFiles',
                'triggerItemCreation',
              ],
            },
            'upload.dismiss': {
              actions: 'dismissFile',
            },
            'upload.createItem.success': {
              actions: ['stopItemCreation', 'markAsItemCreated', 'emitCreatedItems'],
            },
            'upload.items.created': {
              actions: 'emitCreatedItems',
            },
            'upload.createItem.error': {
              actions: ['stopItemCreation', 'markItemCreationError'],
            },
            'upload.thumbnail': {
              actions: 'setThumbnail',
            },
            'upload.close': {
              target: 'success',
            },
            'upload.error': {
              target: 'error',
            },
          },
        },
        success: {
          entry: ({ context, event }) => {
            // Success entry
          },
        },
        error: {
          entry: ({ context, event }) => {
            // Error entry
          },
        },
      },
    },
    view: {
      initial: 'hidden',
      states: {
        hidden: {
          exit: 'toggleVisibility',
          on: {
            'upload.view.toggle': 'visible',
          },
        },
        visible: {
          exit: 'toggleVisibility',
          on: { 'upload.view.toggle': 'hidden' },
        },
      },
    },
  },
})

export { uploadMachine }
