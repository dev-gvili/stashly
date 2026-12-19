/**
 * Tripwire's stored results: one `SensitiveScan` per item with its findings
 * (prisma/models/sensitive.prisma). The scanning itself runs in the browser
 * (app/utils/sensitive-detectors.ts plus the GLiNER feature); this file only
 * saves and reads what it found, with the permission checks.
 *
 * A finding is offsets into the item's indexed text, never the value. A scan
 * is dropped whenever that text changes (search-actions.ts), so a stored scan
 * always describes the text that is there now.
 */
import type { AiBackend, AiDtype } from '@/ai/models'
import { artifactUpsert } from '@/services/derived-artifact-actions'
import { prisma } from '@/services/db'
import { track } from '@/services/vinktar'
import { assertItemAccess } from '@/services/permission-actions'
import { log } from '@/services/log'
import { StashlyError, StashlyErrorCode } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import type {
  SensitiveFindingInput,
  SensitiveScanStatus,
} from '@/schemas/api.schemas'

export interface SaveSensitiveScanInput {
  itemId: string
  status: SensitiveScanStatus
  chunksScanned: number
  detectorsVersion: number
  /** All three or none: the pinned model behind the model findings (AiModelSpec). */
  model?: { repo: string; revision: string; file: string; dtype?: AiDtype; backend?: AiBackend }
  /**
   * The version of the text that was scanned, as `getSensitiveScanText` (or
   * `getSensitiveScan`) reported it; null when the item had no chunks. The
   * save is refused when the text has changed since, so offsets never point
   * into text that is gone.
   */
  textVersion: string | null
  findings: SensitiveFindingInput[]
}

/**
 * A version of an item's indexed text: a hash of its chunk ids, or null when
 * it has none. Chunk rows get new ids exactly when the text is rewritten or
 * appended to, and keep them when a vector is written, so this changes with
 * the text and not with embedding (which sets `updatedAt`, so a timestamp
 * would refuse every scan that overlapped an upload's embedding).
 */
async function textVersionOf(
  client: Pick<typeof prisma, '$queryRaw'>,
  itemId: string
): Promise<string | null> {
  const [row] = await client.$queryRaw<{ version: string | null }[]>`
    SELECT md5(string_agg("id", ',' ORDER BY "id")) AS version
    FROM "SearchChunk" WHERE "itemId" = ${itemId}
  `
  return row?.version ?? null
}

/**
 * Stores a finished scan of an item, replacing any earlier one.
 *
 * Needs `write` on the item, like every index write (`appendSearchPage`): a
 * scan result is part of the item's derived data.
 *
 * @throws StashlyError CONFLICT (409) if the item's text changed after it was
 *   read for scanning; scan it again.
 * @throws StashlyError INVALID_INPUT (400) for a finding whose offsets are
 *   empty or reversed.
 *
 * @example
 * await saveSensitiveScan(userId, {
 *   itemId, status: 'complete', chunksScanned: 12, detectorsVersion: 1,
 *   textVersion, findings: [{ kind: 'iban', severity: 'high', detector: 'checksum', charStart: 40, charEnd: 63 }],
 * })
 */
export async function saveSensitiveScan(
  userId: string,
  input: SaveSensitiveScanInput,
  opts: { workspaceId?: string } = {}
): Promise<{ scanId: string; findingCount: number }> {
  const { itemId, findings } = input
  await assertItemAccess(userId, itemId, {
    role: 'write',
    workspaceId: opts.workspaceId,
  })

  for (const finding of findings) {
    if (finding.charEnd <= finding.charStart) {
      throw new StashlyError(
        StashlyErrorCode.INVALID_INPUT,
        `A finding must end after it starts (${finding.charStart}..${finding.charEnd}).`
      )
    }
  }

  const scanId = toObjectId(getPrefixForModel('SensitiveScan'))

  await prisma.$transaction(async (tx) => {
    // Checked inside the transaction so a re-index can't slip in between the
    // check and the write and leave this scan describing old text.
    if ((await textVersionOf(tx, itemId)) !== input.textVersion) {
      throw new StashlyError(
        StashlyErrorCode.CONFLICT,
        "The item's text changed after it was scanned. Scan it again."
      )
    }
    // Replaces the earlier scan; its findings go with it (ON DELETE CASCADE).
    await tx.sensitiveScan.deleteMany({ where: { itemId } })
    await tx.sensitiveScan.create({
      data: {
        id: scanId,
        itemId,
        modelRepo: input.model?.repo ?? null,
        modelRevision: input.model?.revision ?? null,
        modelFile: input.model?.file ?? null,
        detectorsVersion: input.detectorsVersion,
        status: input.status,
        chunksScanned: input.chunksScanned,
        findings: {
          createMany: {
            data: findings.map((finding) => ({
              id: toObjectId(getPrefixForModel('SensitiveFinding')),
              kind: finding.kind,
              severity: finding.severity,
              detector: finding.detector,
              confidence: finding.confidence ?? null,
              pageNum: finding.pageNum ?? null,
              charStart: finding.charStart,
              charEnd: finding.charEnd,
            })),
          },
        },
      },
    })
    await tx.derivedArtifact.upsert(
      artifactUpsert({
        itemId,
        featureId: 'tripwire',
        status: input.status,
        schemaVersion: input.detectorsVersion,
        models: input.model ? [{ ...input.model }] : [],
      })
    )
  })

  // After the commit, so a refused or rolled-back save is never counted.
  // Shape only: kinds and counts, never a value or an offset.
  track(
    'sensitive_scan_saved',
    {
      item_id: itemId,
      status: input.status,
      chunks_scanned: input.chunksScanned,
      finding_count: findings.length,
      high_count: findings.filter((f) => f.severity === 'high').length,
      medium_count: findings.filter((f) => f.severity === 'medium').length,
      model_used: input.model !== undefined,
      detectors_version: input.detectorsVersion,
    },
    { userId }
  )

  return { scanId, findingCount: findings.length }
}

