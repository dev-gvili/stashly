import type { AiModelSpec } from '@/ai/models'
import type { SensitiveFindingInput } from '@/schemas/api.schemas'
import type { AiPriority } from '@/workers/ai-queue'
import type { DetectResult } from '@/workers/tripwire.ai'
import {
  detectSensitive,
  SENSITIVE_DETECTORS_VERSION,
} from '@/utils/sensitive-detectors'
import { SENSITIVE_FINDINGS_MAX } from '@/schemas/api.schemas'
import type { AiFeatureResult } from '../../feature'
import { retryAsync, SERVER_WRITE_RETRY, type RetryOptions } from '../../retry'
import {
  fetchScanText,
  saveScan,
  type SaveScanInput,
  type SaveScanResult,
  type ScanText,
} from './api'

/**
 * What GLiNER is asked to find, and how each label is stored. `kind` matches
 * the deterministic detectors' kinds where they overlap (`payment-card`), so
 * a card both find is reported once. Each label lengthens every prompt, and
 * the card's own categories cover these.
 *
 * No `password` label: on a real architecture PDF (2 Dec 2026) it fired five
 * times, all wrong, on code identifiers (`item_xxx`, `pg_advisory_xact_lock`)
 * at 0.58–0.76. A real password sits in config as `password = …`, which the
 * exact secret-assignment detector finds.
 */
export const TRIPWIRE_LABELS = {
  name: { kind: 'name', severity: 'medium' },
  'date of birth': { kind: 'date-of-birth', severity: 'medium' },
  // Own floor: on real PDFs it read a 7-digit number and SVG path data
  // ("M76 56H92") as IDs at 0.51–0.60; real IDs scored 0.73–0.87 (2 Dec 2026).
  'national id number': {
    kind: 'national-id',
    severity: 'high',
    minScore: 0.65,
  },
  'passport number': { kind: 'passport-number', severity: 'high' },
  'credit card': { kind: 'payment-card', severity: 'high' },
  'bank account': { kind: 'bank-account', severity: 'high' },
  'email address': { kind: 'email', severity: 'medium' },
  'phone number': { kind: 'phone', severity: 'medium' },
  'location address': { kind: 'address', severity: 'medium' },
} as const satisfies Record<
  string,
  { kind: string; severity: 'high' | 'medium'; minScore?: number }
>

const LABEL_NAMES = Object.keys(
  TRIPWIRE_LABELS
) as (keyof typeof TRIPWIRE_LABELS)[]

/**
 * Lowest model score kept. The spike saw cross-label noise at 0.33–0.37 (an
 * IBAN read as a national ID) and real entities at 0.6–0.9.
 */
export const TRIPWIRE_THRESHOLD = 0.5

export interface TripwireDeps {
  fetchText: (itemId: string, signal: AbortSignal) => Promise<ScanText>
  /** null when no declared model can run in this browser. */
  detect: (
    text: string,
    models: readonly AiModelSpec[],
    options: { labels: string[]; threshold: number; priority: AiPriority }
  ) => Promise<DetectResult | null>
  save: (input: SaveScanInput, signal: AbortSignal) => Promise<SaveScanResult>
  retry: Pick<RetryOptions, 'retries' | 'delayMs'>
  onModelError: (itemId: string, error: unknown) => void
}

export const defaultDeps: TripwireDeps = {
  fetchText: fetchScanText,
  // Loaded on first use, so the worker client stays out of the page until a scan runs.
  detect: async (text, models, options) =>
    (await import('@/workers/tripwire.ai')).detectEntities(
      text,
      models,
      options
    ),
  save: saveScan,
  retry: SERVER_WRITE_RETRY,
  onModelError: (itemId, error) =>
    console.warn('[tripwire] model failed', itemId, error),
}

export interface TripwireRunOptions {
  itemId: string
  signal: AbortSignal
  /** The models to try, best first; empty runs the deterministic detectors only. */
  models: readonly AiModelSpec[]
  priority: AiPriority
  /**
   * Called before the model's first chunk and after each one, for a panel
   * that shows "Scanning… 3/15". Not called when no model runs.
   */
  onProgress?: (done: number, total: number) => void
}

/**
 * Two findings cover the same text: same page and overlapping offsets. OCR
 * pages are chunked one page at a time, so each page's offsets start at 0
 * and the page is what tells two of them apart.
 */
const overlaps = (a: SensitiveFindingInput, b: SensitiveFindingInput) =>
  (a.pageNum ?? null) === (b.pageNum ?? null) &&
  a.charStart < b.charEnd &&
  b.charStart < a.charEnd

/**
 * One list from the deterministic and the model findings: an exact finding
 * (checksum, pattern, entropy) wins over a model finding on the same text,
 * and overlapping chunks (search chunks share 250 characters) don't report
 * a value twice. Text order, capped at what one save may store.
 */
