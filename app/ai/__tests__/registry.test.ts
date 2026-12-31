import { describe, expect, it, vi } from 'vitest'
import { defineAiFeature, toFeatureResult, type AiFeature, type AiFeatureTarget } from '../feature'
import { aiFeatures, createRegistry, featureJobKey, manualFeatures, selectFeatures, shareFeatures } from '../registry'

const gatesOn = { transcribe: true, transcribeVideo: true, caption: true, index: true, shareScan: true, soundSearch: true }

const target = (overrides: Partial<AiFeatureTarget> = {}): AiFeatureTarget => ({
  itemId: 'item-1',
  file: new File(['x'], 'a.png', { type: 'image/png' }),
  needsOcr: false,
  ...overrides,
})

const feature = (overrides: Partial<AiFeature> = {}): AiFeature =>
  defineAiFeature({
    id: 'demo',
    appliesTo: () => true,
    run: async () => 'done',
    ...overrides,
  })

describe('defineAiFeature', () => {
  it('returns the feature unchanged', () => {
    const f = feature()
    expect(f.id).toBe('demo')
  })

  it.each(['', 'Caption', 'image_tags', '-x', 'x-', 'a--b', '1a'])(
    'rejects the id %j',
    (id) => {
      expect(() => feature({ id })).toThrow(/must be lower-case/)
    }
  )

  it.each(['caption', 'ocr', 'image-tags', 'a1-b2'])('accepts the id %j', (id) => {
    expect(() => feature({ id })).not.toThrow()
  })
})

describe('createRegistry', () => {
  it('rejects a duplicate id', () => {
    expect(() => createRegistry([feature(), feature()])).toThrow(/Duplicate AI feature id "demo"/)
  })

  it('keeps the order and freezes the list', () => {
    const list = createRegistry([feature({ id: 'a' }), feature({ id: 'b' })])
    expect(list.map((f) => f.id)).toEqual(['a', 'b'])
    expect(Object.isFrozen(list)).toBe(true)
  })
})

describe('selectFeatures', () => {
  it('returns features whose appliesTo says yes', () => {
    const yes = feature({ id: 'yes' })
    const no = feature({ id: 'no', appliesTo: () => false })
    expect(selectFeatures([yes, no], target(), gatesOn)).toEqual([yes])
  })

  it('hands appliesTo the target', () => {
    const appliesTo = vi.fn(() => true)
    const t = target({ needsOcr: true })
    selectFeatures([feature({ appliesTo })], t, gatesOn)
    expect(appliesTo).toHaveBeenCalledWith(t)
  })

  it('skips a feature whose switch is off, without calling appliesTo', () => {
    const appliesTo = vi.fn(() => true)
    const gated = feature({ gate: 'caption', appliesTo })
    expect(selectFeatures([gated], target(), { ...gatesOn, caption: false })).toEqual([])
    expect(appliesTo).not.toHaveBeenCalled()
  })

  it('runs a gated feature whose switch is on, and an ungated one regardless', () => {
    const gated = feature({ id: 'g', gate: 'index' })
    const free = feature({ id: 'f' })
    expect(selectFeatures([gated, free], target(), gatesOn)).toEqual([gated, free])
    expect(selectFeatures([gated, free], target(), { ...gatesOn, index: false })).toEqual([free])
  })

  it('skips a feature that throws in appliesTo and keeps the rest', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = feature({
      id: 'bad',
      appliesTo: () => {
        throw new Error('boom')
      },
    })
    const good = feature({ id: 'good' })
    expect(selectFeatures([bad, good], target(), gatesOn)).toEqual([good])
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })

  it('keeps registry order', () => {
    const a = feature({ id: 'a' })
    const b = feature({ id: 'b' })
    expect(selectFeatures([b, a], target(), gatesOn).map((f) => f.id)).toEqual(['b', 'a'])
  })
})

describe('selectFeatures manualOnly', () => {
  it('never selects a manual-only feature, whatever applies or its switch', () => {
    const only = feature({ id: 'only', manual: { label: 'Do it' }, manualOnly: true })
    const auto = feature({ id: 'auto' })
    expect(selectFeatures([only, auto], target(), gatesOn)).toEqual([auto])
  })
})

describe('featureJobKey', () => {
  it('pairs feature and item', () => {
    expect(featureJobKey(feature({ id: 'caption' }), 'item-9')).toBe('caption-item-9')
  })
})