/**
 * Most chunks one scan reads: about 600,000 characters at the 1,500-character
 * chunk size. A longer document is scanned this far and saved as `partial`.
 */
export const SENSITIVE_SCAN_MAX_CHUNKS = 400

/**
 * The indexed text a Tripwire scan reads: the item's `SearchChunk`s in order,
 * with the text version to pass back to `saveSensitiveScan`. A finding's
 * offset is `charStart` plus its offset within that chunk's `content`, so it
 * maps back to the same place in the same chunk.
 *
 * Needs `read` on the item: it returns the text anyone who can open the file
 * can already read.
 *
 * @returns `truncated` when the item has more than `maxChunks` chunks; the
 *   scan of such an item is `partial`.
 */
export async function getSensitiveScanText(
  userId: string,
  itemId: string,
  opts: { workspaceId?: string; maxChunks?: number } = {}
) {
  await assertItemAccess(userId, itemId, { workspaceId: opts.workspaceId })
  const maxChunks = opts.maxChunks ?? SENSITIVE_SCAN_MAX_CHUNKS
  const [rows, textVersion] = await Promise.all([
    prisma.searchChunk.findMany({
      where: { itemId },
      orderBy: { ord: 'asc' },
      take: maxChunks + 1,
      select: { ord: true, content: true, pageNum: true, charStart: true },
    }),
    textVersionOf(prisma, itemId),
  ])
  return {
    textVersion,
    truncated: rows.length > maxChunks,
    chunks: rows.slice(0, maxChunks),
    lines: await getOcrLines(itemId),
  }
}

/** The most OCR lines one item's scan text carries (a 15-page scan holds about 600). */
const OCR_LINES_MAX = 5000

/**
 * The lines OCR read on the item's pages with their boxes (`OcrLine`), so the
 * share dialog can open a finding at its line. Empty for a file with none:
 * read before the table, or by Tesseract. An extra on the scan text, so a
 * failed read gives none and never fails the scan.
 */
async function getOcrLines(itemId: string) {
  try {
    return await prisma.ocrLine.findMany({
      where: { itemId },
      orderBy: [{ pageNum: 'asc' }, { ord: 'asc' }],
      take: OCR_LINES_MAX,
      select: { pageNum: true, ord: true, text: true, charStart: true, charEnd: true, x: true, y: true, w: true, h: true },
    })
  } catch (error) {
    log.warn('ocr lines not read', { item_id: itemId, error })
    return []
  }
}

/**
 * An item's stored scan with its findings in text order, or `scan: null` when
 * it hasn't been scanned since its text last changed: show "not scanned yet",
 * never a clean result. `textVersion` is what a new scan passes back to
 * `saveSensitiveScan`.
 *
 * Needs `read` on the item.
 */
export async function getSensitiveScan(
  userId: string,
  itemId: string,
  opts: { workspaceId?: string } = {}
) {
  await assertItemAccess(userId, itemId, { workspaceId: opts.workspaceId })
  const [scan, textVersion] = await Promise.all([
    prisma.sensitiveScan.findUnique({
      where: { itemId },
      select: {
        id: true,
        status: true,
        chunksScanned: true,
        detectorsVersion: true,
        modelRepo: true,
        modelRevision: true,
        modelFile: true,
        scannedAt: true,
        findings: {
          orderBy: { charStart: 'asc' },
          select: {
            kind: true,
            severity: true,
            detector: true,
            confidence: true,
            pageNum: true,
            charStart: true,
            charEnd: true,
          },
        },
      },
    }),
    textVersionOf(prisma, itemId),
  ])
  return { scan, textVersion }
}
