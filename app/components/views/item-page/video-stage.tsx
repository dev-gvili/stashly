import { useLinkedTime } from '@/hooks/useLinkedTime'
import {
  Forward10FillIcon,
  FullscreenFillIcon,
  LoaderIcon,
  MutedillIcon,
  PauseFillIcon,
  Previous10FillIcon,
  QuitFullscreenFillIcon,
  RefreshIcon,
  RepeatFillIcon,
  ResumeFillIcon,
  VideoFillIcon,
  VolumeFillIcon,
} from '@/components/icons'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Slider,
} from '@/components/ui'
import { useAutoHideControls } from '@/hooks/useAutoHideControls'
import { useVideoPlayer } from '@/hooks/useVideoPlayer'
import type { StashItemVideo } from '@/types/stash.types'
import { formatClock } from '@/utils/formaters'
import { videoRatio } from '@/utils/video-player'
import { cn } from '@/utils/styles'
import {
  useEffect,
  useRef,
  useState,
  ViewTransition,
  type CSSProperties,
  type JSX,
} from 'react'

const SKIP_SECONDS = 10
const RATES = [0.5, 1, 1.5, 2] as const

function VolIcon({
  muted,
  volume,
}: {
  muted: boolean
  volume: number
}): JSX.Element {
  if (muted || volume === 0) return <MutedillIcon className="size-5" />
  return <VolumeFillIcon className="size-5" />
}

// Round ghost icon button — composed from the shadcn Button primitive.
function IconBtn({
  label,
  onClick,
  children,
  variant = 'ghost',
  size = 'icon',
  className,
}: React.ComponentProps<typeof Button> & {
  label: string
  onClick?: () => void
}): JSX.Element {
  return (
    <Button
      variant={variant}
      size={size}
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.()
      }}
      className={cn('active:scale-90', TOUCH_BUTTON, className)}
    >
      {children}
    </Button>
  )
}

// ---------------------------------------------------------------------------
// VideoStage — Pill Bar · shadcn/ui variant
// Controls cluster into floating pills above the frame: a title pill, a
// segmented transport/utility pill, and a full-width seek bar pinned to the
// bottom edge. Rebuilt entirely from shadcn primitives (Button, Slider,
// DropdownMenu) on a dark popover surface for legibility over video.
//
// On a touch screen (`pointer-coarse`, so it is right before hydration) the
// same controls become one panel of two rows, seek above seven equal buttons at
// least 44px tall. Held upright, the frame takes the video's own shape and the
// panel sits below it; on its side, or in fullscreen, the panel lies over the
// bottom of the picture.
// ---------------------------------------------------------------------------

/** Touch, not fullscreen: the space under the 3.5rem header, measured for the frame. */
const TOUCH_STAGE =
  'pointer-coarse:h-[calc(100dvh-3.5rem)] pointer-coarse:[container-type:size] pointer-coarse:p-2 pointer-coarse:portrait:px-4 pointer-coarse:portrait:pt-16 pointer-coarse:portrait:pb-32'

/** Upright: as large as the video's shape allows. On its side: all the space. */
const TOUCH_FRAME =
  'pointer-coarse:portrait:aspect-(--video-ratio) pointer-coarse:portrait:w-[min(100cqw,calc(100cqh*var(--video-ratio)))] pointer-coarse:portrait:overflow-visible pointer-coarse:landscape:aspect-auto pointer-coarse:landscape:h-full'

/** The panel over the bottom of the picture (on its side, or fullscreen). */
const TOUCH_PANEL =
  'pointer-coarse:absolute pointer-coarse:inset-x-2 pointer-coarse:bottom-2 pointer-coarse:z-20 pointer-coarse:mx-auto pointer-coarse:flex pointer-coarse:max-w-xl pointer-coarse:flex-col-reverse pointer-coarse:rounded-xl pointer-coarse:border pointer-coarse:border-border pointer-coarse:bg-popover/80 pointer-coarse:px-2 pointer-coarse:py-1 pointer-coarse:text-popover-foreground pointer-coarse:shadow-md pointer-coarse:backdrop-blur-md pointer-coarse:transition-opacity pointer-coarse:duration-300'

/** Upright: below the picture, as wide as the page, and never hidden. */
const TOUCH_PANEL_BELOW =
  'pointer-coarse:portrait:inset-x-auto pointer-coarse:portrait:top-full pointer-coarse:portrait:bottom-auto pointer-coarse:portrait:left-1/2 pointer-coarse:portrait:mt-3 pointer-coarse:portrait:w-[100cqw] pointer-coarse:portrait:-translate-x-1/2 pointer-coarse:portrait:border-input pointer-coarse:portrait:bg-card pointer-coarse:portrait:shadow-none'

