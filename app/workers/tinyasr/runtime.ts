/**
 * The one place that calls TinyASR's WebAssembly program (see `README.md`):
 * memory, strings and errors stay in here. No browser API, so the tests run
 * the same code in Node.
 *
 * Every call blocks its thread until it is done, so this belongs in a worker.
 */
import type { SpeechWord } from '@/utils/speech'

interface Exports {
  memory: WebAssembly.Memory
  tinyasr_alloc(bytes: number): number
  tinyasr_dealloc(at: number, bytes: number): void
  tinyasr_load(
    model: number,
    modelBytes: number,
    vad: number,
    vadBytes: number,
    error: number,
    errorBytes: number
  ): number
  tinyasr_free(model: number): void
  tinyasr_file_new(
    model: number,
    language: number,
    beam: number,
    error: number,
    errorBytes: number
  ): number
  tinyasr_file_push(file: number, samples: number, count: number): void
  tinyasr_file_finish(file: number): void
  tinyasr_file_next(file: number): number
  tinyasr_file_position(file: number): number
  tinyasr_file_free(file: number): void
  tinylid_load(model: number, bytes: number): number
  tinylid_set_vad(detector: number, vad: number, bytes: number): number
  tinylid_speech(
    detector: number,
    samples: number,
    count: number,
    out: number
  ): bigint
  tinylid_detect(
    detector: number,
    samples: number,
    count: number,
    candidates: number,
    language: number,
    languageBytes: number,
    probability: number
  ): number
}

/** The pass that weighs several ways to write each moment: the program's own default. */
export const CAREFUL_PASS = 0
/** The pass that writes the first thing it hears, and so skips fewer words. */
export const QUICK_PASS = 1

const ERROR_BYTES = 512
const LANGUAGE_BYTES = 32

/** A loaded language pack. */
export type LoadedPack = number & { readonly pack: unique symbol }

/** One pass over one recording. Sound goes in with `push`, words come out as they are ready. */
export interface SpeechPass {
  push(samples: Float32Array): SpeechWord[]
  /** The last words. The pass still has to be closed. */
  finish(): SpeechWord[]
  /** Seconds of sound this pass is done with. */
  position(): number
  close(): void
}

export class TinyAsr {
  private detector = 0

  private constructor(private readonly x: Exports) {}

  /** @throws When this browser can't run the program. */
  static async start(program: BufferSource): Promise<TinyAsr> {
    const { instance } = await WebAssembly.instantiate(program, {
      env: { now: () => performance.now() / 1000 },
    })
    return new TinyAsr(instance.exports as unknown as Exports)
  }

  /** @throws When the file isn't a model of this program's version. */
  loadPack(weights: Uint8Array, speechDetector: Uint8Array): LoadedPack {
    return this.withBytes(weights, (model, modelBytes) =>
      this.withBytes(speechDetector, (vad, vadBytes) =>
        this.orThrow((error) =>
          this.x.tinyasr_load(
            model,
            modelBytes,
            vad,
            vadBytes,
            error,
            ERROR_BYTES
          )
        )
      )
    ) as LoadedPack
  }

  freePack(pack: LoadedPack): void {
    this.x.tinyasr_free(pack)
  }

  /** @param beam - `CAREFUL_PASS` or `QUICK_PASS`. */
  openPass(pack: LoadedPack, language: string, beam: number): SpeechPass {
    const { x } = this
    const file = this.withString(language, (code) =>
      this.orThrow((error) =>
        x.tinyasr_file_new(pack, code, beam, error, ERROR_BYTES)
      )
    )
    const drain = () => {
      const words: SpeechWord[] = []
      for (
        let next = x.tinyasr_file_next(file);
        next;
        next = x.tinyasr_file_next(file)
      )
        words.push(...(JSON.parse(this.text(next)) as SpeechWord[]))
      return words
    }
    return {
      push: (samples) => {
        this.withSamples(samples, (at) =>
          x.tinyasr_file_push(file, at, samples.length)
        )
        return drain()
      },
      finish: () => {
        x.tinyasr_file_finish(file)
        return drain()
      },
      position: () => x.tinyasr_file_position(file),
      close: () => x.tinyasr_file_free(file),
    }
  }

