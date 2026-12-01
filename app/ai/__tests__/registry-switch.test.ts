import { describe, expect, it } from 'vitest'
import { isRegistryFeatureEnabled, parseRegistryFlag } from '../registry-switch'

describe('parseRegistryFlag', () => {
  it.each([null, '', '  '])('treats %j as nothing enabled', (raw) => {
    expect(parseRegistryFlag(raw)).toEqual(new Set())
  })
  it('reads a comma-separated list, trimming spaces', () => {
    expect(parseRegistryFlag('caption, ocr')).toEqual(new Set(['caption', 'ocr']))
  })
  it("reads 'all' anywhere in the list", () => {
    expect(parseRegistryFlag('caption,all')).toBe('all')
  })
})

describe('isRegistryFeatureEnabled', () => {
  it('defaults to off', () => {
    expect(isRegistryFeatureEnabled('caption', () => null)).toBe(false)
  })
  it('is on for a listed feature only', () => {
    expect(isRegistryFeatureEnabled('caption', () => 'caption')).toBe(true)
    expect(isRegistryFeatureEnabled('ocr', () => 'caption')).toBe(false)
  })
  it('is on for everything with all', () => {
    expect(isRegistryFeatureEnabled('anything', () => 'all')).toBe(true)
  })
  it('falls back to off when storage is unavailable (no localStorage in Node)', () => {
    expect(isRegistryFeatureEnabled('caption')).toBe(false)
  })
})
