/**
 * The contract every in-browser AI feature fulfils: one "Lego part" that the
 * indexing queue can run without knowing its name.
 *
 * A feature is a folder under `app/ai/features/<id>/` that exports one
 * `AiFeature` made with `defineAiFeature`. To add one, create the folder and
 * add one line to `registry.ts`. To remove one, delete both. Nothing else
 * (queue, machines, types) names a feature.
 *
 * See `app/ai/README.md`.
 */
import type { AiGates } from '@/machines/indexing/ai-gates'
import type { SearchChunkDraft } from '@/machines/indexing/indexing.types'
import type { AiBackfillFeatureId } from '@/types/api.types'
import { assertModel, type AiModel } from './models'

/**
 * What the queue knows about a file once its metadata step is done: the facts
 * a feature may use to decide whether it applies. A new fact a feature needs
 * is added here, once, and every feature can read it.
 */
export interface AiFeatureTarget {
  itemId: string
  /** The uploaded file, still in memory. */
  file: File
  /** A PDF with no text layer. */
  needsOcr: boolean
}

/**
 * Why a feature is running: automatically after an upload, because someone
 * pressed its button (`manual`), because the item is about to be shared
 * (`share`, see `AiFeature.share`), or on a file saved earlier while the app is
 * idle (`backfill`, see `AiFeature.backfill`). A feature may behave differently, e.g. a
 * manual run is explicit, so it can skip a cheap pre-check an upload would do.
 */
export type AiTrigger = 'upload' | 'manual' | 'share' | 'backfill'

/** What the runner hands to a feature's `run`. */
export interface AiFeatureRun extends AiFeatureTarget {
  trigger: AiTrigger
  /** Aborted when the queue stops the job. Pass it to every `fetch`. */
  signal: AbortSignal
  /**
   * Hands freshly saved passages to the embedder. Call it each time the server
   * returns chunks (once for a caption, once per page for OCR): the queue turns
   * them into an embed job, so a feature never makes vectors itself.
   */
  emitChunks: (chunks: SearchChunkDraft[]) => void
}

/**
 * What the runner hands to a feature's `share.run`. There is no `File`: the
 * upload may be long gone, so a share-time run works from what the server
 * stored (OCR pages, transcripts, search passages) or from results an earlier
 * upload-time run cached.
 */
export interface AiShareRun {
  itemId: string
  trigger: 'share'
  /**
   * Aborted when the share dialog closes. (Planned: also when a share-time
   * budget runs out. No budget exists yet.)
   */
  signal: AbortSignal
}

/**
 * How a run ended. `failed` is logged by the runner; the other names are the
 * feature's own (`captioned`, `kept`, `skipped`, ...) and only appear in logs
 * and tests.
 */
export type AiFeatureOutcome = string

/**
 * What `run` may return instead of a bare outcome name: the outcome plus
 * `data` for whoever started the run (a button showing the caption it made).
 * `data` stays in the browser; nothing else reads it.
 */
export interface AiFeatureResult {
  outcome: AiFeatureOutcome
  data?: unknown
}

/** Normalises what `run` returned to an `AiFeatureResult`. */
export function toFeatureResult(returned: AiFeatureOutcome | AiFeatureResult): AiFeatureResult {
  return typeof returned === 'string' ? { outcome: returned } : returned
}

