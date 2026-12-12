/**
 * Turns decoded audio into what CLAP reads: one channel, 48 kHz, cut into
 * overlapping windows. Pure and streaming: blocks go in as they decode, so a
 * long file never sits in memory whole.
 *
 * - {@link downmixToMono} mixes channels the way transformers.js'
 *   `load_audio` does, so a window here is the window the model was tested on.
 * - {@link Resampler} is a windowed-sinc (Kaiser) resampler for any pair of
 *   rates, keeping its state between blocks.
 * - {@link AudioWindower} cuts the stream into fixed windows with a hop,
 *   holding only one window of samples.
 */

/**
 * One channel from many, as transformers.js' `load_audio` does it: stereo
 * becomes √2 × (left + right) / 2 (ffmpeg's `-ac 1` scaling), mono stays as
 * it is, and any other layout keeps its first channel.
 */
export function downmixToMono(planes: Float32Array[]): Float32Array {
  if (planes.length !== 2) return planes[0]
  const [left, right] = planes
  const out = new Float32Array(left.length)
  for (let i = 0; i < out.length; i++)
    out[i] = (Math.SQRT2 * (left[i] + right[i])) / 2
  return out
}

/** Zero crossings of the sinc on each side of a tap. */
const ZERO_CROSSINGS = 16
/** Pass band as a share of the lower Nyquist rate; the rest is the transition. */
const ROLLOFF = 0.945
/** Kaiser β: about 90 dB of stop-band attenuation. */
const KAISER_BETA = 9
/** Kernel samples per input sample, linearly interpolated between. */
const KERNEL_RESOLUTION = 512

/** The zeroth-order modified Bessel function, for the Kaiser window. */
function besselI0(x: number): number {
  let sum = 1
  let term = 1
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) ** 2
    sum += term
    if (term < sum * 1e-12) break
  }
  return sum
}

/**
 * Converts a stream of samples from one rate to another.
 *
 * Each output sample is a windowed-sinc sum of the input around its position,
 * with the cut-off at the lower of the two Nyquist rates (times
 * {@link ROLLOFF}), so downsampling doesn't alias. Feed blocks with `push`
 * and end with `flush`; the output has `round(inputLength × to / from)`
 * samples in all.
 *
 * @example
 * const r = new Resampler(44100, 48000)
 * const out = [r.push(block1), r.push(block2), r.flush()]
 */
export class Resampler {
  private readonly step: number
  private readonly cutoff: number
  /** Kernel half-width in input samples. */
  private readonly halfWidth: number
  private readonly kernel: Float32Array
  /** Buffered input, starting at input index `base`. */
  private buf = new Float32Array(0)
  private base = 0
  private inputLength = 0
  private outIndex = 0

  constructor(
    readonly fromRate: number,
    readonly toRate: number
  ) {
    this.step = fromRate / toRate
    this.cutoff = Math.min(1, toRate / fromRate) * ROLLOFF
    this.halfWidth = ZERO_CROSSINGS / this.cutoff
    const size = Math.ceil(this.halfWidth * KERNEL_RESOLUTION) + 2
    this.kernel = new Float32Array(size)
    const i0Beta = besselI0(KAISER_BETA)
    for (let i = 0; i < size; i++) {
      const x = i / KERNEL_RESOLUTION
      if (x > this.halfWidth) break
      const sinc =
        x === 0
          ? 1
          : Math.sin(Math.PI * this.cutoff * x) / (Math.PI * this.cutoff * x)
      const r = x / this.halfWidth
      this.kernel[i] =
        this.cutoff *
        sinc *
        (besselI0(KAISER_BETA * Math.sqrt(1 - r * r)) / i0Beta)
    }
  }

  /** Output samples for this block, as far as the input on hand allows. */
  push(input: Float32Array): Float32Array {
    const merged = new Float32Array(this.buf.length + input.length)
    merged.set(this.buf)
    merged.set(input, this.buf.length)
    this.buf = merged
    this.inputLength += input.length
    return this.produce(false)
  }

  /** The rest of the output, with silence after the last input sample. */
  flush(): Float32Array {
    return this.produce(true)
  }

