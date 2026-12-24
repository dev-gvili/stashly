import {
  ImageFillIcon,
  LayersFillIcon,
  ItemPanelFillIcon,
  MinimizeFillIcon,
  ZoomInFillIcon,
  ZoomOutFillIcon,
} from '@/components/icons'
import { Button, SidebarTrigger, Tooltip, useSidebar } from '@/components/ui'
import { useDepthMap, useStoredDepthMap } from '@/hooks/useDepthMap'
import { displayedImage } from '@/hooks/useDisplayedImage'
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion'
import { useZoom } from '@/hooks/useZoom'
import type { StashItemImage, StoredDepthMap } from '@/types/stash.types'
import { cn } from '@/utils/styles'
import { ParallaxCanvas } from './parallax-canvas'
import { useEffect, useRef, useState, ViewTransition, type CSSProperties, type JSX } from 'react'

// Round ghost icon button — composed from the shadcn Button primitive.
function IconBtn({
  label,
  onClick,
  disabled,
  active,
  children,
}: React.ComponentProps<typeof Button> & {
  label: string
  active?: boolean
}): JSX.Element {
  return (
    <Tooltip content={label} side="top" align="center" asChild>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        aria-pressed={active}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'hover:bg-transparent data-[state=open]:bg-transparent',
          active && 'text-primary!'
        )}
      >
        {children}
      </Button>
    </Tooltip>
  )
}

/**
 * The image's on-screen box, from its stored dimensions: as large as it fits in
 * the stage, never past its natural size. The box exists before the file has
 * loaded, so a view transition from a gallery tile morphs into the image's real
 * place instead of into a 0×0 point (measured 9 Nov: `complete: false`, 0×0 at
 * capture). Without dimensions the image sizes itself on load as before.
 */
function fittedBox(
  image: StashItemImage['image']
): CSSProperties | undefined {
  if (!image?.width || !image.height) return undefined
  const { width, height } = image
  return {
    aspectRatio: `${width} / ${height}`,
    width: `min(${width}px, 100cqw, 100cqh * ${width / height})`,
  }
}

// ---------------------------------------------------------------------------
// ImageStage — pan & zoom image viewer
// Mirrors the gallery-image overlay's media region: scroll / pinch to zoom,
// drag to pan, and a floating control pill (zoom out · % · zoom in · reset)
// pinned to the bottom edge. Keyboard: +/= zoom in, - zoom out.
// ---------------------------------------------------------------------------

