/**
 * One WebGL context that draws every swaying gallery tile.
 *
 * Chrome keeps about 16 WebGL contexts alive per page and drops the oldest
 * past that, and the Images page shows dozens of tiles. So no tile owns a
 * context: this module keeps one off-screen canvas, draws each visible tile's
 * photo and depth map into it with the parallax mesh (`SWAY_VERTEX`, moved by
 * `swayOffset`), and copies the result into that tile's own 2D canvas. A tile
 * holds GPU textures only while it is registered, and the gallery registers a
 * tile only while it is on screen.
 *
 * Browser only: nothing runs until the first `addSwayTile`.
 */
import {
  PARALLAX_FRAGMENT,
  PARALLAX_MAX_SHIFT,
  SWAY_GRID_SEGMENTS,
  SWAY_VERTEX,
  buildGrid,
  coverCrop,
  parallaxUvScale,
  swayOffset,
} from '@/utils/parallax'

/** Frames are drawn at most this often: the orbit is slow, so 30 per second looks the same and costs half. */
export const SWAY_FRAME_MS = 1000 / 30
/** Long side of a tile's drawing buffer, whatever the screen's pixel ratio: the colour copy is 512 px. */
export const SWAY_MAX_BUFFER_EDGE = 768

export interface SwayTileInput {
  /** The tile's own canvas, sized by CSS; its buffer follows its box. */
  canvas: HTMLCanvasElement
  /** The colour copy of the whole photo. Uploaded, then no longer needed by the caller. */
  color: ImageBitmap
  /** The depth map, the same frame as `color`. */
  depth: ImageBitmap
  /** Starting angle of the orbit (`swayPhase`). */
  phase: number
  /** Called once, after the first frame lands in the tile's canvas. */
  onDrawn?: () => void
  /** Called when the shared context can't draw (no WebGL, or lost): show the plain image. */
  onUnavailable?: () => void
}

export interface SwayTileHandle {
  /** Stops drawing the tile and frees its textures. Safe to call twice. */
  dispose: () => void
}

interface Tile {
  input: SwayTileInput
  context: CanvasRenderingContext2D
  color: WebGLTexture
  depth: WebGLTexture
  colorAspect: number
  drawn: boolean
}

interface Gl {
  canvas: HTMLCanvasElement
  gl: WebGLRenderingContext
  indexCount: number
  uniforms: { offset: WebGLUniformLocation | null; crop: WebGLUniformLocation | null }
}

let shared: Gl | null = null
/** Set once WebGL proved unusable or the context was lost: every later tile shows its plain image. */
let broken = false
const tiles = new Set<Tile>()
let frame = 0
let lastDraw = 0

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

function upload(gl: WebGLRenderingContext, source: ImageBitmap): WebGLTexture {
  const texture = gl.createTexture()
  if (!texture) throw new Error('texture')
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return texture
}

/** Builds the shared context on first use. Null (and `broken`) when WebGL can't run the mesh. */
function sharedGl(): Gl | null {
  if (shared || broken) return shared
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', {
      antialias: false,
      alpha: false,
      // Each tile's frame is copied out right after it is drawn, in the same task.
      preserveDrawingBuffer: true,
    })
    if (!gl) throw new Error('no webgl')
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
      fail()
    })
    shared = {
      canvas,
      gl,
      indexCount: grid.indices.length,
      uniforms: {
        offset: gl.getUniformLocation(program, 'uOffset'),
        crop: gl.getUniformLocation(program, 'uCrop'),
      },
    }
    return shared
  } catch (error) {
    console.warn('Gallery depth sway unavailable', error)
    broken = true
    return null
  }
}

/** The context can't draw any more: every tile falls back to its plain image. */
function fail() {
  broken = true
  shared = null
  if (frame) cancelAnimationFrame(frame)
  frame = 0
  const lost = [...tiles]
  tiles.clear()
  for (const tile of lost) tile.input.onUnavailable?.()
}

