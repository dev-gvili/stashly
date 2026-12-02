import { describe, expect, it } from 'vitest'
import {
  assertModelSpec,
  modelUrl,
  pickModel,
  type AiModelSpec,
} from '../models'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'

const spec = (overrides: Partial<AiModelSpec> = {}): AiModelSpec => ({
  repo: 'owner/model',
  revision: COMMIT,
  file: 'onnx/model.onnx',
  bytes: 1000,
  backend: 'webgpu',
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
  ] as const)('rejects %j', (overrides, message) => {
    expect(() => assertModelSpec(spec(overrides))).toThrow(message)
  })
})

describe('pickModel', () => {
  const gpu = spec({ backend: 'webgpu', file: 'onnx/model.onnx' })
  const cpu = spec({ backend: 'wasm', file: 'onnx/model_quint8.onnx' })

  it('takes the first listed model the browser can run', () => {
    expect(pickModel([gpu, cpu], { webgpu: true })).toBe(gpu)
    expect(pickModel([cpu, gpu], { webgpu: true })).toBe(cpu)
  })

  it('falls back to WASM without WebGPU', () => {
    expect(pickModel([gpu, cpu], { webgpu: false })).toBe(cpu)
  })

  it('returns null when nothing listed can run here', () => {
    expect(pickModel([gpu], { webgpu: false })).toBeNull()
    expect(pickModel([], { webgpu: true })).toBeNull()
  })
})

describe('modelUrl', () => {
  it('resolves the file at the pinned commit', () => {
    expect(modelUrl(spec())).toBe(
      `https://huggingface.co/owner/model/resolve/${COMMIT}/onnx/model.onnx`
    )
  })
})
