/**
 * Dedicated worker that estimates a photo's depth with Depth Anything V3 Mono
 * Large (`DEPTH_MODEL` in `@/utils/depth-map`: pinned commit, q4f16,
 * Apache-2.0, WebGPU) and answers a 256 px 8-bit grey PNG, nearest = white.
 *
 * Same shape as `caption.worker.ts`: it runs off the page, schedules nothing,
 * and `depth.ai.ts` runs each image as one job on the main-thread `ai-queue`
 * and waits for this worker's reply, so one AI job touches a GPU at a time.
 * The image arrives as the uploaded `File`/`Blob`; decoding and resizing
 * happen here.
 *
 * The model file is a raw ONNX build, not a transformers.js model, so it runs
 * on onnxruntime-web directly (like `paddle-ocr.worker.ts`): the photo is
 * squeezed to a square of `DEPTH_INPUT_SIZE`, normalised, sent as fp16, and the
 * disparity that comes back is scaled to 0–255.
 *
 * Protocol: one `DepthRequest` in, `progress` messages only if it set
 * `wantsProgress` and downloaded the model, then exactly one `result` or
 * `error` with the same `id`.
 */
import * as ort from 'onnxruntime-web/webgpu'
import {
  DEPTH_INPUT_SIZE,
  DEPTH_MODEL,
  depthMapSize,
  depthModelUrl,
  float32ToFloat16Bits,
  normalizeDepth,
  readDepthOutput,
  resizeGray,
  rgbaToNormalizedChw,
} from '@/utils/depth-map'
import { createModelCache } from './ai-queue'

export interface DepthRequest {
  id: number
  image: Blob
  /** The caller listens for model download progress. */
  wantsProgress?: boolean
}

export interface DepthTiming {
  /** Decode, in ms. */
  decodeMs: number
  /** Resize to the model's square, normalise and convert to fp16, in ms. */
  prepareMs: number
  /** Model run including reading the result back from the GPU, in ms. */
  inferMs: number
  /** Scale to 0–255, resize and PNG encode, in ms. */
  encodeMs: number
}

export type DepthResponse =
  | { type: 'progress'; id: number; progress: unknown }
  | {
      type: 'result'
      id: number
      /** The depth map as a PNG, `width` × `height`. */
      png: Blob
      width: number
      height: number
      /** The image has no depth to show (every value equal). `png` is then all black. */
      flat: boolean
      timing: DepthTiming
    }
  | { type: 'error'; id: number; message: string }

interface DepthEstimator {
  session: ort.InferenceSession
  inputName: string
  outputName: string
}

/** Cache Storage bucket; rename it when the pinned commit changes. */
const MODEL_CACHE = 'stashly-depth-da3-mono-v1'

/** At most one progress message per this many ms: a 352 MB download has thousands of chunks. */
const PROGRESS_INTERVAL_MS = 100

/**
 * The model file's bytes, from Cache Storage or downloaded (and then stored).
 * `resolve` redirects to short-lived signed URLs, so the HTTP cache rarely
 * keeps them. A file of the wrong length (an interrupted download, a changed
 * upload) is refused rather than handed to the runtime.
 */
