import { describe, expect, it } from 'vitest'
import {
  assertModel,
  assertModelSpec,
  modelUnavailableReason,
  modelUrl,
  pickModel,
  type AiModel,
  type AiModelSpec,
} from '../models'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'

const spec = (overrides: Partial<AiModelSpec> = {}): AiModelSpec => ({
  repo: 'owner/model',
  revision: COMMIT,
  file: 'onnx/model.onnx',
  bytes: 1000,
  sha256: 'a'.repeat(64),
  backend: 'webgpu',
  dtype: 'fp32',
  ...overrides,
})

describe('assertModelSpec', () => {
  it('accepts a pinned declaration', () => {
    expect(() => assertModelSpec(spec())).not.toThrow()
  })

  it.each([
    [{ repo: 'model' }, /repo must be "owner\/name"/],
    [
      { revision: 'main' },
      /revision must be a 40-character commit, not "main"/,
    ],
    [{ revision: COMMIT.toUpperCase() }, /revision must be/],
    [{ file: '' }, /file must be a path/],
    [{ file: '/onnx/model.onnx' }, /file must be a path/],
    [{ bytes: 0 }, /bytes must be a positive integer/],
    [{ bytes: 1.5 }, /bytes must be a positive integer/],
    [{ sha256: 'abc' }, /sha256 must be 64/],
  ] as const)('rejects %j', (overrides, message) => {
    expect(() => assertModelSpec(spec(overrides))).toThrow(message)
  })
})

describe('pickModel', () => {
  const gpu = spec({ backend: 'webgpu', file: 'onnx/model.onnx' })
  const cpu = spec({ backend: 'wasm', file: 'onnx/model_quint8.onnx' })

  it('takes the first listed model the browser can run', () => {
    expect(pickModel([gpu, cpu], { webgpu: true, shaderF16: true })).toBe(gpu)
    expect(pickModel([cpu, gpu], { webgpu: true, shaderF16: true })).toBe(cpu)
  })

  it('falls back to WASM without WebGPU', () => {
    expect(pickModel([gpu, cpu], { webgpu: false, shaderF16: false })).toBe(cpu)
  })

  it('returns null when nothing listed can run here', () => {
    expect(pickModel([gpu], { webgpu: false, shaderF16: false })).toBeNull()
    expect(pickModel([], { webgpu: true, shaderF16: true })).toBeNull()
  })
})

describe('pickModel without shader-f16', () => {
  const support = { webgpu: true, shaderF16: false }

  it.each(['fp16', 'q4f16'] as const)('skips a %s WebGPU file', (dtype) => {
    const half = spec({ dtype })
    const full = spec({ dtype: 'fp32', file: 'onnx/full.onnx' })
    expect(pickModel([half, full], support)).toBe(full)
  })

  it('still runs fp16 on WASM, which needs no shader', () => {
    const cpu = spec({ dtype: 'fp16', backend: 'wasm' })
    expect(pickModel([cpu], support)).toBe(cpu)
  })
})

describe('modelUnavailableReason', () => {
  const model = (...variants: AiModelSpec[][]): AiModel => ({ id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants })
  const half = spec({ dtype: 'fp16' })
  const q4 = spec({ dtype: 'q4' })

  it('is null when some variant can run whole', () => {
    expect(modelUnavailableReason(model([half, q4]), { webgpu: true, shaderF16: true })).toBeNull()
    expect(modelUnavailableReason(model([half], [q4]), { webgpu: true, shaderF16: false })).toBeNull()
  })

  it('needs every file of a variant, not just one', () => {
    expect(modelUnavailableReason(model([half, q4]), { webgpu: true, shaderF16: false })).toBe('no-shader-f16')
  })

  it('says no-webgpu when there is no GPU at all', () => {
    expect(modelUnavailableReason(model([half, q4]), { webgpu: false, shaderF16: false })).toBe('no-webgpu')
  })
})

describe('assertModel', () => {
  it('rejects a model with nothing to load', () => {
    expect(() => assertModel({ id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants: [] })).toThrow(/no variants/)
    expect(() => assertModel({ id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants: [[]] })).toThrow(/empty variant/)
  })

  it('wants the GPU memory of a model that can run there, and only of those', () => {
    const gpu = { id: 'm', name: 'M', use: 'Tests', variants: [[spec()]] }
    const cpu = { id: 'm', name: 'M', use: 'Tests', variants: [[spec({ backend: 'wasm' })]] }
    expect(() => assertModel({ ...gpu, vramMB: null })).toThrow(/vramMB/)
    expect(() => assertModel({ ...gpu, vramMB: 0 })).toThrow(/vramMB/)
    expect(() => assertModel({ ...cpu, vramMB: 100 })).toThrow(/vramMB/)
    expect(() => assertModel({ ...cpu, vramMB: null })).not.toThrow()
  })

  it('checks every file', () => {
    expect(() => assertModel({ id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants: [[spec(), spec({ revision: 'main' })]] })).toThrow(
      /40-character commit/
    )
  })
})

describe('modelUrl', () => {
  it('encodes each path segment but keeps the slashes', () => {
    expect(modelUrl(spec({ file: 'onnx/a b.onnx' })).endsWith('/onnx/a%20b.onnx')).toBe(true)
  })

  it('resolves the file at the pinned commit', () => {
    expect(modelUrl(spec())).toBe(
      `https://huggingface.co/owner/model/resolve/${COMMIT}/onnx/model.onnx`
    )
  })
})
