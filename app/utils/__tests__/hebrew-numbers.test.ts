import { describe, expect, it } from 'vitest'
import { cardinal, expandToken, normalizeHebrewNumbers } from '../hebrew-numbers'

// Expected values from renikud_onnx.py's normalize_numbers (RenikudPlus @679c56c)
// run on the same sentences, 7 Dec 2026.
const PARITY: [string, string][] = [
  ['יש לי 3 ילדים ו-2 בנות.', 'יש לי שלושה ילדים ושתי בנות.'],
  ['הפגישה בשעה 14:30 בקומה 3.', 'הפגישה בשעה שתיים וחצי בקומה שלישית.'],
  ['נולדתי בשנת 1987 ב-12.5.', 'נולדתי בשנת אלף תשע מאות שמונים ושבע בשנים עשר במאי.'],
  ['המחיר 19.90 שקלים, הנחה של 15%.', 'המחיר תשע עשרה תשעים שקלים, הנחה של חמישה עשר אחוז.'],
  ['התקשרו ל-03-6123456 או 1-800-200-300.', 'התקשרו לאפס שלוש שש אחת שתיים שלוש ארבע חמש שש או אחד שמונה מאות מאתיים שלוש מאות.'],
  ['קוד 50734 לעומת 500 איש.', 'קוד חמש אפס שבע שלוש ארבע לעומת חמש מאות איש.'],
  ['הוא הגיע במקום ה-11 מתוך 1,250 משתתפים.', 'הוא הגיע במקום האחד עשר מתוך אלף מאתיים וחמישים משתתפים.'],
  ['רק 2.5 אחוז, ו-1/2 כוס.', 'רק שניים וחצי אחוז, וחצי כוס.'],
  ['ב-8 שילמתי 21 שקל ו-1 אגורה.', 'בשמונה שילמתי עשרים ואחד שקל ואחת אגורה.'],
  ['התוצאה 3-0, ו-2,500,000 צופים.', 'התוצאה שלוש אפס, ושני מיליון חמש מאות אלף צופים.'],
  ['גרסה 0.1 ו-4.2 שנים.', 'גרסה אפס נקודה אחת וארבע נקודה שתיים שנים.'],
  ['ב-1.9 התחלנו, 1,000,000 שקל.', 'באחד בספטמבר התחלנו, מיליון שקל.'],
  ['פרק 4, עמוד 1234, טסט 2.', 'פרק רביעי, עמוד אלף מאתיים שלושים וארבע, טסט שני.'],
  ['בין 3 ל-7 דקות, 100 מעלות.', 'בין שלוש לשבע דקות, מאה מעלות.'],
  ['עד 9, ו-12/2026.', 'עד תשע, ושתים עשרה אלפיים עשרים ושש.'],
]

describe('normalizeHebrewNumbers', () => {
  it.each(PARITY)('matches renikud_onnx.py: %s', (input, expected) => {
    expect(normalizeHebrewNumbers(input)).toBe(expected)
  })
  it('keeps the whitespace around a span', () => {
    expect(normalizeHebrewNumbers(' קניתי 3 ספרים ')).toBe(' קניתי שלושה ספרים ')
  })
  it('leaves text without digits untouched, spacing included', () => {
    expect(normalizeHebrewNumbers('שלום  עולם')).toBe('שלום  עולם')
  })
})

describe('cardinal', () => {
  it('puts one ו on the last component', () => {
    expect(cardinal(32, 'm')).toBe('שלושים ושניים')
    expect(cardinal(1100, 'f')).toBe('אלף ומאה')
    expect(cardinal(5000, 'm')).toBe('חמשת אלפים')
  })
})

describe('expandToken', () => {
  // Both as renikud_onnx.py's expand_token answers.
  it('reads the digit runs of a format it has no rule for', () => {
    expect(expandToken('99:99:99')).toBe('תשעים ותשע:תשעים ותשע:תשעים ותשע')
  })
  it('passes a malformed number through rather than guessing', () => {
    expect(expandToken('5%%')).toBe('5%%')
  })
})
