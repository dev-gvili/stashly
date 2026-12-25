import { useMemo, type ReactNode } from 'react'
import { useRouteLoaderData, useSearchParams } from 'react-router'
import { ImageFillIcon, VideoFillIcon } from '@/components/icons'
import { ItemCardContext } from '@/hooks/useItemCard'
import { useLiveThumbnail, useThumbnailWhenVisible } from '@/machines/thumbnail'
import type { GalleryPageImage } from '@/types/stash.types'
import { toStashItem } from '@/utils/converters'
import type { Route } from '../../routes/+types/layout'

/**
 * A gallery tile's picture. With a stored thumbnail it is just that image.
 * Without one it is the file's icon and name, and the thumbnail is made when
 * the tile comes on screen: the same trigger and the same limits (a few at a
 * time, dropped when the tile leaves) as a folder's cards.
 *
 * @example
 * <GalleryPhoto image={image} className="size-full object-cover" />
 */
export function GalleryPhoto({
  image,
  className,
}: {
  image: GalleryPageImage
  className?: string
}) {
  const live = useLiveThumbnail(image.id)
  const src = live?.src ?? image.src
  const picture = src ? (
    <img
      src={src}
      alt=""
      width={image.width}
      height={image.height}
      loading="lazy"
      decoding="async"
      draggable={false}
      className={className}
    />
  ) : null

  if (image.src) return picture
  return (
    <WaitingPhoto image={image}>
      {picture ?? <PhotoPlaceholder image={image} />}
    </WaitingPhoto>
  )
}

function PhotoPlaceholder({ image }: { image: GalleryPageImage }) {
  const Icon = image.category === 'video' ? VideoFillIcon : ImageFillIcon
  return (
    <span className="flex size-full flex-col items-center justify-center gap-2 px-3 text-muted-foreground">
      <Icon aria-hidden className="size-6 shrink-0" />
      <span className="max-w-full truncate text-xs">{image.name}</span>
    </span>
  )
}

/** Gives the thumbnail trigger the file it reads (`useItemCard`). */
function WaitingPhoto({ image, children }: { image: GalleryPageImage; children: ReactNode }) {
  const user = useRouteLoaderData<Route.ComponentProps['loaderData']>('layout')!.user
  const [searchParams, setSearchParams] = useSearchParams()
  const item = useMemo(
    () =>
      toStashItem({
        id: image.id,
        name: image.name,
        type: 'file',
        category: image.category,
        size: BigInt(image.bytes),
        createdAt: image.createdAt,
        file: { mimeType: image.mimeType },
      } as Parameters<typeof toStashItem>[0]),
    [image]
  )
  return (
    <ItemCardContext.Provider value={{ ...item, user, searchParams, setSearchParams }}>
      <WatchedPhoto>{children}</WatchedPhoto>
    </ItemCardContext.Provider>
  )
}

function WatchedPhoto({ children }: { children: ReactNode }) {
  const thumbnailRef = useThumbnailWhenVisible()
  return (
    <div ref={thumbnailRef} data-slot="gallery-waiting" className="size-full bg-muted">
      {children}
    </div>
  )
}
