/**
 * Runs one AI feature on one uploaded file. The same machine runs every
 * feature: what differs is the `run` function the feature supplies.
 *
 * ```
 * running ──→ done
 *    │  └─ each emitChunks(...) → emits chunks (the queue embeds them)
 *    └─────→ failed
 * ```
 *
 * No retry here: a feature retries its own server writes inside `run` and a
 * model that failed once won't on a second try. Spawned by
 * `indexing-queue.machine.ts` in the deferred lane. Reports with `emit` so it
 * can be tested as a root actor.
 */
import { setup, assign, emit, fromPromise } from 'xstate'
import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'
import { toFeatureResult, type AiFeature, type AiTrigger } from './feature'

/** One feature's run on one file. */
export interface FeatureJob {
  feature: AiFeature
  itemId: string
  file: File
  needsOcr: boolean
  trigger: AiTrigger
  /** Called once with the output when the run ends (for a button waiting on it). */
  onDone?: (output: FeatureOutput) => void
}

export interface FeatureContext {
  job: FeatureJob
  /** The feature's own outcome name; null until it ends. */
  outcome: string | null
  /** What `run` returned alongside the outcome, for whoever started it. */
  data: unknown
  failureReason: string | null
}

export interface FeatureOutput {
  itemId: string
  featureId: string
  outcome: string
  data?: unknown
  /** Why it ended `failed`; undefined otherwise. */
  failureReason?: string
}

export type FeatureEvent = { type: 'chunksReady'; chunks: SearchChunkDraft[] }

export type FeatureEmitted =
  /** The feature saved passages; they need vectors from `embed.machine`. */
  | { type: 'chunks'; itemId: string; chunks: SearchChunkDraft[] }
  /** The feature threw; `reason` is for the console. */
  | { type: 'failed'; itemId: string; featureId: string; reason: string }

/** Calls the feature's `run` with an abort signal and a way to hand out chunks. */
export const runFeature = fromPromise<
  { outcome: string; data?: unknown },
  { job: FeatureJob; onChunks: (chunks: SearchChunkDraft[]) => void }
>(async ({ input, signal }) =>
  toFeatureResult(
    await input.job.feature.run({
      itemId: input.job.itemId,
      file: input.job.file,
      needsOcr: input.job.needsOcr,
      trigger: input.job.trigger,
      signal,
      emitChunks: input.onChunks,
    })
  )
)

const errorOf = (event: unknown) => {
  const error = (event as { error?: unknown }).error
  return error instanceof Error ? error.message : String(error)
}

export const featureMachine = setup({
  types: {
    context: {} as FeatureContext,
    input: {} as FeatureJob,
    output: {} as FeatureOutput,
    events: {} as FeatureEvent,
    emitted: {} as FeatureEmitted,
  },

  actors: { runFeature },

  actions: {
    /** Hands a saved batch of passages to the queue, which embeds them. */
    announceChunks: emit(({ context, event }) => ({
      type: 'chunks' as const,
      itemId: context.job.itemId,
      chunks: (event as FeatureEvent).chunks,
    })),
    storeOutcome: assign(({ event }) => {
      const { outcome, data } = (event as unknown as {
        output: { outcome: string; data?: unknown }
      }).output
      return { outcome, data }
    }),
    storeFailureReason: assign({
      failureReason: ({ event }) => errorOf(event),
    }),
    announceFailure: emit(({ context }) => ({
      type: 'failed' as const,
      itemId: context.job.itemId,
      featureId: context.job.feature.id,
      reason: context.failureReason ?? 'unknown',
    })),
  },
}).createMachine({
  id: 'aiFeature',
  description:
    'Runs one AI feature (caption, OCR, ...) on one uploaded file and hands any saved passages out to be embedded.',
  context: ({ input }) => ({
    job: input,
    outcome: null,
    data: undefined,
    failureReason: null,
  }),
  output: ({ context }) => ({
    itemId: context.job.itemId,
    featureId: context.job.feature.id,
    outcome: context.outcome ?? 'failed',
    data: context.data,
    failureReason: context.failureReason ?? undefined,
  }),
  initial: 'running',

  states: {
    running: {
      description:
        "Runs the feature's own work. Passages it saves are handed out as it goes, so a long job (OCR, page by page) feeds the embedder before it ends.",
      invoke: {
        src: 'runFeature',
        input: ({ context, self }) => ({
          job: context.job,
          onChunks: (chunks) => self.send({ type: 'chunksReady', chunks }),
        }),
        onDone: { target: 'done', actions: 'storeOutcome' },
        onError: { target: 'failed', actions: 'storeFailureReason' },
      },
      on: {
        chunksReady: { actions: 'announceChunks' },
      },
    },

    done: {
      description:
        "The feature finished; its own outcome name (captioned, skipped, ...) is the machine's output.",
      type: 'final',
    },

    failed: {
      description:
        'The feature threw: a model that would not load, a decode or save that broke. The file stays indexed by name and text. Logged by the queue.',
      type: 'final',
      entry: 'announceFailure',
    },
  },
})