export interface AiFeature {
  /** Unique, lower-case, dashes allowed (`caption`, `ocr`, `image-tags`). Becomes the job key prefix. */
  id: string
  /**
   * The AI & privacy switch that turns this feature off, by its key in
   * `AiGates`. Omit for a feature with no switch.
   */
  gate?: keyof AiGates
  /** Whether this feature should run for the file. Pure and synchronous. */
  appliesTo: (target: AiFeatureTarget) => boolean
  /**
   * Makes this feature a button: `label` is its text. Omit for a feature that
   * only runs after uploads. A manual run ignores the AI & privacy switch (the
   * person asked for it) but still needs `appliesTo`.
   */
  manual?: {
    label: string
    /** Hide the button once the item has a description (a caption never overwrites one). */
    onlyWithoutDescription?: boolean
    /** The line beside the button before it has run. Default: "No caption yet". */
    idleHint?: string
    /** The line beside the button after a run, from the run's `data`. Null shows `idleHint`. */
    doneHint?: (data: unknown) => string | null
    /**
     * What the button hands `run`: the image the stage is showing (the
     * default), or nothing for a feature that reads what the server stored
     * (`run` then gets an empty `File` carrying only the name and type).
     */
    input?: 'displayed-image' | 'none'
  }
  /**
   * Never queued after an upload: the feature runs only when someone presses
   * its button (needs `manual`). `selectFeatures` skips it; `manualFeatures`
   * and `shareFeatures` don't.
   */
  manualOnly?: boolean
  /**
   * Behind a developer switch, which `appliesTo` reads: its models stay out of
   * Settings, so nobody is offered a download for a feature they can't see.
   */
  preview?: boolean
  /**
   * Makes this feature run when the item is about to be shared, before the
   * link exists. Omit for a feature with nothing to say at share time. Gated
   * by `gate` like an upload run: opening a share dialog is not a request for AI.
   *
   * **Planned, not wired yet.** Nothing calls `share.run` or `shareFeatures`:
   * the share dialog runs Tripwire through `useTripwireScan`, which calls
   * `runTripwire` itself. Kept on purpose for when a second share-time feature
   * exists. Wiring the dialog to it first needs what the hook does and this
   * contract can't: a progress callback ("Scanning 3/15"), an exact-detectors-
   * only run when the switch is off (`shareFeatures` drops the feature
   * instead), and reading the stored result before scanning again.
   */
  share?: {
    run: (run: AiShareRun) => Promise<AiFeatureOutcome | AiFeatureResult>
  }
  /**
   * Makes this feature work through files saved earlier that it has no current
   * result for, one at a time while the app is idle (`backfill.ts`). Gated by
   * `gate` like an upload run. The server decides which files those are
   * (`BACKFILL_WORK` in `derived-artifact-actions.ts`).
   */
  backfill?: {
    id: AiBackfillFeatureId
    /** `file` is downloaded from storage; `none` for a feature that reads what the server stored. */
    input: 'file' | 'none'
    /**
     * The models a run uses, the embedder included when it saves passages. It
     * runs only where the WebGPU files of all of them are stored already: a
     * backfill never starts a download.
     */
    models: readonly AiModel[]
    /** Anything else that must hold before each file. */
    ready?: () => Promise<boolean>
  }
  /**
   * Every model this feature may load, each with its variants best first.
   * Declared so sizes can be shown before a download and every result traced
   * to a pinned file. Omit for a feature that runs no model.
   */
  models?: readonly AiModel[]
  /**
   * The work. May throw: the runner logs it and ends the job as `failed`.
   * Retry what is worth retrying (a server write) inside `run`; a model that
   * failed once won't on a second try.
   */
  run: (run: AiFeatureRun) => Promise<AiFeatureOutcome | AiFeatureResult>
}

const ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/**
 * Declares a feature. Returns it unchanged after checking its id and model
 * declarations, so a typo fails at import time instead of surfacing as a job
 * that never starts.
 *
 * @throws If the id is not lower-case letters, digits and single dashes, or a
 *   model declaration is not pinned and complete (`assertModel`).
 *
 * @example
 * export const captionFeature = defineAiFeature({
 *   id: 'caption',
 *   gate: 'caption',
 *   appliesTo: ({ file }) => isCaptionableImage(file.type),
 *   run: runCaption,
 * })
 */
export function defineAiFeature(feature: AiFeature): AiFeature {
  if (!ID_PATTERN.test(feature.id)) {
    throw new Error(
      `AI feature id "${feature.id}" must be lower-case letters, digits and single dashes`
    )
  }
  feature.models?.forEach(assertModel)
  return feature
}
