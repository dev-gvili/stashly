import { describe, expect, it } from 'vitest'
import {
  PARALLAX_FRAGMENT,
  PARALLAX_VERTEX,
  PARALLAX_MAX_SHIFT,
  PARALLAX_GRID_SEGMENTS,
  buildGrid,
  screenPosition,
  displacementUv,
  parallaxUvScale,
  pointerToOffset,
  smoothOffset,
  SWAY_GRID_SEGMENTS,
  SWAY_PERIOD_MS,
  SWAY_VERTEX,
  SWAY_TICK_MS,
  SWAY_MAX_BUFFER_EDGE,
  swayBufferEdge,
  swayTickDue,
  coverCrop,
  swayOffset,
  swayPhase,
} from '../parallax'

const box = { left: 100, top: 50, width: 200, height: 100 }

describe('pointerToOffset', () => {
  it('is 0,0 at the centre', () => {
    expect(pointerToOffset(200, 100, box)).toEqual({ x: 0, y: 0 })
  })
  it('is -1 at the top-left corner and 1 at the bottom-right', () => {
    expect(pointerToOffset(100, 50, box)).toEqual({ x: -1, y: -1 })
    expect(pointerToOffset(300, 150, box)).toEqual({ x: 1, y: 1 })
  })
  it('clamps a pointer outside the box', () => {
    expect(pointerToOffset(-500, 900, box)).toEqual({ x: -1, y: 1 })
  })
  it('gives the centre for a box with no size', () => {
    expect(pointerToOffset(5, 5, { left: 0, top: 0, width: 0, height: 10 })).toEqual({ x: 0, y: 0 })
    expect(pointerToOffset(5, 5, { left: 0, top: 0, width: Number.NaN, height: 10 })).toEqual({ x: 0, y: 0 })
  })
})

describe('smoothOffset', () => {
  const from = { x: 0, y: 0 }
  const to = { x: 1, y: -1 }
  it('halves the gap every half-life', () => {
    const next = smoothOffset(from, to, 100, 100)
    expect(next.x).toBeCloseTo(0.5)
    expect(next.y).toBeCloseTo(-0.5)
  })
  it('gives the same result in two half steps as in one whole step', () => {
    const half = smoothOffset(smoothOffset(from, to, 50, 100), to, 50, 100)
    const whole = smoothOffset(from, to, 100, 100)
    expect(half.x).toBeCloseTo(whole.x)
    expect(half.y).toBeCloseTo(whole.y)
  })
  it('leaves the value alone for no elapsed time', () => {
    expect(smoothOffset(from, to, 0, 100)).toBe(from)
    expect(smoothOffset(from, to, -5, 100)).toBe(from)
  })
  it('jumps to the target when the half-life is not positive', () => {
    expect(smoothOffset(from, to, 16, 0)).toBe(to)
  })
})

describe('displacementUv', () => {
  it('never moves mid-depth', () => {
    const moved = displacementUv({ x: 1, y: 1 }, 0.5)
    expect(Math.abs(moved.x)).toBe(0)
    expect(Math.abs(moved.y)).toBe(0)
  })
  it('moves the nearest point against the pointer and the farthest with it, by the full shift', () => {
    const near = displacementUv({ x: 1, y: 0 }, 1)
    const far = displacementUv({ x: 1, y: 0 }, 0)
    expect(near.x).toBeCloseTo(-PARALLAX_MAX_SHIFT)
    expect(far.x).toBeCloseTo(PARALLAX_MAX_SHIFT)
  })
  it('does not move at all with the pointer in the centre', () => {
    const moved = displacementUv({ x: 0, y: 0 }, 1)
    expect(Math.abs(moved.x)).toBe(0)
    expect(Math.abs(moved.y)).toBe(0)
  })
  it('clamps a depth outside 0..1', () => {
    expect(displacementUv({ x: 1, y: 0 }, 7).x).toBeCloseTo(-PARALLAX_MAX_SHIFT)
    expect(displacementUv({ x: 1, y: 0 }, -3).x).toBeCloseTo(PARALLAX_MAX_SHIFT)
  })
  it('honours a custom maximum shift', () => {
    expect(displacementUv({ x: 1, y: 0 }, 1, 0.05).x).toBeCloseTo(-0.05)
  })
})

describe('parallaxUvScale', () => {
  it('is 1 minus the shift on both sides', () => {
    expect(parallaxUvScale(0.05)).toBeCloseTo(0.9)
  })
})

