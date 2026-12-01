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
 * Why a feature is running: automatically after an upload, or because someone
 * pressed its button (`manual`). A feature may behave differently, e.g. a
 * manual run is explicit, so it can skip a cheap pre-check an upload would do.
 */
export type AiTrigger = 'upload' | 'manual'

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
  manual?: { label: string }
  /**
   * The work. May throw: the runner logs it and ends the job as `failed`.
   * Retry what is worth retrying (a server write) inside `run`; a model that
   * failed once won't on a second try.
   */
  run: (run: AiFeatureRun) => Promise<AiFeatureOutcome | AiFeatureResult>
}

const ID_PATTERN = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/

/**
 * Declares a feature. Returns it unchanged after checking its id, so a typo
 * fails at import time instead of surfacing as a job that never starts.
 *
 * @throws If the id is not lower-case letters, digits and single dashes.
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
  return feature
}
