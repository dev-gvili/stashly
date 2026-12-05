/**
 * The page's side of the gallery's depth sway: hands each tile's canvas to
 * one worker (`depth-sway.worker.ts`) that draws every tile from one WebGL
 * context, off the main thread.
 *
 * Chrome keeps about 16 WebGL contexts alive per page and drops the oldest
 * past that, and the Images page shows dozens of tiles, so no tile owns a
 * context. A tile's canvas is transferred to the worker once
 * (`transferControlToOffscreen`) and lives there until it is detached; the
 * page only tells the worker when the tile shows, hides, or changes size.
 *
 * Browser only: nothing runs until the first `addSwayTile`.
 */
import type { SwayWorkerRequest, SwayWorkerResponse } from '@/workers/depth-sway.worker'
import { swayBufferEdge } from '@/utils/parallax'

export interface SwayTileInput {
  /** The tile's own canvas, sized by CSS. Handed to the worker for good on first use. */
  canvas: HTMLCanvasElement
  /** Starting angle of the orbit (`swayPhase`). */
  phase: number
  /** Called after the first frame lands in the tile's canvas. */
  onDrawn?: () => void
  /** Called when the sway can't draw this tile (no WebGL, lost context, bad pictures): show the plain image. */
  onUnavailable?: () => void
}

export interface SwayTileHandle {
  /** Starts drawing the tile from its colour copy and depth map. */
  show: (color: Blob, depth: Blob) => void
  /** Stops drawing the tile and frees its textures; its canvas keeps the last frame. */
  hide: () => void
  /** Releases the tile. Safe to call twice. */
  dispose: () => void
}

interface TileRecord {
  key: number
  canvas: HTMLCanvasElement
  input: SwayTileInput
  shown: boolean
  drawn: boolean
  failed: boolean
  edge: number
  aspect: number
  /** A release waiting out a StrictMode remount; a new registration cancels it. */
  detachTimer: ReturnType<typeof setTimeout> | null
}

/**
 * How long a released tile keeps its canvas in the worker. React's StrictMode
 * unmounts and remounts every effect in development, and a canvas can be
 * handed over only once, so the release waits for a remount that might follow.
 */
const DETACH_DELAY_MS = 1000

let worker: Worker | null = null
/** Set once the worker said it can't draw: every tile shows its plain image. */
let broken = false
let nextKey = 1
const records = new Map<number, TileRecord>()
const byCanvas = new WeakMap<HTMLCanvasElement, TileRecord>()
/** Canvases handed to the worker; one released for good can't be handed over again. */
const transferred = new WeakSet<HTMLCanvasElement>()
let resizeObserver: ResizeObserver | null = null

function supported(): boolean {
  return (
    typeof Worker === 'function' &&
    typeof OffscreenCanvas === 'function' &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function' &&
    typeof ResizeObserver === 'function'
  )
}

function send(message: SwayWorkerRequest, transfer: Transferable[] = []) {
  worker?.postMessage(message, transfer)
}

function markFailed(record: TileRecord) {
  if (record.failed) return
  record.failed = true
  record.shown = false
  record.input.onUnavailable?.()
}

function breakAll(message: string) {
  if (broken) return
  broken = true
  console.warn('Gallery depth sway unavailable', message)
  for (const record of records.values()) markFailed(record)
}

function getWorker(): Worker {
  if (worker) return worker
  const started = new Worker(new URL('../workers/depth-sway.worker.ts', import.meta.url), {
    type: 'module',
  })
  started.onmessage = (event: MessageEvent<SwayWorkerResponse>) => {
    const message = event.data
    if (message.type === 'unavailable') {
      breakAll(message.message)
      return
    }
    const record = records.get(message.key)
    if (!record) return
    if (message.type === 'drawn') {
      record.drawn = true
      record.input.onDrawn?.()
    } else {
      console.warn('Gallery depth sway tile failed', message.message)
      markFailed(record)
    }
  }
  started.onerror = (event) => {
    breakAll(`worker failed: ${event.message}`)
    started.terminate()
  }
  // Hidden pages get no frames: the worker's fallback timer would otherwise keep drawing.
  const onVisibility = () => send({ type: 'visibility', hidden: document.hidden })
  document.addEventListener('visibilitychange', onVisibility)
  worker = started
  if (document.hidden) onVisibility()
  return started
}

