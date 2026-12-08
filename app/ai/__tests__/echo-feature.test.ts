import { describe, expect, it } from 'vitest'
import { echoFeature, isEchoReadable } from '../features/echo'
import { echoHint, echoModels } from '../features/echo/run'
import { selectFeatures } from '../registry'

const gatesOn = { caption: true, ocr: true, shareScan: true } as never

describe('echoFeature', () => {
  it('is a Listen button that reads what the server stored', () => {
    expect(echoFeature.manual).toMatchObject({ label: 'Listen', input: 'none' })
  })
  it('never runs after an upload', () => {
    const target = { itemId: 'item_1', file: new File([], 'notes.md', { type: 'text/markdown' }), needsOcr: false }
    expect(selectFeatures([echoFeature], target, gatesOn)).toEqual([])
  })
  it('applies to files the item page shows text for', () => {
    expect(isEchoReadable({ type: 'application/pdf', name: 'a.pdf' })).toBe(true)
    expect(isEchoReadable({ type: 'text/markdown', name: 'a.md' })).toBe(true)
    expect(isEchoReadable({ type: '', name: 'README.md' })).toBe(true)
    expect(isEchoReadable({ type: 'image/png', name: 'a.png' })).toBe(false)
    expect(isEchoReadable({ type: 'audio/mpeg', name: 'a.mp3' })).toBe(false)
    expect(isEchoReadable({ type: 'text/javascript', name: 'app.js' })).toBe(false)
    expect(isEchoReadable({ type: 'text/plain', name: 'notes.txt' })).toBe(true)
  })
})

describe('echoModels', () => {
  it('names the weight files that ran, with RenikudPlus only for Hebrew', () => {
    const names = (lang: 'he' | 'en') => echoModels(lang).map((m) => `${m.backend} ${m.file}`)
    expect(names('en')).toEqual([
      'webgpu onnx/duration_predictor_style.onnx',
      'webgpu onnx/text_encoder.onnx',
      'webgpu onnx/vector_estimator.onnx',
      'webgpu onnx/vocoder.onnx',
    ])
    expect(names('he')).toEqual([...names('en'), 'wasm model_int8.onnx'])
  })
})

describe('echoHint', () => {
  it('says what happened to the narration', () => {
    expect(echoHint({ kind: 'read', saved: 'saved', sentences: 3 })).toBe('Narration saved')
    expect(echoHint({ kind: 'read', saved: 'view-only', sentences: 3 })).toBe('Plays in this tab only (view access)')
    expect(echoHint({ kind: 'read', saved: 'failed', sentences: 3 })).toBe('Narration not saved')
    expect(echoHint({ kind: 'language' })).toBe('Echo reads Hebrew and English only.')
    expect(echoHint({ kind: 'no-text' })).toMatch(/No text to read yet/)
    expect(echoHint(undefined)).toBeNull()
  })
})
