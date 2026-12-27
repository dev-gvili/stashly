/**
 * What this browser's GPU can do, asked once per tab and shared by every model
 * client, so they all agree on what can run here.
 *
 * WebGPU doesn't report how much memory a card has (`maxBufferSize` is the
 * largest single buffer, not the card), so the size is worked out from the
 * card's name (`estimateGpuMemoryGB`), and a card it can't read counts as 4 GB.
 * A size chosen in Settings → AI & privacy wins (kept in this browser: another
 * device has another card), and the AI queue lowers the budget by itself when
 * the card stalls (`learnGpuBudgetMB`).
 *
 * It does report the kind of GPU. An integrated one (Intel's built-in chips,
 * Apple, ARM, Qualcomm) uses system memory, so until someone chooses a size its
 * budget is a quarter of the RAM the browser reports, and its tier is T1: speed
 * limits these GPUs, not memory (docs/measurements/gpu-memory-signals-2026-12-13.md).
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
  /** A discrete card's memory in GB. Null on an integrated GPU and when nothing tells it. */
  memoryGB: number | null
  /** Where `memoryGB` came from: reported by the browser (rare), or read from the card's name. */
  memoryFrom: 'browser' | 'name' | null
  /** A phone or a tablet. */
  mobile: boolean
}

const NO_GPU: AiDevice = {
  webgpu: false,
  shaderF16: false,
  maxBufferSize: null,
  gpuName: null,
  modelName: null,
  integrated: false,
  deviceMemoryGB: null,
  memoryGB: null,
  memoryFrom: null,
  mobile: false,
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
  if (!name || name === 'WebKit WebGL') return null
  // Firefox names a stand-in card, not this one. Keep its own words for that.
  return OR_SIMILAR.test(renderer) && !OR_SIMILAR.test(name) ? `${name}, or similar` : name
}

const OR_SIMILAR = /, or similar$/

/** Memory in GB by class, x50 to x90, for each GeForce RTX generation (2 is RTX 20). */
const RTX_MEMORY: Record<number, readonly number[]> = {
  2: [4, 6, 8, 8, 24],
  3: [4, 8, 8, 10, 24],
  4: [6, 8, 12, 16, 24],
  5: [8, 8, 12, 16, 32],
}
const RTX_30_LAPTOP: readonly number[] = [4, 6, 8, 8, 16]

/** Memory in GB by class (the second digit) for each Radeon RX generation. */
const RX_MEMORY: Record<number, Record<number, number>> = {
  5: { 5: 4, 6: 6, 7: 8 },
  6: { 4: 4, 5: 4, 6: 8, 7: 10, 8: 16, 9: 16 },
  7: { 6: 8, 7: 12, 8: 16, 9: 16 },
}

function rtxMemoryGB(generation: number, tens: number, name: string): number | null {
  const known = RTX_MEMORY[generation] ? generation : generation > 5 ? 5 : null
  const step = tens - 5
  if (known === null || step < 0 || step > 4) return null
  const byClass = RTX_MEMORY[known]
  const ti = /\d ?Ti\b/i.test(name)
  const superCard = /SUPER/i.test(name)

  if (/Laptop|Mobile|Max-Q/i.test(name)) {
    if (known === 2) return byClass[step]
    if (known === 3) return RTX_30_LAPTOP[step]
    if (known === 5 && step === 2 && ti) return 12
    if (known === 5 && step >= 3) return step === 3 ? 16 : 24
    // Otherwise a laptop card has the memory of the desktop card one class down.
    return step <= 1 ? byClass[step] : byClass[step - 1]
  }
  if (step === 2 && ti && (known === 5 || (known === 4 && superCard))) return 16
  if (step === 3 && ti && known === 3) return 12
  if (step === 3 && ti && known === 2) return 11
  if (step === 1 && superCard && known === 2) return 8
  return byClass[step]
}

function rxMemoryGB(generation: number, tier: number, suffix: string | undefined, name: string): number | null {
  const byClass = RX_MEMORY[generation]
  if (!byClass) return null
  if (generation === 7 && tier === 9) {
    if (suffix) return byClass[tier]
    return /XTX/.test(name) ? 24 : /XT/.test(name) ? 20 : 16
  }
  // A laptop card (M or S) has the memory of the class below.
  return (suffix ? byClass[tier - 1] : undefined) ?? byClass[tier] ?? null
}

