/**
 * Hands the Images page's saved depth maps (streamed by its loader) to the
 * gallery tiles, which sway the ones that have a map. A module store keyed by
 * item id, so the memoised tiles re-render only when their own entry arrives,
 * not when the list does.
 *
 * @example
 * // the gallery, once
 * usePublishGalleryDepthMaps(loaderData.depthMaps)
 * // a tile
 * const sources = useGalleryDepthMap(image.id)
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { GalleryDepthMaps } from '@/types/stash.types'

export type GalleryDepthSources = GalleryDepthMaps[string]

export function createGalleryDepthStore() {
  let maps: GalleryDepthMaps = {}
  const listeners = new Set<() => void>()
  return {
    /** Replaces every entry: a new loader run lists the page's maps afresh. */
    set(next: GalleryDepthMaps) {
      maps = next
      listeners.forEach((listener) => listener())
    },
    /** The item's signed URLs, or null. The same object until `set` replaces it. */
    get(itemId: string): GalleryDepthSources | null {
      return maps[itemId] ?? null
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** The tab's one store, written by the gallery and read by its tiles. */
export const galleryDepthMaps = createGalleryDepthStore()

/** Publishes the loader's streamed depth maps once they arrive; a later run replaces them. */
export function usePublishGalleryDepthMaps(
  pending: Promise<GalleryDepthMaps> | null | undefined,
  store = galleryDepthMaps
): void {
  useEffect(() => {
    if (!pending) return
    let current = true
    pending.then(
      (maps) => {
        if (current) store.set(maps)
      },
      (error) => console.warn('Gallery depth maps not loaded', error)
    )
    return () => {
      current = false
    }
  }, [pending, store])
}

/** The signed map and colour copy for this item, or null when it has no saved depth map. */
export function useGalleryDepthMap(
  itemId: string,
  store = galleryDepthMaps
): GalleryDepthSources | null {
  return useSyncExternalStore(
    store.subscribe,
    () => store.get(itemId),
    () => null
  )
}
