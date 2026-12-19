/**
 * Runs AI features on files saved earlier that have no current result: uploads
 * made on a phone or a browser without WebGPU, a tab closed too early, or a
 * feature whose results got a new version (docs/local-ai-features.md,
 * Foundations step 4).
 *
 * One file at a time, and only while the app is idle. It never downloads a
 * model: a feature runs only where its models are stored already. What is left
 * to do comes from the server (`findAiBackfillCandidate`), so any of the
 * person's browsers can continue where another stopped.
 *
 * The effects (idle detection, the one-tab lock) are in `useAiBackfill`.
 */
import type { AiGates } from '@/machines/indexing/ai-gates'
import type { AiBackfillCandidate, AiBackfillFeatureId } from '@/types/api.types'
import { detectAiDevice } from './capabilities'
import type { AiFeature } from './feature'
import type { FeatureOutput } from './feature.machine'
import { areStored } from './model-cache'
import { gpuFiles } from './models'

// ── Attempts ──────────────────────────────────────────────────────────────

const ATTEMPTS_KEY = 'stashly:ai-backfill-attempts'

/**
 * Tries a file gets in this browser when they are cut short: a closed tab, a
 * lost connection, a lost GPU. A run that ended is its last.
 */
export const MAX_ATTEMPTS = 3

/** Files remembered; the oldest are forgotten, and may be tried again. */
const MAX_REMEMBERED = 1_000

export interface AttemptStore {
  get: (key: string) => number
  set: (key: string, attempts: number) => void
  /** The files of a feature this browser is finished with, whatever came of them. */
  finished: (featureId: AiBackfillFeatureId) => Set<string>
}

/** Attempts per feature and file, kept in this browser. */
export function attemptStore(storage: Pick<Storage, 'getItem' | 'setItem'>): AttemptStore {
  const read = (): [string, number][] => {
    try {
      const stored: unknown = JSON.parse(storage.getItem(ATTEMPTS_KEY) ?? '[]')
      return Array.isArray(stored) ? stored : []
    } catch {
      return []
    }
  }
  return {
    get: (key) => new Map(read()).get(key) ?? 0,
    finished: (featureId) => {
      const prefix = attemptKey(featureId, '')
      return new Set(
        read()
          .filter(([key, attempts]) => attempts >= MAX_ATTEMPTS && key.startsWith(prefix))
          .map(([key]) => key.slice(prefix.length))
      )
    },
    set: (key, attempts) => {
      const all = new Map(read())
      all.delete(key)
      if (attempts > 0) all.set(key, attempts)
      try {
        storage.setItem(ATTEMPTS_KEY, JSON.stringify([...all].slice(-MAX_REMEMBERED)))
      } catch {
        // Storage is full or blocked: the file may be tried again.
      }
    },
  }
}

export interface BackfillCount {
  /** Still to be tried in this browser. */
  left: number
  /** Tried here before, without a result the server counts. */
  skipped: number
}

/**
 * What is left of `listed`, the files the server had no result for.
 *
 * @param skipped - Files this browser was finished with when the list was made.
 * @param finished - Files it is finished with now.
 */
export function countBackfill(
  listed: readonly string[],
  skipped: ReadonlySet<string>,
  finished: ReadonlySet<string>
): BackfillCount {
  return {
    left: listed.filter((id) => !skipped.has(id) && !finished.has(id)).length,
    skipped: listed.filter((id) => skipped.has(id)).length,
  }
}

// ── Between tabs ──────────────────────────────────────────────────────────

/** The lock the working tab holds, and the name of the channel that reaches it. */
export const BACKFILL_LOCK = 'stashly:ai-backfill'

/** Held in whichever tab runs the feature, while it runs. It ends with the tab, so it can't go stale. */
export const featureLock = (featureId: string) => `${BACKFILL_LOCK}:${featureId}`

export interface BackfillMessage {
  /** Switches that were just saved: the working tab may be another one. */
  gates?: Partial<AiGates>
}

/** Tells the working tab to look again now instead of at its next pass. */
export function wakeBackfill(message: BackfillMessage = {}): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(BACKFILL_LOCK)
  channel.postMessage(message)
  channel.close()
}

// ── What a run needs ──────────────────────────────────────────────────────

/** Whether the feature can run here now without downloading a model. */
export async function isBackfillReady({ backfill }: AiFeature): Promise<boolean> {
  if (!backfill) return false
  const device = await detectAiDevice()
  for (const model of backfill.models) {
    const files = gpuFiles(model, device)
    if (!files || !(await areStored(files))) return false
  }
  return (await backfill.ready?.()) ?? true
}

/** @throws When the server can't be reached or refuses. */
export async function fetchBackfillCandidate(
  featureId: AiBackfillFeatureId,
  after: string | null,
  signal: AbortSignal
): Promise<AiBackfillCandidate | null> {
  const params = new URLSearchParams({ intent: 'ai_backfill_candidate', featureId })
  if (after) params.set('after', after)
  const res = await fetch(`/api/items?${params}`, { signal })
  if (!res.ok) throw new Error(`next ${featureId} file failed: ${res.status}`)
  return ((await res.json()) as { candidate: AiBackfillCandidate | null }).candidate
}

