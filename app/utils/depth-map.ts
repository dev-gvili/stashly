/**
 * Pure helpers for Parallax's depth maps: the pinned model, the sizes it is
 * fed and stored at, and the conversion from the model's raw output to the
 * 8-bit grey map the app keeps. No DOM, fetch or `navigator` here, so all of
 * it is unit-tested; the worker (`depth.worker.ts`) does the decoding and the
 * PNG encoding.
 */
import type { AiModel, AiModelSpec } from '@/ai/models'
import { fitLongEdge } from './caption-text'

/**
 * Depth Anything V3 Mono Large as an ONNX build by Jens-Duttke, 4-bit weights
 * with fp16 activations (Apache-2.0, base model `depth-anything/DA3MONO-LARGE`).
 * Replaced Depth Anything V2 Small (19 MB) on 3 Dec 2026 at the owner's request.
 * Needs the adapter's `shader-f16` and onnxruntime-web 1.22 or newer
 * (`MatMulNBits`). `bytes` is the file's exact length, checked after download.
 *
 * The file is not a transformers.js model (no processor config), so the worker
 * runs it on onnxruntime-web itself. Its output is a ready disparity map in
 * [0, 5]: near = high, sky = 0.
 */
export const DEPTH_MODEL: AiModelSpec = {
  repo: 'Jens-Duttke/Depth-Anything-3-MONO-ONNX',
  revision: '2a8856d55304cba605b6d381a95cdcc9424caa84',
  file: 'da-v3-mono-large_q4f16_opset21_optimized.onnx',
  bytes: 352_473_291,
  backend: 'webgpu',
  dtype: 'q4f16',
}

/** The depth model as the registry declares it: one file, WebGPU only. */
export const PARALLAX_MODEL: AiModel = {
  id: 'depth-anything-3-mono',
  name: 'Depth Anything V3 Mono Large',
  variants: [[DEPTH_MODEL]],
}

/** Where `DEPTH_MODEL.file` is downloaded from: the pinned commit, not a branch. */
export function depthModelUrl(spec: AiModelSpec = DEPTH_MODEL): string {
  const path = spec.file.split('/').map(encodeURIComponent).join('/')
  return `https://huggingface.co/${spec.repo}/resolve/${spec.revision}/${path}`
}

/**
 * The only square sizes the model accepts. Any other size makes it answer a
 * 1×1 NaN tensor instead of a depth map.
 */
export const DEPTH_INPUT_SIZES = [252, 364, 518, 728, 1036] as const

/**
 * The size the photo is squeezed to before the model sees it. 252 because the
 * stored map is only `DEPTH_MAP_LONG_EDGE` (256) px, so a bigger input buys no
 * visible detail: measured 3 Dec 2026 on a GTX 1650 with a 1376×768 comic page,
 * warm run per press 1.0 s at 252, 2.5–3.2 s at 364, 4.5 s at 518, with the
 * 252 and 364 maps looking the same in the parallax view.
 */
export const DEPTH_INPUT_SIZE: (typeof DEPTH_INPUT_SIZES)[number] = 252

/** Long side of the stored depth map: 256 px keeps the PNG small (tens of KB). */
export const DEPTH_MAP_LONG_EDGE = 256

/** Size of the stored depth map for an image of this size. Aspect kept, never scaled up. */
export function depthMapSize(width: number, height: number): { width: number; height: number } {
  return fitLongEdge(width, height, DEPTH_MAP_LONG_EDGE)
}

/**
 * Saved depth maps live beside the item's file as two objects, both derived
 * from the item id and recorded in no table:
 * - `depth/{itemId}.png`: the depth map (8-bit grey, nearest = white);
 * - `depth/{itemId}.webp`: a colour copy of the whole photo, `DEPTH_COLOR_LONG_EDGE`
 *   px on its long side. Gallery thumbnails are square or salient crops whose
 *   position isn't recorded, so the gallery's sway draws from this copy, which
 *   covers the same frame as the map.
 */
