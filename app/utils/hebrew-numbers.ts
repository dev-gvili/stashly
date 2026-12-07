/**
 * Spells out digits in Hebrew text before RenikudPlus reads it: the model
 * never saw a digit in training, so a digit is a guaranteed misreading. A port
 * of the number front end in `renikud_onnx.py` (RenikudPlus 0.5, MIT), which
 * the Python G2P applies to any text with a digit. Counted nouns decide the
 * gender, cue words decide years, hours, ordinals and identifiers.
 */

type Gender = 'm' | 'f'
const MASC: Gender = 'm'
const FEM: Gender = 'f'

const MASC_UNITS = ['אפס', 'אחד', 'שניים', 'שלושה', 'ארבעה', 'חמישה', 'שישה', 'שבעה', 'שמונה', 'תשעה', 'עשרה']
const FEM_UNITS = ['אפס', 'אחת', 'שתיים', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע', 'עשר']
const MASC_CONSTRUCT: Record<number, string> = { 2: 'שני', 3: 'שלושת', 4: 'ארבעת', 5: 'חמשת', 6: 'ששת', 7: 'שבעת', 8: 'שמונת', 9: 'תשעת', 10: 'עשרת' }
const FEM_CONSTRUCT: Record<number, string> = { 2: 'שתי' }
const MASC_TEENS = ['אחד עשר', 'שנים עשר', 'שלושה עשר', 'ארבעה עשר', 'חמישה עשר', 'שישה עשר', 'שבעה עשר', 'שמונה עשר', 'תשעה עשר']
const FEM_TEENS = ['אחת עשרה', 'שתים עשרה', 'שלוש עשרה', 'ארבע עשרה', 'חמש עשרה', 'שש עשרה', 'שבע עשרה', 'שמונה עשרה', 'תשע עשרה']
const TENS: Record<number, string> = { 2: 'עשרים', 3: 'שלושים', 4: 'ארבעים', 5: 'חמישים', 6: 'שישים', 7: 'שבעים', 8: 'שמונים', 9: 'תשעים' }
const HUNDREDS: Record<number, string> = { 1: 'מאה', 2: 'מאתיים', 3: 'שלוש מאות', 4: 'ארבע מאות', 5: 'חמש מאות', 6: 'שש מאות', 7: 'שבע מאות', 8: 'שמונה מאות', 9: 'תשע מאות' }
const ORD_MASC: Record<number, string> = { 1: 'ראשון', 2: 'שני', 3: 'שלישי', 4: 'רביעי', 5: 'חמישי', 6: 'שישי', 7: 'שביעי', 8: 'שמיני', 9: 'תשיעי', 10: 'עשירי' }
const ORD_FEM: Record<number, string> = { 1: 'ראשונה', 2: 'שנייה', 3: 'שלישית', 4: 'רביעית', 5: 'חמישית', 6: 'שישית', 7: 'שביעית', 8: 'שמינית', 9: 'תשיעית', 10: 'עשירית' }
const MONTHS: Record<number, string> = { 1: 'ינואר', 2: 'פברואר', 3: 'מרץ', 4: 'אפריל', 5: 'מאי', 6: 'יוני', 7: 'יולי', 8: 'אוגוסט', 9: 'ספטמבר', 10: 'אוקטובר', 11: 'נובמבר', 12: 'דצמבר' }
const MONTH_NAMES = new Set(Object.values(MONTHS))
const FRACTIONS: Record<string, string> = {
  '1/2': 'חצי', '1/3': 'שליש', '1/4': 'רבע', '2/3': 'שני שלישים', '3/4': 'שלושת רבעי', '1/5': 'חמישית', '2/5': 'שתי חמישיות',
  '3/5': 'שלוש חמישיות', '4/5': 'ארבע חמישיות', '1/6': 'שישית', '1/8': 'שמינית', '3/8': 'שלוש שמיניות', '1/10': 'עשירית',
}

/** A lookup that fails like Python's KeyError, so `expandToken` passes the token through. */
function at<T>(table: Record<number, T>, key: number): T {
  if (!(key in table)) throw new RangeError(`no entry for ${key}`)
  return table[key]
}

const vav = (word: string) => `ו${word}`
const units = (n: number, g: Gender) => (g === MASC ? MASC_UNITS : FEM_UNITS)[n]
const teens = (n: number, g: Gender) => (g === MASC ? MASC_TEENS : FEM_TEENS)[n - 11]

function thousandsWords(k: number): string[] {
  if (k === 1) return ['אלף']
  if (k === 2) return ['אלפיים']
  if (k in MASC_CONSTRUCT) return [MASC_CONSTRUCT[k], 'אלפים']
  return [...cardinal(k, MASC).split(' '), 'אלף']
}

function subThousandGroups(n: number, g: Gender): string[][] {
  const groups: string[][] = []
  if (n >= 100) {
    groups.push(at(HUNDREDS, Math.floor(n / 100)).split(' '))
    n %= 100
  }
  if (n >= 20) {
    const tail = [at(TENS, Math.floor(n / 10))]
    if (n % 10) tail.push(vav(units(n % 10, g)))
    groups.push(tail)
  } else if (n >= 11) groups.push(teens(n, g).split(' '))
  else if (n >= 1) groups.push([units(n, g)])
  return groups
}

/** Hebrew cardinal for 0 .. 999,999; `construct` gives שני / שתי and שלושת … עשרת. */
export function cardinal(n: number, g: Gender = FEM, construct = false): string {
  if (n < 0) return `מינוס ${cardinal(-n, g, construct)}`
  if (n === 0) return 'אפס'
  if (construct) {
    const table = g === MASC ? MASC_CONSTRUCT : FEM_CONSTRUCT
    if (n in table) return table[n]
  }
  const groups: string[][] = []
  if (n >= 1000) {
    groups.push(thousandsWords(Math.floor(n / 1000)))
    n %= 1000
  }
  groups.push(...subThousandGroups(n, g))
  const last = groups.at(-1)
  if (groups.length > 1 && last && !last.some((w) => w.startsWith('ו'))) groups[groups.length - 1] = [vav(last[0]), ...last.slice(1)]
  return groups.flat().join(' ')
}

function ordinal(n: number, g: Gender = MASC): string {
  const table = g === MASC ? ORD_MASC : ORD_FEM
  return n in table ? table[n] : cardinal(n, g)
}

const spellDigits = (digits: string) => Array.from(digits, (d) => FEM_UNITS[Number(d)]).join(' ')

const FEM_IM_PLURALS = new Set(['שנים', 'נשים', 'מילים', 'ביצים', 'דבורים', 'חיטים', 'תאנים', 'פעמים', 'אבנים', 'עצים', 'יונים', 'צפרניים', 'שעורים'])
const MASC_OT_PLURALS = new Set(['שולחנות', 'כיסאות', 'מקומות', 'לילות', 'קולות', 'חלומות', 'רחובות', 'אבות', 'שמות', 'לוחות', 'קירות', 'מטבעות', 'שבועות', 'רעיונות', 'חלונות', 'זנבות', 'מזלגות', 'סכינים', 'אריות', 'נכסים'])
const words = (s: string, g: Gender) => Object.fromEntries(s.split(' ').map((w) => [w, g]))
const NOUN_GENDER: Record<string, Gender> = {
  ...words('שעה שעות דקה דקות שניה שניות שנה שנות מנה מנות כוס כוסות קומה קומות פעם פעמים בת בנות מעלה מעלות טיסה טיסות אישה נשים דירה דירות עונה עונות שורה שורות חנות חנויות מסעדה מסעדות פגישה פגישות יחידה יחידות משימה משימות מחברת מחברות מעטפה מעטפות חולצה חולצות מיטה מיטות דלת דלתות רגל רגליים יד ידיים עין עיניים אוזן אוזניים עיר ערים ארץ דרך נפש כיתה כיתות', FEM),
  ...words('שקל שקלים ש"ח', MASC),
  ...words('אגורה אגורות', FEM),
  ...words('דולר דולרים יורו אירו יום ימים ימי חודש חודשים חודשי שבוע שבועות איש אנשים ילד ילדים בן בנים חבר חברים עובד עובדים ספר ספרים כלב כלבים חתול חתולים תפוח תפוחים כרטיס כרטיסים מטר מטרים קילומטר קילו ליטר מיליון מיליארד אלף אחוז אחוזים מוצר מוצרים משתתף משתתפים בניין בניינים משרד משרדים סטודנט סטודנטים דייר דיירים עט עטים מכתב מכתבים כדור כדורים נרשם נרשמים פועל פועלים ק"ג ק"מ מ"ר קמ"ש מ"מ ס"מ', MASC),
}
const PREFIX = /^(?:[בכלמשו]?ה|[בכלמשוה])/

function stripPrefix(word: string): string {
  if (Array.from(word).length > 3) {
    const stripped = word.replace(PREFIX, '')
    if (Array.from(stripped).length >= 2) return stripped
  }
  return word
}

/** Python's str.strip(chars). */
function strip(s: string, chars: string): string {
  let a = 0
  let b = s.length
  while (a < b && chars.includes(s[a])) a++
  while (b > a && chars.includes(s[b - 1])) b--
  return s.slice(a, b)
}

/** Gender of a counted noun, or null when `word` doesn't look like one. */
export function nounGender(word0: string): Gender | null {
  const word = strip(word0, '.,!?;:"\'()[]—–-')
  if (!word) return null
  for (const candidate of [word, stripPrefix(word)]) {
    if (candidate in NOUN_GENDER) return NOUN_GENDER[candidate]
    if (FEM_IM_PLURALS.has(candidate)) return FEM
    if (MASC_OT_PLURALS.has(candidate)) return MASC
  }
  const stem = stripPrefix(word)
  if (Array.from(stem).length < 3) return null
  if (stem.endsWith('ות')) return FEM
  if (stem.endsWith('ים')) return MASC
  return null
}

const CODE_NOUNS = new Set(['קוד', 'מספר', 'מיקוד', 'סיסמה', 'סיסמא', 'סיומת', 'ברקוד', 'טלפון', 'שלוחה', 'סניף', 'מזהה', 'כרטיס', 'אשראי', 'פוליסה', 'הזמנה', 'משלוח', 'זהות', 'ת.ז', 'ת"ז', 'רישיון', 'אימות', 'פנימי', 'סודי', 'סידורי', 'חשאי', 'אישי', 'בנק', 'גישה', 'ז', 'מנעול'])
const ORDINAL_NOUNS = new Set(['קומה', 'פעם', 'מקום', 'פרק', 'חלק', 'עונה', 'טסט', 'שורה', 'שלב', 'כיתה', 'רבעון', 'סיבוב', 'מחזור'])
const HOUR_CUES = new Set(['שעה', 'השעה', 'בשעה', 'לשעה', 'שעון', 'השעון'])
const DAY_OF_MONTH_CUES = new Set(['לחודש', 'בחודש', 'החודש'])
const YEAR_CUES = new Set(['שנת', 'בשנת', 'משנת', 'לשנת', 'שנה', 'השנה'])
const PUNCT_TAIL = '.,!?;:"\')]…'

function hourWord(h0: number): string {
  let h = h0 % 24
  if (h === 0) h = 12
  if (h > 12) h -= 12
  return cardinal(h, FEM)
}

function expandTime(hh: number, mm: number): string {
  const hour = hourWord(hh)
  if (mm === 0) return hour
  if (mm === 15) return `${hour} ורבע`
  if (mm === 30) return `${hour} וחצי`
  if (mm === 45) return `רבע ל${hourWord(hh + 1)}`
  if (mm < 30) return `${hour} ${vav(cardinal(mm, MASC))}`
  return `${cardinal(60 - mm, MASC)} ל${hourWord(hh + 1)}`
}

function expandDate(day: number, month: number, year: number | null): string {
  let out = `${cardinal(day, MASC)} ב${at(MONTHS, month)}`
  if (year !== null) out += ` ${cardinal(year, FEM)}`
  return out
}

function decimalWords(intPart: string, frac: string, g: Gender): string {
  const ip = Number(intPart)
  if (frac === '5') return ip === 0 ? 'חצי' : `${cardinal(ip, g)} וחצי`
  if (frac.length === 2) return `${cardinal(ip, ip !== 1 ? FEM : MASC)} ${cardinal(Number(frac), FEM)}`
  const head = ip === 1 ? cardinal(ip, MASC) : cardinal(ip, FEM)
  return `${head} נקודה ${Array.from(frac, (d) => FEM_UNITS[Number(d)]).join(' ')}`
}

function groupedDigits(groups: string[]): string {
  if (groups.length > 1 && (groups[0] === '1' || groups[0] === '*') && groups[1].length === 3) {
    const out = [groups[0].length === 1 ? MASC_UNITS[Number(groups[0])] : spellDigits(groups[0])]
    for (const g of groups.slice(1)) out.push(cardinal(Number(g), FEM))
    return out.join(' ')
  }
  return groups.map(spellDigits).join(' ')
}

const isDigits = (s: string) => /^\d+$/.test(s)

function nextNounGender(next: string[]): Gender | null {
  return next.length ? nounGender(next[0]) : null
}

function isCodeContext(prev0: string[]): boolean {
  let prev = prev0
  for (let i = prev.length - 1; i >= 0; i--) {
    if (/\d/.test(prev[i])) {
      prev = prev.slice(i + 1)
      break
    }
  }
  return prev.slice(-3).some((w) => {
    const base = strip(w, `${PUNCT_TAIL}-`)
    return CODE_NOUNS.has(base) || CODE_NOUNS.has(stripPrefix(base))
  })
}

const prevBase = (prev: string[], k = 1) => (prev.length < k ? '' : strip(prev[prev.length - k], `${PUNCT_TAIL}-`))

function monthFollows(next: string[]): boolean {
  if (!next.length) return false
  const w = strip(next[0], PUNCT_TAIL)
  if (DAY_OF_MONTH_CUES.has(w)) return true
  return MONTH_NAMES.has(w) || MONTH_NAMES.has(w.replace(/^[בלמה]/, ''))
}

function expandInteger(digits: string, pre: string, prev: string[], next: string[]): string {
  const n = Number(digits)
  if (digits.length >= 5 || (digits.length >= 3 && isCodeContext(prev)) || (digits.length > 1 && digits[0] === '0')) return spellDigits(digits)
  if (YEAR_CUES.has(prevBase(prev))) return cardinal(n, FEM)
  if (monthFollows(next) && n >= 1 && n <= 31) return cardinal(n, MASC)
  const p = prevBase(prev)
  const pStripped = ORDINAL_NOUNS.has(p) ? p : stripPrefix(p)
  if (pre.endsWith('ה') && n <= 999) return ordinal(n, NOUN_GENDER[pStripped] ?? nounGender(p) ?? MASC)
  if (ORDINAL_NOUNS.has(pStripped) && n <= 10) return ordinal(n, NOUN_GENDER[pStripped] ?? MASC)
  const g = nextNounGender(next)
  if (g !== null) return n === 2 ? cardinal(2, g, true) : cardinal(n, g)
  if (['ב', 'מ', 'ל'].includes(pre) || p === 'עד' || p === 'ועד' || HOUR_CUES.has(p) || HOUR_CUES.has(prevBase(prev, 2))) {
    if (n >= 0 && n <= 24 && !isCodeContext(prev)) return hourWord(n)
  }
  return cardinal(n, n === 1 ? MASC : FEM)
}

function expandBody(body: string, pre: string, prev: string[], next: string[]): string {
  if (body.endsWith('%')) {
    let core = body.slice(0, -1)
    if (/^\d{1,3}(?:,\d{3})+$/.test(core)) core = core.replace(/,/g, '')
    const tail = next.length && ['אחוז', 'אחוזים'].includes(strip(next[0], PUNCT_TAIL)) ? '' : ' אחוז'
    if (core.includes('.')) {
      const [ip, fp] = [core.slice(0, core.indexOf('.')), core.slice(core.indexOf('.') + 1)]
      if (!isDigits(ip) || !isDigits(fp)) throw new RangeError('bad decimal')
      return decimalWords(ip, fp, MASC) + tail
    }
    if (!isDigits(core)) throw new RangeError('bad percent')
    return cardinal(Number(core), MASC) + tail
  }
  let m = /^(\d{1,2}):(\d{2})$/.exec(body)
  if (m) return expandTime(Number(m[1]), Number(m[2]))
  m = /^(\d{1,2})\/(\d{1,4})$/.exec(body)
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])]
    const fraction = FRACTIONS[`${a}/${b}`]
    if (fraction) return fraction
    if (b >= 1 && b <= 12 && a >= 1 && a <= 31) return expandDate(a, b, null)
    return `${cardinal(a, FEM)} ${cardinal(b, FEM)}`
  }
  if (body.includes('-')) {
    const groups = body.split('-')
    if (groups.length >= 2 && groups.every(isDigits)) {
      if (groups.length >= 3 || groups.some((g) => g.length >= 5)) return groupedDigits(groups)
      if (groups.every((g) => g.length <= 2)) return groups.map((g) => cardinal(Number(g), FEM)).join(' ')
      return groupedDigits(groups)
    }
  }
  if (/^\d{1,3}(?:,\d{3})+$/.test(body)) {
    const n = Number(body.replace(/,/g, ''))
    const g = nextNounGender(next)
    if (n >= 1_000_000) {
      const head = Math.floor(n / 1_000_000)
      const rest = n % 1_000_000
      const word = head === 1 ? 'מיליון' : `${cardinal(head, MASC, true)} מיליון`
      return rest === 0 ? word : `${word} ${cardinal(rest, g ?? MASC)}`
    }
    return cardinal(n, g ?? MASC)
  }
  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(body)
  if (m) {
    const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])]
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) return expandDate(d, mo, y)
  }
  m = /^(\d{1,2})\.(\d{4})$/.exec(body)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return `ב${at(MONTHS, Number(m[1]))} ${cardinal(Number(m[2]), FEM)}`
  m = /^(\d+)\.(\d+)$/.exec(body)
  if (m) {
    const [ipS, fpS] = [m[1], m[2]]
    const [ip, fp] = [Number(ipS), Number(fpS)]
    const clockCue = HOUR_CUES.has(prevBase(prev))
    const unitFollows = next.length > 0 && nounGender(next[0]) !== null
    if (!clockCue && ['ב', 'ל', 'ה'].includes(pre) && fpS.length <= 2 && fp >= 1 && fp <= 12 && ip >= 1 && ip <= 31 && !unitFollows) return expandDate(ip, fp, null)
    if (clockCue && fpS.length === 2) return expandTime(ip, fp)
    return decimalWords(ipS, fpS, nextNounGender(next) ?? FEM)
  }
  if (isDigits(body)) return expandInteger(body, pre, prev, next)
  return body.replace(/\d+/g, (d) => cardinal(Number(d), FEM))
}

