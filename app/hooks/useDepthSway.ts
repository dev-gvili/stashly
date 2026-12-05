/**
 * Sways one gallery tile from its saved depth map while it is on screen.
 *
 * The map and colour copy are downloaded the first time the tile comes near
 * the viewport and kept as blobs; each time it comes on screen they are
 * decoded and handed to the shared renderer (`addSwayTile`), and each time it
 * leaves, its textures are freed. Nothing runs under reduced motion or
 * without sources.
 *
 * @example
 * const canvasRef = useRef<HTMLCanvasElement>(null)
 * const { drawn } = useDepthSway(canvasRef, sources, image.id)
 */
import { useEffect, useState, type RefObject } from 'react'
import type { GalleryDepthSources } from '@/hooks/useGalleryDepthMaps'
import { addSwayTile, type SwayTileHandle } from '@/utils/depth-sway-renderer'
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

    const controller = new AbortController()
    let blobs: Promise<[Blob, Blob]> | null = null
    let handle: SwayTileHandle | null = null
    let visible = false
    let generation = 0

    const stop = () => {
      handle?.dispose()
      handle = null
    }
    const start = async () => {
      const mine = ++generation
      try {
        blobs ??= Promise.all([
          fetchBlob(sources.color, controller.signal),
          fetchBlob(sources.depth, controller.signal),
        ])
        const [colorBlob, depthBlob] = await blobs
        const [color, depth] = await Promise.all([
          createImageBitmap(colorBlob),
          createImageBitmap(depthBlob),
        ])
        // Left the screen, or unmounted, while decoding.
        if (mine !== generation || !visible || controller.signal.aborted) {
          color.close()
          depth.close()
          return
        }
        handle = addSwayTile({
          canvas,
          color,
          depth,
          phase: swayPhase(itemId),
          onDrawn: () => setDrawn(true),
          onUnavailable: () => setFailed(true),
        })
        color.close()
        depth.close()
        if (!handle) setFailed(true)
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
        else {
          generation++
          stop()
        }
      },
      { rootMargin: NEAR_VIEWPORT }
    )
    // The tile's box, not the canvas: the box has `content-visibility: auto`, so
    // the canvas inside it isn't laid out while the box is far off screen.
    observer.observe(canvas.parentElement ?? canvas)

    return () => {
      observer.disconnect()
      controller.abort()
      generation++
      stop()
    }
  }, [canvasRef, sources, itemId, enabled])

  return { drawn, failed }
}