/**
 * A discrete card's memory in GB, worked out from its name: the generation, the
 * class, and marks like Ti, SUPER and Laptop. A size written in the name wins.
 * Null for a name that tells nothing, a workstation card, and Firefox's "…, or
 * similar", which isn't this card. Checked against 171 cards: 154 exact, 11 low,
 * 4 high (docs/measurements/gpu-memory-signals-2026-12-13.md).
 *
 * @example
 * estimateGpuMemoryGB('NVIDIA GeForce RTX 4070 Laptop GPU') // 8
 */
export function estimateGpuMemoryGB(name: string | null | undefined): number | null {
  if (!name || OR_SIMILAR.test(name)) return null
  const stated = /\b(\d{1,3}) ?GB\b/.exec(name)
  if (stated) return Number(stated[1])

  const rtx = /RTX (\d)0(\d)0(?!\d)/.exec(name)
  if (rtx) return rtxMemoryGB(Number(rtx[1]), Number(rtx[2]), name)

  const gtx = /GTX (1[06])(\d)0(?!\d)/.exec(name)
  if (gtx) {
    if (gtx[1] === '16') return gtx[2] === '6' ? 6 : 4
    if (gtx[2] === '8') return /\d ?Ti\b/i.test(name) ? 11 : 8
    return gtx[2] === '7' ? 8 : gtx[2] === '6' ? 3 : 4
  }

  const rx90 = /RX 90(\d)0/.exec(name)
  if (rx90) return Number(rx90[1]) < 7 ? 8 : /GRE/.test(name) ? 12 : 16

  const rx = /RX (\d)(\d)\d0(M|S)?/.exec(name)
  if (rx) return rxMemoryGB(Number(rx[1]), Number(rx[2]), rx[3], name)

  const arc = /Arc(?:\(TM\))? ([AB])(\d)(\d)0M?\b/.exec(name)
  if (arc) return arc[1] === 'B' ? (Number(arc[3]) >= 8 ? 12 : 10) : Number(arc[2]) >= 5 ? 8 : 4
  return null
}

/** Whether this is a phone or a tablet. An iPad says it is a Mac, but no Mac has a touch screen. */
export function isPhoneOrTablet({
  userAgent = '',
  maxTouchPoints = 0,
}: {
  userAgent?: string
  maxTouchPoints?: number
}): boolean {
  return /iPhone|iPad|iPod|Android|Mobile/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)
}

/** Chrome's `memoryHeaps`, given only with its WebGPU developer flag on. */
interface MemoryHeap {
  size: number
  properties: number
}
const DEVICE_LOCAL = 1

