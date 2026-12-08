/**
 * Dedicated worker that captions images with Florence-2 base-ft
 * (`onnx-community/Florence-2-base-ft`, MIT, WebGPU), task
 * `<MORE_DETAILED_CAPTION>`.
 *
 * Chosen on 24 real images from the owner's stash (14 UI screenshots, 6 phone
 * photos, 4 diagrams; NVIDIA Turing, warm, 30 Nov 2026). It was the only model
 * tried that doesn't invent things: SmolVLM2-256M called most screenshots
 * "a Google search for …" and returned nothing for three photos, and
 * SmolVLM-500M read diagram titles but named apps and quoted chat text that
 * weren't in the image. Florence-2 described photos accurately, read diagram
 * titles, and described screenshots vaguely but without made-up names, at
 * 1.8 s median per image.
 *
 * It runs off the page: loading a model and generating tokens are long tasks,
 * and here they block only this worker. It schedules nothing. `caption.ai.ts`
 * runs each image as one job on the main-thread `ai-queue` and waits for this
 * worker's reply, so only one AI job touches a GPU at a time.
 *
 * The image arrives as the uploaded `File`/`Blob`. Decoding and downscaling
 * happen here, so the page never decodes a 40 MP photo for this.
 *
 * Protocol: one `CaptionRequest` in, `progress` messages only if it set
 * `wantsProgress` and loaded the model, then exactly one `result` or `error`
 * with the same `id`.
 */
import {
  AutoProcessor,
  env,
  Florence2ForConditionalGeneration,
  RawImage,
  type Florence2Processor,
  type PreTrainedModel,
  type Tensor,
} from '@huggingface/transformers'
import { CAPTION_MODEL, FLORENCE, FLORENCE_DTYPE } from '@/ai/features/caption/models'
import { withVerifiedFiles, type ModelDownload } from '@/ai/model-cache'
import { fitLongEdge } from '@/utils/caption-text'
import { createModelCache } from './ai-queue'

/** Florence-2's longest caption task: a few sentences rather than one line. */
const CAPTION_TASK = '<MORE_DETAILED_CAPTION>'

/**
 * Long side an image is drawn at before the processor sees it. The processor
 * resizes to 768 × 768 itself; this only spares decoding full-size photos
 * into the processor's buffers.
 */
const INPUT_LONG_EDGE = 1024

/**
 * Tokens the model may generate. The detailed task ran to this limit on dense
 * diagrams in the measurement; `cleanCaption` drops the unfinished sentence.
 */
const MAX_NEW_TOKENS = 100

export interface CaptionRequest {
  id: number
  image: Blob
  /** The caller listens for model download progress. */
  wantsProgress?: boolean
}

export interface CaptionTiming {
  /** Decode and downscale, in ms. */
  decodeMs: number
  /** Processor (resize, normalise, tokenise), in ms. */
  prepareMs: number
  /** `generate`, in ms. */
  generateMs: number
  /** Tokens generated. */
  outputTokens: number
}

export type CaptionResponse =
  | { type: 'progress'; id: number; progress: unknown }
  /** The model's caption; `cleanCaption` on the page decides what is kept. */
  | { type: 'result'; id: number; text: string; timing: CaptionTiming }
  | { type: 'error'; id: number; message: string }

interface Captioner {
  processor: Florence2Processor
  model: PreTrainedModel
}

/**
 * Loads the processor and model on first use. A failed load is forgotten, so
 * the next request retries it. Same dtypes as the Florence OCR engine
 * (`ocr-florence.ai.ts`), so the browser caches one set of files for both:
 * fp16 vision (needs the adapter's `shader-f16`, which `caption.ai.ts` checks
 * before it starts this worker), 4-bit language side. About 340 MB.
 */
const captioner = createModelCache(
  async (requestId: number, wantsProgress: boolean): Promise<Captioner> => {
    const report = wantsProgress
      ? (progress: ModelDownload) =>
          post({ type: 'progress', id: requestId, progress: { status: 'progress', ...progress } })
      : undefined
    const { repo, revision } = FLORENCE
    const [processor, model] = await withVerifiedFiles(env, CAPTION_MODEL.variants[0]!, report, () =>
      Promise.all([
        AutoProcessor.from_pretrained(repo, { revision }),
        Florence2ForConditionalGeneration.from_pretrained(repo, {
          revision,
          device: 'webgpu',
          dtype: FLORENCE_DTYPE,
        }),
      ])
    )
    return { processor: processor as Florence2Processor, model }
  },
  ({ model }) => model.dispose(),
)

function post(message: CaptionResponse) {
  ;(self as unknown as Worker).postMessage(message)
}

/** Decodes the image and draws it at most `INPUT_LONG_EDGE` on its long side. */
async function toRawImage(blob: Blob): Promise<RawImage> {
  const bitmap = await createImageBitmap(blob)
  try {
    const { width, height } = fitLongEdge(bitmap.width, bitmap.height, INPUT_LONG_EDGE)
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No 2D context in the caption worker')
    context.drawImage(bitmap, 0, 0, width, height)
    const { data } = context.getImageData(0, 0, width, height)
    return new RawImage(data, width, height, 4).rgb()
  } finally {
    bitmap.close()
  }
}

async function caption(request: CaptionRequest): Promise<{ text: string; timing: CaptionTiming }> {
  const { id, image, wantsProgress = false } = request
  const { processor, model } = await captioner.get(id, wantsProgress)

  const decodeStart = performance.now()
  const raw = await toRawImage(image)
  const decodeMs = performance.now() - decodeStart

  try {
    const prepareStart = performance.now()
    // Image first: Florence-2's processor is `(images, text)`, the opposite
    // of the chat-style VLM processors.
    const inputs = await processor(raw, CAPTION_TASK)
    const prepareMs = performance.now() - prepareStart

    const generateStart = performance.now()
    const output = (await model.generate({
      ...inputs,
      max_new_tokens: MAX_NEW_TOKENS,
      // A description is not creative work: sampling invents details.
      do_sample: false,
    })) as Tensor
    const generateMs = performance.now() - generateStart

    // Special tokens stay: `post_process_generation` reads them to find the
    // task's answer.
    const [decoded = ''] = processor.batch_decode(output, { skip_special_tokens: false })
    const parsed = processor.post_process_generation(decoded, CAPTION_TASK, raw.size)[CAPTION_TASK]
    return {
      text: typeof parsed === 'string' ? parsed : '',
      timing: {
        decodeMs,
        prepareMs,
        generateMs,
        // Encoder-decoder: the output holds only generated tokens.
        outputTokens: output.dims.at(-1) ?? 0,
      },
    }
  } catch (err) {
    // A lost device drops the model; the page also ends this worker on any error.
    captioner.failed(err)
    throw err
  }
}

self.onmessage = async (event: MessageEvent<CaptionRequest>) => {
  const { id } = event.data
  try {
    post({ type: 'result', id, ...(await caption(event.data)) })
  } catch (err) {
    post({ type: 'error', id, message: err instanceof Error ? err.message : String(err) })
  }
}
