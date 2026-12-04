/**
 * Hands a depth map from the item panel (where the "Depth map" button runs) to
 * the image stage (where the parallax effect draws it). They are siblings, so
 * the map goes through a tiny external store, like `useDisplayedImage` does in
 * the other direction.
 *
 * Only the latest item's map is kept. A map made in this tab is also saved as
 * the item's `depth/{itemId}.png`; on a later visit the page's loader streams
 * that back and `useStoredDepthMap` publishes it here, unless this tab has made
 * a fresher one.
 *
 * @example
 * // panel, when the feature finishes
 * depthMaps.publish({ itemId, png, width, height })
 * // stage
 * const depth = useDepthMap(item.id)
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { StoredDepthMap } from '@/types/stash.types'

export interface DepthMapEntry {
  itemId: string
  /** The grey PNG the feature produced (nearest = white). */
  png: Blob
  width: number
  height: number
  /** `run`: made in this tab. `saved`: loaded from the item's saved map. */
  source: 'run' | 'saved'
}

export function createDepthMapStore() {
  let entry: DepthMapEntry | null = null
  const listeners = new Set<() => void>()
  const emit = () => listeners.forEach((listener) => listener())

  return {
    publish(next: DepthMapEntry) {
      entry = next
      emit()
    },
    /** Forgets the map, unless another item's has replaced it already. */
    clear(itemId: string) {
      if (entry?.itemId !== itemId) return
      entry = null
      emit()
    },
    /** The map for `itemId`, or null. The same object until it is replaced, as `useSyncExternalStore` needs. */
    get(itemId: string): DepthMapEntry | null {
      return entry?.itemId === itemId ? entry : null
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type DepthMapStore = ReturnType<typeof createDepthMapStore>

/** The tab's one store, shared by the panel (publisher) and the stage (reader). */
export const depthMaps = createDepthMapStore()

/** The depth map for this item, or null while there is none. */
export function useDepthMap(itemId: string): DepthMapEntry | null {
  return useSyncExternalStore(
    depthMaps.subscribe,
    () => depthMaps.get(itemId),
    () => null
  )
}

/**
 * Reads a feature's result as a depth map: the Parallax feature's data, with a
 * PNG, and not the "flat" outcome. Anything else gives null.
 */
export function depthMapFromFeatureData(itemId: string, data: unknown): DepthMapEntry | null {
  if (!data || typeof data !== 'object') return null
  const { png, width, height, flat } = data as Record<string, unknown>
  if (flat === true) return null
  if (!(png instanceof Blob)) return null
  if (typeof width !== 'number' || typeof height !== 'number') return null
  return { itemId, png, width, height, source: 'run' }
}

/**
 * Downloads a saved depth map and reads its size. Null when the download or
 * the decode fails: the stage then shows the plain image.
 */
export async function loadStoredDepthMap(
  itemId: string,
  { url }: StoredDepthMap,
  signal?: AbortSignal
): Promise<DepthMapEntry | null> {
  try {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(`depth map download answered ${response.status}`)
    const png = await response.blob()
    const bitmap = await createImageBitmap(png)
    const { width, height } = bitmap
    bitmap.close()
    return { itemId, png, width, height, source: 'saved' }
  } catch (error) {
    if (!signal?.aborted) console.warn('Saved depth map not loaded', error)
    return null
  }
}

/**
 * Publishes the item's saved depth map (from the loader's streamed
 * `depthMap`) once it arrives. A map this tab already holds for the item wins:
 * it is the same or newer.
 */
export function useStoredDepthMap(
  itemId: string,
  stored: Promise<StoredDepthMap | null> | null | undefined,
  store: DepthMapStore = depthMaps
): void {
  useEffect(() => {
    if (!stored) return
    const controller = new AbortController()
    stored
      .then(async (map) => {
        if (!map || controller.signal.aborted || store.get(itemId)) return
        const entry = await loadStoredDepthMap(itemId, map, controller.signal)
        if (entry && !controller.signal.aborted && !store.get(itemId)) store.publish(entry)
      })
      .catch((error) => console.warn('Saved depth map not loaded', error))
    return () => controller.abort()
  }, [itemId, stored, store])
}
