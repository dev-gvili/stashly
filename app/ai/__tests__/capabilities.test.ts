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
      memoryGB: null,
      memoryFrom: null,
      mobile: false,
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
      memoryGB: null,
      memoryFrom: null,
      mobile: false,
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

  it("keeps Firefox's word that the card is only similar", () => {
    const firefox = 'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0), or similar'
    expect(capabilities.gpuModelName(firefox)).toBe('Microsoft Basic Render Driver, or similar')
  })

  it('answers null for the masked name and for nothing', () => {
    // The plain RENDERER parameter on this machine, without the debug extension.
    expect(capabilities.gpuModelName('WebKit WebGL')).toBeNull()
    expect(capabilities.gpuModelName(null)).toBeNull()
  })
})

describe('estimateGpuMemoryGB', () => {
  const windows = (name: string, id = '0x00002684') => `ANGLE (NVIDIA, ${name} (${id}) Direct3D11 vs_5_0 ps_5_0, D3D11)`

  it.each([
    ['NVIDIA GeForce GTX 1650', 4],
    ['NVIDIA GeForce GTX 1660 SUPER', 6],
    ['NVIDIA GeForce GTX 1080 Ti', 11],
    ['NVIDIA GeForce GTX 1060 6GB', 6],
    ['NVIDIA GeForce RTX 2060 SUPER', 8],
    ['NVIDIA GeForce RTX 3070', 8],
    ['NVIDIA GeForce RTX 3080 Ti', 12],
    ['NVIDIA GeForce RTX 3060 Laptop GPU', 6],
    ['NVIDIA GeForce RTX 4070', 12],
    ['NVIDIA GeForce RTX 4070 Ti SUPER', 16],
    ['NVIDIA GeForce RTX 4070 Laptop GPU', 8],
    ['NVIDIA GeForce RTX 4080 Laptop GPU', 12],
    ['NVIDIA GeForce RTX 4090', 24],
    ['NVIDIA GeForce RTX 4090 Laptop GPU', 16],
    ['NVIDIA GeForce RTX 5070 Ti', 16],
    ['NVIDIA GeForce RTX 5090', 32],
    ['NVIDIA GeForce RTX 5090 Laptop GPU', 24],
    ['AMD Radeon RX 6800 XT', 16],
    ['AMD Radeon RX 7700S', 8],
    ['AMD Radeon RX 7900 XTX', 24],
    ['AMD Radeon RX 9060 XT', 8],
    ['AMD Radeon RX 9070 XT', 16],
    ['Intel(R) Arc(TM) B580 Graphics', 12],
    ['Intel(R) Arc(TM) A750 Graphics', 8],
  ])('reads %s as %i GB', (name, memoryGB) => {
    expect(capabilities.estimateGpuMemoryGB(windows(name))).toBe(memoryGB)
  })

  it('reads the newest generation it knows for a later one', () => {
    expect(capabilities.estimateGpuMemoryGB('NVIDIA GeForce RTX 6070')).toBe(12)
  })

  it.each([
    // Real renderer strings, 27 Dec 2026: Safari 27.2, Firefox 162 on Android, a software driver.
    'Apple GPU',
    'Generic Renderer',
    'ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00009BC5) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (NVIDIA, NVIDIA RTX 4000 Ada Generation (0x000027B2) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    // Firefox swaps the real card for a stand-in, so its number means nothing.
    'ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11 vs_5_0 ps_5_0), or similar',
  ])('answers null for %s', (renderer) => {
    expect(capabilities.estimateGpuMemoryGB(renderer)).toBeNull()
  })

  it('answers null for no name', () => {
    expect(capabilities.estimateGpuMemoryGB(null)).toBeNull()
  })
})

describe('the detected memory', () => {
  /** A page whose WebGL names this card. */
  function stubRenderer(renderer: string) {
    const gl = {
      getExtension: (name: string) =>
        name === 'WEBGL_debug_renderer_info' ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null,
      getParameter: () => renderer,
    }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) })
  }

  it('comes from the card name on a discrete card', async () => {
    stubRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)')
    stubGpu(fakeGpu([], { vendor: 'nvidia', architecture: 'lovelace' }))
    const device = await detectAiDevice()
    expect(device).toMatchObject({ memoryGB: 12, memoryFrom: 'name' })
    expect(capabilities.aiBudgetMB(device, null)).toBe(11_000)
  })

  it('is the exact figure when the browser gives it', async () => {
    // The GTX 1650's heaps, measured 13 Dec with Chrome's developer flag on.
    const memoryHeaps = [
      { size: 4_126_146_560, properties: 1 },
      { size: 12_701_079_552, properties: 2 },
    ]
    stubRenderer('ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 (0x00002786) Direct3D11 vs_5_0 ps_5_0, D3D11)')
    stubGpu(fakeGpu([], { vendor: 'nvidia', memoryHeaps } as Partial<GPUAdapterInfo>))
    expect(await detectAiDevice()).toMatchObject({ memoryGB: 4, memoryFrom: 'browser' })
  })

  it('is left out on an integrated GPU, whose memory is the computer\'s', async () => {
    stubRenderer('Apple GPU')
    stubGpu(fakeGpu([], { vendor: 'apple' }))
    expect(await detectAiDevice()).toMatchObject({ integrated: true, memoryGB: null, memoryFrom: null })
  })

  it('counts for the tier, under a size chosen in Settings', () => {
    expect(capabilities.gpuMemoryGB({ memoryGB: 12 })).toBe(12)
    expect(capabilities.gpuMemoryGB({ memoryGB: null })).toBe(4)
    vi.stubGlobal('localStorage', { getItem: () => '8' })
    expect(capabilities.gpuMemoryGB({ memoryGB: 12 })).toBe(8)
  })
})

