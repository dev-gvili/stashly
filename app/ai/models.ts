/**
 * The models an AI feature runs, declared up front so the app can show their
 * download size before fetching anything, pick the one this browser can run,
 * and trace every result to a pinned model file (CLAUDE.md, Data Honesty).
 *
 * Pure: no fetch, DOM or `navigator` here. Detecting what the browser offers
 * belongs to the runtime; `pickModel` takes the answer as an argument.
 */

/** Where a model file runs: on the GPU, or on the CPU through WebAssembly. */
export type AiBackend = 'webgpu' | 'wasm'

/** A weight file's number format, named as in its file name. */
export type AiDtype = 'fp32' | 'fp16' | 'q8' | 'q4' | 'q4f16'

export interface AiModelSpec {
  /** Hugging Face repo, `owner/name`. */
  repo: string
  /**
   * The 40-character commit the file is pinned to. A branch name would let a
   * re-upload change what runs (and what a stored result claims to come from).
   */
  revision: string
  /** Path of the model file inside the repo, e.g. `onnx/model.onnx`. */
  file: string
  /** Size of `file` in bytes, shown before the first download. */
  bytes: number
  /** Checked after a download, before the file is stored or run. */
  sha256: string
  backend: AiBackend
  /** Null for a file without weights (a config, a vocabulary, a voice). */
  dtype: AiDtype | null
}

/** One model a feature may load, with every file it needs. */
export interface AiModel {
  /** Unique among the app's models, e.g. `florence-2-base-ft`. */
  id: string
  /** What people see. */
  name: string
  /** What it is for, shown under the name in Settings → AI & privacy. */
  use: string
  /** Attribution a licence requires, shown beside the model in Settings → AI & privacy. */
  credit?: string
  /**
   * Peak GPU memory in MB while its WebGPU variant runs, measured (the GPU
   * process's committed memory). Null for a model that only runs on the CPU.
   */
  vramMB: number | null
  /**
   * The ways to run it, best first. Each is the set of files loaded together,
   * and runs only where all of them can.
   */
  variants: readonly (readonly AiModelSpec[])[]
}

/** What the current browser can run. */
export interface AiBackendSupport {
  webgpu: boolean
  /** The adapter's `shader-f16` feature, which fp16 and q4f16 files need on WebGPU. */
  shaderF16: boolean
}

/** Why a model can't run in this browser. */
export type AiUnavailableReason = 'no-webgpu' | 'no-shader-f16'

const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/
const COMMIT_PATTERN = /^[0-9a-f]{40}$/
const SHA256_PATTERN = /^[0-9a-f]{64}$/

/**
 * Checks one model declaration.
 *
 * @throws With the repo and the field at fault, so a typo fails at import
 *   time instead of as a 404 on someone's first run.
 */
export function assertModelSpec(spec: AiModelSpec): void {
  const where = `AI model ${spec.repo || '(no repo)'}/${spec.file || '(no file)'}`
  if (!REPO_PATTERN.test(spec.repo))
    throw new Error(`${where}: repo must be "owner/name"`)
  if (!COMMIT_PATTERN.test(spec.revision)) {
    throw new Error(
      `${where}: revision must be a 40-character commit, not "${spec.revision}"`
    )
  }
  if (!spec.file || spec.file.startsWith('/'))
    throw new Error(`${where}: file must be a path inside the repo`)
  if (!Number.isInteger(spec.bytes) || spec.bytes <= 0)
    throw new Error(`${where}: bytes must be a positive integer`)
  if (!SHA256_PATTERN.test(spec.sha256))
    throw new Error(`${where}: sha256 must be 64 lower-case hex characters`)
}

/**
 * Checks a model and all its files.
 *
 * @throws When it has nothing to load, or a file isn't pinned and complete.
 */
export function assertModel(model: AiModel): void {
  if (model.variants.length === 0) throw new Error(`AI model ${model.id}: no variants`)
  for (const files of model.variants) {
    if (files.length === 0) throw new Error(`AI model ${model.id}: empty variant`)
    files.forEach(assertModelSpec)
  }
  const onGpu = model.variants.some((files) => files.some((file) => file.backend === 'webgpu'))
  if (onGpu ? !model.vramMB || model.vramMB < 0 : model.vramMB !== null) {
    throw new Error(`AI model ${model.id}: vramMB must be ${onGpu ? 'positive' : 'null without a WebGPU variant'}`)
  }
}

function needsShaderF16(spec: AiModelSpec): boolean {
  return spec.backend === 'webgpu' && (spec.dtype === 'fp16' || spec.dtype === 'q4f16')
}

function canRun(spec: AiModelSpec, support: AiBackendSupport): boolean {
  if (spec.backend === 'wasm') return true
  return support.webgpu && (support.shaderF16 || !needsShaderF16(spec))
}

/**
 * Why none of the model's variants can run here, or null when one can.
 *
 * @example
 * modelUnavailableReason(CAPTION_MODEL, await detectAiDevice()) // 'no-shader-f16'
 */
export function modelUnavailableReason(
  model: AiModel,
  support: AiBackendSupport
): AiUnavailableReason | null {
  if (runnableFiles(model, support)) return null
  return support.webgpu ? 'no-shader-f16' : 'no-webgpu'
}

/**
 * The first model in `models` (listed best first) that this browser can run,
 * or null when none can, in which case the feature is unavailable here rather
 * than run on something it wasn't declared for.
 *
 * @example
 * pickModel([gpuFp32, wasmQuint8], { webgpu: false }) // wasmQuint8
 */
export function pickModel(
  models: readonly AiModelSpec[],
  support: AiBackendSupport
): AiModelSpec | null {
  return models.find((model) => canRun(model, support)) ?? null
}

/** The files this browser would load: the first variant it can run, or null when none can. */
export function runnableFiles(model: AiModel, support: AiBackendSupport): readonly AiModelSpec[] | null {
  return model.variants.find((files) => files.every((file) => canRun(file, support))) ?? null
}

/**
 * The files of the first variant that runs its weights on this browser's GPU,
 * or null when none can.
 */
export function gpuFiles(model: AiModel, support: AiBackendSupport): readonly AiModelSpec[] | null {
  return (
    model.variants.find(
      (files) =>
        files.every((file) => canRun(file, support)) &&
        files.some((file) => file.dtype !== null && file.backend === 'webgpu')
    ) ?? null
  )
}

/** The download URL of a pinned model file. */
export function modelUrl(spec: AiModelSpec): string {
  const path = spec.file.split('/').map(encodeURIComponent).join('/')
  return `https://huggingface.co/${spec.repo}/resolve/${spec.revision}/${path}`
}