describe('manualFeatures', () => {
  it('returns only features with a manual button that apply', () => {
    const button = feature({ id: 'button', manual: { label: 'Do it' } })
    const noButton = feature({ id: 'auto' })
    const wrongFile = feature({ id: 'pdf-only', manual: { label: 'x' }, appliesTo: () => false })
    expect(manualFeatures([button, noButton, wrongFile], target())).toEqual([button])
  })

  it('ignores the AI & privacy switch: a press is an explicit request', () => {
    const gated = feature({ id: 'g', gate: 'caption', manual: { label: 'Do it' } })
    expect(manualFeatures([gated], target())).toEqual([gated])
  })

  it('keeps a manual-only feature: it is a button, just never automatic', () => {
    const only = feature({ id: 'only', manual: { label: 'Do it' }, manualOnly: true })
    expect(manualFeatures([only], target())).toEqual([only])
  })

  it('skips a feature that throws in appliesTo and keeps the rest', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bad = feature({
      id: 'bad',
      manual: { label: 'x' },
      appliesTo: () => {
        throw new Error('boom')
      },
    })
    const good = feature({ id: 'good', manual: { label: 'y' } })
    expect(manualFeatures([bad, good], target())).toEqual([good])
    spy.mockRestore()
  })
})

describe('defineAiFeature models', () => {
  const model = {
    repo: 'owner/model',
    revision: '0123456789abcdef0123456789abcdef01234567',
    file: 'onnx/model.onnx',
    bytes: 1000,
    sha256: 'a'.repeat(64),
    backend: 'webgpu' as const,
    dtype: 'fp32' as const,
  }
  const declare = (file: typeof model) => feature({ models: [{ id: 'm', name: 'M', use: 'Tests', vramMB: 100, variants: [[file]] }] })

  it('accepts pinned model declarations', () => {
    expect(() => declare(model)).not.toThrow()
  })

  it('rejects a model on a branch instead of a commit', () => {
    expect(() => declare({ ...model, revision: 'main' })).toThrow(/40-character commit/)
  })
})

describe('the app\'s features', () => {
  it('declare every model they load', () => {
    const declared = Object.fromEntries(aiFeatures.map((f) => [f.id, f.models?.map((m) => m.id) ?? []]))
    expect(declared).toEqual({
      caption: ['florence-2-base-ft'],
      ocr: ['pp-ocrv6-small'],
      tripwire: ['gliner-pii-edge'],
      parallax: ['depth-anything-3-mono'],
      echo: ['bluev3', 'renikud-plus'],
      earmark: ['clap-htsat-unfused-audio'],
      transcribe: ['tinyasr-he', 'tinyasr-en-ru-uk'],
    })
  })
})

describe('shareFeatures', () => {
  const share = { run: async () => 'scanned' }

  it('returns only features with a share entry', () => {
    const scanner = feature({ id: 'scanner', share })
    const plain = feature({ id: 'plain' })
    expect(shareFeatures([scanner, plain], gatesOn)).toEqual([scanner])
  })

  it('respects the feature switch', () => {
    const scanner = feature({ id: 'scanner', gate: 'index', share })
    expect(shareFeatures([scanner], { ...gatesOn, index: false })).toEqual([])
    expect(shareFeatures([scanner], gatesOn)).toEqual([scanner])
  })

  it('includes Tripwire, the one registered feature that runs at share time', async () => {
    const { aiFeatures } = await import('../registry')
    expect(shareFeatures(aiFeatures, gatesOn).map((f) => f.id)).toEqual(['tripwire'])
    expect(shareFeatures(aiFeatures, { ...gatesOn, shareScan: false })).toEqual([])
  })

  it('leaves caption and OCR out: neither runs at share time', async () => {
    const { aiFeatures } = await import('../registry')
    expect(shareFeatures(aiFeatures, gatesOn).map((f) => f.id)).not.toContain('caption')
    expect(shareFeatures(aiFeatures, gatesOn).map((f) => f.id)).not.toContain('ocr')
  })
})

describe('toFeatureResult', () => {
  it('wraps a bare outcome name', () => {
    expect(toFeatureResult('skipped')).toEqual({ outcome: 'skipped' })
  })
  it('passes a result through unchanged', () => {
    const r = { outcome: 'captioned', data: { description: 'x' } }
    expect(toFeatureResult(r)).toBe(r)
  })
})
