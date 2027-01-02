/**
 * Speech to text: the developer switch and the two pure steps around the
 * model, shared by its worker and the tests. See `docs/speech-plan.md`.
 */

export const SPEECH_KEY = 'stashly:speech'

/**
 * Whether this browser shows Transcribe. Off for everyone until the owner has
 * approved where the text is saved and how it looks. Like One Space's, it is a
 * developer switch in `localStorage`, not a setting.
 *
 * @example
 * localStorage.setItem('stashly:speech', 'on') // then reload; downloads up to 77 MB
 * localStorage.removeItem('stashly:speech')    // off again
 */
export function isSpeechOn(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(SPEECH_KEY) === 'on'
  } catch {
    return false
  }
}

/** The rate speech models hear at. */
export const SPEECH_SAMPLE_RATE = 16_000

/** One written word. Times are seconds from the start of the recording. */
export interface SpeechWord {
  text: string
  start: number
  end: number
  /** Written onto the word before it, with no space. */
  join?: boolean
}

// ── Passages ──────────────────────────────────────────────────────────────

/** Speech is saved in passages this long, about 75 words. */
export const PASSAGE_SECONDS = 30
/** Most passages one `save_speech` request may carry, and characters in one. */
export const SPEECH_PASSAGES_PER_SAVE = 64
export const SPEECH_PASSAGE_MAX_CHARS = 8_000

export interface SpeechPassage {
  content: string
  /** Seconds into the recording: the first word's start and the last word's end. */
  tStart: number
  tEnd: number
}

/** The words as written text. */
export const speechText = (words: readonly SpeechWord[]) =>
  words
    .map(({ text, join }) => (join ? text : ` ${text}`))
    .join('')
    .trim()

/**
 * Words in the order they are said, as passages of up to `PASSAGE_SECONDS`.
 * Words can overlap by a moment and passages never do.
 *
 * @param after - Where the passage before them ends.
 */
export function toPassages(
  words: readonly SpeechWord[],
  after = 0
): SpeechPassage[] {
  const cut: SpeechWord[][] = []
  for (const word of words) {
    const open = cut.at(-1)
    if (open && (word.join || word.end - open[0]!.start <= PASSAGE_SECONDS))
      open.push(word)
    else cut.push([word])
  }
  return cut.map((part) => {
    const tStart = Math.max(after, part[0]!.start)
    after = Math.max(tStart, ...part.map(({ end }) => end))
    return { content: speechText(part), tStart, tEnd: after }
  })
}

/** A hit opens this much before the estimate, so its word is still to come. */
const OPEN_AHEAD_SECONDS = 3

/**
 * Where to open a recording to hear the character at `offset` of its text.
 * Only passages have stored times, so the place inside one is estimated from
 * how far into its text the character is: on real recordings nine words in ten
 * were still to come where it opens (`docs/speech-plan.md`). Null for text that isn't
 * speech.
 *
 * @example
 * spokenAt({ charStart: 0, charEnd: 100, tStart: 60, tEnd: 90 }, 50) // → 72
 */
export function spokenAt(
  passage: {
    charStart: number | null
    charEnd: number | null
    tStart: number | null
    tEnd: number | null
  },
  offset: number
): number | null {
  const { charStart, charEnd, tStart, tEnd } = passage
  if (
    tStart === null ||
    tEnd === null ||
    charStart === null ||
    charEnd === null
  )
    return null
  const share = (offset - charStart) / Math.max(1, charEnd - charStart)
  const at = tStart + Math.min(1, Math.max(0, share)) * (tEnd - tStart)
  return Math.max(tStart, Math.round((at - OPEN_AHEAD_SECONDS) * 10) / 10)
}

// ── Two passes, one text ──────────────────────────────────────────────────

/** Two words this close in time are the same moment of speech. */
const SAME_MOMENT_SECONDS = 0.1
/** A word can still start a little before the point a pass says it has finished (0.16 s at most, measured). */
const SETTLED_AFTER_SECONDS = 0.5

/** Whether both words were heard at the same moment. */
const sameMoment = (a: SpeechWord, b: SpeechWord) =>
  b.start < a.end + SAME_MOMENT_SECONDS && b.end > a.start - SAME_MOMENT_SECONDS

