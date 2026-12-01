/**
 * Lets the item panel read the image the stage is already showing, so an
 * on-demand AI run never downloads the original from S3 a second time.
 *
 * The presigned URL is `no-store`, so a second `Image` or `fetch` for it would
 * pull the whole file again (measured 2 Dec 2026: 1.3 s for a 3024×4032 photo).
 * Instead `ImageStage` publishes its own `<img>` here and the panel draws that
 * element onto a canvas. The browser only lets a canvas read pixels from a
 * cross-origin image that was requested with CORS, so the stage loads it with
 * `crossOrigin="anonymous"` and falls back to a plain load (image still shows,
 * pixels unreadable, status `blocked`) when the bucket doesn't allow it.
 *
 * Never create your own `Image` or `fetch` for the stage's URL: capture from
 * the published element only.
 */
import { fitLongEdge } from '@/utils/caption-text'
import { useCallback, useSyncExternalStore } from 'react'

/** Long side of the image handed to the caption model; the worker downsizes to this anyway. */
export const CAPTURE_LONG_EDGE = 1024

/**
 * - `loading` — no image published yet, or it hasn't finished loading.
 * - `readable` — loaded with CORS: its pixels can be read.
 * - `blocked` — loaded without CORS (the bucket refused): shown, but unreadable.
 */
export type DisplayedImageStatus = 'loading' | 'readable' | 'blocked'

/** What the stage reports about its `<img>`. */
export interface DisplayedImageReport {
  itemId: string
  element: HTMLImageElement | null
  /** Whether the element was requested with `crossOrigin="anonymous"`. */
  crossOrigin: boolean
  /** Whether it has finished loading. */
  loaded: boolean
}

export interface DisplayedImageSnapshot {
  itemId: string | null
  status: DisplayedImageStatus
}

const EMPTY: DisplayedImageSnapshot = { itemId: null, status: 'loading' }

export function statusOf(report: DisplayedImageReport | null): DisplayedImageStatus {
  if (!report || !report.element || !report.loaded) return 'loading'
  return report.crossOrigin ? 'readable' : 'blocked'
}

/** A tiny external store: one published image at a time. */
export function createDisplayedImageStore() {
  let report: DisplayedImageReport | null = null
  let snapshot: DisplayedImageSnapshot = EMPTY
  const listeners = new Set<() => void>()

  const emit = () => {
    const next = report
      ? { itemId: report.itemId, status: statusOf(report) }
      : EMPTY
    // Keep the same object when nothing changed: useSyncExternalStore compares by identity.
    if (next.itemId === snapshot.itemId && next.status === snapshot.status) return
    snapshot = next
    listeners.forEach((listener) => listener())
  }

  return {
    publish(next: DisplayedImageReport) {
      report = next
      emit()
    },
    /** Forgets the image, unless a newer one has replaced it already. */
    clear(itemId: string) {
      if (report?.itemId !== itemId) return
      report = null
      emit()
    },
    getSnapshot: () => snapshot,
    getReport: () => report,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export type DisplayedImageStore = ReturnType<typeof createDisplayedImageStore>

/** The tab's one store, shared by the stage (publisher) and the panel (reader). */
export const displayedImage = createDisplayedImageStore()

/**
 * Draws the published image, shrunk to `CAPTURE_LONG_EDGE`, into a JPEG `File`.
 * Returns null when there is nothing readable to capture for this item.
 *
 * @param name - The file name to give the capture (the item's name).
 */
export async function captureDisplayedImage(
  store: DisplayedImageStore,
  itemId: string,
  name: string
): Promise<File | null> {
  const report = store.getReport()
  if (!report || report.itemId !== itemId || statusOf(report) !== 'readable') return null
  const element = report.element
  if (!element || element.naturalWidth === 0) return null

  const { width, height } = fitLongEdge(
    element.naturalWidth,
    element.naturalHeight,
    CAPTURE_LONG_EDGE
  )
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')?.drawImage(element, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.92)
  )
  return blob ? new File([blob], name, { type: 'image/jpeg' }) : null
}

/**
 * The panel's view of the stage's image: whether it can be read, and a way to
 * capture it. For an item the stage isn't showing, the status stays `loading`.
 *
 * @example
 * const { status, capture } = useDisplayedImage(item.id)
 * const file = status === 'readable' ? await capture(item.name) : null
 */
export function useDisplayedImage(itemId: string) {
  const snapshot = useSyncExternalStore(
    displayedImage.subscribe,
    displayedImage.getSnapshot,
    () => EMPTY
  )
  const status: DisplayedImageStatus = snapshot.itemId === itemId ? snapshot.status : 'loading'
  const capture = useCallback(
    (name: string) => captureDisplayedImage(displayedImage, itemId, name),
    [itemId]
  )
  return { status, capture }
}