/** Device-pixel box of an observed canvas, from the most exact size the browser reports. */
function devicePixelBox(entry: ResizeObserverEntry): { width: number; height: number } {
  const device = entry.devicePixelContentBoxSize?.[0]
  if (device) return { width: device.inlineSize, height: device.blockSize }
  const css = entry.contentBoxSize?.[0]
  const ratio = window.devicePixelRatio || 1
  if (css) return { width: css.inlineSize * ratio, height: css.blockSize * ratio }
  return { width: entry.contentRect.width * ratio, height: entry.contentRect.height * ratio }
}

function observer(): ResizeObserver {
  resizeObserver ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      const record = byCanvas.get(entry.target as HTMLCanvasElement)
      if (!record) continue
      const { width, height } = devicePixelBox(entry)
      const edge = width > 0 && height > 0 ? swayBufferEdge(Math.max(width, height)) : 0
      const aspect = width > 0 && height > 0 ? width / height : record.aspect
      // A box that changes by a pixel keeps its buffer: only a new size bucket
      // or a new shape is worth a message.
      if (edge === record.edge && Math.abs(aspect - record.aspect) <= record.aspect * 0.005) continue
      record.edge = edge
      record.aspect = aspect
      send({ type: 'box', key: record.key, edge, aspect })
    }
  })
  return resizeObserver
}

function handleFor(record: TileRecord): SwayTileHandle {
  let disposed = false
  return {
    show(color, depth) {
      if (disposed || record.failed || broken) return
      record.shown = true
      send({ type: 'show', key: record.key, color, depth })
    },
    hide() {
      if (disposed || !record.shown) return
      record.shown = false
      send({ type: 'hide', key: record.key })
    },
    dispose() {
      if (disposed) return
      disposed = true
      if (record.shown) {
        record.shown = false
        send({ type: 'hide', key: record.key })
      }
      record.detachTimer = setTimeout(() => {
        record.detachTimer = null
        records.delete(record.key)
        byCanvas.delete(record.canvas)
        resizeObserver?.unobserve(record.canvas)
        send({ type: 'detach', key: record.key })
      }, DETACH_DELAY_MS)
    },
  }
}

/**
 * Registers a tile's canvas with the worker. Returns null when the sway can't
 * run here (no OffscreenCanvas, a canvas released earlier): the caller shows
 * the plain image. Registering the same canvas again (a StrictMode remount)
 * reuses it.
 */
export function addSwayTile(input: SwayTileInput): SwayTileHandle | null {
  if (broken || !supported()) return null
  const existing = byCanvas.get(input.canvas)
  if (existing) {
    if (existing.detachTimer) clearTimeout(existing.detachTimer)
    existing.detachTimer = null
    existing.input = input
    if (existing.failed) return null
    // The canvas still holds its last frame.
    if (existing.drawn) queueMicrotask(() => input.onDrawn?.())
    return handleFor(existing)
  }
  if (transferred.has(input.canvas)) return null

  let offscreen: OffscreenCanvas
  try {
    offscreen = input.canvas.transferControlToOffscreen()
  } catch (error) {
    console.warn('Gallery depth sway canvas not transferable', error)
    return null
  }
  transferred.add(input.canvas)
  const record: TileRecord = {
    key: nextKey++,
    canvas: input.canvas,
    input,
    shown: false,
    drawn: false,
    failed: false,
    edge: 0,
    aspect: 1,
    detachTimer: null,
  }
  records.set(record.key, record)
  byCanvas.set(input.canvas, record)
  getWorker()
  send({ type: 'attach', key: record.key, canvas: offscreen, phase: input.phase }, [offscreen])
  observer().observe(input.canvas, { box: 'device-pixel-content-box' })
  return handleFor(record)
}

/** How many tiles are being drawn now, for measurements and tests in the browser. */
export function swayTileCount(): number {
  let count = 0
  for (const record of records.values()) if (record.shown) count++
  return count
}

/** Browser checks only: loses the worker's WebGL context, as a GPU reset would. */
export function swayLoseContextForTest(): void {
  send({ type: 'lose-context' })
}
