/**
 * The swaying layer of a gallery tile whose image has a saved depth map: a
 * canvas over the thumbnail that the sway worker draws while the tile is on
 * screen. It fades in after its first frame, so the thumbnail shows until
 * then, and stays hidden for good when the sway can't run (no WebGL, a failed
 * download), under reduced motion, or for an image without a map.
 */
import { useRef, type JSX } from 'react'
import { useDepthSway } from '@/hooks/useDepthSway'
import { useGalleryDepthMap } from '@/hooks/useGalleryDepthMaps'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { cn } from '@/utils/styles'

export function GallerySwayCanvas({
  itemId,
  className,
}: {
  itemId: string
  /** Matches the thumbnail's own transform classes (the hover zoom). */
  className?: string
}): JSX.Element | null {
  const sources = useGalleryDepthMap(itemId)
  const reducedMotion = usePrefersReducedMotion()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const { drawn, failed } = useDepthSway(canvasRef, sources, itemId, !reducedMotion)
  if (!sources || reducedMotion) return null
  return (
    <canvas
      // A canvas is handed to the sway worker for good, so another item needs a new one.
      key={itemId}
      ref={canvasRef}
      aria-hidden
      data-slot="gallery-sway"
      className={cn(
        'pointer-events-none absolute inset-0 size-full opacity-0 transition-[opacity,transform] duration-500 ease-gallery motion-reduce:transition-none',
        drawn && 'opacity-100',
        // Kept mounted so the hook's observer and handle are released on unmount.
        failed && 'hidden',
        className
      )}
    />
  )
}