  private produce(final: boolean): Float32Array {
    const total = Math.round((this.inputLength * this.toRate) / this.fromRate)
    const end = this.base + this.buf.length
    const out: number[] = []
    for (;;) {
      if (final && this.outIndex >= total) break
      const t = this.outIndex * this.step
      // Every tap to the right must be on hand, unless the stream has ended.
      if (!final && Math.floor(t + this.halfWidth) >= end) break
      out.push(this.sample(t))
      this.outIndex++
    }
    // Keep only the input the next output still reaches.
    const keepFrom = Math.max(
      this.base,
      Math.floor(this.outIndex * this.step - this.halfWidth)
    )
    this.buf = this.buf.subarray(keepFrom - this.base)
    this.base = keepFrom
    return Float32Array.from(out)
  }

  private sample(t: number): number {
    const first = Math.max(this.base, Math.ceil(t - this.halfWidth))
    const last = Math.min(
      this.base + this.buf.length - 1,
      Math.floor(t + this.halfWidth)
    )
    let acc = 0
    for (let i = first; i <= last; i++) {
      const pos = Math.abs(t - i) * KERNEL_RESOLUTION
      const k = Math.floor(pos)
      const frac = pos - k
      const w = this.kernel[k] + (this.kernel[k + 1] - this.kernel[k]) * frac
      acc += this.buf[i - this.base] * w
    }
    return acc
  }
}

/** One window of the stream. Times in seconds. */
export interface AudioWindow {
  start: number
  end: number
  samples: Float32Array
}

export interface WindowOptions {
  sampleRate: number
  windowSeconds: number
  hopSeconds: number
}

/**
 * Cuts a sample stream into windows of `windowSeconds`, one every
 * `hopSeconds`. The last window ends where the audio ends, so the tail is
 * read in full context rather than padded; audio shorter than one window is
 * one window of its own length.
 */
export class AudioWindower {
  private readonly size: number
  private readonly hop: number
  /** The latest `size` samples, filled from 0 up to `filled`. */
  private readonly ring: Float32Array
  private filled = 0
  /** Stream index of `ring[0]`. */
  private ringStart = 0
  private lastEmittedEnd = 0
  /** The last window handed out, for building the tail window in `flush`. */
  private previous: Float32Array = new Float32Array(0)
  private previousStart = 0

  constructor(private readonly options: WindowOptions) {
    this.size = Math.round(options.windowSeconds * options.sampleRate)
    this.hop = Math.round(options.hopSeconds * options.sampleRate)
    this.ring = new Float32Array(this.size)
  }

  /** The windows this block completes. */
  push(samples: Float32Array): AudioWindow[] {
    const out: AudioWindow[] = []
    let offset = 0
    while (offset < samples.length) {
      const n = Math.min(this.size - this.filled, samples.length - offset)
      this.ring.set(samples.subarray(offset, offset + n), this.filled)
      this.filled += n
      offset += n
      if (this.filled === this.size) {
        out.push(this.window(this.ringStart, this.ring.slice()))
        this.lastEmittedEnd = this.ringStart + this.size
        this.ring.copyWithin(0, this.hop)
        this.filled -= this.hop
        this.ringStart += this.hop
      }
    }
    return out
  }

  /** The last window, ending at the last sample, if any audio is left uncovered. */
  flush(): AudioWindow[] {
    const end = this.ringStart + this.filled
    if (end <= this.lastEmittedEnd || end === 0) return []
    if (this.lastEmittedEnd === 0) {
      return [this.window(0, this.ring.slice(0, this.filled))]
    }
    // The ring holds `filled` samples from `ringStart`, and the window before
    // still covers everything up to `lastEmittedEnd`: rebuild a full window
    // ending at `end` from the previous window's samples plus these.
    const start = end - this.size
    const samples = new Float32Array(this.size)
    samples.set(this.previous.subarray(start - this.previousStart), 0)
    samples.set(this.ring.subarray(0, this.filled), this.size - this.filled)
    return [this.window(start, samples)]
  }

  private window(start: number, samples: Float32Array): AudioWindow {
    this.previous = samples
    this.previousStart = start
    const rate = this.options.sampleRate
    return {
      start: start / rate,
      end: (start + samples.length) / rate,
      samples,
    }
  }
}
