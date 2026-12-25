import {
  assign,
  setup,
  assertEvent,
  enqueueActions,
  and,
  not,
  sendTo,
  emit,
} from 'xstate'
// The per-file actor lives in `reviset/`, not in this folder — the
// `upload/file.machine.ts` sibling was an unused draft and has been deleted.
import { fileMachine } from '../reviset/file.machine'
import { dbMachine } from '@/machines/db/db.machine'
import type {
  UploadManagerData,
  UploadManagerEmitted,
  UploadManagerEvents,
} from '@/types/machine.types'
import { config, mediafile, uploadProgress } from '@/schemas/machine.schemas'
import type { User } from '@/services/auth.types'

let initialData: UploadManagerData = {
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
  error: undefined,
  isVisible: false,
  dismissed: new Set(),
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
    addToPendingQueue: enqueueActions(({ enqueue, context, event }) => {
      assertEvent(event, 'upload.queues.pending.add')
      let mediaFile = mediafile.parse(event.mediaFile)
      enqueue.assign({
        queues: {
          ...context.queues,
          pending: context.queues.pending.set(mediaFile.id, mediaFile),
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
    spawnAndAssign: enqueueActions(({ context, event, enqueue, self }) => {
      assertEvent(event, 'upload.spawn')
      let mediaFile = mediafile.safeParse(event.mediaFile)
      if (mediaFile.success) {
        enqueue.assign(({ spawn }) => {
          let actor = spawn('fileMachine', {
            id: mediaFile.data.id,
            systemId: mediaFile.data.id,
            input: {
              user: context.config.user,
              manager: self,
              mediaFile: mediaFile.data,
              skipQuotaCheck: event.skipQuotaCheck,
            },
          })
          //@ts-ignore - TypeScript is having trouble inferring the type of the actor here, so we use a type assertion to bypass it. We know that the actor will be of the correct type based on how we spawn it.
          let actors = context.fileActors.set(mediaFile.data.id, actor)
          return { fileActors: actors }
        })
        enqueue.raise({
          type: 'upload.start',
          mediaFile: mediaFile.data,
        })
      } else {
        enqueue.assign({
          error: mediaFile.error.message,
        })
      }
    }),
    addFile: enqueueActions(({ context, event, enqueue }) => {
      assertEvent(event, 'upload.add')
      let mediaFile = mediafile.parse({
        ...event.mediaFile,
        ownerId: context.config?.user?.id,
      })
      let mediaFiles = context.mediaFiles.set(mediaFile.id, mediaFile)
      enqueue.assign({ mediaFiles })
      enqueue.raise({
        type: 'upload.spawn',
        mediaFile: event.mediaFile,
        skipQuotaCheck: event.skipQuotaCheck,
      })
    }),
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
      let mediaFile = mediafile.parse(event.mediaFile)
      let mediaFiles = context.mediaFiles.set(mediaFile.id, mediaFile)
      return {
        mediaFiles,
      }
    }),
    addToActiveQueue: enqueueActions(({ context, event, enqueue }) => {
      assertEvent(event, 'upload.start')
      let mediaFile = mediafile.parse(event.mediaFile)
      enqueue.assign({
        queues: {
          ...context.queues,
          active: context.queues.active.add(mediaFile.id),
        },
      })
    }),
    uploadPendingFiles: enqueueActions(({ context, enqueue, check }) => {
      // A file stays 'pending' until its multipart create returns, while it
      // already holds a slot. Left in, those came first (added earlier),
      // `upload.start` refused them as already active, and the slot went
      // unused, so a large batch ran far below the limit.
      let pendingFiles = Array.from(context.mediaFiles.values()).filter(
        (file) =>
          file.status === 'pending' && !context.queues.active.has(file.id)
      )
      if (pendingFiles.length > 0) {
        // The guard ensures config is valid, so we can parse without safeParse here.
        const parsedConfig = config.parse(context.config)
        let slotLeft =
          parsedConfig.maxConcurrentUploads! - context.queues.active.size
        const filesToStart = pendingFiles.slice(0, slotLeft)
        for (const mediaFile of filesToStart) {
          enqueue.raise({
            type: 'upload.start',
            mediaFile,
          })
        }
      }
    }),
    /**
     * The file machine ended in `error` before its bytes were stored: the
     * quota check, the multipart create or the complete was refused. Keep the
     * reason so the panel can show it, and the progress this manager holds.
     */
    markAsFailed: assign(({ context, event }) => {
      assertEvent(event, 'upload.failed')
      let mediaFile = mediafile.parse(event.mediaFile)
      let current = context.mediaFiles.get(mediaFile.id)
      return {
        mediaFiles: new Map(context.mediaFiles).set(mediaFile.id, {
          ...mediaFile,
          progress: current?.progress ?? mediaFile.progress,
          status: 'failed' as const,
          error: event.error,
        }),
      }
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
    sendStartUpload: sendTo(
      ({ event }) => {
        assertEvent(event, 'upload.start')
        let mediaFile = mediafile.parse(event.mediaFile)
        return mediaFile.id
      },
      { type: 'start' }
    ),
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
      let mediaFile = mediafile.parse(event.mediaFile)
      let mediaFiles = context.mediaFiles.set(mediaFile.id, mediaFile)
      return {
        mediaFiles,
      }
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
      let mediaFiles = new Map(context.mediaFiles).set(mediaFile.id, {
        ...mediaFile,
        progress: current?.progress ?? mediaFile.progress,
      })
      return {
        mediaFiles,
      }
    }),
    markAsResumed: assign(({ context, event }) => {
      assertEvent(event, 'upload.resumed')
      let mediaFile = mediafile.parse(event.mediaFile)
      let current = context.mediaFiles.get(mediaFile.id)
      let mediaFiles = new Map(context.mediaFiles).set(mediaFile.id, {
        ...mediaFile,
        progress: current?.progress ?? mediaFile.progress,
      })
      return {
        mediaFiles,
      }
    }),
    markAsStarted: assign(({ context, event }) => {
      assertEvent(event, 'upload.started')
      let mediafileToUpdate = mediafile.parse(
        context.mediaFiles.get(event.mediaFileId)
      )
      let mediaFiles = context.mediaFiles.set(event.mediaFileId, {
        ...mediafileToUpdate,
        status: 'uploading',
      })
      return {
        mediaFiles,
      }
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
    markItemCreationError: assign(({ context, event }) => {
      assertEvent(event, 'upload.createItem.error')
      const mediaFile = context.mediaFiles.get(event.mediaFileId)
      if (!mediaFile) return {}
      return {
        mediaFiles: new Map(context.mediaFiles).set(event.mediaFileId, {
          ...mediaFile,
          // Leaving `status` at `done` is what made this silent: nothing in
          // the upload UI reads `error`, so a file with no row still rendered
          // as finished and the user had no way to know it was lost.
          status: 'itemFailed' as const,
          error: event.error,
        }),
      }
    }),
    markAsItemCreated: assign(({ context, event }) => {
      assertEvent(event, 'upload.createItem.success')
      const mediaFile = context.mediaFiles.get(event.mediaFileId)
      if (!mediaFile) return {}
      return {
        mediaFiles: new Map(context.mediaFiles).set(event.mediaFileId, {
          ...mediaFile,
          status: 'itemCreated' as const,
        }),
      }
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
      const dismissed = new Set(context.dismissed)
      dismissed.add(event.mediaFileId)
      return { dismissed }
    }),
    setThumbnail: assign(({ context, event }) => {
      assertEvent(event, 'upload.thumbnail')
      const mediaFile = context.mediaFiles.get(event.mediaFileId)
      if (!mediaFile) return {}
      return {
        mediaFiles: new Map(context.mediaFiles).set(event.mediaFileId, {
          ...mediaFile,
          thumbnail: event.thumbnail,
        }),
      }
    }),
  },
  guards: {
    concurrentLessThenMax: ({ context }) => {
      const parsedConfig = config.safeParse(context.config)
      if (!parsedConfig.success) {
        return false
      }
      return (
        context.queues.active.size < parsedConfig.data.maxConcurrentUploads!
      )
    },
    hasPendingUploads: ({ context }) =>
      Array.from(context.mediaFiles.values()).some(
        (mf) => mf.status === 'pending'
      ),
    inActiveQueue: ({ context, event }) => {
      assertEvent(event, ['upload.start', 'upload.add'])
      let mediaFile = mediafile.parse(event.mediaFile)
      return context.queues.active.has(mediaFile.id)
    },
  },
}).createMachine({
  /** @xstate-layout N4IgpgJg5mDOIC5QFcAOAbA9gQwgYjS1wDoBjTAOwDMBLKAbQAYBdRUVTWGgFxsrZAAPRAGYAjADZiExgA4A7CMaKJAFlkAmeQBoQAT0RiNAX2O7COCGUrcATpnTowt4jQhO8qe1FtxYZAAtsChgmViQQDi5efgjhBCMpJVk1AFZJEQ0xSTFdAwQszWIFCQ1GDTUU+VNzDEtrCjsHJxc3DwsSbAAjTFtuMIEonj4KAXijeWL5WUZU1VVGGSyxVLzEMoViERTCxnnZbNUakA6rckb7R2dXdzACOpJUbGRYMAGIoZjRuMMK6VV5KoVrIAJxzVLpVb6QwgkFiYog0p7VQiQEiCQSY6nBpNK6tW73IhWXywZAAWzeLEGnGGsVA4yyxCymSUkgkslSs1kawSoKkCwkYhBciUiw0IixDzONkuLRu7SlxBJ5Mg73YNK+Y1+smKqlSiL17M0yh5YhmjGIcMF2whYhE9tSkqJONl1zad2xTxeqqpHw1Iy1CXtxSU8kBElSYfFHNN8lmxFUFSMqhBKLBCid9XOuLl7sJ9V8ZMwADdKeF1dEAz8EkLiGJVEsRHCAeJVKaZCDLejlBUIxoNLDMyRs678QrnQBHZBgaf+VBgCgQGghYi4CBqyL+ulCRApYiMOGpAeLVOycQ6aEJdKqBMN2bCyMc1KYswnRUj5pugnYtcbz5V+lEDDfdGFAsDwNA3JL3rM1LQhYU9kyYUsiHaULk-McPUVX8xHLTdK23eJhX3DQ5gWCphWmBtTRZBMI00WQDlkFMX1qZ0PzxeUsOdWAngAdwoP8t2+QCEg0HUUgkOMJCtI9mIvfIjC0S15EjeQIybdT5DEVCXQwrj8xIWBuGwPohIIkSdxrC0jwbIwzwqSMAVNMR40YyQU1hZiPN0jjc2-bCej6H08P-QjDDcp8hSY8phTbS8QSUYhI0RER9QkEQGyOV9sT8r9x3qYzTO4ELqQswM7Rvft1D1RMpPRBTdzS-dQScxhJD5Vi33YmV9LzbEIEoMsytpSzxki20QRi494vyDKRDrM9Uk0TS4xSXzes4-rFSXWAyRoWBYHM0aKsyODUrBfUtFmCQeVSVFpES58FGFe0gQ29CtoC9jfGwEqAEkSrJYhSVIUg-GOzVq1BJkQVIqatM0LJbsveYNCZRg0qTeRUxRDEPpzfLuKzX6AaB4hnHsWxIYAqzXPhCF7wyoFkhBRqEEyqRtMyxQEO09QCdHAzsW4AJyS6ChsBodAafCsSb3tO1sjtFIDjtHlSPhftOdit7ylkQW+u+rMsFeWWxtECFiiyZC+VZdn+xWBMxDRNQWwHEwcvfTb-IKkhKd6c3AzS1JraFfXUvah3MgtcNOXalMSl04saDAPjiACNwIAXQyrBTtPiG4TAoCgJwg+rAdJhxtQ40yGQD1m9YIXRgd0lRFmwXxr3nXz9OU64Lo-bz1P06Lkuy99CsTortniGrgFMYqUDUw1zkW6W8VlojPZTFfChMGz+AIlOEaodEgBaIUeXUhMEKPLQFHEuFDbxU-afiAcQIg7-63bBaOSkooMoAIjx2hfr7MAb85az3UmaLSQJAStQ1uJBa6JSiSFIjIPU4Drig3BodKBFsEDpHhK5JszEZCghSHMDWQoW5b1UqRe6ChHTdyzD7a4AdbCEMDCQusmMpp3ioRGRuBRK7JQUGrBsUlN7JxHjwmeGsgQ3itDMXsewZjVDYSQXuGcs4LgUaJMMq87RMnUI7FicwtFsXqLo-uNBB6QL9OVasKYq6MwhOiTIWgV6Xk1qHRBFjERWN3sYIAA */
  id: 'upload',
  type: 'parallel',
  context: {
    ...initialData,
  },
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
            'upload.abort': {
              actions: 'sendAbortUpload',
            },
            'upload.pause': {
              actions: 'sendPauseUpload',
            },
            'upload.resume': {
              actions: 'sendResumeUpload',
            },
            'upload.resumed': {
              // A file resumed from `pendingPaused` goes back to `pending`, so
              // it needs a slot offered to it — otherwise it would sit there
              // until some other file finished and triggered a fill.
              actions: ['markAsResumed', 'uploadPendingFiles'],
            },
            'upload.paused': {
              actions: 'markAsPaused',
            },
            'upload.remove': {
              actions: 'removeFromUploads',
            },
            'upload.queues.pending.add': {
              actions: 'addToPendingQueue',
            },
            'upload.add': [
              {
                guard: 'inActiveQueue',
                actions: 'addToSkippedQueue',
              },
              { actions: 'addFile' },
            ],
            'upload.spawn': {
              actions: 'spawnAndAssign',
            },
            'upload.start': {
              guard: and(['concurrentLessThenMax', not('inActiveQueue')]),
              actions: ['addToActiveQueue', 'sendStartUpload'],
            },
            'upload.aborted': {
              actions: [
                'removeFromActiveQueue',
                'markAsAborted',
                'removeFromUploads',
                'uploadPendingFiles',
              ],
            },
            // Mark it failed before offering slots: `uploadPendingFiles` starts
            // every `pending` file, and this one was still `pending` here.
            'upload.failed': {
              actions: [
                'markAsFailed',
                'removeFromActiveQueue',
                'removeFromUploads',
                'uploadPendingFiles',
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
                'uploadPendingFiles',
                'triggerItemCreation',
              ],
            },
            'upload.dismiss': {
              actions: 'dismissFile',
            },
            'upload.createItem.success': {
              actions: ['markAsItemCreated', 'emitCreatedItems'],
            },
            'upload.items.created': {
              actions: 'emitCreatedItems',
            },
            'upload.createItem.error': {
              actions: 'markItemCreationError',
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