/**
 * Joins TinyASR's two passes over the same sound. The careful pass leaves out
 * words it isn't sure of, so every word only the quick pass wrote goes back in.
 * On everyday Hebrew that took the errors from 28.3 to 23.8 in 100
 * (`docs/speech-plan.md`).
 *
 * Streaming: a word comes out once both passes are past it, so an hours-long
 * recording holds seconds of words here, not hours.
 *
 * @example
 * merger.addCareful(words)
 * merger.addQuick(quickWords)
 * save(merger.settle(Math.min(carefulPosition, quickPosition)))
 */
export class TwoPassMerger {
  /** Careful words not handed out yet. */
  private careful: SpeechWord[] = []
  /** Quick words not compared yet. */
  private quick: SpeechWord[] = []
  /** Quick words that go back in, not handed out yet. */
  private added: SpeechWord[] = []
  /** Careful words already handed out that a later quick word may still touch. */
  private recent: SpeechWord[] = []

  addCareful(words: readonly SpeechWord[]): void {
    this.careful.push(...words)
  }

  addQuick(words: readonly SpeechWord[]): void {
    this.quick.push(...words)
  }

  /**
   * The words that can't change any more, in order.
   *
   * @param heardTo - Seconds both passes have finished; `Infinity` at the end.
   */
  settle(heardTo: number): SpeechWord[] {
    const isSettled = (word: SpeechWord) =>
      word.end + SETTLED_AFTER_SECONDS < heardTo
    const known = [...this.recent, ...this.careful]
    const open: SpeechWord[] = []
    for (const word of this.quick) {
      if (!isSettled(word)) open.push(word)
      else if (!known.some((other) => sameMoment(word, other)))
        this.added.push(word)
    }
    this.quick = open

    // Nothing goes out ahead of an earlier word that is still open.
    const firstOpen = Math.min(
      heardTo,
      ...open.map(({ start }) => start),
      ...this.careful
        .filter((word) => !isSettled(word))
        .map(({ start }) => start)
    )
    const ready = (word: SpeechWord) =>
      isSettled(word) && word.start < firstOpen
    const out = [
      ...this.careful.filter(ready),
      ...this.added.filter(ready),
    ].sort((a, b) => a.start - b.start)
    this.recent = known
      .filter((word) => !this.careful.includes(word) || ready(word))
      .filter((word) => word.end > firstOpen - 1)
    this.careful = this.careful.filter((word) => !ready(word))
    this.added = this.added.filter((word) => !ready(word))
    return out
  }
}

// ── Volume ────────────────────────────────────────────────────────────────

/** One loudness value every 20 ms, over the 100 ms that follow. */
const HOP = SPEECH_SAMPLE_RATE / 50
const FRAME = SPEECH_SAMPLE_RATE / 10
/** The loudest moment within 1.5 s either side sets a moment's gain. */
const PEAK_REACH = 75
/** Gains are averaged over 0.3 s either side, so they never jump. */
const SMOOTH_REACH = 15
/** Speech is brought to about -20 dB. */
const TARGET_RMS = 0.14
const MAX_GAIN = 100
/** What is more than 40 dB below the recording's own loud parts is room noise, and isn't lifted further. */
const NOISE_BELOW_LOUD = 0.01
/** The loudest 2% of a recording are its loud parts. */
const LOUD_SHARE = 0.02
/** Loudness is learned from this much sound before the first of it goes out. */
const LEARN_SECONDS = 60

/** Counts loudness in steps of 0.1 dB, so the loud parts of any length of sound are known in constant memory. */
class LoudnessHistogram {
  private readonly counts = new Uint32Array(1_401)
  private total = 0

  add(rms: number): void {
    const db = 20 * Math.log10(Math.max(rms, 1e-7))
    this.counts[Math.min(1_400, Math.max(0, Math.round((db + 140) * 10)))]!++
    this.total++
  }

  /** The level only the loudest `share` of what was heard is above. */
  loud(share: number): number {
    let above = Math.floor(this.total * share)
    for (let i = 1_400; i >= 0; i--) {
      above -= this.counts[i]!
      if (above < 0) return 10 ** ((i / 10 - 140) / 20)
    }
    return 1
  }
}

