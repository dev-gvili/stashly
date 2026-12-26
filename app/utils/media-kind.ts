import { isMarkdownName } from '@/utils/markdown'
import { isTextRenderableFile } from '@/utils/text-files'

export type MediaKind =
  'pdf' | 'markdown' | 'image' | 'video' | 'audio' | 'text'

/**
 * Which viewer renders this item. A facet row is authoritative; the mime type
 * is the fallback for files whose facet hasn't been extracted (yet).
 */
export function detectMediaKind(item: {
  name: string
  file: { mimeType: string | null } | null
  pdf: unknown
  markdown: unknown
  image: unknown
  video: unknown
  audio: unknown
}): MediaKind | null {
  const mimeType = item.file?.mimeType
  if (item.pdf != null || mimeType === 'application/pdf') return 'pdf'
  if (item.markdown != null || isMarkdownName(item.name, mimeType))
    return 'markdown'
  if (item.image != null || mimeType?.startsWith('image/')) return 'image'
  if (item.video != null || mimeType?.startsWith('video/')) return 'video'
  if (item.audio != null || mimeType?.startsWith('audio/')) return 'audio'
  // Last: markdown/image (svg) matched above, so this only catches the rest
  // of the text-renderable set (plain text, code, config, logs).
  if (isTextRenderableFile({ name: item.name, type: mimeType ?? undefined }))
    return 'text'
  return null
}
