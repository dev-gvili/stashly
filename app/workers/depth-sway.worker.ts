/**
 * Draws every swaying gallery tile from one WebGL context, off the main thread.
 *
 * Each tile's canvas is handed over once (`transferControlToOffscreen`) and
 * drawn through a `bitmaprenderer` context: the shared context renders the
 * tile's frame and gives the finished bitmap away
 * (`transferToImageBitmap` → `transferFromImageBitmap`), so no pixels are
 * copied and the page's main thread does nothing per frame. Frames come at
 * `SWAY_TICK_MS` (15 per second) on the worker's own animation frames, every
 * visible tile in one batch.
 *
 * Measured 5 Dec 2026 (spike, 9 tiles, GTX 1650, sidebar toggle over 7.2 s):
 * page main thread 2305 ms against 2332 with no sway and 3340 for the old
 * main-thread renderer; 47.9 fps against 48.1 with no sway and 42.9.
 *
 * A tile holds GPU textures only while it is shown. Its buffer is a square of
 * `edge` device pixels, stretched by CSS to the tile's box; the crop already
 * accounts for the box's shape.
 */
/// <reference lib="webworker" />
import {
  PARALLAX_FRAGMENT,
  PARALLAX_MAX_SHIFT,
  SWAY_GRID_SEGMENTS,
  SWAY_VERTEX,
  buildGrid,
  coverCrop,
  parallaxUvScale,
  swayOffset,
  swayTickDue,
} from '@/utils/parallax'

export type SwayWorkerRequest =
  /** A new tile: its canvas, handed over for good. */
  | { type: 'attach'; key: number; canvas: OffscreenCanvas; phase: number }
  /** The tile came on screen: decode its pictures and start drawing it. */
  | { type: 'show'; key: number; color: Blob; depth: Blob }
  /** The tile left the screen: free its textures, keep its canvas. */
  | { type: 'hide'; key: number }
  /** The tile's buffer edge (device px, from `swayBufferEdge`) and box shape (width / height). */
  | { type: 'box'; key: number; edge: number; aspect: number }
  /** The tile's canvas is gone. */
  | { type: 'detach'; key: number }
  /** The page was hidden or shown. */
  | { type: 'visibility'; hidden: boolean }
  /** Browser checks only: lose the context, as a GPU reset would. */
  | { type: 'lose-context' }

export type SwayWorkerResponse =
  /** The tile's first frame is in its canvas. */
  | { type: 'drawn'; key: number }
  /** The tile's pictures couldn't be decoded or uploaded. */
  | { type: 'tile-failed'; key: number; message: string }
  /** The context can't draw (no WebGL, or lost): every tile shows its plain image. */
  | { type: 'unavailable'; message: string }

interface Tile {
  key: number
  context: ImageBitmapRenderingContext
  phase: number
  edge: number
  aspect: number
  /** Bumped by every show and hide, so a decode that finishes late is dropped. */
  generation: number
  textures: { color: WebGLTexture; depth: WebGLTexture; colorAspect: number } | null
  drawn: boolean
}

interface Gl {
  canvas: OffscreenCanvas
  gl: WebGLRenderingContext
  indexCount: number
  offset: WebGLUniformLocation | null
  crop: WebGLUniformLocation | null
}

const tiles = new Map<number, Tile>()
let shared: Gl | null = null
let broken = false
let frame = 0
let lastTick: number | null = null
/** The page is hidden: no frames until it shows again. */
let paused = false

const post = (message: SwayWorkerResponse) => (self as unknown as Worker).postMessage(message)

/**
 * Frames come from the worker's animation frames, which keep them in step with
 * the display. Chrome doesn't always deliver one, though: after every tile's
 * canvas left the page (a visit to the file page), a frame asked for then
 * didn't arrive until seconds after new canvases came back. So each request
 * also sets a timer that runs the frame itself if the animation frame is late.
 */
const FRAME_FALLBACK_MS = 100
const hasAnimationFrames = typeof self.requestAnimationFrame === 'function'
let fallback: ReturnType<typeof setTimeout> | null = null

function requestFrame() {
  if (frame || fallback || broken || paused) return
  const run = (now: number) => {
    if (frame) cancelFrame()
    if (fallback) clearTimeout(fallback)
    fallback = null
    loop(now)
  }
  if (hasAnimationFrames) frame = self.requestAnimationFrame(run)
  fallback = setTimeout(() => run(performance.now()), hasAnimationFrames ? FRAME_FALLBACK_MS : 16)
}

function cancelFrame() {
  if (frame && hasAnimationFrames) self.cancelAnimationFrame(frame)
  frame = 0
}

function stopFrames() {
  cancelFrame()
  if (fallback) clearTimeout(fallback)
  fallback = null
}

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader) ?? 'shader')
  }
  return shader
}

