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
  backend: AiBackend
}

/** What the current browser can run. */
export interface AiBackendSupport {
  webgpu: boolean
}

const REPO_PATTERN = /^[\w.-]+\/[\w.-]+$/
const COMMIT_PATTERN = /^[0-9a-f]{40}$/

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
  return (
    models.find((model) => model.backend === 'wasm' || support.webgpu) ?? null
  )
}

/** The download URL of a pinned model file. */
export function modelUrl(spec: AiModelSpec): string {
  return `https://huggingface.co/${spec.repo}/resolve/${spec.revision}/${spec.file}`
}
