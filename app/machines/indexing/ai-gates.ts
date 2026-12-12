/**
 * The AI & privacy switches as this tab knows them: whether each in-browser
 * pipeline may run on new uploads. Seeded from the layout loader on load and
 * updated by Settings → AI & privacy when a switch saves, so the indexing
 * queue reads it synchronously when it decides what to queue.
 *
 * Two gate a pipeline today, both in `indexing-queue.machine.ts`: `index`
 * (scanned-PDF OCR) and `caption` (image captions, `caption.machine.ts`).
 * Uploads run no Whisper yet, so `transcribe` (audio) and `transcribeVideo`
 * are stored for when they do. `shareScan` gates Tripwire's model scan of new
 * uploads (the registry feature in `app/ai/features/tripwire/`); it starts off,
 * because turning it on downloads the model. `soundSearch` gates Earmark's
 * sound index of new audio and video uploads; it starts off for the same reason.
 */
export interface AiGates {
  transcribe: boolean
  transcribeVideo: boolean
  caption: boolean
  index: boolean
  shareScan: boolean
  soundSearch: boolean
}

let gates: AiGates = {
  transcribe: true,
  transcribeVideo: true,
  caption: true,
  index: true,
  shareScan: false,
  soundSearch: false,
}

export function getAiGates(): Readonly<AiGates> {
  return gates
}

export function setAiGates(next: Partial<AiGates>): void {
  gates = { ...gates, ...next }
}
