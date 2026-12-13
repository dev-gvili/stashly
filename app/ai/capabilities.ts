/**
 * What this browser's GPU can do, asked once per tab and shared by every model
 * client, so they all agree on what can run here.
 *
 * WebGPU doesn't report how much memory a card has (`maxBufferSize` is the
 * largest single buffer, not the card), so the tier takes the memory size as
 * an argument and assumes a 4 GB card until someone chooses theirs in Settings →
 * AI & privacy (kept in this browser: another device has another card).
 */
import type { AiBackendSupport } from './models'

export interface AiDevice extends AiBackendSupport {
  /** Largest single GPU buffer in bytes. Null without WebGPU. */
  maxBufferSize: number | null
  /** As the browser names it, often only vendor and architecture. Null when it says nothing. */
  gpuName: string | null
}

const NO_GPU: AiDevice = { webgpu: false, shaderF16: false, maxBufferSize: null, gpuName: null }

let device: Promise<AiDevice> | null = null

async function readDevice(): Promise<AiDevice> {
  const gpu = typeof navigator !== 'undefined' ? navigator.gpu : undefined
  if (!gpu) return NO_GPU
  try {
    const adapter = await gpu.requestAdapter()
    if (!adapter) return NO_GPU
    const { description, vendor, architecture } = adapter.info ?? {}
    return {
      webgpu: true,
      shaderF16: adapter.features.has('shader-f16'),
      maxBufferSize: adapter.limits.maxBufferSize,
      gpuName: description || [vendor, architecture].filter(Boolean).join(' ') || null,
    }
  } catch {
    return NO_GPU
  }
}

/**
 * This browser's GPU support. Never throws: a browser that refuses an adapter
 * counts as one without WebGPU.
 *
 * @example
 * const reason = modelUnavailableReason(CAPTION_MODEL, await detectAiDevice())
 */
export function detectAiDevice(): Promise<AiDevice> {
  device ??= readDevice()
  return gpuLost ? device.then((found) => ({ ...found, webgpu: false, shaderF16: false })) : device
}

/** Set when this tab lost WebGPU twice (`ai-queue.ts`). It stays off until a reload. */
let gpuLost = false

/** WebGPU was lost twice in this tab: from now on clients step down to WASM or report they can't run. */
export function markGpuLost(): void {
  gpuLost = true
}

/** True once this tab gave up on WebGPU. */
export function isGpuLost(): boolean {
  return gpuLost
}

/** T0 no WebGPU, T1 up to 4 GB, T2 6–8 GB, T3 12 GB or more (docs/local-ai-features.md). */
export type AiTier = 'T0' | 'T1' | 'T2' | 'T3'

/** Graphics memory assumed until the person chooses theirs. */
export const DEFAULT_GPU_MEMORY_GB = 4

/** The sizes offered. The last one means that much or more. */
export const GPU_MEMORY_CHOICES: readonly number[] = [4, 6, 8, 12]

const GPU_MEMORY_KEY = 'stashly:gpu-memory-gb'

/** The graphics memory chosen in this browser, or the default. Page only: workers can't read it. */
export function chosenGpuMemoryGB(): number {
  try {
    const chosen = Number(localStorage.getItem(GPU_MEMORY_KEY))
    return GPU_MEMORY_CHOICES.includes(chosen) ? chosen : DEFAULT_GPU_MEMORY_GB
  } catch {
    return DEFAULT_GPU_MEMORY_GB
  }
}

/** Keeps the choice in this browser. Every tab uses it from its next AI job on. False when it couldn't. */
export function chooseGpuMemoryGB(memoryGB: number): boolean {
  try {
    localStorage.setItem(GPU_MEMORY_KEY, String(memoryGB))
    return true
  } catch {
    return false
  }
}

/**
 * GPU memory the models may take together on a card of this size: all but
 * about 1 GB, which the browser and the desktop need.
 */
export function gpuBudgetMB(memoryGB: number = DEFAULT_GPU_MEMORY_GB): number {
  return (memoryGB - 1) * 1000
}

/** The device's tier. A size between two tiers counts as the lower one. */
export function aiTier(
  { webgpu }: Pick<AiDevice, 'webgpu'>,
  memoryGB: number = DEFAULT_GPU_MEMORY_GB
): AiTier {
  if (!webgpu) return 'T0'
  if (memoryGB >= 12) return 'T3'
  return memoryGB >= 6 ? 'T2' : 'T1'
}