const DOWNLOAD_TIMEOUT_MS = 120_000

/**
 * The stored file, or null when storage refuses it (it's gone).
 *
 * @throws When storage can't be reached or the download takes too long.
 */
export async function downloadCandidate(
  { name, mimeType, url }: AiBackfillCandidate,
  signal: AbortSignal
): Promise<File | null> {
  if (!url) return null
  const res = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)]) })
  if (res.status >= 400 && res.status < 500) return null
  if (!res.ok) throw new Error(`download failed: ${res.status}`)
  return new File([await res.blob()], name, { type: mimeType })
}

// ── When it may run ───────────────────────────────────────────────────────

/** How long since the last input before the app counts as idle. */
export const IDLE_AFTER_MS = 30_000

export interface BackfillIdleState {
  /** Milliseconds since the last pointer, key, wheel or touch input. */
  sinceInputMs: number
  /** Jobs waiting in the AI queue, and whether one runs. */
  aiWaiting: number
  aiRunning: boolean
  /** Nothing uploading or indexing. */
  indexingIdle: boolean
  /**
   * The Battery API's `charging`: false on battery power. Null where the
   * browser has no Battery API (Firefox, Safari), which doesn't hold it back.
   */
  charging: boolean | null
}

/**
 * Whether the backfill may start its next download or run: nobody has used the
 * app for 30 s, the AI and indexing queues are empty, and the device isn't on
 * battery power (docs/local-ai-features.md, "Battery and thermals"). A desktop
 * reports `charging: true`.
 */
export function isBackfillIdle(state: BackfillIdleState): boolean {
  return (
    state.sinceInputMs >= IDLE_AFTER_MS &&
    state.aiWaiting === 0 &&
    !state.aiRunning &&
    state.indexingIdle &&
    state.charging !== false
  )
}

// ── The drain ─────────────────────────────────────────────────────────────

export interface BackfillDeps {
  features: readonly AiFeature[]
  gates: () => Readonly<AiGates>
  /** Resolves once `isBackfillIdle` holds; rejects when `signal` aborts. */
  waitUntilIdle: (signal: AbortSignal) => Promise<void>
  isReady: (feature: AiFeature) => Promise<boolean>
  next: typeof fetchBackfillCandidate
  download: typeof downloadCandidate
  /** Whether a PDF has no text layer. */
  needsOcr: (file: File) => Promise<boolean>
  run: (feature: AiFeature, input: { itemId: string; file: File; needsOcr: boolean }) => Promise<FeatureOutput>
  attempts: AttemptStore
}

/**
 * Works through everything left to do, feature by feature in registry order
 * (so a scan is read by OCR before Tripwire looks at its text).
 *
 * A file that fails, or that the feature turns out not to apply to, isn't
 * tried again in this browser.
 *
 * @returns How many files were run.
 * @throws When the connection or the GPU is lost, or `signal` aborts. The
 *   caller tries again later.
 */
export async function drainBackfill(deps: BackfillDeps, signal: AbortSignal): Promise<number> {
  let ran = 0
  for (const feature of deps.features) {
    const { backfill, gate } = feature
    if (!backfill) continue
    let after: string | null = null
    for (;;) {
      await deps.waitUntilIdle(signal)
      // Asked before every file: a switch may have changed, or a model been deleted.
      if ((gate && !deps.gates()[gate]) || !(await deps.isReady(feature))) break
      const candidate = await nextUntried(deps, backfill.id, after, signal)
      if (!candidate) break
      after = candidate.id

      const key = attemptKey(backfill.id, candidate.id)
      // Counted before the run, so a file that crashes the tab or the GPU can't do it forever.
      deps.attempts.set(key, deps.attempts.get(key) + 1)

      const file =
        backfill.input === 'file'
          ? await deps.download(candidate, signal)
          : new File([], candidate.name, { type: candidate.mimeType })
      const needsOcr =
        backfill.input === 'file' && file?.type === 'application/pdf' && (await deps.needsOcr(file).catch(() => false))
      if (file && feature.appliesTo({ itemId: candidate.id, file, needsOcr })) {
        // The download took a while: someone may be back, or have turned the feature off.
        await deps.waitUntilIdle(signal)
        if (gate && !deps.gates()[gate]) break
        const { outcome } = await deps.run(feature, { itemId: candidate.id, file, needsOcr })
        ran++
        console.info(`[ai backfill] ${feature.id} ${candidate.id}: ${outcome}`)
        // The model stopped working in this tab (WebGPU lost twice, say: the AI queue
        // retried the first loss), so the result says nothing about the file.
        if (!(await deps.isReady(feature))) break
      }
      deps.attempts.set(key, MAX_ATTEMPTS)
    }
  }
  return ran
}

const attemptKey = (featureId: AiBackfillFeatureId, itemId: string) => `${featureId}:${itemId}`

async function nextUntried(
  { next, attempts }: BackfillDeps,
  featureId: AiBackfillFeatureId,
  after: string | null,
  signal: AbortSignal
): Promise<AiBackfillCandidate | null> {
  for (;;) {
    const candidate = await next(featureId, after, signal)
    if (!candidate || attempts.get(attemptKey(featureId, candidate.id)) < MAX_ATTEMPTS) return candidate
    after = candidate.id
  }
}
