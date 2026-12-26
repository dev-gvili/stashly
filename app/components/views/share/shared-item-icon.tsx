import {
  DocumentFillIcon,
  FileFillIcon,
  FolderIcon,
  ImageFillIcon,
  MusicFillIcon,
  VideoFillIcon,
} from '@/components/icons'
import type { SharedEntry } from '@/services/share-visit-actions'
import { formatSize } from '@/utils/formaters'

const KINDS = {
  image: { label: 'Image', Icon: ImageFillIcon },
  video: { label: 'Video', Icon: VideoFillIcon },
  audio: { label: 'Audio', Icon: MusicFillIcon },
  pdf: { label: 'PDF', Icon: DocumentFillIcon },
  markdown: { label: 'Document', Icon: DocumentFillIcon },
  text: { label: 'Text', Icon: DocumentFillIcon },
} as const

const FILE = { label: 'File', Icon: FileFillIcon }
const FOLDER = { label: 'Folder', Icon: FolderIcon }

const lookOf = ({ type, kind }: Pick<SharedEntry, 'type' | 'kind'>) =>
  type === 'folder' ? FOLDER : kind ? KINDS[kind] : FILE

export function SharedItemIcon({
  item,
  className,
}: {
  item: SharedEntry
  className?: string
}) {
  const { Icon } = lookOf(item)
  return <Icon aria-hidden className={className} />
}

/** `Image · 2.4 MB`, `Folder · 12 MB`. */
export const sharedItemMeta = (item: SharedEntry) =>
  `${lookOf(item).label} · ${formatSize('byte', 'unit', item.size)}`