function upload(gl: WebGLRenderingContext, unit: number, source: ImageBitmap): WebGLTexture {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture')
  gl.activeTexture(unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return texture
}

/** Builds the shared context on first use. Null (and `broken`) when WebGL can't run the mesh here. */
function sharedGl(): Gl | null {
  if (shared || broken) return shared
  try {
    const canvas = new OffscreenCanvas(1, 1)
    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      // Each frame is given away with transferToImageBitmap right after it is drawn.
      preserveDrawingBuffer: false,
    })
    if (!gl) throw new Error('no webgl in a worker')
    // The vertex shader reads the depth map, which some old GPUs can't do.
    if (gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) < 1) throw new Error('vertex textures')

    const program = gl.createProgram()
    if (!program) throw new Error('program')
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, SWAY_VERTEX))
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, PARALLAX_FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('link')
    gl.useProgram(program)

    const grid = buildGrid(SWAY_GRID_SEGMENTS)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, grid.positions, gl.STATIC_DRAW)
    const position = gl.getAttribLocation(program, 'aUv')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.indices, gl.STATIC_DRAW)

    gl.uniform1i(gl.getUniformLocation(program, 'uImage'), 0)
    gl.uniform1i(gl.getUniformLocation(program, 'uDepth'), 1)
    gl.uniform1f(gl.getUniformLocation(program, 'uMaxShift'), PARALLAX_MAX_SHIFT)
    gl.uniform1f(gl.getUniformLocation(program, 'uScale'), parallaxUvScale())

    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault()
      fail('context lost')
    })
    shared = {
      canvas,
      gl,
      indexCount: grid.indices.length,
      offset: gl.getUniformLocation(program, 'uOffset'),
      crop: gl.getUniformLocation(program, 'uCrop'),
    }
    return shared
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
    return null
  }
}

/** The context can't draw any more: the page shows every tile's plain image. */
function fail(message: string) {
  if (broken) return
  broken = true
  shared = null
  stopFrames()
  for (const tile of tiles.values()) tile.textures = null
  post({ type: 'unavailable', message })
}

function freeTextures(tile: Tile) {
  if (tile.textures && shared) {
    shared.gl.deleteTexture(tile.textures.color)
    shared.gl.deleteTexture(tile.textures.depth)
  }
  tile.textures = null
}

function drawAll(now: number) {
  const ctx = shared
  if (!ctx) return
  const { gl, canvas } = ctx
  // Tiles of one size together, so the shared buffer is resized at most once per size.
  const ready = [...tiles.values()]
    .filter((tile) => tile.textures && tile.edge > 0)
    .sort((a, b) => a.edge - b.edge)
  for (const tile of ready) {
    const textures = tile.textures!
    const edge = tile.edge
    if (canvas.width !== edge || canvas.height !== edge) {
      canvas.width = edge
      canvas.height = edge
    }
    gl.viewport(0, 0, edge, edge)
    const crop = coverCrop(textures.colorAspect, tile.aspect)
    const offset = swayOffset(now, tile.phase)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, textures.color)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, textures.depth)
    gl.uniform4f(ctx.crop, crop.x, crop.y, crop.width, crop.height)
    gl.uniform2f(ctx.offset, offset.x, offset.y)
    gl.drawElements(gl.TRIANGLES, ctx.indexCount, gl.UNSIGNED_SHORT, 0)
    tile.context.transferFromImageBitmap(canvas.transferToImageBitmap())
    if (!tile.drawn) {
      tile.drawn = true
      post({ type: 'drawn', key: tile.key })
    }
  }
}

function loop(now: number) {
  if (broken || paused) return
  let any = false
  for (const tile of tiles.values()) if (tile.textures) any = true
  if (!any) {
    lastTick = null
    return
  }
  const tick = swayTickDue(lastTick, now)
  lastTick = tick.nextLast
  if (tick.due) {
    try {
      drawAll(now)
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
      return
    }
  }
  requestFrame()
}

async function show(tile: Tile, colorBlob: Blob, depthBlob: Blob) {
  const mine = ++tile.generation
  let color: ImageBitmap | null = null
  let depth: ImageBitmap | null = null
  try {
    ;[color, depth] = await Promise.all([createImageBitmap(colorBlob), createImageBitmap(depthBlob)])
    // Hidden, detached or superseded while decoding.
    if (mine !== tile.generation || tiles.get(tile.key) !== tile) return
    const ctx = sharedGl()
    if (!ctx) return
    freeTextures(tile)
    tile.textures = {
      color: upload(ctx.gl, ctx.gl.TEXTURE0, color),
      depth: upload(ctx.gl, ctx.gl.TEXTURE1, depth),
      colorAspect: color.width / Math.max(1, color.height),
    }
    requestFrame()
  } catch (error) {
    if (broken) return
    post({ type: 'tile-failed', key: tile.key, message: error instanceof Error ? error.message : String(error) })
  } finally {
    color?.close()
    depth?.close()
  }
}

self.onmessage = (event: MessageEvent<SwayWorkerRequest>) => {
  const message = event.data
  if (message.type === 'lose-context') {
    shared?.gl.getExtension('WEBGL_lose_context')?.loseContext()
    return
  }
  if (message.type === 'visibility') {
    paused = message.hidden
    if (paused) stopFrames()
    else {
      lastTick = null
      requestFrame()
    }
    return
  }
  if (message.type === 'attach') {
    const context = message.canvas.getContext('bitmaprenderer')
    if (!context) {
      post({ type: 'tile-failed', key: message.key, message: 'no bitmaprenderer' })
      return
    }
    tiles.set(message.key, {
      key: message.key,
      context,
      phase: message.phase,
      edge: 0,
      aspect: 1,
      generation: 0,
      textures: null,
      drawn: false,
    })
    return
  }
  const tile = tiles.get(message.key)
  if (!tile) return
  if (broken) {
    if (message.type === 'show') post({ type: 'unavailable', message: 'sway unavailable' })
    if (message.type === 'detach') tiles.delete(message.key)
    return
  }
  switch (message.type) {
    case 'show':
      void show(tile, message.color, message.depth)
      break
    case 'hide':
      tile.generation++
      freeTextures(tile)
      break
    case 'box':
      tile.edge = message.edge
      tile.aspect = message.aspect
      break
    case 'detach':
      tile.generation++
      freeTextures(tile)
      tiles.delete(message.key)
      break
  }
}
