// legacy: pending removal — replaced by `app/ai/features/caption/`, which uploads use by
// default. Runs only when the `stashly:ai-registry` switch says so (`-caption` or `none`),
// until the owner approves deleting this file.
/**
 * Captions one uploaded image and saves the caption as its description.
 *
 * ```
 * captioning ──→ savingCaption ⇄ waitingToRetrySave ──→ captioned | kept
 *     ├─ can't caption here, or too little said ──────→ skipped
 *     └─ model or decode broke, save gave up ──────────→ failed
 * ```
 *
 * The caption model is Florence-2 in its own worker (`caption.ai.ts`). The
 * server writes the caption into `Item.description` only when that is empty,
 * and indexes it as passages labelled "AI description"; those passages are
 * handed out through `captionChunks` for `embed.machine`, so this machine
 * makes no vectors of its own. It runs in the indexing queue's deferred lane,
 * once uploads are idle.
 *
 * Only the save retries (twice, 800 ms apart), like every server write in
 * indexing; a model that fails once won't on a second try.
 */
import { setup, assign, emit } from 'xstate'
import type { CaptionResult } from '@/workers/caption.ai'
import { captionImageInBrowser, saveCaptionToServer } from './indexing.actors'
import { MAX_ATTEMPTS, RETRY_DELAY_MS, errorOf, outputOf } from './indexing-item.machine'
import type {
  CaptionContext,
  CaptionEmitted,
  CaptionInput,
  CaptionOutcome,
  CaptionOutput,
  SearchChunkDraft,
} from './indexing.types'

type SaveResult = { saved: boolean; chunks: SearchChunkDraft[] }

export const captionMachine = setup({
  types: {
    context: {} as CaptionContext,
    input: {} as CaptionInput,
    output: {} as CaptionOutput,
    emitted: {} as CaptionEmitted,
  },

  actors: {
    captionImageInBrowser,
    saveCaptionToServer,
  },

  delays: {
    /** See `RETRY_DELAY_MS`. */
    retryDelay: RETRY_DELAY_MS,
  },

  guards: {
    /** The model wrote a caption worth keeping. */
    hasCaption: ({ event }) => {
      const result = outputOf<CaptionResult>(event)
      return result.status === 'captioned' && result.caption !== null
    },
    /** The server wrote the caption (the description was empty). */
    wasSaved: ({ event }) => outputOf<SaveResult>(event).saved,
    /** The save still has retries left. */
    canRetry: ({ context }) => context.attempts < MAX_ATTEMPTS,
  },

  actions: {
    storeCaption: assign(({ event }) => {
      const result = outputOf<CaptionResult>(event)
      return result.status === 'captioned'
        ? { caption: result.caption, durationMs: result.totalMs }
        : {}
    }),
    /** Hands the saved caption's passages to the queue, which embeds them. */
    announceCaptionChunks: emit(({ context, event }) => ({
      type: 'captionChunks' as const,
      itemId: context.itemId,
      chunks: outputOf<SaveResult>(event).chunks,
    })),
    countAttempt: assign(({ context }) => ({ attempts: context.attempts + 1 })),
    storeFailureReason: assign({
      failureReason: ({ event }) => errorOf(event),
    }),
    announceFailure: emit(({ context }) => ({
      type: 'failed' as const,
      itemId: context.itemId,
      reason: context.failureReason ?? 'unknown',
    })),
    recordOutcome: assign((_, params: { outcome: CaptionOutcome }) => ({
      outcome: params.outcome,
    })),
  },
}).createMachine({
  id: 'caption',
  description:
    'Captions one uploaded image with the browser caption model and saves the caption as its description, unless it already has one.',
  context: ({ input }) => ({
    itemId: input.itemId,
    file: input.file,
    caption: null,
    durationMs: null,
    attempts: 0,
    failureReason: null,
    outcome: null,
  }),
  output: ({ context }) => ({
    itemId: context.itemId,
    outcome: context.outcome ?? 'failed',
  }),
  initial: 'captioning',

  states: {
    captioning: {
      description:
        'Runs Florence-2 on the image in the caption worker, through the shared WebGPU queue (ai-queue.ts) at background priority. About 1.6 s per image once the model is loaded.',
      invoke: {
        src: 'captionImageInBrowser',
        input: ({ context }) => ({ file: context.file }),
        onDone: [
          { guard: 'hasCaption', target: 'savingCaption', actions: 'storeCaption' },
          { target: 'skipped' },
        ],
        onError: { target: 'failed', actions: 'storeFailureReason' },
      },
    },

    savingCaption: {
      description:
        "POST /api/items save_image_caption. Writes the caption into the item's description only if that is empty, and indexes it as AI description passages.",
      invoke: {
        src: 'saveCaptionToServer',
        input: ({ context }) => ({
          itemId: context.itemId,
          caption: context.caption!,
          durationMs: context.durationMs,
        }),
        onDone: [
          { guard: 'wasSaved', target: 'captioned', actions: 'announceCaptionChunks' },
          { target: 'kept' },
        ],
        onError: [
          { guard: 'canRetry', target: 'waitingToRetrySave', actions: 'countAttempt' },
          { target: 'failed', actions: 'storeFailureReason' },
        ],
      },
    },

    waitingToRetrySave: {
      description: 'The caption save failed; waits 800 ms and tries again.',
      after: { retryDelay: 'savingCaption' },
    },

    captioned: {
      description: "The caption is the item's description and is indexed for search.",
      type: 'final',
      entry: { type: 'recordOutcome', params: { outcome: 'captioned' } },
    },

    kept: {
      description: 'The item already had a description, which a caption never overwrites.',
      type: 'final',
      entry: { type: 'recordOutcome', params: { outcome: 'kept' } },
    },

    skipped: {
      description:
        "Nothing to save: this browser has no WebGPU shader-f16, or the model said too little to keep. The image stays findable by name.",
      type: 'final',
      entry: { type: 'recordOutcome', params: { outcome: 'skipped' } },
    },

    failed: {
      description:
        'The model, the image decode or the save broke. The image stays findable by name. Logged by the queue.',
      type: 'final',
      entry: [{ type: 'recordOutcome', params: { outcome: 'failed' } }, 'announceFailure'],
    },
  },
})