export function mergeFindings(
  exact: readonly SensitiveFindingInput[],
  model: readonly SensitiveFindingInput[]
): SensitiveFindingInput[] {
  const kept: SensitiveFindingInput[] = []
  const add = (finding: SensitiveFindingInput) => {
    if (!kept.some((k) => overlaps(k, finding))) kept.push(finding)
  }
  for (const finding of exact) add(finding)
  // Likeliest model findings first, so a weaker overlapping guess is the one dropped.
  for (const finding of [...model].sort(
    (a, b) => (b.confidence ?? 0) - (a.confidence ?? 0)
  ))
    add(finding)
  return kept
    .sort(
      (a, b) => (a.pageNum ?? 0) - (b.pageNum ?? 0) || a.charStart - b.charStart
    )
    .slice(0, SENSITIVE_FINDINGS_MAX)
}

/**
 * Scans an item's indexed text and saves the result: the deterministic
 * detectors over every chunk (instant, always), then GLiNER chunk by chunk
 * when `models` allow it. Stopping (`signal`) mid-way still saves what was
 * scanned, as `partial`, so the share dialog can show it honestly.
 *
 * Outcomes: `scanned` (every chunk read by every detector asked for),
 * `partial` (stopped, a model failure, or a text past the chunk limit),
 * `skipped` (no indexed text, nothing to scan, nothing saved), `stale` (the
 * text changed while scanning; nothing saved, the next scan will read it).
 * `data` carries `{ findingCount, highCount, chunksScanned, modelFile }`.
 *
 * @throws If reading the text or saving (after retries) fails.
 */
export async function runTripwire(
  { itemId, signal, models, priority, onProgress }: TripwireRunOptions,
  deps: TripwireDeps = defaultDeps
): Promise<AiFeatureResult> {
  const text = await deps.fetchText(itemId, signal)
  if (text.chunks.length === 0) return { outcome: 'skipped' }

  const exact: SensitiveFindingInput[] = text.chunks.flatMap((chunk) =>
    detectSensitive(chunk.content).map((f) => ({
      kind: f.kind,
      severity: f.severity,
      detector: f.detector,
      ...(chunk.pageNum !== null ? { pageNum: chunk.pageNum } : {}),
      charStart: chunk.charStart + f.start,
      charEnd: chunk.charStart + f.end,
    }))
  )

  const modelFindings: SensitiveFindingInput[] = []
  let modelUsed: AiModelSpec | null = null
  let complete = !text.truncated
  if (models.length > 0) {
    onProgress?.(0, text.chunks.length)
    for (const [index, chunk] of text.chunks.entries()) {
      if (signal.aborted) {
        complete = false
        break
      }
      let result: DetectResult | null
      try {
        result = await deps.detect(chunk.content, models, {
          labels: LABEL_NAMES,
          threshold: TRIPWIRE_THRESHOLD,
          priority,
        })
      } catch (error) {
        // The exact findings still stand; the scan says it is incomplete.
        deps.onModelError(itemId, error)
        complete = false
        break
      }
      if (!result) {
        // No declared model runs in this browser: exact detectors only.
        complete = false
        break
      }
      modelUsed = result.model
      for (const entity of result.entities) {
        const label =
          TRIPWIRE_LABELS[entity.label as keyof typeof TRIPWIRE_LABELS]
        if (!label) continue
        if ('minScore' in label && entity.score < label.minScore) continue
        modelFindings.push({
          kind: label.kind,
          severity: label.severity,
          detector: 'model',
          confidence: Math.round(entity.score * 1000) / 1000,
          ...(chunk.pageNum !== null ? { pageNum: chunk.pageNum } : {}),
          charStart: chunk.charStart + entity.start,
          charEnd: chunk.charStart + entity.end,
        })
      }
      onProgress?.(index + 1, text.chunks.length)
    }
  }

  const findings = mergeFindings(exact, modelFindings)
  const status = complete ? 'complete' : 'partial'
  // Saved even when the run was stopped: an aborted signal would cancel the
  // request, so the save gets its own.
  const saveSignal = new AbortController().signal
  const saved = await retryAsync(
    () =>
      deps.save(
        {
          itemId,
          status,
          chunksScanned: text.chunks.length,
          detectorsVersion: SENSITIVE_DETECTORS_VERSION,
          model: modelUsed
            ? {
                repo: modelUsed.repo,
                revision: modelUsed.revision,
                file: modelUsed.file,
                dtype: modelUsed.dtype,
                backend: modelUsed.backend,
              }
            : null,
          textVersion: text.textVersion,
          findings,
        },
        saveSignal
      ),
    { ...deps.retry }
  )
  if (saved.status === 'conflict') return { outcome: 'stale' }

  return {
    outcome: status === 'complete' ? 'scanned' : 'partial',
    data: {
      findingCount: findings.length,
      highCount: findings.filter((f) => f.severity === 'high').length,
      chunksScanned: text.chunks.length,
      modelFile: modelUsed?.file ?? null,
    },
  }
}
