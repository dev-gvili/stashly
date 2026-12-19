/**
 * Turns a stored Tripwire scan into what the share dialog lists: one row per
 * finding with a readable kind, its page, a masked value and the evidence
 * behind it. Pure: no fetch, DOM or React here, so it is unit-tested; the
 * panel (`tripwire-panel.tsx`) only renders the rows.
 *
 * The scan stores offsets, never values. The value is cut from the item's
 * indexed text (which the viewer can already read) and masked at once, so the
 * dialog never holds a whole ID or key in a rendered string.
 */
import { PAGE_PARAM } from './search-evidence'
import { detectSensitive } from './sensitive-detectors'

/** How each finding kind reads in the dialog. An unknown kind shows as stored. */
const KIND_LABELS: Record<string, string> = {
  // Exact detectors (app/utils/sensitive-detectors.ts)
  'payment-card': 'Card number',
  'israeli-id': 'Israeli ID',
  iban: 'IBAN',
  'private-key': 'Private key',
  'aws-access-key': 'AWS access key',
  'github-token': 'GitHub token',
  'stripe-key': 'Stripe key',
  'google-api-key': 'Google API key',
  'slack-token': 'Slack token',
  'ai-api-key': 'AI API key',
  jwt: 'Access token (JWT)',
  'secret-assignment': 'Secret in config',
  // Model labels (app/ai/features/tripwire/run.ts)
  name: 'Name',
  'date-of-birth': 'Date of birth',
  'national-id': 'ID number',
  'passport-number': 'Passport number',
  'bank-account': 'Bank account',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind] ?? kind
}

/** Most bullets a masked value shows; the length of a long value isn't the point. */
const MAX_BULLETS = 8

/**
 * Keeps the first and last character and replaces the rest with bullets, the
 * mockup's `0•••••••7`. Whitespace inside collapses first, so a card written
 * in groups masks like one written whole. Three characters or fewer become
 * bullets only: their ends would be most of the value.
 */
export function maskValue(value: string): string {
  const compact = value.replace(/\s+/g, '')
  if (compact.length <= 3) return '•'.repeat(compact.length)
  const bullets = '•'.repeat(Math.min(compact.length - 2, MAX_BULLETS))
  return `${compact[0]}${bullets}${compact[compact.length - 1]}`
}

export interface ScanChunk {
  content: string
  charStart: number
  pageNum?: number | null
}

/**
 * The text a finding points at, or null when no chunk holds all of it. A
 * finding's offset is its chunk's `charStart` plus its offset within that
 * chunk's `content` (`getSensitiveScanText`). OCR pages are chunked one page
 * at a time, so every page's offsets start at 0: a finding with a page is
 * looked up on that page only, or page 1's text would answer for page 2.
 */
export function valueAt(
  chunks: readonly ScanChunk[],
  charStart: number,
  charEnd: number,
  pageNum: number | null = null
): string | null {
  for (const chunk of chunks) {
    // A chunk that says nothing about its page (undefined) can hold any page's text.
    if (
      pageNum !== null &&
      chunk.pageNum !== undefined &&
      chunk.pageNum !== pageNum
    )
      continue
    const local = charStart - chunk.charStart
    if (local >= 0 && local + (charEnd - charStart) <= chunk.content.length) {
      return chunk.content.slice(local, local + (charEnd - charStart))
    }
  }
  return null
}

export interface StoredFinding {
  kind: string
  severity: string
  detector: string
  confidence: number | null
  pageNum: number | null
  charStart: number
  charEnd: number
}

export interface FindingRow {
  kind: string
  label: string
  severity: 'high' | 'medium'
  pageNum: number | null
  /**
   * The query string that opens the file at this finding (`page=10`), or null
   * when the finding has no place a viewer can open at. See `findingLinkSearch`.
   */
  search: string | null
  /** Null when the text it points at is no longer in the index. */
  masked: string | null
  /** Why it was flagged: "checksum ✓", "pattern", "entropy" or "model 0.92". */
  evidence: string
}

/** The mockup's grey note after a finding. */
export function evidenceFor(
  finding: Pick<StoredFinding, 'detector' | 'confidence'>
): string {
  switch (finding.detector) {
    case 'checksum':
      return 'checksum ✓'
    case 'model':
      return finding.confidence === null
        ? 'model'
        : `model ${finding.confidence.toFixed(2)}`
    default:
      return finding.detector
  }
}

