import { beforeEach, describe, expect, it, vi } from 'vitest'

type Capabilities = typeof import('../capabilities')
let detectAiDevice: Capabilities['detectAiDevice']
let aiTier: Capabilities['aiTier']

/** A `navigator.gpu` whose adapter offers these features. */
function fakeGpu(features: string[] = [], info: Partial<GPUAdapterInfo> = {}) {
  const adapter = {
    features: new Set(features),
    limits: { maxBufferSize: 2_147_483_648 },
    info,
  }
  return { requestAdapter: vi.fn(async () => adapter) }
}

function stubGpu(gpu: unknown) {
  vi.stubGlobal('navigator', gpu === undefined ? {} : { gpu })
}

beforeEach(async () => {
  vi.unstubAllGlobals()
  vi.resetModules()
  ;({ detectAiDevice, aiTier } = await import('../capabilities'))
})

describe('detectAiDevice', () => {
  it('reads what the adapter offers', async () => {
    stubGpu(fakeGpu(['shader-f16'], { vendor: 'nvidia', architecture: 'turing' }))
    expect(await detectAiDevice()).toEqual({
      webgpu: true,
      shaderF16: true,
      maxBufferSize: 2_147_483_648,
      gpuName: 'nvidia turing',
    })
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

describe('aiTier', () => {
  it('is T0 without WebGPU, whatever memory was chosen', () => {
    expect(aiTier({ webgpu: false }, 24)).toBe('T0')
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