async function fetchModel(onProgress?: (loaded: number, total: number) => void): Promise<Uint8Array> {
  const url = depthModelUrl()
  const expected = DEPTH_MODEL.bytes
  let cache: Cache | null = null
  try {
    cache = await caches.open(MODEL_CACHE)
    const hit = await cache.match(url)
    if (hit) {
      const bytes = new Uint8Array(await hit.arrayBuffer())
      if (bytes.length === expected) return bytes
      await cache.delete(url)
    }
  } catch {
    // No Cache Storage (insecure context, blocked storage): download each time.
  }

  const response = await fetch(url)
  if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`)
  const bytes = new Uint8Array(expected)
  let loaded = 0
  const reader = response.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (loaded + value.length > expected) throw new Error('The depth model download is longer than expected')
    bytes.set(value, loaded)
    loaded += value.length
    onProgress?.(loaded, expected)
  }
  if (loaded !== expected) {
    throw new Error(`The depth model download is ${loaded} bytes, expected ${expected}`)
  }
  if (cache) {
    await cache
      .put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }))
      .catch(() => {})
  }
  return bytes
}

/**
 * Downloads (once) and loads the model on first use, at the pinned commit. A
 * failed load is forgotten, so the next request retries it. `depth.ai.ts`
 * checks for WebGPU `shader-f16` before it starts this worker (the q4f16 file
 * needs it); there is no CPU fallback, a ViT-L on WebAssembly would take minutes.
 */
const estimator = createModelCache(
  async (requestId: number, wantsProgress: boolean): Promise<DepthEstimator> => {
    let lastPost = 0
    const onProgress = wantsProgress
      ? (loaded: number, total: number) => {
          const now = performance.now()
          if (loaded < total && now - lastPost < PROGRESS_INTERVAL_MS) return
          lastPost = now
          post({
            type: 'progress',
            id: requestId,
            progress: {
              status: 'progress',
              file: DEPTH_MODEL.file,
              loaded,
              total,
              progress: (loaded / total) * 100,
            },
          })
        }
      : undefined
    const bytes = await fetchModel(onProgress)
    // ORT prints routine warnings (shape ops placed on the CPU) through
    // console.error, which reads as a failure.
    ort.env.logLevel = 'error'
    // Left without free-dimension overrides: the file dispatches on its input
    // size, and pinning it returns a wrong map on ORT 1.24–1.27 (model card).
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['webgpu'],
      graphOptimizationLevel: 'all',
    })
    return { session, inputName: session.inputNames[0]!, outputName: session.outputNames[0]! }
  },
  ({ session }) => session.release(),
)

function post(message: DepthResponse) {
  ;(self as unknown as Worker).postMessage(message)
}

/** The photo drawn into a `size` × `size` square (its shape is squeezed to fit), as RGBA bytes. */
async function toSquareRgba(
  blob: Blob,
  size: number
): Promise<{ rgba: Uint8ClampedArray; sourceWidth: number; sourceHeight: number }> {
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = new OffscreenCanvas(size, size)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No 2D context in the depth worker')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, size, size)
    return {
      rgba: context.getImageData(0, 0, size, size).data,
      sourceWidth: bitmap.width,
      sourceHeight: bitmap.height,
    }
  } finally {
    bitmap.close()
  }
}

/** Grey bytes to an opaque grey PNG. */
async function encodeGrayPng(gray: Uint8Array, width: number, height: number): Promise<Blob> {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < gray.length; i++) {
    const value = gray[i]!
    rgba[i * 4] = value
    rgba[i * 4 + 1] = value
    rgba[i * 4 + 2] = value
    rgba[i * 4 + 3] = 255
  }
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D context in the depth worker')
  context.putImageData(new ImageData(rgba, width, height), 0, 0)
  return canvas.convertToBlob({ type: 'image/png' })
}

async function estimate(request: DepthRequest): Promise<Omit<Extract<DepthResponse, { type: 'result' }>, 'type' | 'id'>> {
  const { id, image, wantsProgress = false } = request
  const { session, inputName, outputName } = await estimator.get(id, wantsProgress)
  const size = DEPTH_INPUT_SIZE

  const decodeStart = performance.now()
  const { rgba, sourceWidth, sourceHeight } = await toSquareRgba(image, size)
  const decodeMs = performance.now() - decodeStart

  try {
    const prepareStart = performance.now()
    const input = new ort.Tensor('float16', float32ToFloat16Bits(rgbaToNormalizedChw(rgba, size)), [
      1,
      3,
      size,
      size,
    ])
    const prepareMs = performance.now() - prepareStart

    const inferStart = performance.now()
    const outputs = await session.run({ [inputName]: input })
    const output = outputs[outputName]
    if (!output) throw new Error('The depth model returned no output')
    const values = readDepthOutput(output.data as ArrayLike<number>, output.dims, size)
    const inferMs = performance.now() - inferStart

    const encodeStart = performance.now()
    const normalized = normalizeDepth(values)
    const target = depthMapSize(sourceWidth, sourceHeight)
    const gray = resizeGray(normalized.data, size, size, target.width, target.height)
    const png = await encodeGrayPng(gray, target.width, target.height)
    const encodeMs = performance.now() - encodeStart

    return {
      png,
      width: target.width,
      height: target.height,
      flat: normalized.flat,
      timing: { decodeMs, prepareMs, inferMs, encodeMs },
    }
  } catch (err) {
    // A lost device drops the model; the page also ends this worker on any error.
    estimator.failed(err)
    throw err
  }
}

self.onmessage = async (event: MessageEvent<DepthRequest>) => {
  const { id } = event.data
  try {
    post({ type: 'result', id, ...(await estimate(event.data)) })
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) })
  }
}
