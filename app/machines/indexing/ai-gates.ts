/**
 * The AI & privacy switches as this tab knows them: whether each in-browser
 * pipeline may run on new uploads. Seeded from the layout loader on load and
 * updated by Settings → AI & privacy when a switch saves, so the indexing
 * queue reads it synchronously when it decides what to queue.
 *
 * Four gate work today. `index` (scanned-PDF OCR) and `caption` (image
 * captions) are read by `indexing-queue.machine.ts` for the legacy machines,
 * and every registry feature names its switch as `gate` (`app/ai/registry.ts`).
 * `shareScan` gates Tripwire's model scan, in the share dialog
 * (`useTripwireScan`) and in the registry's runs. `soundSearch` gates Earmark's
 * sound index. Both start off, because turning them on downloads a model.
 *
 * `transcribe` (audio) and `transcribeVideo` gate nothing: no code reads them,
 * and uploads run no Whisper. They are stored and shown in Settings only.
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