const DEPTH_KEY = /^depth\/(.+)\.(png|webp)$/

/** Long side of the colour copy saved with a depth map, in px. */
export const DEPTH_COLOR_LONG_EDGE = 512

/**
 * The one S3 key an item's saved depth map may have.
 *
 * @example
 * depthMapKey('item_abc') // → 'depth/item_abc.png'
 */
export function depthMapKey(itemId: string): string {
  return `depth/${itemId}.png`
}

/**
 * The S3 key of the colour copy saved with an item's depth map.
 *
 * @example
 * depthColorKey('item_abc') // → 'depth/item_abc.webp'
 */
export function depthColorKey(itemId: string): string {
  return `depth/${itemId}.webp`
}

/** Which item a `depth/` key belongs to, and whether it is the map or its colour copy. Null for any other key. */
export function parseDepthKey(key: string): { itemId: string; kind: 'map' | 'color' } | null {
  const match = DEPTH_KEY.exec(key)
  if (!match) return null
  return { itemId: match[1], kind: match[2] === 'png' ? 'map' : 'color' }
}

/** The item id a depth-map or colour-copy key belongs to, or null for any other key. */
export function depthMapItemId(key: string): string | null {
  return parseDepthKey(key)?.itemId ?? null
}

/**
 * Scales the model's relative depth to 0–255, nearest = 255 as the model
 * reports it. The model's numbers have no unit, so the lowest value in this
 * image becomes 0 and the highest 255.
 *
 * A flat image (every value equal, or none finite) has no depth to scale: it
 * comes back all 0 and `flat` is true, so a caller can say "no depth found"
 * instead of showing a made-up map.
 *
 * @example
 * normalizeDepth([2, 4, 6]) // → { data: Uint8Array [0, 128, 255], flat: false }
 */