function reportedMemoryGB(info: object | undefined): number | null {
  const heaps = (info as { memoryHeaps?: MemoryHeap[] } | undefined)?.memoryHeaps ?? []
  const largest = Math.max(0, ...heaps.filter((heap) => heap.properties & DEVICE_LOCAL).map((heap) => heap.size))
  return Math.round(largest / 1024 ** 3) || null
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
    const integrated = isIntegratedGpu(vendor, architecture)
    const renderer = readRenderer()
    const reported = integrated ? null : reportedMemoryGB(adapter.info)
    const estimated = integrated ? null : estimateGpuMemoryGB(renderer)
    return {
      webgpu: true,
      shaderF16: adapter.features.has('shader-f16'),
      maxBufferSize: adapter.limits.maxBufferSize,
      gpuName: description || [vendor, architecture].filter(Boolean).join(' ') || null,
      modelName: gpuModelName(renderer),
      integrated,
      deviceMemoryGB: readDeviceMemory(),
      memoryGB: reported ?? estimated,
      memoryFrom: reported ? 'browser' : estimated ? 'name' : null,
      mobile: isPhoneOrTablet(navigator),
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

/** Graphics memory assumed for a card whose name doesn't tell it. */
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

/** A card's memory: the size chosen in Settings, else the detected one, else the default. */
export function gpuMemoryGB(device: Pick<AiDevice, 'memoryGB'>): number {
  return storedGpuMemoryGB() ?? device.memoryGB ?? DEFAULT_GPU_MEMORY_GB
}

/**
 * Keeps the choice in this browser; null goes back to automatic and forgets what
 * a stall taught. Every tab uses it from its next AI job on. False when it couldn't.
 */
export function chooseGpuMemoryGB(memoryGB: number | null): boolean {
  try {
    if (memoryGB === null) {
      localStorage.removeItem(GPU_MEMORY_KEY)
      localStorage.removeItem(LEARNED_BUDGET_KEY)
    } else {
      localStorage.setItem(GPU_MEMORY_KEY, String(memoryGB))
    }
    return true
  } catch {
    return false
  }
}

const LEARNED_BUDGET_KEY = 'stashly:gpu-budget-learned'

/** The lower budget a stall on this card taught this browser, or null. */
export function learnedGpuBudgetMB(device: Pick<AiDevice, 'modelName'> | null): number | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(LEARNED_BUDGET_KEY) ?? 'null')
    if (typeof saved !== 'object' || saved === null) return null
    const { card, budgetMB } = saved as { card?: unknown; budgetMB?: unknown }
    return card === (device?.modelName ?? null) && typeof budgetMB === 'number' ? budgetMB : null
  } catch {
    return null
  }
}

/** Remembers a lower budget for this card, never under the 4 GB card's. */
export function learnGpuBudgetMB(device: Pick<AiDevice, 'modelName'> | null, budgetMB: number): void {
  try {
    const kept = Math.max(gpuBudgetMB(), Math.round(budgetMB))
    localStorage.setItem(LEARNED_BUDGET_KEY, JSON.stringify({ card: device?.modelName ?? null, budgetMB: kept }))
  } catch {
    // Storage is blocked: the detected size stays.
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
 * The most the models may take together on a phone or a tablet, a quarter of the
 * 4 GB a mid-range one has. A choice, not a measurement: no real phone was tested.
 */
export const PHONE_BUDGET_MB = 1_000

/**
 * GPU memory the models may take together on this device. The size chosen in
 * Settings wins. Otherwise a phone or an integrated GPU gets a quarter of the
 * reported RAM, at most `PHONE_BUDGET_MB` or the 4 GB card's 3,000 MB, and a card
 * gets its detected size, or less once a stall taught so.
 *
 * @example
 * aiBudgetMB({ integrated: true, deviceMemoryGB: 8 }, null) // 2000
 */
export function aiBudgetMB(
  device: (Pick<AiDevice, 'integrated' | 'deviceMemoryGB'> & Partial<Pick<AiDevice, 'memoryGB' | 'mobile'>>) | null,
  chosenGB: number | null,
  learnedMB: number | null = null
): number {
  if (chosenGB !== null) return gpuBudgetMB(chosenGB)
  if (device?.mobile || device?.integrated) {
    const ramGB = device.deviceMemoryGB ?? UNREPORTED_DEVICE_MEMORY_GB
    return Math.min(device.mobile ? PHONE_BUDGET_MB : gpuBudgetMB(), ramGB * 250)
  }
  return Math.min(gpuBudgetMB(device?.memoryGB ?? DEFAULT_GPU_MEMORY_GB), learnedMB ?? Infinity)
}

/** What the page says about this device's graphics memory, and where the number came from. */
export function describeGpuMemory(
  device: Pick<AiDevice, 'integrated' | 'deviceMemoryGB' | 'memoryGB' | 'memoryFrom' | 'mobile'>,
  chosenGB: number | null
): string {
  if (chosenGB !== null) return `${chosenGB} GB, as chosen in Settings`
  if (device.mobile || device.integrated) {
    return device.deviceMemoryGB ? `Shares this device's ${device.deviceMemoryGB} GB` : 'Shares system memory'
  }
  if (device.memoryFrom === 'browser') return `${device.memoryGB} GB`
  if (device.memoryFrom === 'name') return `About ${device.memoryGB} GB, from the card's name`
  return `Not detected, ${DEFAULT_GPU_MEMORY_GB} GB assumed`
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