/** One of the seven equal buttons. */
const TOUCH_BUTTON = 'pointer-coarse:h-11 pointer-coarse:w-full'

/** Mute and Repeat go before the transport, so Play is the middle of the seven. */
const TOUCH_FIRST = 'pointer-coarse:order-first'

export function VideoStage({
  item,
  src,
}: {
  item: StashItemVideo
  src: string
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const v = useVideoPlayer(videoRef, containerRef)
  const { active, ping, setActive } = useAutoHideControls(2200)
  // Whether the last press was a finger (or a pen). A click event can't say so
  // in every browser, so the pointerdown before it is remembered.
  const touched = useRef(false)
  const [volOpen, setVolOpen] = useState(false)
  const [speedOpen, setSpeedOpen] = useState(false)

  const autoHide = true
  const show = !v.playing || !autoHide || active || v.ended || speedOpen
  const cursorHidden = v.playing && autoHide && !active

  const poster =
    item.thumbnails.find((t) => !t.url?.startsWith('#'))?.url ?? undefined
  const displayTitle = item.name.replace(/\.[^.]+$/, '')
  const ratio = videoRatio(v.size, item.video)
  const volPct = Math.round((v.muted ? 0 : v.volume) * 100)

  // A mouse plays and pauses by clicking the picture. A finger has no hover to
  // bring the controls back with, so its tap shows or hides them and only the
  // play buttons play or pause.
  const onPictureClick = () => {
    if (!touched.current) return v.togglePlay()
    if (!v.playing) return
    if (active) setActive(false)
    else ping()
  }

  // Reset transport when the source item changes.
  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    el.pause()
    el.currentTime = 0
  }, [item.id])

  // A sound search result opens the file at its moment (`?t=`).
  useLinkedTime(videoRef, item.id)

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case ' ':
      case 'k':
        e.preventDefault()
        v.togglePlay()
        ping()
        break
      case 'ArrowLeft':
      case 'j':
        e.preventDefault()
        v.skip(-SKIP_SECONDS)
        ping()
        break
      case 'ArrowRight':
      case 'l':
        e.preventDefault()
        v.skip(SKIP_SECONDS)
        ping()
        break
      case 'ArrowUp':
        e.preventDefault()
        v.setVolumeLevel(Math.min(1, v.volume + 0.1))
        ping()
        break
      case 'ArrowDown':
        e.preventDefault()
        v.setVolumeLevel(Math.max(0, v.volume - 0.1))
        ping()
        break
      case 'm':
        v.toggleMuted()
        ping()
        break
      case 'f':
        v.toggleFullscreen()
        break
    }
  }

  return (
    <div
      className={cn(
        'flex h-full w-full items-center justify-center overflow-hidden p-4',
        // A size container would hold the fixed fullscreen fallback inside it.
        !v.pseudoFs && TOUCH_STAGE
      )}
    >
      <div
        ref={containerRef}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          touched.current = e.pointerType !== 'mouse'
          // A press on a control keeps the controls up. A finger on the picture
          // is left to the click, which needs to know if they were showing.
          if (e.target !== videoRef.current) ping()
        }}
        onPointerMove={(e) => {
          // A finger dragging the seek bar must not have it fade away.
          if (e.pointerType === 'mouse' || e.target !== videoRef.current) ping()
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse' && v.playing) setActive(false)
        }}
        style={{ '--video-ratio': ratio } as CSSProperties}
        className={cn(
          'group relative w-full max-w-7xl select-none overflow-hidden rounded-xl border border-input bg-black shadow-2xl outline-none focus-visible:ring-2 focus-visible:ring-current/50',
          !v.fullscreen && cn('aspect-video', TOUCH_FRAME),
          v.fullscreen && 'rounded-none border-0',
          v.pseudoFs && 'fixed inset-0 z-9999 h-dvh! w-screen! max-w-none',
          cursorHidden && 'cursor-none'
        )}
      >
        {/* Shared element with the gallery tile (same name); see GalleryTile. */}
        <ViewTransition name={`img-${item.id}`} default="none" share="auto">
        <video
          ref={videoRef}
          src={src}
          poster={poster}
          preload="metadata"
          playsInline
          controls={false}
          disablePictureInPicture
          controlsList="nodownload nofullscreen noremoteplayback"
          onClick={onPictureClick}
          // Two quick taps are the controls going and coming back.
          onDoubleClick={() => !touched.current && v.toggleFullscreen()}
          className="absolute inset-0 h-full w-full rounded-[inherit] bg-black object-contain"
        />
        </ViewTransition>

        {/* Loading spinner */}
        {v.loading && src && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-white">
            <LoaderIcon className="size-10 animate-spin" />
          </div>
        )}

        {/* Missing src fallback */}
        {!src && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <VideoFillIcon className="size-12" />
            <p className="font-stashly text-sm">Video unavailable</p>
          </div>
        )}

        {/* Control layer — forced dark so popover surfaces stay legible over video */}
        {src && (
          <div className="dark">
            {/* title pill */}
            <div
              className={cn(
                'absolute left-4 top-4 z-10 transition-all duration-300',
                show ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0',
                // The page header already names the file.
                !v.fullscreen && 'pointer-coarse:hidden'
              )}
            >
              <div className="flex max-w-xs items-center gap-2 rounded-lg border border-border bg-popover/80 py-1.5 pl-3 pr-3.5 text-popover-foreground shadow-md backdrop-blur-md">
                <span className="size-1.5 shrink-0 rounded-full bg-primary" />
                <p className="truncate font-stashly text-xs font-medium">
                  {displayTitle}
                </p>
              </div>
            </div>

            {/* center play / replay — mouse only: on touch the panel's own play
                button is always there while the video is paused */}
            {!v.playing && (
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label={v.ended ? 'Replay' : 'Play'}
                onClick={(e) => {
                  e.stopPropagation()
                  v.togglePlay()
                }}
                className="absolute left-1/2 top-1/2 z-20 size-16 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-popover/80 text-popover-foreground shadow-lg backdrop-blur-md hover:bg-popover pointer-coarse:hidden"
              >
                {v.ended ? (
                  <RefreshIcon className="size-7" />
                ) : (
                  <ResumeFillIcon className="size-8" />
                )}
              </Button>
            )}

            {/* On a mouse this wrapper has no box and the bar and the seek line
                place themselves; on touch it is the panel that holds both. */}
            <div
              className={cn(
                'contents',
                TOUCH_PANEL,
                !v.fullscreen && TOUCH_PANEL_BELOW,
                !show && 'pointer-coarse:pointer-events-none pointer-coarse:opacity-0',
                !show &&
                  !v.fullscreen &&
                  'pointer-coarse:portrait:pointer-events-auto pointer-coarse:portrait:opacity-100'
              )}
            >
            {/* segmented pill bar — 16px from the bottom, centered */}
            <div
              className={cn(
                'absolute bottom-4 left-1/2 z-20 -translate-x-1/2 transition-all duration-300 pointer-coarse:static pointer-coarse:translate-0 pointer-coarse:opacity-100 pointer-coarse:[pointer-events:inherit]',
                show
                  ? 'translate-y-0 opacity-100'
                  : 'pointer-events-none translate-y-3 opacity-0'
              )}
            >
              <div className="grid w-lg max-w-[calc(100vw-2rem)] grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-border bg-popover/80 px-2 py-1 text-popover-foreground shadow-md backdrop-blur-md pointer-coarse:w-full pointer-coarse:max-w-none pointer-coarse:grid-cols-7 pointer-coarse:gap-0 pointer-coarse:border-0 pointer-coarse:bg-transparent pointer-coarse:p-0 pointer-coarse:shadow-none pointer-coarse:backdrop-blur-none">
                {/* left: time (beside the seek line on touch) */}
                <span className="pointer-coarse:hidden justify-self-start pl-1.5 font-stashly text-xs tabular-nums text-muted-foreground">
                  {formatClock(v.currentTime)}{' '}
                  <span className="opacity-60">/ {formatClock(v.duration)}</span>
                </span>

                {/* center: transport */}
                <div className="flex items-center gap-1 justify-self-center pointer-coarse:contents">
                  <IconBtn
                    label="Back 10 seconds"
                    onClick={() => v.skip(-SKIP_SECONDS)}
                  >
                    <Previous10FillIcon className="size-5" />
                  </IconBtn>
                  <Button
                    type="button"
                    variant="default"
                    size="icon-lg"
                    aria-label={v.playing ? 'Pause' : 'Play'}
                    className={TOUCH_BUTTON}
                    onClick={(e) => {
                      e.stopPropagation()
                      v.togglePlay()
                    }}
                  >
                    {v.playing ? (
                      <PauseFillIcon className="size-5" />
                    ) : (
                      <ResumeFillIcon className="size-6" />
                    )}
                  </Button>
                  <IconBtn
                    label="Forward 10 seconds"
                    onClick={() => v.skip(SKIP_SECONDS)}
                  >
                    <Forward10FillIcon className="size-5" />
                  </IconBtn>
                </div>

                {/* right: utilities */}
                <div className="flex items-center gap-1 justify-self-end pointer-coarse:contents">
                  {/* volume with vertical slider popover */}
                  <div
                    className={cn('relative flex items-center', TOUCH_FIRST)}
                    // Mouse only: a tap mutes, and a phone's own buttons set
                    // the level (iOS ignores `volume` from a page).
                    onPointerEnter={(e) => e.pointerType === 'mouse' && setVolOpen(true)}
                    onPointerLeave={() => setVolOpen(false)}
                  >
                    <IconBtn label="Mute" onClick={v.toggleMuted}>
                      <VolIcon muted={v.muted} volume={v.volume} />
                    </IconBtn>
                    {volOpen && (
                      <div className="absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 rounded-md border border-border bg-popover/90 p-2 shadow-md backdrop-blur-md">
                        <div className="flex h-full max-h-max items-center w-6 flex-col gap-1.5">
                          <Slider
                            orientation="vertical"
                            aria-label="Volume"
                            min={0}
                            max={100}
                            value={[volPct]}
                            onValueChange={([val]) =>
                              v.setVolumeLevel(val / 100)
                            }
                          />
                          <span className="font-stashly text-xs tabular-nums text-muted-foreground">
                            {volPct}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* repeat / loop toggle */}
                  <IconBtn
                    label={v.loop ? 'Disable repeat' : 'Repeat'}
                    onClick={v.toggleLoop}
                    className={cn(TOUCH_FIRST, v.loop && 'text-primary')}
                  >
                    <RepeatFillIcon className="size-5" />
                  </IconBtn>

                  {/* playback speed */}
                  <DropdownMenu
                    open={speedOpen}
                    onOpenChange={setSpeedOpen}
                    modal={false}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Playback speed"
                        className={cn('font-stashly tabular-nums text-xs', TOUCH_BUTTON)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {v.rate}x
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      side="top"
                      align="center"
                      sideOffset={16}
                      className='w-3!'
                    >
                      {RATES.map((r) => (
                        <DropdownMenuItem
                          key={r}
                          onClick={(e) => {
                            e.stopPropagation()
                            v.setRate(r)
                            setSpeedOpen(false)
                          }}
                          className={cn(
                            'justify-between font-stashly tabular-nums pointer-coarse:min-h-11',
                            v.rate === r && 'font-medium'
                          )}
                        >
                          {r}×{v.rate === r && <span>•</span>}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  <IconBtn
                    label={v.fullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    onClick={v.toggleFullscreen}
                  >
                    {v.fullscreen ? (
                      <QuitFullscreenFillIcon className="size-5" />
                    ) : (
                      <FullscreenFillIcon className="size-5" />
                    )}
                  </IconBtn>
                </div>
              </div>
            </div>

            {/* full-width seek bar pinned to the bottom edge */}
            <div
              className={cn(
                'absolute inset-x-0 bottom-0 z-20 px-3 pb-2 transition-opacity duration-300 pointer-coarse:[pointer-events:inherit] pointer-coarse:static pointer-coarse:flex pointer-coarse:items-center pointer-coarse:gap-3 pointer-coarse:px-2 pointer-coarse:pb-0 pointer-coarse:opacity-100',
                show ? 'opacity-100' : 'pointer-events-none opacity-0'
              )}
            >
              <span className="hidden font-stashly text-xs tabular-nums pointer-coarse:inline">
                {formatClock(v.currentTime)}
              </span>
              <Slider
                aria-label="Seek"
                min={0}
                max={v.duration || 0}
                step={0.1}
                value={[v.currentTime]}
                onValueChange={([val]) =>
                  v.seekFrac(v.duration ? val / v.duration : 0)
                }
                onClick={(e) => e.stopPropagation()}
                // The whole 44px row takes a touch, and the thumb always shows.
                className="pointer-coarse:h-11 pointer-coarse:[&_[data-slot=slider-thumb]]:opacity-100"
              />
              <span className="hidden font-stashly text-xs tabular-nums text-muted-foreground pointer-coarse:inline">
                {formatClock(v.duration)}
              </span>
            </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