export function normalizeDepth(values: ArrayLike<number>): { data: Uint8Array; flat: boolean } {
  let min = Infinity
  let max = -Infinity
  for (let i = 0; i < values.length; i++) {
    const value = values[i]!
    if (!Number.isFinite(value)) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  const data = new Uint8Array(values.length)
  const range = max - min
  if (!(range > 0)) return { data, flat: true }
  for (let i = 0; i < values.length; i++) {
    const value = values[i]!
    data[i] = Number.isFinite(value) ? Math.round(((value - min) / range) * 255) : 0
  }
  return { data, flat: false }
}

/**
 * Bilinear resize of an 8-bit grey map, pixel centres aligned. Used to bring
 * the model's output (a square of `DEPTH_INPUT_SIZE` px) to the stored size.
 *
 * @throws If a size is not a positive integer or `data` doesn't match its size.
 */
export function resizeGray(
  data: Uint8Array,
  width: number,
  height: number,
  targetWidth: number,
  targetHeight: number,
): Uint8Array {
  for (const n of [width, height, targetWidth, targetHeight]) {
    if (!Number.isInteger(n) || n <= 0) throw new Error(`resizeGray: bad size ${n}`)
  }
  if (data.length !== width * height) {
    throw new Error(`resizeGray: ${data.length} values for ${width}×${height}`)
  }
  const out = new Uint8Array(targetWidth * targetHeight)
  const xScale = width / targetWidth
  const yScale = height / targetHeight
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * yScale - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < targetWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * xScale - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = sx - x0
      const top = data[y0 * width + x0]! * (1 - fx) + data[y0 * width + x1]! * fx
      const bottom = data[y1 * width + x0]! * (1 - fx) + data[y1 * width + x1]! * fx
      out[y * targetWidth + x] = Math.round(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}

const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const
const IMAGENET_STD = [0.229, 0.224, 0.225] as const

/**
 * Turns `size` × `size` RGBA pixels into the model's input: ImageNet-normalised
 * RGB as three planes (all R, then all G, then all B), float32.
 *
 * @throws If `rgba` isn't exactly `size * size * 4` values.
 */
export function rgbaToNormalizedChw(rgba: ArrayLike<number>, size: number): Float32Array {
  const pixels = size * size
  if (!Number.isInteger(size) || size <= 0 || rgba.length !== pixels * 4) {
    throw new Error(`rgbaToNormalizedChw: ${rgba.length} values for ${size}×${size}`)
  }
  const out = new Float32Array(pixels * 3)
  for (let i = 0; i < pixels; i++) {
    for (let channel = 0; channel < 3; channel++) {
      out[channel * pixels + i] =
        (rgba[i * 4 + channel]! / 255 - IMAGENET_MEAN[channel]!) / IMAGENET_STD[channel]!
    }
  }
  return out
}

const scratchFloat = new Float32Array(1)
const scratchBits = new Uint32Array(scratchFloat.buffer)

/** One float32 as IEEE half-float bits, rounded to nearest even. Overflow gives ±Infinity. */
function toHalfBits(value: number): number {
  scratchFloat[0] = value
  const bits = scratchBits[0]!
  const sign = (bits >>> 16) & 0x8000
  const exponent32 = (bits >>> 23) & 0xff
  const mantissa = bits & 0x7fffff
  if (exponent32 === 0xff) return sign | 0x7c00 | (mantissa ? 0x200 : 0)
  const exponent = exponent32 - 127 + 15
  if (exponent >= 31) return sign | 0x7c00
  if (exponent <= 0) {
    if (exponent < -10) return sign
    const full = mantissa | 0x800000
    const shift = 14 - exponent
    let half = full >>> shift
    const rest = full & ((1 << shift) - 1)
    const middle = 1 << (shift - 1)
    if (rest > middle || (rest === middle && half & 1)) half++
    return sign | half
  }
  let half = sign | (exponent << 10) | (mantissa >>> 13)
  const rest = mantissa & 0x1fff
  if (rest > 0x1000 || (rest === 0x1000 && half & 1)) half++
  return half
}

/** Half-float bits back to a number. */
function fromHalfBits(half: number): number {
  const sign = half & 0x8000 ? -1 : 1
  const exponent = (half >>> 10) & 0x1f
  const mantissa = half & 0x3ff
  if (exponent === 0) return sign * mantissa * 2 ** -24
  if (exponent === 31) return mantissa ? Number.NaN : sign * Infinity
  return sign * (1 + mantissa / 1024) * 2 ** (exponent - 15)
}

/** float32 values as the raw half-float bits an ONNX `float16` tensor takes. */
export function float32ToFloat16Bits(values: ArrayLike<number>): Uint16Array {
  const out = new Uint16Array(values.length)
  for (let i = 0; i < values.length; i++) out[i] = toHalfBits(values[i]!)
  return out
}

/** Half-float bits as float32 values. */
export function float16BitsToFloat32(bits: ArrayLike<number>): Float32Array {
  const out = new Float32Array(bits.length)
  for (let i = 0; i < bits.length; i++) out[i] = fromHalfBits(bits[i]!)
  return out
}

/**
 * Reads the model's output as float32 values. A `float16` tensor arrives as
 * raw half-float bits (`Uint16Array`) in most runtimes; a runtime with a native
 * `Float16Array`, or a float32 output, already holds numbers.
 *
 * @param dims - The output tensor's shape.
 * @param size - The square input size that was fed.
 * @throws If the output isn't `size × size` values. The model answers a
 *   1×1 NaN tensor for an input size it does not support.
 */
export function readDepthOutput(
  data: ArrayLike<number>,
  dims: readonly number[],
  size: number
): Float32Array {
  const expected = size * size
  const count = dims.reduce((total, n) => total * n, 1)
  if (count !== expected || data.length !== expected) {
    throw new Error(
      `The depth model returned ${dims.join('×')} for a ${size}×${size} input (it answers 1×1×1×1 for an unsupported size)`
    )
  }
  if (data instanceof Uint16Array) return float16BitsToFloat32(data)
  return data instanceof Float32Array ? data : Float32Array.from(data)
}
