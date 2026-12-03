/**
 * Hands a depth map from the item panel (where the "Depth map" button runs) to
 * the image stage (where the parallax effect draws it). They are siblings, so
 * the map goes through a tiny external store, like `useDisplayedImage` does in
 * the other direction.
 *
 * Only the latest item's map is kept: the map is not stored anywhere yet, so
 * holding every item's would only hold memory for nothing. Opening another
 * item's map replaces it; reloading the page forgets it.
 *
 * @example
 * // panel, when the feature finishes
 * depthMaps.publish({ itemId, png, width, height })
 * // stage
 * const depth = useDepthMap(item.id)
 */
import { useSyncExternalStore } from 'react'

export interface DepthMapEntry {
  itemId: string
  /** The grey PNG the feature produced (nearest = white). */
  png: Blob
  width: number
  height: number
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
  return { itemId, png, width, height }
}
