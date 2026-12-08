/**
 * Echo's player for a document (`docs/images/local-ai-features/proto-02-echo.png`):
 * the sentence being read, play/pause with time and a scrubber, where the
 * narration came from, and a download for offline listening. Shows a
 * narration made in this tab or one saved on an earlier visit; nothing when
 * there is neither.
 *
 * It publishes the sentence it is on (`echoStore.setPlaying`), which the
 * stage reads to highlight that sentence in the document.
 *
 * It floats over the document, so it can be minimized to one button (the audio
 * plays on), keeps one height whatever the sentence, and carries
 * `data-echo-card` so the page gives the stage room to scroll past it.
 */
import { echoStore, type PlayableNarration } from '@/ai/features/echo/store'
import { DownloadIcon, MinusFillIcon, PauseFillIcon, ResumeFillIcon, VolumeFillIcon } from '@/components/icons'
import { useNarration, useStoredNarration } from '@/hooks/useEcho'
import type { StoredNarration } from '@/types/stash.types'
import { Badge } from '@/ui/badge'
import { Button } from '@/ui/button'
import { narrationFileName } from '@/utils/narration'
import { audioErrorAction, formatClock, highlightSegment, narrationKey, resumePosition, segmentAt } from '@/utils/narration-playback'
import { cn } from '@/utils/styles'
import { useEffect, useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from 'react'

const VOICE_NAMES: Record<string, string> = { noa: 'Noa', adam: 'Adam' }

function provenance(n: PlayableNarration): string {
  if (n.source === 'saved') return `made on ${new Date(n.meta.createdAt).toLocaleDateString()} · saved`
  if (n.saved === 'saved') return 'made on this device · saved'
  if (n.saved === 'view-only') return 'made on this device · this tab only'
  return 'made on this device · not saved'
}

/** A seek bar: click or drag to move, arrow keys step 5 s. Square-ish, per the UI rules. */
function Scrubber({ value, max, onSeek }: { value: number; max: number; onSeek: (seconds: number) => void }): JSX.Element {
  const track = useRef<HTMLDivElement>(null)
  const seekAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = track.current?.getBoundingClientRect()
    if (!rect || rect.width === 0 || max <= 0) return
    onSeek(Math.min(max, Math.max(0, ((event.clientX - rect.left) / rect.width) * max)))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') onSeek(Math.min(max, value + 5))
    else if (event.key === 'ArrowLeft') onSeek(Math.max(0, value - 5))
    else return
    event.preventDefault()
  }
  const percent = max > 0 ? (value / max) * 100 : 0
  return (
    <div
      ref={track}
      role="slider"
      tabIndex={0}
      aria-label="Position"
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      aria-valuetext={`${formatClock(value)} of ${formatClock(max)}`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        seekAt(event)
      }}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event)
      }}
      onKeyDown={onKeyDown}
      className="relative h-2 w-full cursor-pointer rounded-sm bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
    >
      <div className="absolute inset-y-0 left-0 rounded-sm bg-primary" style={{ width: `${percent}%` }} />
    </div>
  )
}

