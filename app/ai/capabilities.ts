/**
 * What this browser's GPU can do, asked once per tab and shared by every model
 * client, so they all agree on what can run here.
 *
 * WebGPU doesn't report how much memory a card has (`maxBufferSize` is the
 * largest single buffer, not the card), so the tier takes the memory size as
 * an argument and assumes a 4 GB card until someone chooses theirs in Settings →
 * AI & privacy (kept in this browser: another device has another card).
 *
 * It does report the kind of GPU. An integrated one (Intel's built-in chips,
 * Apple, ARM, Qualcomm) uses system memory, so until someone chooses a size its
 * budget is a quarter of the RAM the browser reports, and its tier is T1: speed
 * limits these GPUs, not memory (docs/measurements/gpu-memory-signals-2026-12-13.md,
 * option A).
 */
import type { AiBackendSupport } from './models'

export interface AiDevice extends AiBackendSupport {
  /** Largest single GPU buffer in bytes. Null without WebGPU. */
  maxBufferSize: number | null
  /** As the browser names it, often only vendor and architecture. Null when it says nothing. */
  gpuName: string | null
  /** The GPU's model name from WebGL ("Intel(R) UHD Graphics"), readable without a flag. Null when hidden. */
  modelName: string | null
  /** A GPU that uses system memory. False when the browser can't tell (AMD's APUs, an unknown architecture). */
  integrated: boolean
  /** `navigator.deviceMemory`: installed RAM in GB, rounded down. Null where the browser doesn't report it. */
  deviceMemoryGB: number | null
}

const NO_GPU: AiDevice = {
  webgpu: false,
  shaderF16: false,
  maxBufferSize: null,
  gpuName: null,
  modelName: null,
  integrated: false,
  deviceMemoryGB: null,
}

/**
 * Whether the adapter is a GPU built into the processor. Intel's integrated
 * architectures are `gen-9`, `gen-12lp`, `xe-lpg` and the like; the `hp` ones
 * (`gen-12hp`, `xe-hpg`) are its discrete Arc cards, which no one has checked on
 * a real card yet, so an unknown Intel architecture counts as discrete.
 */
export function isIntegratedGpu(vendor: string | undefined, architecture: string | undefined): boolean {
  if (vendor === 'apple' || vendor === 'arm' || vendor === 'qualcomm') return true
  return vendor === 'intel' && !!architecture && !architecture.includes('hp')
}

/**
 * The model name inside WebGL's unmasked renderer string.
 *
 * @example
 * gpuModelName('ANGLE (Intel, Intel(R) UHD Graphics (0x0000A7A9) Direct3D11 vs_5_0 ps_5_0, D3D11)')
 * // 'Intel(R) UHD Graphics'
 */
export function gpuModelName(renderer: string | null | undefined): string | null {
  if (!renderer) return null
  const angle = /^ANGLE \([^,]*, (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D| OpenGL| Vulkan|,|\)$)/i.exec(renderer)
  const name = (angle ? angle[1] : renderer).replace(/^ANGLE Metal Renderer: /, '').trim()
  return name && name !== 'WebKit WebGL' ? name : null
}

/** WebGL's unmasked renderer string, or null. The context is let go at once. */
function readRenderer(): string | null {
  try {
    const canvas =
      typeof document !== 'undefined'
        ? document.createElement('canvas')
        : typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(1, 1)
          : null
    const gl = canvas?.getContext('webgl') as WebGLRenderingContext | null | undefined
    if (!gl) return null
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return typeof renderer === 'string' ? renderer : null
  } catch {
    return null
  }
}

function readDeviceMemory(): number | null {
  const reported = typeof navigator !== 'undefined' ? (navigator as { deviceMemory?: number }).deviceMemory : undefined
  return typeof reported === 'number' && reported > 0 ? reported : null
}

let device: Promise<AiDevice> | null = null

/** The device once found, for readers that can't wait (the AI queue's budget). */
let found: AiDevice | null = null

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
      modelName: gpuModelName(readRenderer()),
      integrated: isIntegratedGpu(vendor, architecture),
      deviceMemoryGB: readDeviceMemory(),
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
  device ??= readDevice().then((read) => (found = read))
  return gpuLost ? device.then((found) => ({ ...found, webgpu: false, shaderF16: false })) : device
}

/** The device if `detectAiDevice` has answered in this tab, else null. Never asks the browser. */
export function knownAiDevice(): AiDevice | null {
  return found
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

/** The graphics memory chosen in this browser, or null when nothing (valid) was. Page only: workers can't read it. */
export function storedGpuMemoryGB(): number | null {
  try {
    const chosen = Number(localStorage.getItem(GPU_MEMORY_KEY))
    return GPU_MEMORY_CHOICES.includes(chosen) ? chosen : null
  } catch {
    return null
  }
}

/** The graphics memory chosen in this browser, or the default. Page only: workers can't read it. */
export function chosenGpuMemoryGB(): number {
  return storedGpuMemoryGB() ?? DEFAULT_GPU_MEMORY_GB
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

/** RAM assumed on an integrated GPU whose browser doesn't report it (Firefox, Safari). */
export const UNREPORTED_DEVICE_MEMORY_GB = 8

/**
 * GPU memory the models may take together on this device: the size chosen in
 * Settings when there is one; otherwise, on an integrated GPU, a quarter of the
 * reported RAM, at most the 4 GB card's 3,000 MB; otherwise the 4 GB card's.
 *
 * @example
 * aiBudgetMB({ integrated: true, deviceMemoryGB: 8 }, null) // 2000
 */
export function aiBudgetMB(
  device: Pick<AiDevice, 'integrated' | 'deviceMemoryGB'> | null,
  chosenGB: number | null
): number {
  if (chosenGB !== null) return gpuBudgetMB(chosenGB)
  if (!device?.integrated) return gpuBudgetMB(DEFAULT_GPU_MEMORY_GB)
  const ramGB = device.deviceMemoryGB ?? UNREPORTED_DEVICE_MEMORY_GB
  return Math.min(gpuBudgetMB(DEFAULT_GPU_MEMORY_GB), ramGB * 250)
}

/** The device's tier. A size between two tiers counts as the lower one; an integrated GPU is T1. */
export function aiTier(
  { webgpu, integrated }: Pick<AiDevice, 'webgpu'> & Partial<Pick<AiDevice, 'integrated'>>,
  memoryGB: number = DEFAULT_GPU_MEMORY_GB
): AiTier {
  if (!webgpu) return 'T0'
  if (integrated) return 'T1'
  if (memoryGB >= 12) return 'T3'
  return memoryGB >= 6 ? 'T2' : 'T1'
}
