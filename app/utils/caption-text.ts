/**
 * Pure helpers for image captions made in the browser by the caption model
 * (`app/workers/caption.worker.ts`). No model, DOM or fetch here, so all of it
 * is unit-tested.
 */

/**
 * Longest a saved caption may be. The model is stopped at a token limit
 * long before this; the cap guards the database against a model that
 * loops without stopping.
 */
export const CAPTION_MAX_CHARS = 600

/** Fewest words a caption needs to be worth saving. */
const MIN_CAPTION_WORDS = 3

/**
 * Openers caption models put in front of most captions ("In this image we
 * can see …" is Florence-2's). They carry no information, and in a search
 * index they make every image match "image".
 */
const FILLER_OPENER =
  /^(?:(?:in )?(?:this|the) (?:image|photo|photograph|picture|screenshot|scene),?(?: we can see| (?:shows|depicts|features|displays|contains|captures|presents|is of|is))?|here (?:is|we see))[,:]?\s+/i

/**
 * Turns the caption model's raw output into text worth saving, or null.
 *
 * - drops a filler opener ("This image shows …") and capitalises what is left;
 * - collapses whitespace;
 * - drops a sentence that repeats the one before it (greedy decoding loops);
 * - cuts an unfinished last sentence, which a token limit leaves behind,
 *   unless it is the only one;
 * - caps the length at {@link CAPTION_MAX_CHARS};
 * - returns null when fewer than three words are left.
 *
 * @example
 * cleanCaption('This image shows a red bicycle leaning on a wall. The wall is')
 * // → 'A red bicycle leaning on a wall.'
 */
export function cleanCaption(raw: string): string | null {
  let text = raw.replace(/\s+/g, ' ').trim()
  text = text.replace(FILLER_OPENER, '')
  if (!text) return null
  text = text.charAt(0).toUpperCase() + text.slice(1)

  const sentences = text.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [text]
  const kept: string[] = []
  for (const sentence of sentences.map((s) => s.trim()).filter(Boolean)) {
    const previous = kept[kept.length - 1]
    if (previous && normalise(previous) === normalise(sentence)) continue
    kept.push(sentence)
  }

  const last = kept[kept.length - 1]
  if (kept.length > 1 && last && !/[.!?]$/.test(last)) kept.pop()

  let caption = kept.join(' ')
  if (caption.length > CAPTION_MAX_CHARS) {
    const cut = caption.slice(0, CAPTION_MAX_CHARS)
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
    caption = end > 0 ? cut.slice(0, end + 1) : cut.trimEnd()
  }

  if (caption.split(' ').filter(Boolean).length < MIN_CAPTION_WORDS) return null
  return caption
}

function normalise(sentence: string): string {
  return sentence.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * Size to draw an image at before it goes to the model: the long side
 * brought down to `longEdge`, aspect kept. Never scales up.
 *
 * @example
 * fitLongEdge(4000, 3000, 1024) // → { width: 1024, height: 768 }
 */
export function fitLongEdge(
  width: number,
  height: number,
  longEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, longEdge / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/**
 * The image types the browser can decode for captioning. SVG is left out: it
 * is drawing instructions, often icons, and `createImageBitmap` can't decode
 * it from a Blob in a worker.
 */
export const CAPTIONABLE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']

/** Whether a file is one of {@link CAPTIONABLE_TYPES}. */
export function isCaptionableImage(mimeType: string | null | undefined): boolean {
  return !!mimeType && CAPTIONABLE_TYPES.includes(mimeType.toLowerCase())
}
