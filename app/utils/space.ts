/**
 * What One Space's browser and server sides share (docs/one-space-plan.md):
 * limits, the text model's name and prompts, the developer switch, and which
 * scores are worth showing. Pure, apart from reading the switch.
 */

/** Width of a One Space vector, for text and pictures alike: `SpaceVector.vector`. */
export const SPACE_VECTOR_DIM = 768

/** Most vectors one save may carry. */
export const SPACE_MAX_VECTORS_PER_SAVE = 256

/** Most files one search returns for one kind. */
export const SPACE_MAX_RESULTS = 100

/** Passages the browser gets, embeds and saves at a time. */
export const SPACE_PENDING_LIMIT = 32

/**
 * What `SpaceVector.model` holds for EmbeddingGemma 2, with the commit its
 * files are pinned to (`app/ai/space-model.ts`). A new pin needs a new name:
 * every passage is then read again, and until that is done the drive keeps
 * its old search.
 */
export const SPACE_TEXT_MODEL_ID = 'embeddinggemma-2@daa72c51'

/** The model was trained with these prompts, and gives a query and a passage different ones. */
export const spaceQueryPrompt = (query: string) => `task: search result | query: ${query}`
export const spacePassagePrompt = (passage: string) => `title: none | text: ${passage}`

// ── The developer switch ──────────────────────────────────────────────────

export const ONE_SPACE_KEY = 'stashly:one-space'

/**
 * Whether this browser reads and searches text with One Space's model. Off for
 * everyone until it has been checked on a weak device (plan, phase 3). Like
 * the OCR engine, it is a developer switch in `localStorage`, not a setting.
 *
 * @example
 * localStorage.setItem('stashly:one-space', 'on') // then reload; downloads 207 MB
 * localStorage.removeItem('stashly:one-space')    // off again
 */
export function isOneSpaceOn(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(ONE_SPACE_KEY) === 'on'
  } catch {
    return false
  }
}

// ── Passages at once ──────────────────────────────────────────────────────

/**
 * Graphics memory by passages at once, largest first. Counted on 27 Dec 2026
 * in Chromium on a software driver with real Hebrew passages of 1,500
 * characters (726 tokens): 517, 1,392, 2,406 and 3,869 MB. The same count came
 * out 7% under a real card for MPNet, so 7% is added here.
 */
const BATCHES = [
  { size: 16, vramMB: 4_140 },
  { size: 8, vramMB: 2_575 },
  { size: 4, vramMB: 1_490 },
  { size: 1, vramMB: 555 },
] as const

/** The same count for one search, 180 MB, plus the 7%. */
export const SPACE_QUERY_VRAM_MB = 195

/**
 * How many passages the model may read at once within a memory budget. One is
 * the least there is, so it is also the answer when even that doesn't fit.
 *
 * @example
 * spaceBatchFor(3_000) // { size: 8, vramMB: 2575 }, a 4 GB card
 */
export function spaceBatchFor(budgetMB: number): { size: number; vramMB: number } {
  return BATCHES.find(({ vramMB }) => vramMB <= budgetMB) ?? BATCHES.at(-1)!
}

// ── Which scores are worth showing ────────────────────────────────────────

/** The scores of every file a search compared, one per file. */
export interface SpaceScoreSpread {
  files: number
  mean: number
  deviation: number
}

/** Below this many files there is no "usual score" to stand out from. */
const MIN_FILES_FOR_SPREAD = 10
const FEW_FILES_MIN_SCORE = 0.58
const STANDS_OUT_BY = 1.5

/**
 * The lowest score worth showing for text.
 *
 * EmbeddingGemma gives nearly every pair 0.5 to 0.8, so one fixed number can't
 * separate a match from noise: a file has to stand out from the search's other
 * files. Measured 27 Dec 2026 on 372 Hebrew and English questions over 488
 * passages (docs/measurements/one-space-text-2026-12-27.md): 1.5 deviations
 * keep 95 to 100% of the right files, in drives of 10 to 488 files. With fewer
 * files a fixed 0.58 is used, which 95% of the right files pass.
 */
export function spaceMinScore({ files, mean, deviation }: SpaceScoreSpread): number {
  if (files < MIN_FILES_FOR_SPREAD) return FEW_FILES_MIN_SCORE
  return mean + STANDS_OUT_BY * deviation
}
