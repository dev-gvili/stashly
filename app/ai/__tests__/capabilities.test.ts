import { beforeEach, describe, expect, it, vi } from 'vitest'

type Capabilities = typeof import('../capabilities')
let detectAiDevice: Capabilities['detectAiDevice']
let aiTier: Capabilities['aiTier']
let capabilities: Capabilities

/** A `navigator.gpu` whose adapter offers these features. */
function fakeGpu(features: string[] = [], info: Partial<GPUAdapterInfo> = {}) {
  const adapter = {
    features: new Set(features),
    limits: { maxBufferSize: 2_147_483_648 },
    info,
  }
  return { requestAdapter: vi.fn(async () => adapter) }
}

function stubGpu(gpu: unknown, deviceMemory?: number) {
  vi.stubGlobal('navigator', gpu === undefined ? { deviceMemory } : { gpu, deviceMemory })
}

beforeEach(async () => {
  vi.unstubAllGlobals()
  vi.resetModules()
  capabilities = await import('../capabilities')
  ;({ detectAiDevice, aiTier } = capabilities)
})

describe('detectAiDevice', () => {
  it('reads what the adapter offers', async () => {
    stubGpu(fakeGpu(['shader-f16'], { vendor: 'nvidia', architecture: 'turing' }))
    expect(await detectAiDevice()).toEqual({
      webgpu: true,
      shaderF16: true,
      maxBufferSize: 2_147_483_648,
      gpuName: 'nvidia turing',
      modelName: null,
      integrated: false,
      deviceMemoryGB: null,
    })
  })

  it('tells an integrated GPU and reads the RAM the browser reports', async () => {
    // What this machine's Intel UHD reported in the Claude app's Chromium, 19 Dec 2026.
    stubGpu(fakeGpu(['shader-f16'], { vendor: 'intel', architecture: 'gen-12lp' }), 32)
    expect(await detectAiDevice()).toMatchObject({ gpuName: 'intel gen-12lp', integrated: true, deviceMemoryGB: 32 })
  })

  it('remembers the device for readers that cannot wait', async () => {
    const { knownAiDevice } = await import('../capabilities')
    stubGpu(fakeGpu([], { vendor: 'intel', architecture: 'gen-9' }), 8)
    expect(knownAiDevice()).toBeNull()
    await detectAiDevice()
    expect(knownAiDevice()).toMatchObject({ integrated: true, deviceMemoryGB: 8 })
  })

  it('prefers the full GPU name when the browser gives one', async () => {
    stubGpu(fakeGpu([], { vendor: 'nvidia', description: 'NVIDIA GeForce GTX 1650' }))
    expect(await detectAiDevice()).toMatchObject({ shaderF16: false, gpuName: 'NVIDIA GeForce GTX 1650' })
  })

  it('leaves the name out rather than inventing one', async () => {
    stubGpu(fakeGpu())
    expect((await detectAiDevice()).gpuName).toBeNull()
  })

  it.each([
    ['no navigator.gpu', undefined],
    ['no adapter', { requestAdapter: async () => null }],
    ['an adapter request that throws', { requestAdapter: async () => Promise.reject(new Error('blocked')) }],
  ])('answers no WebGPU for %s', async (_name, gpu) => {
    stubGpu(gpu)
    expect(await detectAiDevice()).toEqual({
      webgpu: false,
      shaderF16: false,
      maxBufferSize: null,
      gpuName: null,
      modelName: null,
      integrated: false,
      deviceMemoryGB: null,
    })
  })

  it('asks the browser once per tab', async () => {
    const gpu = fakeGpu()
    stubGpu(gpu)
    await Promise.all([detectAiDevice(), detectAiDevice()])
    await detectAiDevice()
    expect(gpu.requestAdapter).toHaveBeenCalledTimes(1)
  })
})