/**
 * The permalink query that opens a file at a finding, in the contract the
 * search results use (`PAGE_PARAM`, read by the PDF viewer). Only a finding
 * with a page has one.
 *
 * Findings in a file without pages get none, on purpose: a finding's offset is
 * the chunk's `charStart` plus its offset in the chunk's *trimmed* text, so it
 * is not an exact offset into the indexed text. Measured 19 Dec 2026 with the
 * app's own `chunkText` on three real files: 8 of 59 chunks of
 * `docs/local-ai-features.md`, 51 of 319 of `docs/tech-debt.md` and 1 of 6 of
 * `app/ai/README.md` start after their `charStart` (leading whitespace trimmed),
 * so a line and column worked out from it would sometimes be wrong. A text-layer
 * PDF's chunks carry no page either (its text is indexed as one body). Those
 * rows stay plain text rather than link to a guessed place.
 *
 * @example
 * findingLinkSearch({ pageNum: 10 }) // → 'page=10'
 * findingLinkSearch({ pageNum: null }) // → null
 */
export function findingLinkSearch(finding: {
  pageNum: number | null
}): string | null {
  if (finding.pageNum === null || !Number.isInteger(finding.pageNum) || finding.pageNum < 1)
    return null
  return new URLSearchParams({ [PAGE_PARAM]: String(finding.pageNum) }).toString()
}

/** Rows for the dialog: high severity first, then text order. */
export function toFindingRows(
  findings: readonly StoredFinding[],
  chunks: readonly ScanChunk[]
): FindingRow[] {
  return [...findings]
    .sort((a, b) =>
      a.severity === b.severity
        ? a.charStart - b.charStart
        : a.severity === 'high'
          ? -1
          : 1
    )
    .map((finding) => {
      const value = valueAt(
        chunks,
        finding.charStart,
        finding.charEnd,
        finding.pageNum
      )
      return {
        kind: finding.kind,
        label: kindLabel(finding.kind),
        severity: finding.severity === 'high' ? 'high' : 'medium',
        pageNum: finding.pageNum,
        search: findingLinkSearch(finding),
        masked: value === null ? null : maskValue(value),
        evidence: evidenceFor(finding),
      }
    })
}

/**
 * Which backend a recorded model file ran on, for the "Scanned locally" chip,
 * looked up in the feature's declared models. Null when no model ran, or the
 * file is no longer declared (then the chip says nothing rather than guess).
 */
export function backendOfModelFile(
  modelFile: string | null,
  models: readonly { file: string; backend: 'webgpu' | 'wasm' }[]
): 'WebGPU' | 'WASM' | null {
  const backend = models.find((model) => model.file === modelFile)?.backend
  return backend === 'webgpu' ? 'WebGPU' : backend === 'wasm' ? 'WASM' : null
}

/**
 * Whether the share dialog scans again instead of showing the stored scan: the
 * stored one ran no model (`modelFile` null: "Scan before sharing" was off when
 * it was made) and the switch is on now. Nothing else triggers a rescan, so a
 * stored scan a model did run is shown as it is. Not saved as `partial`: that
 * would rely on the Tripwire backfill.
 */
export function needsModelRescan(
  stored: { modelFile: string | null } | null,
  withModel: boolean
): boolean {
  return stored !== null && stored.modelFile === null && withModel
}

/**
 * The exact detectors' findings over an item's chunks, in the stored shape, so
 * the dialog can list them the moment the text arrives while the model scan
 * (which saves the full result) is still running.
 */
export function findingsFromDetectors(
  chunks: readonly (ScanChunk & { pageNum: number | null })[]
): StoredFinding[] {
  const seen = new Set<string>()
  return chunks.flatMap((chunk) =>
    detectSensitive(chunk.content).flatMap((f) => {
      const charStart = chunk.charStart + f.start
      const key = `${chunk.pageNum ?? ''}:${f.kind}:${charStart}`
      // Search chunks overlap by 250 characters: report a value once. The
      // page is part of the key: OCR pages each start their offsets at 0.
      if (seen.has(key)) return []
      seen.add(key)
      return [
        {
          kind: f.kind,
          severity: f.severity,
          detector: f.detector,
          confidence: null,
          pageNum: chunk.pageNum,
          charStart,
          charEnd: chunk.charStart + f.end,
        },
      ]
    })
  )
}