describe('screenPosition', () => {
  const still = { x: 0, y: 0 }
  it('draws the picture slightly larger than the canvas, centred, with no pointer offset', () => {
    expect(screenPosition({ x: 0.5, y: 0.5 }, still, 1)).toEqual({ x: 0.5, y: 0.5 })
    expect(screenPosition({ x: 0, y: 0 }, still, 0.5).x).toBeLessThan(0)
    expect(screenPosition({ x: 1, y: 1 }, still, 0.5).x).toBeGreaterThan(1)
  })
  it('keeps the canvas covered at the largest move, at every edge', () => {
    for (const offset of [-1, 1]) {
      for (const depth of [0, 1]) {
        const left = screenPosition({ x: 0, y: 0 }, { x: offset, y: offset }, depth)
        const right = screenPosition({ x: 1, y: 1 }, { x: offset, y: offset }, depth)
        expect(left.x).toBeLessThanOrEqual(1e-9)
        expect(left.y).toBeLessThanOrEqual(1e-9)
        expect(right.x).toBeGreaterThanOrEqual(1 - 1e-9)
        expect(right.y).toBeGreaterThanOrEqual(1 - 1e-9)
      }
    }
  })
  it('moves near and far points of the same texel apart by twice the shift', () => {
    const near = screenPosition({ x: 0.5, y: 0.5 }, { x: 1, y: 0 }, 1)
    const far = screenPosition({ x: 0.5, y: 0.5 }, { x: 1, y: 0 }, 0)
    expect(far.x - near.x).toBeCloseTo(2 * PARALLAX_MAX_SHIFT)
  })
})

describe('buildGrid', () => {
  it('has (n+1)² vertices over 0..1 and 6 indices per cell', () => {
    const { positions, indices } = buildGrid(4)
    expect(positions.length).toBe(25 * 2)
    expect(indices.length).toBe(16 * 6)
    expect(Math.min(...positions)).toBe(0)
    expect(Math.max(...positions)).toBe(1)
  })
  it('puts y = 0 at the top row and x = 1 at the last column', () => {
    const { positions } = buildGrid(2)
    expect([positions[0], positions[1]]).toEqual([0, 0])
    expect([positions[4], positions[5]]).toEqual([1, 0])
    expect([positions[16], positions[17]]).toEqual([1, 1])
  })
  it('only indexes vertices that exist', () => {
    const { positions, indices } = buildGrid(7)
    expect(Math.max(...indices)).toBe(positions.length / 2 - 1)
  })
  it('covers each cell with two triangles of the same winding', () => {
    const { positions, indices } = buildGrid(3)
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]].map((i) => [
        positions[i * 2],
        positions[i * 2 + 1],
      ])
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
      // y points down in the grid, so the shared winding reads negative here.
      expect(area).toBeLessThan(0)
    }
  })
  it('refuses a grid a 16-bit index cannot address, and a non-integer one', () => {
    expect(() => buildGrid(256)).toThrow(RangeError)
    expect(() => buildGrid(0)).toThrow(RangeError)
    expect(() => buildGrid(2.5)).toThrow(RangeError)
  })
  it('accepts the configured grid', () => {
    expect(() => buildGrid(PARALLAX_GRID_SEGMENTS)).not.toThrow()
  })
})

describe('shaders', () => {
  it('read the uniforms the canvas sets', () => {
    for (const name of ['uDepth', 'uOffset', 'uMaxShift', 'uScale']) {
      expect(PARALLAX_VERTEX).toContain(name)
    }
    expect(PARALLAX_FRAGMENT).toContain('uImage')
  })
})

describe('coverCrop', () => {
  it('keeps a centred band of a wider picture', () => {
    expect(coverCrop(2, 1)).toEqual({ x: 0.25, y: 0, width: 0.5, height: 1 })
  })
  it('keeps a centred band of a taller picture', () => {
    expect(coverCrop(0.5, 1)).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 })
  })
  it('keeps everything when the shapes match, or an aspect is missing', () => {
    expect(coverCrop(1.5, 1.5)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    expect(coverCrop(0, 1)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
    expect(coverCrop(1, Number.NaN)).toEqual({ x: 0, y: 0, width: 1, height: 1 })
  })
  it('matches CSS object-cover: the kept part has the box’s aspect', () => {
    const source = 1376 / 768
    const box = 0.8
    const crop = coverCrop(source, box)
    expect((crop.width * source) / crop.height).toBeCloseTo(box)
  })
})

