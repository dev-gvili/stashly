import { afterEach, describe, expect, it, vi } from 'vitest'
import { libraryModels } from '@/ai/model-library'
import { aiFeatures, manualFeatures, selectFeatures } from '@/ai/registry'
import { transcribeFeature } from '..'
import { packFor, SPEECH_MODELS, speechFiles } from '../models'
import { transcribeHint, type TranscribeData } from '../run'

const target = (name: string, type: string) => ({
  itemId: 'item-1',
  file: new File([], name, { type }),
  needsOcr: false,
})
const recording = target('talk.ogg', 'audio/ogg')
const gatesOn = {
  transcribe: true,
  transcribeVideo: true,
  caption: true,
  index: true,
  shareScan: true,
  soundSearch: true,
}
const switchOn = () =>
  vi.stubGlobal('window', { localStorage: { getItem: () => 'on' } })

afterEach(() => vi.unstubAllGlobals())

describe('transcribe in the registry', () => {
  it('is there, and shows nothing while the developer switch is off', () => {
    expect(aiFeatures).toContain(transcribeFeature)
    expect(manualFeatures(aiFeatures, recording)).not.toContain(
      transcribeFeature
    )
  })

  it('offers its button for audio and video once the switch is on', () => {
    switchOn()
    expect(manualFeatures(aiFeatures, recording)).toContain(transcribeFeature)
    expect(
      manualFeatures(aiFeatures, target('clip.mp4', 'video/mp4'))
    ).toContain(transcribeFeature)
    expect(
      manualFeatures(aiFeatures, target('page.pdf', 'application/pdf'))
    ).not.toContain(transcribeFeature)
  })

  it('never runs after an upload, whatever the switches say', () => {
    switchOn()
    expect(selectFeatures(aiFeatures, recording, gatesOn)).not.toContain(
      transcribeFeature
    )
    expect(transcribeFeature.backfill).toBeUndefined()
  })

  it('keeps its models out of Settings', () => {
    const listed = libraryModels.map(({ id }) => id)
    for (const { id } of SPEECH_MODELS) expect(listed).not.toContain(id)
  })
})

describe('language packs', () => {
  it('finds the pack that writes a language', () => {
    expect(packFor('he')?.id).toBe('he')
    expect(packFor('en')?.id).toBe('en-ru-uk')
    expect(packFor('ja')).toBeNull()
  })

  it('downloads under 45 MB for one language', () => {
    for (const language of ['he', 'en'])
      expect(
        speechFiles(language).reduce((sum, { bytes }) => sum + bytes, 0)
      ).toBeLessThan(45_000_000)
  })
})

describe('transcribeHint', () => {
  it.each<[TranscribeData, string]>([
    [
      {
        kind: 'transcribed',
        words: Array(1_234).fill({ text: 'a', start: 0, end: 1 }),
        language: 'en',
        seconds: 65,
      },
      '1,234 words through 1:05, not saved yet',
    ],
    [{ kind: 'no-speech' }, 'No speech in this file'],
    [
      { kind: 'other-language', language: 'ja' },
      "This file's language can't be written yet",
    ],
    [{ kind: 'unsupported' }, "This browser can't read this file's sound"],
  ])('%o', (data, hint) => {
    expect(transcribeHint(data)).toBe(hint)
  })

  it('says nothing before a run', () => {
    expect(transcribeHint(undefined)).toBeNull()
  })
})
