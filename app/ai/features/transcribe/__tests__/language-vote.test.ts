import { describe, expect, it } from 'vitest'
import { LanguageVote, type LanguageOdds } from '../language-vote'
/**
 * What TinyASR's detector said of 8 s stretches of real speech: `he-phone` is
 * five minutes of Hebrew on a very noisy phone line, `he-tel` and `en-tel` are
 * Hebrew and English on a noisy one.
 */
import recorded from './language-odds.json'

/** The language, and how many stretches it took. */
function listen(stretches: readonly LanguageOdds[]) {
  const vote = new LanguageVote()
  for (const [index, odds] of stretches.entries()) {
    vote.add(odds)
    const language = vote.decide(false)
    if (language) return { language, after: index + 1 }
  }
  return { language: vote.decide(true), after: null }
}

describe('LanguageVote', () => {
  it('knows a clear recording from its first stretch', () => {
    expect(listen(recorded['en-tel'])).toEqual({ language: 'en', after: 1 })
  })

  it('takes more speech when the line is noisy', () => {
    expect(listen(recorded['he-tel'])).toEqual({ language: 'he', after: 7 })
  })

  it('does not take very noisy Hebrew for Russian, French or Spanish', () => {
    expect(listen(recorded['he-phone'])).toEqual({ language: 'he', after: 7 })
  })

  it('decides a short recording from what there is', () => {
    expect(listen(recorded['he-tel'].slice(1, 2)).language).toBe('he')
    expect(listen(recorded['he-phone'].slice(1, 2)).language).toBe('he')
  })

  it('still names a language no pack writes, once it is sure', () => {
    expect(listen([{ ar: 0.95 }]).language).toBe('ar')
    const likely = { he: 0.01, en: 0.02, ar: 0.7 }
    expect(listen([likely, likely, likely])).toEqual({
      language: 'ar',
      after: 3,
    })
  })

  it('says nothing when nothing was heard', () => {
    expect(new LanguageVote().decide(true)).toBeNull()
  })
})
