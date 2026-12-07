/**
 * Echo: reads a document aloud on this device (BlueV3, Hebrew and English) and
 * saves the narration beside the file. Manual button only: a narration takes
 * seconds per sentence on the GPU, so it never runs after an upload.
 */
import { defineAiFeature } from '../../feature'
import { ECHO_FEATURE_ID, echoHint, runEcho } from './run'

/** Files the item page shows text for: PDF, Markdown and plain text. */
export function isEchoReadable(file: { type: string; name: string }): boolean {
  return file.type === 'application/pdf' || file.type.startsWith('text/') || /\.(md|markdown|txt)$/i.test(file.name)
}

export const echoFeature = defineAiFeature({
  id: ECHO_FEATURE_ID,
  manual: { label: 'Listen', idleHint: 'Read this document aloud', doneHint: echoHint, input: 'none' },
  manualOnly: true,
  appliesTo: ({ file }) => isEchoReadable(file),
  run: runEcho,
})