/** A tile's buffer size from its box, or null while it has no size. */
function bufferSize(canvas: HTMLCanvasElement): { width: number; height: number } | null {
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  let width = Math.round(canvas.clientWidth * ratio)
  let height = Math.round(canvas.clientHeight * ratio)
  if (width < 1 || height < 1) return null
  const over = Math.max(width, height) / SWAY_MAX_BUFFER_EDGE
  if (over > 1) {
    width = Math.max(1, Math.round(width / over))
    height = Math.max(1, Math.round(height / over))
  }
  return { width, height }
}

function drawAll(now: number) {
  const ctx = shared
  if (!ctx) return
  const { gl, canvas: glCanvas } = ctx
  const sizes = new Map<Tile, { width: number; height: number }>()
  let needW = 1
  let needH = 1
  for (const tile of tiles) {
    const size = bufferSize(tile.input.canvas)
    if (!size) continue
    sizes.set(tile, size)
    needW = Math.max(needW, size.width)
    needH = Math.max(needH, size.height)
  }
  if (glCanvas.width < needW || glCanvas.height < needH) {
    glCanvas.width = Math.max(glCanvas.width, needW)
    glCanvas.height = Math.max(glCanvas.height, needH)
  }

  for (const [tile, { width, height }] of sizes) {
    const target = tile.input.canvas
    if (target.width !== width || target.height !== height) {
      target.width = width
      target.height = height
    }
    const crop = coverCrop(tile.colorAspect, width / height)
    const offset = swayOffset(now, tile.input.phase)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tile.color)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, tile.depth)
    gl.uniform4f(ctx.uniforms.crop, crop.x, crop.y, crop.width, crop.height)
    gl.uniform2f(ctx.uniforms.offset, offset.x, offset.y)
    // WebGL's viewport counts from the bottom; the copy below reads from the top.
    gl.viewport(0, glCanvas.height - height, width, height)
    gl.drawElements(gl.TRIANGLES, ctx.indexCount, gl.UNSIGNED_SHORT, 0)
    tile.context.drawImage(glCanvas, 0, 0, width, height, 0, 0, width, height)
    if (!tile.drawn) {
      tile.drawn = true
      tile.input.onDrawn?.()
    }
  }
}

function loop(now: number) {
  frame = 0
  if (tiles.size === 0) return
  if (now - lastDraw >= SWAY_FRAME_MS) {
    lastDraw = now
    try {
      drawAll(now)
    } catch (error) {
      console.warn('Gallery depth sway stopped', error)
      fail()
      return
    }
  }
  frame = requestAnimationFrame(loop)
}

/**
 * Starts drawing a tile. Returns null, and calls nothing, when WebGL can't run
 * here: the caller shows the plain image. The bitmaps are uploaded at once;
 * the caller may close them after this returns.
 */
export function addSwayTile(input: SwayTileInput): SwayTileHandle | null {
  const ctx = sharedGl()
  if (!ctx) return null
  const context = input.canvas.getContext('2d')
  if (!context) return null
  const { gl } = ctx
  let color: WebGLTexture
  let depth: WebGLTexture
  try {
    gl.activeTexture(gl.TEXTURE0)
    color = upload(gl, input.color)
    gl.activeTexture(gl.TEXTURE1)
    depth = upload(gl, input.depth)
  } catch (error) {
    console.warn('Gallery depth sway texture failed', error)
    return null
  }
  const tile: Tile = {
    input,
    context,
    color,
    depth,
    colorAspect: input.color.width / Math.max(1, input.color.height),
    drawn: false,
  }
  tiles.add(tile)
  if (!frame) frame = requestAnimationFrame(loop)

  let disposed = false
  return {
    dispose() {
      if (disposed) return
      disposed = true
      tiles.delete(tile)
      if (shared) {
        shared.gl.deleteTexture(tile.color)
        shared.gl.deleteTexture(tile.depth)
      }
      if (tiles.size === 0 && frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    },
  }
}

/** How many tiles are being drawn now, for measurements and tests in the browser. */
export function swayTileCount(): number {
  return tiles.size
}