describe('describeGpuMemory', () => {
  const card = { integrated: false, deviceMemoryGB: 16, memoryGB: 12, memoryFrom: 'name', mobile: false } as const

  it('says where the number came from', () => {
    const { describeGpuMemory } = capabilities
    expect(describeGpuMemory(card, null)).toBe("About 12 GB, from the card's name")
    expect(describeGpuMemory({ ...card, memoryFrom: 'browser' }, null)).toBe('12 GB')
    expect(describeGpuMemory(card, 8)).toBe('8 GB, as chosen in Settings')
    expect(describeGpuMemory({ ...card, memoryGB: null, memoryFrom: null }, null)).toBe('Not detected, 4 GB assumed')
    expect(describeGpuMemory({ ...card, integrated: true }, null)).toBe("Shares this device's 16 GB")
    expect(describeGpuMemory({ ...card, mobile: true, deviceMemoryGB: null }, null)).toBe('Shares system memory')
  })
})

describe('isPhoneOrTablet', () => {
  const iPhone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1'
  // The next three are real, 27 Dec 2026.
  const androidFirefox = 'Mozilla/5.0 (Android 14; Mobile; rv:162.0) Gecko/162.0 Firefox/162.0'
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15'
  const windows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36'

  it.each([
    ['an iPhone', iPhone, 5, true],
    ['Firefox on Android', androidFirefox, 5, true],
    ['an iPad, which says it is a Mac', mac, 5, true],
    ['a Mac', mac, 0, false],
    ['a Windows laptop with a touch screen', windows, 10, false],
  ] as const)('%s', (_name, userAgent, maxTouchPoints, phone) => {
    expect(capabilities.isPhoneOrTablet({ userAgent, maxTouchPoints })).toBe(phone)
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

  it('gives a phone at most 1,000 MB', () => {
    const phone = (deviceMemoryGB: number | null) => ({ integrated: true, deviceMemoryGB, mobile: true })
    expect(capabilities.aiBudgetMB(phone(null), null)).toBe(1_000)
    expect(capabilities.aiBudgetMB(phone(8), null)).toBe(1_000)
    expect(capabilities.aiBudgetMB(phone(2), null)).toBe(500)
  })

  it('uses the lower number learned from a stall, but never over a choice', () => {
    const card = { integrated: false, deviceMemoryGB: 16, memoryGB: 12 }
    expect(capabilities.aiBudgetMB(card, null)).toBe(11_000)
    expect(capabilities.aiBudgetMB(card, null, 5_000)).toBe(5_000)
    expect(capabilities.aiBudgetMB(card, null, 20_000)).toBe(11_000)
    expect(capabilities.aiBudgetMB(card, 8, 5_000)).toBe(7_000)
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

describe('the memory learned from a stall', () => {
  function stubStorage() {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
      removeItem: (key: string) => void values.delete(key),
    })
  }

  it('is kept for this card only', () => {
    stubStorage()
    capabilities.learnGpuBudgetMB({ modelName: 'NVIDIA GeForce RTX 3060' }, 5_000)
    expect(capabilities.learnedGpuBudgetMB({ modelName: 'NVIDIA GeForce RTX 3060' })).toBe(5_000)
    expect(capabilities.learnedGpuBudgetMB({ modelName: 'NVIDIA GeForce RTX 4070' })).toBeNull()
  })

  it('never goes under the 4 GB card default', () => {
    stubStorage()
    capabilities.learnGpuBudgetMB({ modelName: 'card' }, 700)
    expect(capabilities.learnedGpuBudgetMB({ modelName: 'card' })).toBe(3_000)
  })

  it('is forgotten when the person goes back to automatic', () => {
    stubStorage()
    capabilities.chooseGpuMemoryGB(8)
    capabilities.learnGpuBudgetMB({ modelName: 'card' }, 5_000)
    expect(capabilities.chooseGpuMemoryGB(null)).toBe(true)
    expect(capabilities.storedGpuMemoryGB()).toBeNull()
    expect(capabilities.learnedGpuBudgetMB({ modelName: 'card' })).toBeNull()
  })
})

describe('the chosen graphics memory', () => {
  it('is kept in the browser, and nothing without a valid choice', async () => {
    const { chooseGpuMemoryGB, storedGpuMemoryGB } = await import('../capabilities')
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    })
    expect(storedGpuMemoryGB()).toBeNull()
    expect(chooseGpuMemoryGB(8)).toBe(true)
    expect(storedGpuMemoryGB()).toBe(8)
    chooseGpuMemoryGB(1_000)
    expect(storedGpuMemoryGB()).toBeNull()
  })

  it('says when the browser refuses to keep it', async () => {
    const { chooseGpuMemoryGB, storedGpuMemoryGB } = await import('../capabilities')
    const blocked = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked })
    expect(chooseGpuMemoryGB(8)).toBe(false)
    expect(storedGpuMemoryGB()).toBeNull()
  })
})
