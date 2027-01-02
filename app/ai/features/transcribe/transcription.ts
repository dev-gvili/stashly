/**
 * One recording being written down, a bite at a time. Finds the language from
 * the first speech it hears, then runs TinyASR's two passes over the sound and
 * joins them. Holds a few minutes of sound at most, whatever the length.
 *
 * Runs in the speech worker. Takes the sound as an iterator and the model as
 * an argument, so the tests run it in Node on real recordings.
 */
import {
  CAREFUL_PASS,
  QUICK_PASS,
  type LoadedPack,
  type SpeechPass,
  type TinyAsr,
} from '@/workers/tinyasr/runtime'
import {
  SPEECH_SAMPLE_RATE,
  TwoPassMerger,
  type SpeechWord,
} from '@/utils/speech'
import { LanguageVote, STRETCH_SECONDS, SURE } from './language-vote'
import { packFor, UNSURE_LANGUAGES } from './models'

/** Sound is handed over in pieces this long. */
export const PIECE_SECONDS = 5
/**
 * Sound written per bite, about 7 s of work on one slow processor core. Between
 * two bites a run can be stopped or saved.
 */
export const BITE_SECONDS = 30

/** With little speech in much music, decide from what there is after this much sound. */
const LANGUAGE_MAX_HELD_SECONDS = 120

/** Where a recording goes on, whose first part is saved. */
export interface SpeechResume {
  /** Seconds into the recording: the first sound handed over. */
  from: number
  /** The languages the saved part can be in, the likeliest first. */
  languages: readonly string[]
}

export interface SpeechBite {
  /** Words that won't change any more, after those of the bites before. */
  words: SpeechWord[]
  /** Null until enough speech was heard, and at the end when there was none. */
  language: string | null
  /** False when no pack writes `language`: the recording is done, with no words. */
  supported: boolean
  /** Seconds of the recording heard so far. */
  heardTo: number
  done: boolean
}

export class Transcription {
  private language: string | null = null
  /** What the text saved before is in; the rest is taken for the same. */
  private readonly known: readonly string[]
  private passes: { careful: SpeechPass; quick: SpeechPass } | null = null
  private readonly merger = new TwoPassMerger()
  /** Pieces read and not written yet: sound the language is still being found in. */
  private waiting: Float32Array[] = []
  /** Speech the language detector hasn't heard yet. */
  private speech: Float32Array[] = []
  private readonly vote = new LanguageVote()
  /** Where the passes' time 0 is in the recording. */
  private startedAt = 0
  private readTo = 0
  private ended = false

  /**
   * @param sound - 16 kHz mono pieces, in order.
   * @param openPack - Loads the pack that writes a language.
   */
  constructor(
    private readonly sound: AsyncIterator<Float32Array>,
    private readonly asr: TinyAsr,
    private readonly openPack: (language: string) => Promise<LoadedPack>,
    resume?: SpeechResume
  ) {
    this.startedAt = this.readTo = resume?.from ?? 0
    this.known = resume?.languages ?? []
    if (this.known.length === 1) this.language = this.known[0]!
  }

  async bite(): Promise<SpeechBite> {
    const words: SpeechWord[] = []
    for (let written = 0; written < BITE_SECONDS; written += PIECE_SECONDS) {
      const piece = await this.nextPiece()
      if (!piece) return this.finish(words)
      if (!this.passes) {
        this.waiting.push(piece)
        if (!this.language && !this.findLanguage()) continue
        if (!(await this.openPasses())) return this.result(words, true)
        continue
      }
      words.push(...this.write(piece))
    }
    return this.result(words, false)
  }

  async close(): Promise<void> {
    this.passes?.careful.close()
    this.passes?.quick.close()
    this.passes = null
    await this.sound.return?.()
  }

  /** The oldest piece that waited, else the next one read. */
  private async nextPiece(): Promise<Float32Array | null> {
    if (this.passes && this.waiting.length) return this.waiting.shift()!
    if (this.ended) return null
    const next = await this.sound.next()
    if (next.done) {
      this.ended = true
      return null
    }
    this.readTo += next.value.length / SPEECH_SAMPLE_RATE
    return next.value
  }