export function ImageStage({
  item,
  src,
  depthMap,
}: {
  item: StashItemImage
  src: string
  /** The item's saved depth map, streamed by the loader (null: none, or not an image). */
  depthMap?: Promise<StoredDepthMap | null> | null
}): JSX.Element {
  const zoom = useZoom()
  const { setOpen: setPanelOpen } = useSidebar('item_panel')
  useEffect(() => {
    // The desktop panel only: `toggleSidebar` also opened the phone's sheet,
    // which covered the file.
    setPanelOpen(true)
    return () => setPanelOpen(true)
  }, [])

  // Reset zoom whenever the displayed image changes.
  useEffect(() => zoom.reset(), [item.id])

  // The panel reads this very element (see `useDisplayedImage`), so the image
  // is requested with CORS from the start: one download, pixels readable. If
  // the bucket refuses CORS the load errors; `cors` flips off and the plain
  // load still shows the picture, with the panel told it can't read it.
  const imgRef = useRef<HTMLImageElement | null>(null)
  const [cors, setCors] = useState(true)
  useEffect(() => setCors(true), [item.id, src])
  const [loaded, setLoaded] = useState(false)
  useEffect(() => setLoaded(false), [item.id, src, cors])
  const report = (isLoaded: boolean) => {
    setLoaded(isLoaded)
    displayedImage.publish({
      itemId: item.id,
      element: imgRef.current,
      crossOrigin: cors,
      loaded: isLoaded,
    })
  }

  // Depth parallax: drawn in place of the image once there is a depth map for this item, made by
  // the panel in this tab or saved on an earlier visit.
  useStoredDepthMap(item.id, depthMap)
  // Off while zoomed (it would fight panning), under reduced motion, without CORS pixels, and
  // when the canvas reports it can't draw.
  const depth = useDepthMap(item.id)
  const reducedMotion = usePrefersReducedMotion()
  const [depthOn, setDepthOn] = useState(true)
  const [depthFailed, setDepthFailed] = useState(false)
  useEffect(() => setDepthFailed(false), [item.id, depth])
  const canDepth =
    Boolean(depth) && !reducedMotion && !depthFailed && cors && loaded && Boolean(item.image?.width)
  const showDepth = canDepth && depthOn && zoom.scale === 1
  // An image that finished before React attached `onLoad`/`onError` (server
  // rendered, or cached) is checked here instead.
  useEffect(() => {
    const element = imgRef.current
    if (!element?.complete) return
    if (element.naturalWidth > 0) report(true)
    else if (cors) setCors(false)
    else report(false)
  }, [cors, src, item.id])
  useEffect(() => () => displayedImage.clear(item.id), [item.id])

  // Keyboard zoom shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') zoom.zoomIn()
      else if (e.key === '-') zoom.zoomOut()
      else if (e.key === '0') zoom.reset()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [zoom])

  return (
    <div
      className="relative flex h-[calc(100vh-4rem)] max-h-[calc(100vh-4rem)] min-h-0 w-full items-center justify-center min-w-0 overflow-hidden gap-2 px-2 pb-16"
      onWheel={zoom.onWheel}
      onMouseDown={zoom.onMouseDown}
      onMouseMove={zoom.onMouseMove}
      onMouseUp={zoom.onMouseUp}
      onMouseLeave={zoom.onMouseUp}
      style={{
        cursor: zoom.scale > 1 ? 'grab' : 'default',
        // Lets the image size itself against this box (`cqw`/`cqh`) below.
        containerType: 'size',
      }}
    >
      {/* Missing src fallback */}
      {!src ? (
        <div className="flex flex-col items-center justify-center gap-3 text-muted-foreground">
          <ImageFillIcon className="size-12" />
          <p className="font-stashly text-sm">Image unavailable</p>
        </div>
      ) : (
        // Shared element with the gallery tile (same name); see GalleryTile.
        <ViewTransition key={item.id} name={`img-${item.id}`} default="none" share="auto">
        <img
          key={cors ? 'cors' : 'plain'}
          ref={imgRef}
          src={src}
          crossOrigin={cors ? 'anonymous' : undefined}
          onLoad={() => report(true)}
          onError={() => (cors ? setCors(false) : report(false))}
          alt={item.name}
          draggable={false}
          className={cn(
            'max-h-full max-w-full select-none rounded-xl ring-0 ring-accent border-none object-contain shadow-stashly transition-transform duration-150',
            // Kept in the page, the panel reads its pixels, but not drawn.
            showDepth && 'pointer-events-none invisible absolute'
          )}
          style={{
            transform: `translate(${zoom.tx}px, ${zoom.ty}px) scale(${zoom.scale})`,
            ...fittedBox(item.image),
          }}
        />
        </ViewTransition>
      )}

      {showDepth && depth && imgRef.current && (
        <ParallaxCanvas
          key={`${item.id}-${depth.png.size}`}
          image={imgRef.current}
          depth={depth}
          alt={item.name}
          onUnavailable={() => setDepthFailed(true)}
          className="max-h-full max-w-full select-none rounded-xl shadow-stashly"
          style={fittedBox(item.image)}
        />
      )}

      {/* floating zoom controls */}
      {src && (
        <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-input bg-sidebar p-1 shadow-stashly backdrop-blur-sm">
          <IconBtn
            label="Zoom out"
            onClick={zoom.zoomOut}
            disabled={zoom.scale <= 1}
          >
            <ZoomOutFillIcon className="size-5" />
          </IconBtn>
          <span className="w-11 text-center font-stashly text-xs tabular-nums text-muted-foreground">
            {Math.round(zoom.scale * 100)}%
          </span>
          <IconBtn
            label="Zoom in"
            onClick={zoom.zoomIn}
            disabled={zoom.scale >= 5}
          >
            <ZoomInFillIcon className="size-5" />
          </IconBtn>
          <IconBtn
            label="Reset zoom"
            onClick={zoom.reset}
            disabled={zoom.scale === 1}
          >
            <MinimizeFillIcon className="size-5" />
          </IconBtn>
          {canDepth && (
            <IconBtn
              label="Depth effect"
              onClick={() => setDepthOn((on) => !on)}
              active={depthOn}
            >
              <LayersFillIcon className="size-5" />
            </IconBtn>
          )}
          <SidebarTrigger
            sidebarId="item_panel"
            asChild
            tooltip="Toggle Item Panel"
          >
            <IconBtn label="Toggle Item Panel" onClick={zoom.reset}>
              <ItemPanelFillIcon
                className={cn('size-5 text-muted-foreground')}
              />
            </IconBtn>
          </SidebarTrigger>
        </div>
      )}
    </div>
  )
}