const TOKEN = /^([֐-ת"']{0,4})(-?)(\d[\d.,:/%-]*?)([.,!?;:"')\]…]*)$/

/** One whitespace-free token with its neighbours; unchanged when it has no digit. */
export function expandToken(token: string, prev: string[] = [], next: string[] = []): string {
  if (!/\d/.test(token)) return token
  const m = TOKEN.exec(token)
  if (!m) return token.replace(/\d+/g, (d) => cardinal(Number(d), FEM))
  const [, pre, , body, post] = m
  try {
    return pre + expandBody(body, pre, prev, next) + post
  } catch {
    // An unsupported format reads as written rather than as a guess.
    return token
  }
}

/**
 * Every number in `text` spelled out in Hebrew. Inner whitespace collapses to
 * single spaces when there was a digit; leading and trailing whitespace stays,
 * so a span joined to its neighbours keeps its word breaks.
 */
export function normalizeHebrewNumbers(text: string): string {
  if (!/\d/.test(text)) return text
  const lead = /^\s*/.exec(text)![0]
  const trail = /\s*$/.exec(text)![0]
  const tokens = text.split(/\s+/).filter(Boolean)
  return lead + tokens.map((t, i) => (/\d/.test(t) ? expandToken(t, tokens.slice(0, i), tokens.slice(i + 1)) : t)).join(' ') + trail
}