  /** Listens to the newest waiting piece. True once the language is known. */
  private findLanguage(): boolean {
    const heard = this.asr.speechIn(this.waiting.at(-1)!)
    if (heard.length) this.speech.push(heard)
    if (lengthOf(this.speech) >= STRETCH_SECONDS * SPEECH_SAMPLE_RATE)
      this.hearStretch()
    if (!this.speech.length && this.vote.empty) {
      // No speech so far. The last piece stays, in case a word starts at its end.
      for (const dropped of this.waiting.splice(0, this.waiting.length - 1))
        this.startedAt += dropped.length / SPEECH_SAMPLE_RATE
      return false
    }
    return this.settleLanguage(
      lengthOf(this.waiting) >= LANGUAGE_MAX_HELD_SECONDS * SPEECH_SAMPLE_RATE
    )
  }

  /** What the detector says of the speech collected since it was last asked. */
  private hearStretch(): void {
    const speech = concat(this.speech)
    this.speech = []
    const best = this.asr.detectLanguage(speech)
    if (!best) return
    const odds: Record<string, number> = {}
    // Each question costs half a second, and a sure answer needs no others.
    if (best.probability < SURE)
      for (const language of UNSURE_LANGUAGES)
        odds[language] =
          this.asr.detectLanguage(speech, [language])?.probability ?? 0
    this.vote.add({ ...odds, [best.language]: best.probability })
  }

  /** @param now - Decide with the speech there is. */
  private settleLanguage(now: boolean): boolean {
    if (now && this.speech.length) this.hearStretch()
    const heard = this.vote.decide(now)
    this.language =
      heard && this.known.length && !this.known.includes(heard)
        ? this.known[0]!
        : heard
    return this.language !== null
  }

  /** False when no pack writes the language. */
  private async openPasses(): Promise<boolean> {
    if (!packFor(this.language!)) return false
    const pack = await this.openPack(this.language!)
    this.passes = {
      careful: this.asr.openPass(pack, this.language!, CAREFUL_PASS),
      quick: this.asr.openPass(pack, this.language!, QUICK_PASS),
    }
    return true
  }

  private write(piece: Float32Array): SpeechWord[] {
    const { careful, quick } = this.passes!
    this.merger.addCareful(this.inRecording(careful.push(piece)))
    this.merger.addQuick(this.inRecording(quick.push(piece)))
    return this.merger.settle(
      this.startedAt + Math.min(careful.position(), quick.position())
    )
  }

  /** The recording has ended: decides from the speech there was, and writes what is left. */
  private async finish(words: SpeechWord[]): Promise<SpeechBite> {
    if (!this.passes && (this.language || this.settleLanguage(true))) {
      if (!(await this.openPasses())) return this.result(words, true)
      // A short recording: at most two minutes waited.
      while (this.waiting.length)
        words.push(...this.write(this.waiting.shift()!))
    }
    if (this.passes) {
      this.merger.addCareful(this.inRecording(this.passes.careful.finish()))
      this.merger.addQuick(this.inRecording(this.passes.quick.finish()))
      words.push(...this.merger.settle(Infinity))
    }
    return this.result(words, true)
  }

  private inRecording(words: SpeechWord[]): SpeechWord[] {
    return words.map((word) => ({
      ...word,
      start: word.start + this.startedAt,
      end: word.end + this.startedAt,
    }))
  }

  private result(words: SpeechWord[], done: boolean): SpeechBite {
    return {
      words,
      language: this.language,
      supported: this.language === null || packFor(this.language) !== null,
      heardTo: this.readTo - lengthOf(this.waiting) / SPEECH_SAMPLE_RATE,
      done,
    }
  }
}

const lengthOf = (pieces: readonly Float32Array[]) =>
  pieces.reduce((sum, { length }) => sum + length, 0)

function concat(pieces: readonly Float32Array[]): Float32Array {
  const all = new Float32Array(lengthOf(pieces))
  let at = 0
  for (const piece of pieces) {
    all.set(piece, at)
    at += piece.length
  }
  return all
}
