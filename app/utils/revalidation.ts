/**
 * Shared `shouldRevalidate` predicates.
 *
 * React Router revalidates every active loader after any fetcher submission,
 * which is the right default: most mutations change what is on screen. Some
 * do not, and background indexing is the clearest case — OCR text and its
 * embeddings feed the search index, never the item list.
 *
 * It became expensive once OCR started saving per page: a 15-page document
 * submits ~30 times, and each submission re-ran the current route's loader
 * *and* the thumbnail presign loader. Sixty round trips that could not change
 * a pixel.
 *
 * Kept as a predicate rather than a full `ShouldRevalidateFunction` so routes
 * can compose it with their own rules instead of choosing between them.
 */

/**
 * Intents that only touch the search index.
 *
 * `save_media_metadata` is deliberately absent: it writes facets (page count,
 * dimensions, EXIF) that a card can display, so it must still revalidate.
 *
 * `save_image_caption` is here although it writes `Item.description`: no card
 * or listing shows the description, only the file page, which reads it when
 * it opens. Revalidating would re-run every loader once per captioned image
 * of an upload to change nothing on screen.
 *
 * `save_sensitive_scan` stores Tripwire findings, which only the share dialog
 * reads, through its own request. `record_ai_result` notes which model made a
 * result, which no page shows. `save_audio_moments` stores Earmark's sound
 * vectors, which only a sound search reads. `save_space_text` stores One
 * Space's text vectors, which only a search reads. `save_speech` stores what is
 * said in a recording, which only a search and the share scan read.
 */
const SEARCH_INDEX_INTENTS: ReadonlySet<string> = new Set([
  'save_ocr_page',
  'save_search_chunk_embeddings',
  'save_image_caption',
  'save_sensitive_scan',
  'record_ai_result',
  'save_audio_moments',
  'save_space_text',
  'save_speech',
])

/**
 * True when a submission only writes to the search index.
 *
 * @example
 * export const shouldRevalidate: ShouldRevalidateFunction = (args) => {
 *   if (isSearchIndexSubmission(args.formData)) return false
 *   return args.defaultShouldRevalidate
 * }
 */
export function isSearchIndexSubmission(
  formData: FormData | undefined | null
): boolean {
  const intent = formData?.get('intent')
  return typeof intent === 'string' && SEARCH_INDEX_INTENTS.has(intent)
}
