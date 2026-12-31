import { afterEach, describe, expect, it, vi } from 'vitest'
import passes from './fixtures/speech-passes-he-phone.json'
import {
  isSpeechOn,
  PASSAGE_SECONDS,
  SPEECH_KEY,
  SPEECH_SAMPLE_RATE,
  speechText,
  spokenAt,
  toPassages,
  TwoPassMerger,
  VolumeLeveler,
  type SpeechWord,
} from '../speech'

/**
 * What TinyASR's two passes really wrote, 5 s of sound per step: the first two
 * minutes of FLEURS sentences in Hebrew (CC BY 4.0) as a phone call in the
 * rain, 31 Dec 2026. The quick pass wrote 36 words the careful one skipped.
 */
const steps = passes.steps as {
  careful: SpeechWord[]
  quick: SpeechWord[]
  heardTo: number | null
}[]

describe('toPassages', () => {
  const words = steps.flatMap((step) => step.careful)
  const passages = toPassages(words)

  it('keeps every word once, in order', () => {
    expect(passages.map(({ content }) => content).join(' ')).toBe(
      speechText(words)
    )
  })

  it('cuts passages of up to half a minute that never overlap', () => {
    expect(passages.length).toBeGreaterThan(2)
    for (const [index, { tStart, tEnd }] of passages.entries()) {
      expect(tEnd - tStart).toBeLessThanOrEqual(PASSAGE_SECONDS)
      expect(tStart).toBeGreaterThanOrEqual(passages[index - 1]?.tEnd ?? 0)
    }
  })

  it('starts where the text saved before ends, when a word overlaps it', () => {
    const after = words[0]!.start + 0.05
    expect(toPassages(words, after)[0]!.tStart).toBe(after)
  })

  it('gives nothing for no words', () => {
    expect(toPassages([])).toEqual([])
  })
})

describe('spokenAt', () => {
  // The joined text a run saves, to compare the estimate with.
  const merger = new TwoPassMerger()
  const words = steps.flatMap((step) => {
    merger.addCareful(step.careful)
    merger.addQuick(step.quick)
    return merger.settle(step.heardTo ?? Infinity)
  })

  it('opens before most words of a real passage, and never before it starts', () => {
    let ahead = 0
    let heard = 0
    let first = 0
    for (const passage of toPassages(words)) {
      const chunk = {
        charStart: 0,
        charEnd: passage.content.length,
        ...passage,
      }
      let offset = 0
      for (
        ;
        first < words.length && words[first]!.start < passage.tEnd;
        first++
      ) {
        const word = words[first]!
        if (!word.join && offset) offset++
        const at = spokenAt(chunk, offset)!
        expect(at).toBeGreaterThanOrEqual(passage.tStart)
        expect(at).toBeLessThanOrEqual(passage.tEnd)
        if (at <= word.start) ahead++
        heard++
        offset += word.text.length
      }
    }
    expect(heard).toBeGreaterThan(100)
    expect(ahead / heard).toBeGreaterThan(0.9)
  })

  it('says nothing about text that is not speech', () => {
    expect(
      spokenAt({ charStart: 0, charEnd: 9, tStart: null, tEnd: null }, 3)
    ).toBeNull()
  })
})

describe('TwoPassMerger', () => {
  const careful = steps.flatMap((step) => step.careful)
  const quick = steps.flatMap((step) => step.quick)
  const touches = (word: SpeechWord) => (other: SpeechWord) =>
    other.start < word.end + 0.1 && other.end > word.start - 0.1

  const mergeInSteps = () => {
    const merger = new TwoPassMerger()
    return steps.map((step) => {
      merger.addCareful(step.careful)
      merger.addQuick(step.quick)
      return merger.settle(step.heardTo ?? Infinity)
    })
  }

  it('writes the same text a step at a time as with the whole recording at hand', () => {
    const added = quick.filter((word) => !careful.some(touches(word)))
    expect(added).toHaveLength(36)
    expect(mergeInSteps().flat()).toEqual(
      [...careful, ...added].sort((a, b) => a.start - b.start)
    )
  })

  it('hands words out as it goes, not at the end', () => {
    const perStep = mergeInSteps().map((words) => words.length)
    expect(perStep.at(-1)!).toBeLessThan(
      perStep.reduce((sum, count) => sum + count, 0) / 4
    )
  })
})

describe('VolumeLeveler', () => {
  /** A quiet and a loud voice in turn: 6 s each, a tone with a syllable's rise and fall. */
  const twoVoices = (seconds: number) =>
    Float32Array.from({ length: seconds * SPEECH_SAMPLE_RATE }, (_, i) => {
      const t = i / SPEECH_SAMPLE_RATE
      const loudness = Math.floor(t / 6) % 2 ? 0.4 : 0.02
      return (
        loudness *
        Math.abs(Math.sin(Math.PI * 4 * t)) *
        Math.sin(2 * Math.PI * 220 * t)
      )
    })
  const level = (sound: Float32Array, blockLength: number) => {
    const volume = new VolumeLeveler()
    const out: Float32Array[] = []
    for (let at = 0; at < sound.length; at += blockLength)
      out.push(volume.push(sound.subarray(at, at + blockLength)))
    out.push(volume.flush())
    const all = new Float32Array(
      out.reduce((sum, { length }) => sum + length, 0)
    )
    out.reduce((at, block) => (all.set(block, at), at + block.length), 0)
    return all
  }
  const rms = (sound: Float32Array, from: number, to: number) => {
    const part = sound.subarray(
      from * SPEECH_SAMPLE_RATE,
      to * SPEECH_SAMPLE_RATE
    )
    return Math.sqrt(
      part.reduce((sum, value) => sum + value * value, 0) / part.length
    )
  }

  it('returns every sample, however the sound is cut', () => {
    const sound = twoVoices(70)
    const whole = level(sound, sound.length)
    expect(whole).toHaveLength(sound.length)
    expect(level(sound, 7_777)).toEqual(whole)
  })

  it('brings a quiet voice near a loud one', () => {
    const sound = twoVoices(12)
    const even = level(sound, SPEECH_SAMPLE_RATE)
    expect(rms(sound, 8, 10) / rms(sound, 2, 4)).toBeCloseTo(20)
    expect(rms(even, 8, 10) / rms(even, 2, 4)).toBeCloseTo(1, 1)
    expect(
      even.reduce((max, value) => Math.max(max, value), 0)
    ).toBeLessThanOrEqual(1)
  })

  it('does not lift the noise of an almost silent recording to speech level', () => {
    const sound = twoVoices(20).map((value, i) =>
      i < 10 * SPEECH_SAMPLE_RATE ? value : value * 0.0005
    )
    expect(rms(level(sound, SPEECH_SAMPLE_RATE), 14, 19)).toBeLessThan(0.02)
  })

  it('has nothing to give for no sound', () => {
    expect(level(new Float32Array(0), 1)).toHaveLength(0)
  })
})

describe('isSpeechOn', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (getItem: () => string | null) =>
    vi.stubGlobal('window', { localStorage: { getItem } })

  it('is off on the server, by default and when storage is blocked', () => {
    expect(isSpeechOn()).toBe(false)
    stub(() => null)
    expect(isSpeechOn()).toBe(false)
    stub(() => {
      throw new Error('blocked')
    })
    expect(isSpeechOn()).toBe(false)
  })

  it('is on only for "on"', () => {
    const getItem = vi.fn(() => 'on')
    stub(getItem)
    expect(isSpeechOn()).toBe(true)
    expect(getItem).toHaveBeenCalledWith(SPEECH_KEY)
  })
})
