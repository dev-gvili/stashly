/**
 * Pure math and shader source for the depth-parallax effect on the image page.
 *
 * The depth map is 8-bit, nearest = 255 (see `depth-map.ts`). The canvas draws
 * the photo as a fine grid of vertices. Each vertex is moved on screen by the
 * pointer offset times how far its depth is from the middle: near points go one
 * way, far points the other, which reads as the camera moving. Moving the
 * geometry, rather than re-reading the photo at shifted places, means a
 * jump in depth stretches the picture across the gap. Reading it at shifted
 * places copied the near object onto the background beside it (a ghost,
 * measured 3 Dec on a comic page with hard edges).
 *
 * `displacementUv` and `screenPosition` are the formulas the vertex shader
 * runs, kept here so a test can pin them (the node test environment has no WebGL).
 */

/**
 * Largest move, as a fraction of the image width/height, at full depth and full
 * pointer offset. The photo is also drawn this much larger so the edges stay covered.
 */
export const PARALLAX_MAX_SHIFT = 0.015

/** Grid cells per side. 160 × 160 vertices stay under the 65,535 a 16-bit index reaches. */
export const PARALLAX_GRID_SEGMENTS = 160

/** Pointer position relative to the image box, each axis in -1..1 (0 = centre). */
export interface ParallaxOffset {
  x: number
  y: number
}

export interface PointerBox {
  left: number
  top: number
  width: number
  height: number
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Where a pointer is in the box, -1..1 per axis, clamped. A box with no size gives the centre. */
export function pointerToOffset(clientX: number, clientY: number, box: PointerBox): ParallaxOffset {
  if (!(box.width > 0) || !(box.height > 0)) return { x: 0, y: 0 }
  const x = ((clientX - box.left) / box.width) * 2 - 1
  const y = ((clientY - box.top) / box.height) * 2 - 1
  return { x: clamp(x, -1, 1), y: clamp(y, -1, 1) }
}

/**
 * Moves `current` toward `target` by exponential smoothing: the gap halves every
 * `halfLifeMs`, whatever the frame rate. A non-positive `dtMs` leaves it alone;
 * a non-positive half-life jumps straight to the target.
 */
export function smoothOffset(
  current: ParallaxOffset,
  target: ParallaxOffset,
  dtMs: number,
  halfLifeMs: number
): ParallaxOffset {
  if (!(dtMs > 0)) return current
  if (!(halfLifeMs > 0)) return target
  const keep = Math.pow(0.5, dtMs / halfLifeMs)
  return {
    x: target.x + (current.x - target.x) * keep,
    y: target.y + (current.y - target.y) * keep,
  }
}

/**
 * The scale applied to the picture's own coordinates so the moved picture still
 * covers the canvas: at the largest move its edge is still outside the frame.
 */
export function parallaxUvScale(maxShift: number = PARALLAX_MAX_SHIFT): number {
  return 1 - 2 * maxShift
}

/**
 * How far a point of depth `depth` (0..1, 1 = nearest) moves on screen, as a
 * fraction of the image size. Mid-depth never moves; near points move against
 * the pointer offset, far points with it.
 */
export function displacementUv(
  offset: ParallaxOffset,
  depth: number,
  maxShift: number = PARALLAX_MAX_SHIFT
): ParallaxOffset {
  const amount = (clamp(depth, 0, 1) - 0.5) * 2 * maxShift
  return { x: -offset.x * amount, y: -offset.y * amount }
}

/**
 * Where the picture's point `texel` (0..1 in the photo) is drawn on screen
 * (0..1 across the canvas): zoomed in a little about the centre, then moved by
 * its depth's displacement.
 */
export function screenPosition(
  texel: ParallaxOffset,
  offset: ParallaxOffset,
  depth: number,
  maxShift: number = PARALLAX_MAX_SHIFT
): ParallaxOffset {
  const scale = parallaxUvScale(maxShift)
  const move = displacementUv(offset, depth, maxShift)
  return {
    x: (texel.x - 0.5) / scale + 0.5 + move.x,
    y: (texel.y - 0.5) / scale + 0.5 + move.y,
  }
}

/**
 * A grid of `segments` × `segments` cells over 0..1 (y down, 0 at the top),
 * as vertex positions (x, y pairs) and triangle indices. The grid's own
 * coordinates double as the photo's texture coordinates.
 */
export function buildGrid(segments: number): { positions: Float32Array; indices: Uint16Array } {
  if (!Number.isInteger(segments) || segments < 1 || (segments + 1) ** 2 > 65536) {
    throw new RangeError(`grid segments must be 1..255, got ${segments}`)
  }
  const side = segments + 1
  const positions = new Float32Array(side * side * 2)
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const at = (row * side + col) * 2
      positions[at] = col / segments
      positions[at + 1] = row / segments
    }
  }
  const indices = new Uint16Array(segments * segments * 6)
  let write = 0
  for (let row = 0; row < segments; row++) {
    for (let col = 0; col < segments; col++) {
      const a = row * side + col
      const b = a + 1
      const c = a + side
      const d = c + 1
      indices.set([a, c, b, b, c, d], write)
      write += 6
    }
  }
  return { positions, indices }
}

