import { describe, expect, it } from 'vitest'
import { assertModelSpec } from '@/ai/models'
import {
  DEPTH_INPUT_SIZE,
  DEPTH_INPUT_SIZES,
  DEPTH_MAP_LONG_EDGE,
  DEPTH_MODEL,
  depthColorKey,
  depthMapItemId,
  depthMapKey,
  parseDepthKey,
  depthMapSize,
  depthModelUrl,
  float16BitsToFloat32,
  float32ToFloat16Bits,
  normalizeDepth,
  readDepthOutput,
  resizeGray,
  rgbaToNormalizedChw,
} from '../depth-map'

describe('DEPTH_MODEL', () => {
  it('is a valid pinned model declaration', () => {
    expect(() => assertModelSpec(DEPTH_MODEL)).not.toThrow()
  })
})

describe('depthModelUrl', () => {
  it('points at the pinned commit and the file, never a branch', () => {
    expect(depthModelUrl()).toBe(
      'https://huggingface.co/Jens-Duttke/Depth-Anything-3-MONO-ONNX/resolve/2a8856d55304cba605b6d381a95cdcc9424caa84/da-v3-mono-large_q4f16_opset21_optimized.onnx'
    )
  })

  it('encodes each path segment but keeps the slashes', () => {
    const url = depthModelUrl({ ...DEPTH_MODEL, file: 'onnx/a b.onnx' })
    expect(url.endsWith('/onnx/a%20b.onnx')).toBe(true)
  })
})

describe('DEPTH_INPUT_SIZE', () => {
  it('is one of the sizes the model accepts', () => {
    expect(DEPTH_INPUT_SIZES).toContain(DEPTH_INPUT_SIZE)
  })
})

describe('depthMapKey', () => {
  it('derives the one key an item may have, and reads it back', () => {
    expect(depthMapKey('item_abc')).toBe('depth/item_abc.png')
    expect(depthMapItemId(depthMapKey('item_abc'))).toBe('item_abc')
  })
  it('reads no item id from any other key', () => {
    expect(depthMapItemId('thumbnails/item_abc.webp')).toBeNull()
    expect(depthMapItemId('fld_1/depth/item_abc.png')).toBeNull()
    expect(depthMapItemId('fld_1/depth/item_abc.webp')).toBeNull()
    expect(depthMapItemId('depth/item_abc.jpg')).toBeNull()
  })
  it('names the colour copy beside the map, and tells the two apart', () => {
    expect(depthColorKey('item_abc')).toBe('depth/item_abc.webp')
    expect(parseDepthKey('depth/item_abc.png')).toEqual({ itemId: 'item_abc', kind: 'map' })
    expect(parseDepthKey('depth/item_abc.webp')).toEqual({ itemId: 'item_abc', kind: 'color' })
    expect(depthMapItemId('depth/item_abc.webp')).toBe('item_abc')
    expect(parseDepthKey('thumbnails/item_abc.webp')).toBeNull()
  })
})

describe('depthMapSize', () => {
  it('brings the long side to the stored size and keeps the aspect', () => {
    expect(depthMapSize(4000, 3000)).toEqual({ width: DEPTH_MAP_LONG_EDGE, height: 192 })
    expect(depthMapSize(3000, 4000)).toEqual({ width: 192, height: DEPTH_MAP_LONG_EDGE })
  })

  it('never scales up', () => {
    expect(depthMapSize(100, 80)).toEqual({ width: 100, height: 80 })
  })
})

describe('normalizeDepth', () => {
  it('maps the lowest value to 0 and the highest to 255', () => {
    const { data, flat } = normalizeDepth([2, 4, 6])
    expect(Array.from(data)).toEqual([0, 128, 255])
    expect(flat).toBe(false)
  })

  it('works for negative and fractional values', () => {
    const { data } = normalizeDepth(new Float32Array([-1, 0, 1]))
    expect(Array.from(data)).toEqual([0, 128, 255])
  })

  it('reports a flat image instead of inventing depth', () => {
    const { data, flat } = normalizeDepth([3, 3, 3, 3])
    expect(flat).toBe(true)
    expect(Array.from(data)).toEqual([0, 0, 0, 0])
  })

  it('treats an empty or non-finite input as flat', () => {
    expect(normalizeDepth([]).flat).toBe(true)
    expect(normalizeDepth([NaN, Infinity]).flat).toBe(true)
  })

  it('ignores a non-finite value when scaling the rest', () => {
    const { data, flat } = normalizeDepth([0, NaN, 10])
    expect(flat).toBe(false)
    expect(Array.from(data)).toEqual([0, 0, 255])
  })
})