  /** @throws When a file isn't the detector's. */
  loadLanguageDetector(weights: Uint8Array, speechDetector: Uint8Array): void {
    const detector = this.withBytes(weights, (at, bytes) =>
      this.x.tinylid_load(at, bytes)
    )
    if (!detector)
      throw new Error('TinyASR could not load its language detector')
    if (
      this.withBytes(speechDetector, (at, bytes) =>
        this.x.tinylid_set_vad(detector, at, bytes)
      ) !== 0
    )
      throw new Error('TinyASR could not load its speech detector')
    this.detector = detector
  }

  /** Only the speech in `samples`, end to end: no music, noise or silence. */
  speechIn(samples: Float32Array): Float32Array {
    return this.withSamples(samples, (at) => {
      const out = this.x.tinyasr_alloc(samples.length * 4)
      try {
        const count = Number(
          this.x.tinylid_speech(this.detector, at, samples.length, out)
        )
        if (count < 0) throw new Error('TinyASR has no speech detector loaded')
        return new Float32Array(this.x.memory.buffer, out, count).slice()
      } finally {
        this.x.tinyasr_dealloc(out, samples.length * 4)
      }
    })
  }

  /**
   * The language of the first 30 s of speech, or null without speech.
   *
   * @param among - Only these languages. Default: all the detector knows.
   */
  detectLanguage(
    speech: Float32Array,
    among: readonly string[] = []
  ): { language: string; probability: number } | null {
    const { x } = this
    const out = x.tinyasr_alloc(LANGUAGE_BYTES + 4)
    try {
      const found = this.withSamples(speech, (at) =>
        this.withString(among.join(), (candidates) =>
          x.tinylid_detect(
            this.detector,
            at,
            speech.length,
            candidates,
            out,
            LANGUAGE_BYTES,
            out + LANGUAGE_BYTES
          )
        )
      )
      if (found < 0) throw new Error('TinyASR has no language detector loaded')
      if (found === 0) return null
      return {
        language: this.text(out),
        probability: new DataView(x.memory.buffer).getFloat32(
          out + LANGUAGE_BYTES,
          true
        ),
      }
    } finally {
      x.tinyasr_dealloc(out, LANGUAGE_BYTES + 4)
    }
  }

  // The program's memory can move whenever it allocates, so a view of it is
  // made at each use and never kept.

  private withBytes<T>(
    bytes: Uint8Array,
    use: (at: number, length: number) => T
  ): T {
    const at = this.x.tinyasr_alloc(bytes.length)
    new Uint8Array(this.x.memory.buffer).set(bytes, at)
    try {
      return use(at, bytes.length)
    } finally {
      this.x.tinyasr_dealloc(at, bytes.length)
    }
  }

  private withSamples<T>(samples: Float32Array, use: (at: number) => T): T {
    return this.withBytes(
      new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength),
      use
    )
  }

  private withString<T>(value: string, use: (at: number) => T): T {
    return this.withBytes(new TextEncoder().encode(`${value}\0`), use)
  }

  private text(at: number): string {
    const bytes = new Uint8Array(this.x.memory.buffer)
    return new TextDecoder().decode(bytes.slice(at, bytes.indexOf(0, at)))
  }

  private orThrow(make: (error: number) => number): number {
    const error = this.x.tinyasr_alloc(ERROR_BYTES)
    new Uint8Array(this.x.memory.buffer)[error] = 0
    try {
      const made = make(error)
      if (!made)
        throw new Error(`TinyASR: ${this.text(error) || 'out of memory'}`)
      return made
    } finally {
      this.x.tinyasr_dealloc(error, ERROR_BYTES)
    }
  }
}
