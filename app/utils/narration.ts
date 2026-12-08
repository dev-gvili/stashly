/**
 * Where Echo keeps a saved narration, and what its sidecar says. Shared by the
 * browser (writes), the server (signs, reads, deletes) and the orphan sweep.
 *
 * Two objects in the bucket of the item's file, not read from a table, like Parallax's
 * depth maps: `narration/{itemId}.ogg` (Ogg Opus) and `narration/{itemId}.json`
 * (`NarrationMeta`). The JSON is written last, so its presence means the audio
 * beside it is complete.
 */
import { z } from 'zod'

/** Item categories Echo reads; permanent delete removes narration keys for these. */
export const ECHO_CATEGORIES = ['pdf', 'document', 'text', 'presentation'] as const

/** @example narrationAudioKey('item_abc') // → 'narration/item_abc.ogg' */
export function narrationAudioKey(itemId: string): string {
  return `narration/${itemId}.ogg`
}

/** @example narrationMetaKey('item_abc') // → 'narration/item_abc.json' */
export function narrationMetaKey(itemId: string): string {
  return `narration/${itemId}.json`
}

/** @example narrationFileName('report.pdf') // → 'report (narration).ogg' */
export function narrationFileName(name: string): string {
  return `${name.replace(/\.[^.]+$/, '')} (narration).ogg`
}

const NARRATION_KEY = /^narration\/(.+)\.(ogg|json)$/

/** The item id a narration key belongs to, or null for any other key. */
export function narrationItemId(key: string): string | null {
  return NARRATION_KEY.exec(key)?.[1] ?? null
}

/** The sidecar: what made the audio, and where each sentence sits in it. */
export const narrationMetaSchema = z.object({
  version: z.literal(1),
  lang: z.enum(['he', 'en']),
  voice: z.string().min(1),
  /** `repo@revision` of the TTS model, for Data Honesty. */
  model: z.string().min(1),
  /** Seconds of audio. */
  duration: z.number().nonnegative(),
  segments: z.array(z.object({ text: z.string(), start: z.number().nonnegative(), end: z.number().nonnegative() })),
  createdAt: z.string().datetime(),
})

export type NarrationMeta = z.infer<typeof narrationMetaSchema>