describe('resizeGray', () => {
  it('keeps a constant map constant at any size', () => {
    const out = resizeGray(new Uint8Array(4 * 4).fill(77), 4, 4, 7, 3)
    expect(out).toHaveLength(21)
    expect(new Set(out)).toEqual(new Set([77]))
  })

  it('returns the same map at the same size', () => {
    const data = Uint8Array.from([0, 50, 100, 150, 200, 250])
    expect(Array.from(resizeGray(data, 3, 2, 3, 2))).toEqual(Array.from(data))
  })

  it('averages when halving', () => {
    // 2×2 → 1×1: the centre is the mean of the four.
    expect(Array.from(resizeGray(Uint8Array.from([0, 100, 100, 200]), 2, 2, 1, 1))).toEqual([100])
  })

  it('keeps values inside the source range when enlarging', () => {
    const out = resizeGray(Uint8Array.from([10, 250]), 2, 1, 9, 1)
    for (const v of out) {
      expect(v).toBeGreaterThanOrEqual(10)
      expect(v).toBeLessThanOrEqual(250)
    }
    expect(out[0]).toBe(10)
    expect(out[8]).toBe(250)
  })

  it('rejects a size that does not match the data', () => {
    expect(() => resizeGray(new Uint8Array(5), 2, 2, 1, 1)).toThrow(/5 values for 2×2/)
    expect(() => resizeGray(new Uint8Array(4), 2, 2, 0, 1)).toThrow(/bad size/)
  })
})

describe('rgbaToNormalizedChw', () => {
  it('lays the channels out plane by plane', () => {
    // 2 × 2: pixel i has R = i * 10, G = 100, B = 200.
    const rgba = new Uint8ClampedArray(16)
    for (let i = 0; i < 4; i++) rgba.set([i * 10, 100, 200, 255], i * 4)
    const out = rgbaToNormalizedChw(rgba, 2)
    expect(out.length).toBe(12)
    const red = (value: number) => (value / 255 - 0.485) / 0.229
    const green = (100 / 255 - 0.456) / 0.224
    const blue = (200 / 255 - 0.406) / 0.225
    for (let i = 0; i < 4; i++) {
      expect(out[i]).toBeCloseTo(red(i * 10), 5)
      expect(out[4 + i]).toBeCloseTo(green, 5)
      expect(out[8 + i]).toBeCloseTo(blue, 5)
    }
  })

  it('refuses pixels that are not size × size × 4', () => {
    expect(() => rgbaToNormalizedChw(new Uint8Array(15), 2)).toThrow()
    expect(() => rgbaToNormalizedChw(new Uint8Array(0), 0)).toThrow()
  })
})

describe('float16 conversion', () => {
  const bits = (value: number) => float32ToFloat16Bits([value])[0]!

  it('encodes known values', () => {
    expect(bits(0)).toBe(0x0000)
    expect(bits(1)).toBe(0x3c00)
    expect(bits(-2)).toBe(0xc000)
    expect(bits(0.5)).toBe(0x3800)
    expect(bits(65504)).toBe(0x7bff)
  })

  it('turns an overflow into infinity and keeps NaN a NaN', () => {
    expect(bits(70000)).toBe(0x7c00)
    expect(bits(-70000)).toBe(0xfc00)
    expect(bits(Infinity)).toBe(0x7c00)
    expect(Number.isNaN(float16BitsToFloat32([bits(Number.NaN)])[0])).toBe(true)
  })

  it('keeps the smallest subnormal and flushes anything below it to zero', () => {
    expect(bits(2 ** -24)).toBe(0x0001)
    expect(bits(2 ** -26)).toBe(0x0000)
  })

  it('rounds to nearest even on a tie', () => {
    // 1 + 2^-11 is halfway between 1 and 1 + 2^-10: the even one is 1.
    expect(bits(1 + 2 ** -11)).toBe(0x3c00)
    // 1 + 3 * 2^-11 is halfway between 1 + 2^-10 and 1 + 2^-9: the even one is 1 + 2^-9.
    expect(bits(1 + 3 * 2 ** -11)).toBe(0x3c02)
  })

  it('round-trips within half-float precision', () => {
    for (const value of [0.001, 0.1, 0.5, 1.5, 3.14159, -7.25, 100, 1234.5, -2.0]) {
      const back = float16BitsToFloat32(float32ToFloat16Bits([value]))[0]!
      expect(Math.abs(back - value)).toBeLessThanOrEqual(Math.abs(value) * 2 ** -10)
    }
  })

  it('decodes known bits', () => {
    expect(Array.from(float16BitsToFloat32([0x3c00, 0xc000, 0x0001, 0x7c00]))).toEqual([
      1,
      -2,
      2 ** -24,
      Infinity,
    ])
  })
})

describe('readDepthOutput', () => {
  it('decodes half-float bits into float32 values', () => {
    const out = readDepthOutput(new Uint16Array([0x3c00, 0x4000, 0x3800, 0x0000]), [1, 1, 2, 2], 2)
    expect(Array.from(out)).toEqual([1, 2, 0.5, 0])
  })

  it('passes float32 values through', () => {
    const values = new Float32Array([1, 2, 3, 4])
    expect(readDepthOutput(values, [1, 1, 2, 2], 2)).toBe(values)
  })

  it('copies any other number array into float32', () => {
    expect(Array.from(readDepthOutput([1, 2, 3, 4], [1, 1, 2, 2], 2))).toEqual([1, 2, 3, 4])
  })

  it('refuses the 1×1 NaN answer for an unsupported input size', () => {
    expect(() => readDepthOutput(new Uint16Array([0x7e00]), [1, 1, 1, 1], 518)).toThrow(
      /unsupported size/
    )
  })

  it('refuses an output that does not match the input size', () => {
    expect(() => readDepthOutput(new Float32Array(9), [1, 1, 3, 3], 2)).toThrow()
    expect(() => readDepthOutput(new Float32Array(3), [1, 1, 2, 2], 2)).toThrow()
  })
})