describe('swayOffset', () => {
  it('goes once round the unit circle per period, from its phase', () => {
    const start = swayOffset(0, 0)
    expect(start.x).toBeCloseTo(1)
    expect(start.y).toBeCloseTo(0)
    const quarter = swayOffset(SWAY_PERIOD_MS / 4, 0)
    expect(quarter.x).toBeCloseTo(0)
    expect(quarter.y).toBeCloseTo(1)
    const full = swayOffset(SWAY_PERIOD_MS, 0)
    expect(full.x).toBeCloseTo(1)
    expect(Math.hypot(swayOffset(1234, 2).x, swayOffset(1234, 2).y)).toBeCloseTo(1)
  })
  it('starts elsewhere for another phase', () => {
    expect(swayOffset(0, Math.PI).x).toBeCloseTo(-1)
  })
})

/** Frames a rAF loop at `hz` draws in `seconds` with swayTickDue gating it. */
function framesAt(hz: number, seconds: number, periodMs = SWAY_TICK_MS): number {
  let last: number | null = null
  let frames = 0
  for (let i = 0; i < hz * seconds; i++) {
    const tick = swayTickDue(last, (i * 1000) / hz, periodMs)
    if (tick.due) frames++
    last = tick.nextLast
  }
  return frames
}

describe('swayTickDue', () => {
  it('holds the exact rate on a 60 Hz and a 144 Hz display over 10 s', () => {
    expect(framesAt(60, 10)).toBe(150)
    expect(Math.abs(framesAt(144, 10) - 150)).toBeLessThanOrEqual(1)
    expect(framesAt(60, 10, 1000 / 30)).toBe(300)
  })
  it('keeps the rate when refresh timestamps jitter', () => {
    let last: number | null = null
    let frames = 0
    for (let i = 0; i < 600; i++) {
      const tick = swayTickDue(last, (i * 1000) / 60 + (i % 2 ? 0.3 : -0.3))
      if (tick.due) frames++
      last = tick.nextLast
    }
    expect(frames).toBe(150)
  })
  it('draws the first frame at once and restarts from now after a stall', () => {
    expect(swayTickDue(null, 500)).toEqual({ due: true, nextLast: 500 })
    expect(swayTickDue(0, 1000)).toEqual({ due: true, nextLast: 1000 })
    expect(swayTickDue(0, 10)).toEqual({ due: false, nextLast: 0 })
    // A negative timestamp is a real time, not "no frame yet".
    expect(swayTickDue(-0.3, 16.9)).toEqual({ due: false, nextLast: -0.3 })
  })
})

describe('swayBufferEdge', () => {
  it('rounds up to the next bucket and stops at the cap', () => {
    expect(swayBufferEdge(1)).toBe(256)
    expect(swayBufferEdge(256)).toBe(256)
    expect(swayBufferEdge(257)).toBe(384)
    expect(swayBufferEdge(640)).toBe(640)
    expect(swayBufferEdge(2000)).toBe(SWAY_MAX_BUFFER_EDGE)
  })
  it('covers the gallery zoom sizes at a 1.7 pixel ratio', () => {
    // Zoom 1 waterfall column 150 px with a 2.5:1 tile; zoom 5 column 380 px.
    expect(swayBufferEdge(Math.round(375 * 1.7))).toBe(640)
    expect(swayBufferEdge(Math.round(150 * 1.7))).toBe(256)
    expect(swayBufferEdge(Math.round(475 * 1.7))).toBe(SWAY_MAX_BUFFER_EDGE)
  })
  it('is 0 for a box with no size', () => {
    expect(swayBufferEdge(0)).toBe(0)
    expect(swayBufferEdge(Number.NaN)).toBe(0)
  })
})

describe('swayPhase', () => {
  it('is stable per id, within 0..2π, and differs between ids', () => {
    const a = swayPhase('item_abc')
    expect(swayPhase('item_abc')).toBe(a)
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThan(Math.PI * 2)
    expect(swayPhase('item_abd')).not.toBe(a)
  })
})

describe('sway shader', () => {
  it('reads the crop and every uniform the parallax shader reads', () => {
    for (const name of ['uDepth', 'uOffset', 'uMaxShift', 'uScale', 'uCrop']) {
      expect(SWAY_VERTEX).toContain(name)
    }
  })
  it('fits a 16-bit index', () => {
    expect(() => buildGrid(SWAY_GRID_SEGMENTS)).not.toThrow()
  })
})
