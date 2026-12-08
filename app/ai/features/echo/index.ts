/**
 * Echo: reads a document aloud on this device (BlueV3, Hebrew and English) and
 * saves the narration beside the file. Manual button only: a narration takes
 * seconds per sentence on the GPU, so it never runs after an upload.
 */
import { defineAiFeature } from '../../feature'
import { ECHO_MODELS } from './models'
import { ECHO_FEATURE_ID, echoHint, runEcho } from './run'

/**
 * Files Echo reads: PDF, Markdown and plain text, the documents the item page
 * shows as prose. Code files (Monaco) are left out: reading code aloud helps
 * no one, and the highlight has no place to paint in Monaco.
 */
export function isEchoReadable(file: { type: string; name: string }): boolean {
  if (/\.(md|markdown|txt)$/i.test(file.name)) return true
  return file.type === 'application/pdf' || file.type === 'text/markdown' || file.type === 'text/plain'
}

export const echoFeature = defineAiFeature({
  id: ECHO_FEATURE_ID,
  manual: { label: 'Listen', idleHint: 'Read this document aloud', doneHint: echoHint, input: 'none' },
  manualOnly: true,
  models: ECHO_MODELS,
  appliesTo: ({ file }) => isEchoReadable(file),
  run: runEcho,
})