export function NarrationPlayer({
  itemId,
  name,
  stored,
}: {
  itemId: string
  name: string
  /** The loader's streamed `getStoredNarration`, or null when the item has none to look for. */
  stored: Promise<StoredNarration | null> | null
}): JSX.Element | null {
  useStoredNarration(itemId, stored)
  const narration = useNarration(itemId)
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [minimized, setMinimized] = useState(false)
  const [ended, setEnded] = useState(false)
  const [failed, setFailed] = useState(false)
  const refreshed = useRef(false)
  /** Where playback was when a link was swapped, to continue from there once the new audio loads. */
  const resume = useRef<{ time: number; playing: boolean } | null>(null)

  const segments = narration?.meta.segments ?? []
  const current = segmentAt(segments, time)

  // The stage highlights the sentence the player is on, while it plays or is paused mid-way.
  useEffect(() => {
    echoStore.setPlaying(itemId, highlightSegment({ segments, time, playing, ended }))
  }, [itemId, current, playing, time, ended])
  useEffect(() => () => echoStore.setPlaying(itemId, null), [itemId])

  // A new narration (made again, or another voice) starts from the beginning. A new signed link for the same one does not.
  const key = narration ? narrationKey(narration) : null
  useEffect(() => {
    setPlaying(false)
    setEnded(false)
    setFailed(false)
    refreshed.current = false
    resume.current = null
    setTime(0)
    setDuration(narration?.meta.duration ?? 0)
    // One just made with Listen is shown even if the last one was put away.
    if (narration?.source === 'made') setMinimized(false)
  }, [key])

  if (!narration) return null

  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (el.paused) void el.play()
    else el.pause()
  }
  const seek = (seconds: number) => {
    if (audio.current) audio.current.currentTime = seconds
    setEnded(false)
    setTime(seconds)
  }
  // An expired signed link: ask for new ones once and carry on from the same place; if that fails too, say so.
  const onAudioError = () => {
    if (audioErrorAction(narration.source, refreshed.current) === 'fail') return setFailed(true)
    refreshed.current = true
    const el = audio.current
    resume.current = { time: resumePosition(el?.currentTime ?? time, duration), playing: playing || (el ? !el.paused && !el.ended : false) }
    void fetch(`/api/narration/${itemId}?intent=stored`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`narration answered ${response.status}`))))
      .then((body: { narration: StoredNarration | null }) => {
        if (!body.narration) throw new Error('narration is gone')
        echoStore.refreshSaved(itemId, { audioUrl: body.narration.audioUrl, downloadUrl: body.narration.downloadUrl })
        // Links are signed the same for a while, and an unchanged src doesn't load again by itself.
        if (body.narration.audioUrl === narration.audioUrl) audio.current?.load()
      })
      .catch(() => setFailed(true))
  }
  // The new link has loaded: continue where the old one stopped.
  const onMetadata = (el: HTMLAudioElement) => {
    if (Number.isFinite(el.duration)) setDuration(el.duration)
    const point = resume.current
    if (!point) return
    resume.current = null
    el.currentTime = resumePosition(point.time, el.duration)
    setTime(el.currentTime)
    if (point.playing) void el.play()
  }

  const sentence = current !== null ? segments[current]?.text : segments[0]?.text
  const total = duration || narration.meta.duration

  return (
    <>
      {/* Outside the card, so minimizing it doesn't stop the audio. */}
      <audio
        ref={audio}
        src={narration.audioUrl}
        preload="metadata"
        onPlay={() => {
          setPlaying(true)
          setEnded(false)
        }}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false)
          setEnded(true)
        }}
        onError={onAudioError}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => onMetadata(e.currentTarget)}
        className="hidden"
      />
      {minimized ? (
        <Button
          size="icon"
          variant="outline"
          className="pointer-events-auto size-10 rounded-sm bg-card! shadow-stashly"
          onClick={() => setMinimized(false)}
          aria-label="Show narration player"
          autoFocus
        >
          <VolumeFillIcon className="size-5" />
        </Button>
      ) : (
        <section
          aria-label="Narration"
          data-echo-card
          className="pointer-events-auto flex w-full max-w-md flex-col gap-2 rounded-md border border-border bg-card p-3 font-stashly shadow-stashly"
        >
          <header className="flex min-w-0 items-center justify-between gap-2">
            <h2 className="min-w-0 truncate text-sm font-medium text-foreground">{name}</h2>
            <div className="flex shrink-0 items-center gap-1">
              <Badge>
                Echo · {VOICE_NAMES[narration.meta.voice] ?? narration.meta.voice} · {narration.meta.lang}
              </Badge>
              <Button
                size="icon"
                variant="ghost"
                className="size-7 rounded-sm"
                onClick={() => setMinimized(true)}
                aria-label="Minimize player"
              >
                <MinusFillIcon className="size-4" />
              </Button>
            </div>
          </header>
          <div className="rounded-sm bg-muted px-3 py-2">
            {/* Two lines whatever the sentence, so the card never changes height. */}
            <p
              dir="auto"
              title={sentence}
              className={cn('line-clamp-2 h-8 text-xs leading-4 text-foreground', current === null && 'text-muted-foreground')}
            >
              {sentence ?? ' '}
            </p>
          </div>
          <div className="flex flex-col gap-2 rounded-sm bg-muted px-3 py-2">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Button
                  size="icon"
                  variant="ghost"
                  className="size-7 rounded-sm"
                  onClick={toggle}
                  aria-label={playing ? 'Pause' : 'Play'}
                >
                  {playing ? <PauseFillIcon className="size-4" /> : <ResumeFillIcon className="size-4" />}
                </Button>
                <span className="text-xs tabular-nums text-foreground">
                  {formatClock(time)} / {formatClock(total)}
                </span>
              </div>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{provenance(narration)}</span>
            </div>
            <Scrubber value={time} max={total} onSeek={seek} />
            {failed && (
              <p role="alert" className="text-xs text-destructive">
                This narration could not be loaded. Reload the page to try again.
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="rounded-sm" asChild>
              {/* A new tab, so a link that has expired can't replace the page. */}
              <a
                href={narration.downloadUrl ?? narration.audioUrl}
                download={narrationFileName(name)}
                target="_blank"
                rel="noreferrer"
              >
                <DownloadIcon className="size-4" />
                Download for offline
              </a>
            </Button>
          </div>
        </section>
      )}
    </>
  )
}
