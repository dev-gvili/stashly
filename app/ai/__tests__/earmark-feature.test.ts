import { describe, expect, it } from 'vitest'
import { earmarkFeature, hasEarmarkSound } from '../features/earmark'
import { CLAP_AUDIO_MODEL } from '../features/earmark/models'
import { earmarkHint } from '../features/earmark/run'
import { manualFeatures, selectFeatures } from '../registry'
import { modelUse } from '../results'

const gatesOn = {
  caption: true,
  transcribe: true,
  transcribeVideo: true,
  index: true,
  shareScan: true,
  soundSearch: true,
}
/** What the item panel hands `appliesTo`: an empty file with the stored name and type. */
const stored = (name: string, type: string) => ({
  itemId: 'item_1',
  file: new File([], name, { type }),
  needsOcr: false,
})

describe('earmarkFeature', () => {
  it('is an Index sounds button that reads the stored file', () => {
    expect(earmarkFeature.manual).toMatchObject({
      label: 'Index sounds',
      input: 'none',
    })
  })

  it('runs after audio and video uploads only while Sound search is on', () => {
    const upload = (name: string, type: string, soundSearch: boolean) =>
      selectFeatures([earmarkFeature], stored(name, type), {
        ...gatesOn,
        soundSearch,
      }).length === 1
    expect(earmarkFeature.gate).toBe('soundSearch')
    expect(upload('rain.wav', 'audio/wav', true)).toBe(true)
    expect(upload('clip.mp4', 'video/mp4', true)).toBe(true)
    expect(upload('photo.jpg', 'image/jpeg', true)).toBe(false)
    expect(upload('rain.wav', 'audio/wav', false)).toBe(false)
    expect(upload('clip.mp4', 'video/mp4', false)).toBe(false)
  })

  it('offers its button for audio and video, the categories the server accepts', () => {
    // The button reads no switch: pressing it is asking for the run.
    const offered = (name: string, type: string) =>
      manualFeatures([earmarkFeature], stored(name, type)).length === 1
    expect(offered('rain.wav', 'audio/wav')).toBe(true)
    expect(offered('bells.mp3', 'audio/mpeg')).toBe(true)
    expect(offered('clip.webm', 'video/webm')).toBe(true)
    expect(offered('phone.mov', 'video/quicktime')).toBe(true)
    expect(offered('photo.jpg', 'image/jpeg')).toBe(false)
    expect(offered('notes.pdf', 'application/pdf')).toBe(false)
    // A TypeScript file the OS calls MPEG transport stream is code, not video.
    expect(
      hasEarmarkSound(new File([], 'app.ts', { type: 'video/mp2t' }))
    ).toBe(false)
  })

  it('works through files saved earlier by streaming them from storage', () => {
    expect(earmarkFeature.backfill).toEqual({
      id: 'earmark',
      input: 'none',
      models: [CLAP_AUDIO_MODEL],
    })
  })

  it('records the CLAP weight file that ran, not its configs', () => {
    expect(modelUse(CLAP_AUDIO_MODEL.variants[0]!)).toEqual([
      {
        repo: 'Xenova/clap-htsat-unfused',
        revision: 'c28f2883575e590e04d3146ff0713c2448d691ba',
        file: 'onnx/audio_model_fp16.onnx',
        dtype: 'fp16',
        backend: 'webgpu',
      },
    ])
    expect(
      modelUse(CLAP_AUDIO_MODEL.variants[1]!).map(
        (m) => `${m.backend} ${m.dtype}`
      )
    ).toEqual(['wasm q8'])
  })
})

describe('earmarkHint', () => {
  it('says how far the sound was indexed, or why not', () => {
    expect(earmarkHint(undefined)).toBeNull()
    expect(earmarkHint({ kind: 'indexed', moments: 15, seconds: 78.09 })).toBe(
      'Sounds indexed through 1:18'
    )
    expect(earmarkHint({ kind: 'silent' })).toBe(
      'No sound to index: the file is silent'
    )
    expect(earmarkHint({ kind: 'unsupported' })).toBe(
      "This browser can't read this file's sound"
    )
  })
})