/**
 * Evens out the volume as the sound streams through, for a quiet speaker next
 * to a loud one. Holds back the first minute (to learn how loud the recording
 * is) and about two seconds after that.
 *
 * @example
 * const volume = new VolumeLeveler()
 * for await (const block of blocks) hear(volume.push(block))
 * hear(volume.flush())
 */
export class VolumeLeveler {
  /** Samples not handed out yet; the first one starts hop `heldFrom`. */
  private held = new Float32Array(0)
  private heldFrom = 0
  /** Loudness per hop from `levelsFrom` on. */
  private levels: number[] = []
  private levelsFrom = 0
  private readonly heard = new LoudnessHistogram()
  private ended = false

  push(samples: Float32Array): Float32Array {
    const held = new Float32Array(this.held.length + samples.length)
    held.set(this.held)
    held.set(samples, this.held.length)
    this.held = held
    this.measure(false)
    return this.release()
  }

  /** The rest, after the last `push`. */
  flush(): Float32Array {
    this.ended = true
    this.measure(true)
    return this.release()
  }

  private get measuredTo(): number {
    return this.levelsFrom + this.levels.length
  }

  private measure(last: boolean): void {
    for (;;) {
      const from = (this.measuredTo - this.heldFrom) * HOP
      const to = Math.min(this.held.length, from + FRAME)
      if (from >= this.held.length || (!last && to < from + FRAME)) return
      let sum = 0
      for (let i = from; i < to; i++) sum += this.held[i]! ** 2
      const level = Math.sqrt(sum / (to - from))
      this.levels.push(level)
      this.heard.add(level)
    }
  }

  /** The hops whose gain no later sound can change. */
  private release(): Float32Array {
    const total = this.measuredTo
    if (!this.ended && total * HOP < LEARN_SECONDS * SPEECH_SAMPLE_RATE)
      return new Float32Array(0)
    const upTo = this.ended ? total : total - PEAK_REACH - SMOOTH_REACH - 1
    const count = upTo - this.heldFrom
    if (count <= 0) return new Float32Array(0)

    const floor = Math.max(this.heard.loud(LOUD_SHARE) * NOISE_BELOW_LOUD, 1e-6)
    const firstGain = Math.max(0, this.heldFrom - SMOOTH_REACH)
    const logGains: number[] = []
    for (
      let hop = firstGain;
      hop < Math.min(total, upTo + 1 + SMOOTH_REACH);
      hop++
    ) {
      let peak = floor
      for (
        let i = Math.max(0, hop - PEAK_REACH);
        i < Math.min(total, hop + PEAK_REACH);
        i++
      )
        peak = Math.max(peak, this.levels[i - this.levelsFrom] ?? 0)
      logGains.push(Math.log(Math.min(TARGET_RMS / peak, MAX_GAIN)))
    }
    const gain = (hop: number) => {
      let sum = 0
      let n = 0
      for (
        let i = Math.max(0, hop - SMOOTH_REACH);
        i < Math.min(total, hop + SMOOTH_REACH);
        i++
      ) {
        sum += logGains[i - firstGain]!
        n++
      }
      return Math.exp(sum / n)
    }

    const out = new Float32Array(Math.min(this.held.length, count * HOP))
    let from = gain(this.heldFrom)
    for (let k = 0; k < count; k++) {
      const hop = this.heldFrom + k
      const to = hop + 1 < total ? gain(hop + 1) : from
      const end = Math.min(out.length, (k + 1) * HOP)
      for (let i = k * HOP; i < end; i++) {
        const w = (i - k * HOP) / HOP
        out[i] = Math.max(
          -1,
          Math.min(1, this.held[i]! * (from + (to - from) * w))
        )
      }
      from = to
    }
    this.held = this.held.slice(out.length)
    this.heldFrom = upTo
    const keepLevels = Math.max(0, upTo - PEAK_REACH - SMOOTH_REACH)
    this.levels = this.levels.slice(keepLevels - this.levelsFrom)
    this.levelsFrom = keepLevels
    return out
  }
}