describe('isIntegratedGpu', () => {
  it.each([
    // Real adapters: the UHD 630 and GTX 1650 measured 13 Dec, this machine's UHD on 19 Dec.
    ['intel', 'gen-9', true],
    ['intel', 'gen-12lp', true],
    ['nvidia', 'turing', false],
    ['apple', 'metal-3', true],
    ['intel', 'xe-hpg', false],
    ['intel', '', false],
    ['amd', 'rdna-3', false],
  ] as const)('%s %s → %s', (vendor, architecture, integrated) => {
    const { isIntegratedGpu } = capabilities
    expect(isIntegratedGpu(vendor, architecture)).toBe(integrated)
  })
})

describe('gpuModelName', () => {
  it.each([
    [
      'ANGLE (Intel, Intel(R) UHD Graphics (0x0000A7A9) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'Intel(R) UHD Graphics',
    ],
    [
      'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00009BC5) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'Intel(R) UHD Graphics 630',
    ],
    [
      'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F91) Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'NVIDIA GeForce GTX 1650',
    ],
  ])('reads %s', (renderer, name) => {
    expect(capabilities.gpuModelName(renderer)).toBe(name)
  })

  it('answers null for the masked name and for nothing', () => {
    // The plain RENDERER parameter on this machine, without the debug extension.
    expect(capabilities.gpuModelName('WebKit WebGL')).toBeNull()
    expect(capabilities.gpuModelName(null)).toBeNull()
  })
})

describe('aiBudgetMB', () => {
  const integrated = (deviceMemoryGB: number | null) => ({ integrated: true, deviceMemoryGB })

  it.each([
    [4, 1_000],
    [8, 2_000],
    [16, 3_000],
    [32, 3_000],
    [null, 2_000],
  ] as const)('gives an integrated GPU with %s GB of RAM %i MB', (ram, budget) => {
    expect(capabilities.aiBudgetMB(integrated(ram), null)).toBe(budget)
  })

  it('keeps the 4 GB card default for a discrete or unknown GPU', () => {
    expect(capabilities.aiBudgetMB({ integrated: false, deviceMemoryGB: 4 }, null)).toBe(3_000)
    expect(capabilities.aiBudgetMB(null, null)).toBe(3_000)
  })

  it('lets a size chosen in Settings win on any GPU', () => {
    expect(capabilities.aiBudgetMB(integrated(4), 8)).toBe(7_000)
    expect(capabilities.aiBudgetMB({ integrated: false, deviceMemoryGB: null }, 12)).toBe(11_000)
  })
})

describe('aiTier', () => {
  it('is T0 without WebGPU, whatever memory was chosen', () => {
    expect(aiTier({ webgpu: false }, 24)).toBe('T0')
  })

  it('is T1 on an integrated GPU, whatever memory was chosen', () => {
    expect(aiTier({ webgpu: true, integrated: true }, 12)).toBe('T1')
  })

  it('assumes a 4 GB card until the person says otherwise', () => {
    expect(aiTier({ webgpu: true })).toBe('T1')
  })

  it.each([
    [4, 'T1'],
    [6, 'T2'],
    [8, 'T2'],
    [12, 'T3'],
    [24, 'T3'],
  ] as const)('puts %i GB in %s', (memoryGB, tier) => {
    expect(aiTier({ webgpu: true }, memoryGB)).toBe(tier)
  })
})

describe('the chosen graphics memory', () => {
  it('is kept in the browser, and 4 GB without a valid choice', async () => {
    const { chooseGpuMemoryGB, chosenGpuMemoryGB } = await import('../capabilities')
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    })
    expect(chosenGpuMemoryGB()).toBe(4)
    expect(chooseGpuMemoryGB(8)).toBe(true)
    expect(chosenGpuMemoryGB()).toBe(8)
    chooseGpuMemoryGB(1_000)
    expect(chosenGpuMemoryGB()).toBe(4)
  })

  it('says when the browser refuses to keep it', async () => {
    const { chooseGpuMemoryGB, chosenGpuMemoryGB } = await import('../capabilities')
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    expect(chooseGpuMemoryGB(8)).toBe(false)
    expect(chosenGpuMemoryGB()).toBe(4)
  })
})
