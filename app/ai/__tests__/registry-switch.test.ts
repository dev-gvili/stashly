import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REGISTRY_FEATURES,
  isRegistryFeatureEnabled,
  parseRegistryFlag,
} from '../registry-switch'

describe('parseRegistryFlag', () => {
  it.each([null, '', '  '])('treats %j as no tokens', (raw) => {
    expect(parseRegistryFlag(raw)).toEqual([])
  })
  it('reads a comma-separated list, trimming spaces and empty parts', () => {
    expect(parseRegistryFlag('caption, -ocr,,')).toEqual(['caption', '-ocr'])
  })
})

describe('isRegistryFeatureEnabled', () => {
  const on = (id: string, raw: string | null) => isRegistryFeatureEnabled(id, () => raw)

  it('runs OCR, captions and Earmark through the registry by default', () => {
    expect(DEFAULT_REGISTRY_FEATURES).toEqual(new Set(['ocr', 'caption', 'earmark']))
    expect(on('ocr', null)).toBe(true)
    expect(on('caption', null)).toBe(true)
    expect(on('earmark', null)).toBe(true)
  })
  it('never runs Tripwire on upload by default: it scans only at share time', () => {
    expect(on('tripwire', null)).toBe(false)
  })
  it('keeps the defaults for a blank value', () => {
    expect(on('ocr', '')).toBe(true)
    expect(on('caption', '  ')).toBe(true)
  })
  it('adds a listed feature on top of the defaults', () => {
    expect(on('tripwire', 'tripwire')).toBe(true)
    expect(on('ocr', 'tripwire')).toBe(true)
  })
  it('turns one feature off with -id, leaving the others alone', () => {
    expect(on('ocr', '-ocr')).toBe(false)
    expect(on('caption', '-ocr')).toBe(true)
    expect(on('caption', '-caption')).toBe(false)
    expect(on('ocr', '-caption')).toBe(true)
  })
  it('puts every feature back on its legacy machine with none', () => {
    expect(on('ocr', 'none')).toBe(false)
    expect(on('caption', 'caption,none')).toBe(false)
  })
  it('runs everything through the registry with all, except a feature turned off', () => {
    expect(on('anything', 'all')).toBe(true)
    expect(on('ocr', 'all,-ocr')).toBe(false)
  })
  it('falls back to the defaults when storage is unavailable (no localStorage in Node)', () => {
    expect(isRegistryFeatureEnabled('ocr')).toBe(true)
    expect(isRegistryFeatureEnabled('caption')).toBe(true)
    expect(isRegistryFeatureEnabled('tripwire')).toBe(false)
  })
})
