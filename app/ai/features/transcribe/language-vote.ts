/**
 * Which language a recording is in, from what the detector says of one stretch
 * of speech after another. Pure, so the tests feed it what the detector really
 * said of real recordings.
 */
import { UNSURE_LANGUAGES } from './models'

/** The detector hears this much speech at a time. */
export const STRETCH_SECONDS = 8
/**
 * One stretch this sure decides. A clear recording gives that from the first
 * one. On a noisy line single stretches were wrong and up to 0.86 sure.
 */
export const SURE = 0.9
/** Or a language this likely on average, over at least three stretches. */
const LIKELY = 0.6
const LIKELY_STRETCHES = 3
/** Still unsure after about a minute of speech, it is one of `UNSURE_LANGUAGES`. */
const MAX_STRETCHES = 7

/** How likely each language is, 0 to 1. Unless one is `SURE`, all of `UNSURE_LANGUAGES` are in it. */
export type LanguageOdds = Readonly<Partial<Record<string, number>>>

export class LanguageVote {
  private readonly heard: LanguageOdds[] = []

  get empty(): boolean {
    return !this.heard.length
  }

  add(odds: LanguageOdds): void {
    this.heard.push(odds)
  }

  /**
   * The language, or null while it takes more speech to tell.
   *
   * @param now - Decide with what there is. Null then means nothing was heard.
   */
  decide(now: boolean): string | null {
    const last = this.heard.at(-1)
    if (!last) return null
    const sure = Object.keys(last).find((language) => last[language]! >= SURE)
    if (sure) return sure
    const best = this.likeliest(this.heard.flatMap(Object.keys))
    const enough = now || this.heard.length >= LIKELY_STRETCHES
    if (enough && this.average(best) >= LIKELY) return best
    return now || this.heard.length >= MAX_STRETCHES
      ? this.likeliest(UNSURE_LANGUAGES)
      : null
  }

  private average(language: string): number {
    const sum = this.heard.reduce((all, odds) => all + (odds[language] ?? 0), 0)
    return sum / this.heard.length
  }

  private likeliest(languages: readonly string[]): string {
    return languages.reduce((best, language) =>
      this.average(language) > this.average(best) ? language : best
    )
  }
}