export const PARALLAX_VERTEX = `
attribute vec2 aUv;
uniform sampler2D uDepth;
uniform vec2 uOffset;
uniform float uMaxShift;
uniform float uScale;
varying vec2 vUv;
void main() {
  float depth = texture2D(uDepth, aUv).r;
  vec2 screen = (aUv - 0.5) / uScale + 0.5 - uOffset * (depth - 0.5) * 2.0 * uMaxShift;
  vUv = aUv;
  gl_Position = vec4(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0, 0.0, 1.0);
}
`

export const PARALLAX_FRAGMENT = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D uImage;
void main() {
  gl_FragColor = texture2D(uImage, vUv);
}
`

// ---------------------------------------------------------------------------
// Gallery sway: the same mesh, moved by a slow orbit instead of the pointer,
// and cropped like `object-cover` to the tile's shape.
// ---------------------------------------------------------------------------

/** One full orbit of a gallery tile's sway, in ms. */
export const SWAY_PERIOD_MS = 6000

/** Grid cells per side for a gallery tile: a thumbnail needs far fewer than the full page. */
export const SWAY_GRID_SEGMENTS = 64

/** The part of the photo (0..1 per axis) a box shows under `object-fit: cover`, centred. */
export interface UvRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * What `object-fit: cover` keeps of a picture of aspect `sourceAspect`
 * (width / height) in a box of aspect `boxAspect`: the full extent on one axis,
 * a centred band on the other. A non-positive aspect keeps the whole picture.
 *
 * @example
 * coverCrop(2, 1) // → { x: 0.25, y: 0, width: 0.5, height: 1 }
 */
export function coverCrop(sourceAspect: number, boxAspect: number): UvRect {
  if (!(sourceAspect > 0) || !(boxAspect > 0)) return { x: 0, y: 0, width: 1, height: 1 }
  if (sourceAspect > boxAspect) {
    const width = boxAspect / sourceAspect
    return { x: (1 - width) / 2, y: 0, width, height: 1 }
  }
  const height = sourceAspect / boxAspect
  return { x: 0, y: (1 - height) / 2, width: 1, height }
}

/**
 * A tile's sway offset at `timeMs`: once round the unit circle every
 * `periodMs`, starting at `phase` (radians), so neighbouring tiles don't move
 * in step.
 */
export function swayOffset(timeMs: number, phase: number, periodMs: number = SWAY_PERIOD_MS): ParallaxOffset {
  const angle = (timeMs / periodMs) * Math.PI * 2 + phase
  return { x: Math.cos(angle), y: Math.sin(angle) }
}

/** A stable starting angle (0..2π) for an item, from its id. */
export function swayPhase(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return ((hash >>> 0) / 0x100000000) * Math.PI * 2
}

/**
 * The parallax vertex shader with a crop: the grid spans the tile, and the
 * photo and depth map are read from `uCrop` (x, y, width, height in 0..1).
 */
export const SWAY_VERTEX = `
attribute vec2 aUv;
uniform sampler2D uDepth;
uniform vec2 uOffset;
uniform float uMaxShift;
uniform float uScale;
uniform vec4 uCrop;
varying vec2 vUv;
void main() {
  vec2 tex = uCrop.xy + aUv * uCrop.zw;
  float depth = texture2D(uDepth, tex).r;
  vec2 screen = (aUv - 0.5) / uScale + 0.5 - uOffset * (depth - 0.5) * 2.0 * uMaxShift;
  vUv = tex;
  gl_Position = vec4(screen.x * 2.0 - 1.0, 1.0 - screen.y * 2.0, 0.0, 1.0);
}
`
