/**
 * Sways one gallery tile from its saved depth map while it is on screen.
 *
 * The tile's canvas is registered with the sway worker (`addSwayTile`) once.
 * The map and colour copy are downloaded the first time the tile comes near
 * the viewport and kept as blobs; each time it comes on screen they are sent
 * to the worker, which decodes and draws them, and each time it leaves, the
 * worker frees its textures. Nothing runs under reduced motion or without
 * sources.
 *
 * @example
 * const canvasRef = useRef<HTMLCanvasElement>(null)
 * const { drawn } = useDepthSway(canvasRef, sources, image.id)
 */
import { useEffect, useState, type RefObject } from 'react'
import type { GalleryDepthSources } from '@/hooks/useGalleryDepthMaps'
import { addSwayTile } from '@/utils/depth-sway-renderer'
import { swayPhase } from '@/utils/parallax'

/** A tile starts loading this far before it scrolls into view. */
const NEAR_VIEWPORT = '200px'

async function fetchBlob(url: string, signal: AbortSignal): Promise<Blob> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`depth sway download answered ${response.status}`)
  return response.blob()
}

export function useDepthSway(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  sources: GalleryDepthSources | null,
  itemId: string,
  enabled: boolean
): { drawn: boolean; failed: boolean } {
  const [drawn, setDrawn] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setDrawn(false)
    setFailed(false)
    const canvas = canvasRef.current
    if (!canvas || !sources || !enabled) return

    const handle = addSwayTile({
      canvas,
      phase: swayPhase(itemId),
      onDrawn: () => setDrawn(true),
      onUnavailable: () => setFailed(true),
    })
    if (!handle) {
      setFailed(true)
      return
    }

    const controller = new AbortController()
    let blobs: Promise<[Blob, Blob]> | null = null
    let visible = false

    const start = async () => {
      try {
        blobs ??= Promise.all([
          fetchBlob(sources.color, controller.signal),
          fetchBlob(sources.depth, controller.signal),
        ])
        const [color, depth] = await blobs
        // Left the screen, or unmounted, while downloading.
        if (!visible || controller.signal.aborted) return
        handle.show(color, depth)
      } catch (error) {
        if (controller.signal.aborted) return
        console.warn('Gallery depth sway not loaded', error)
        setFailed(true)
      }
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting === visible) return
        visible = entry.isIntersecting
        if (visible) void start()
        else handle.hide()
      },
      { rootMargin: NEAR_VIEWPORT }
    )
    // The tile's box, not the canvas: the box has `content-visibility: auto`, so
    // the canvas inside it isn't laid out while the box is far off screen.
    observer.observe(canvas.parentElement ?? canvas)

    return () => {
      observer.disconnect()
      controller.abort()
      handle.dispose()
    }
  }, [canvasRef, sources, itemId, enabled])

  return { drawn, failed }
}
