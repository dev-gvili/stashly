import type { z } from 'zod'
import {
  aiBackfillQuery,
  itemsApiRouteInput,
  quotaApiRouteInput,
  quotaApiRouteOutput,
} from '@/schemas/api.schemas'

export type QuotaApiRouteInput = z.infer<typeof quotaApiRouteInput>
export type QuotaApiRouteOutput = z.infer<typeof quotaApiRouteOutput>

export type ItemsApiRouteInput = z.infer<typeof itemsApiRouteInput>
/** The `save_media_metadata` payload, as `saveMediaMetadata` receives it. */
export type MediaMetadataInput = Omit<
  Extract<ItemsApiRouteInput, { intent: 'save_media_metadata' }>,
  'intent'
>

/** The AI features that work through files saved earlier (`app/ai/backfill.ts`). */
export type AiBackfillFeatureId = z.infer<typeof aiBackfillQuery>['featureId']

/** Ids of the files each feature still has to do (`listAiBackfill`). */
export type AiBackfillWaiting = Record<AiBackfillFeatureId, string[]>

/** A file an AI feature has no current result for. */
export interface AiBackfillCandidate {
  id: string
  name: string
  mimeType: string
  /** Short-lived signed GET; null when the file has no stored object. */
  url: string | null
}

/** A video or audio file with no media facet, and where to read its bytes. */
export interface MetadataBackfillCandidate {
  id: string
  name: string
  size: number
  mimeType: string
  kind: 'video' | 'audio'
  /** Short-lived signed GET; it accepts `Range`. */
  url: string
}

/** How far a recording's speech has been written (`speech_progress`). */
export interface SpeechProgress {
  /** Seconds into the recording where the saved text ends; null with none. */
  savedTo: number | null
  words: number
  /** The recording was heard to its end. */
  complete: boolean
  /** The model files that wrote it. */
  files: string[]
}
