/**
 * Deterministic detectors for sensitive data in text: the exact half of
 * Tripwire (docs/local-ai-features.md, feature 1). No model, DOM or fetch, so
 * all of it is unit-tested and it runs anywhere, on a phone or with no WebGPU.
 *
 * A model (GLiNER-PII) finds what has no fixed shape: names, addresses. What
 * has a shape or a checksum is found here, exactly and in microseconds: card
 * numbers (Luhn), Israeli ID numbers (check digit), IBANs (mod 97), Israeli
 * phone numbers (their prefixes), cloud
 * credentials and private keys (their published prefixes), and secrets
 * assigned in code or config (high entropy after a key-like name).
 *
 * A finding carries offsets, never the matched text: whatever stores or
 * displays findings must not become a second copy of the secret.
 */

/**
 * Version of these detectors, stored on every scan. Bump it when a detector
 * is added or changes what it finds, so scans made by an older version can
 * be found and re-run.
 */
export const SENSITIVE_DETECTORS_VERSION = 2

export type SensitiveKind =
  | 'payment-card'
  | 'israeli-id'
  | 'iban'
  | 'phone'
  | 'private-key'
  | 'aws-access-key'
  | 'github-token'
  | 'stripe-key'
  | 'google-api-key'
  | 'slack-token'
  | 'ai-api-key'
  | 'jwt'
  | 'secret-assignment'

/** `high`: usable as is (a live key, a card). `medium`: worth a look before sharing. */
export type SensitiveSeverity = 'high' | 'medium'

/**
 * How a finding was established. `checksum` passed a check digit or mod-97;
 * `pattern` matched a credential's published format; `entropy` is a random-
 * looking value after a key-like name.
 */
export type SensitiveDetector = 'checksum' | 'pattern' | 'entropy'

export interface SensitiveFinding {
  kind: SensitiveKind
  severity: SensitiveSeverity
  detector: SensitiveDetector
  /** Offset of the first character in the scanned text. */
  start: number
  /** Offset just past the last character. */
  end: number
}

// ── Checksums ──────────────────────────────────────────────────────────────

/** Luhn check over a string of digits (payment cards). */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48
    if (i % 2 === 1) {
      d *= 2
      if (d > 9) d -= 9
    }
    sum += d
  }
  return sum % 10 === 0
}

/**
 * Israeli ID (Teudat Zehut) check digit over exactly nine digits: weights
 * 1,2,1,2,…, digits of each product summed, total divisible by 10.
 */
export function israeliIdValid(digits: string): boolean {
  if (!/^\d{9}$/.test(digits)) return false
  let sum = 0
  for (let i = 0; i < 9; i++) {
    let d = (digits.charCodeAt(i) - 48) * ((i % 2) + 1)
    if (d > 9) d -= 9
    sum += d
  }
  return sum % 10 === 0
}

/** ISO 13616 IBAN check (mod 97 = 1). Spaces are ignored. */
export function ibanValid(iban: string): boolean {
  const compact = iban.replace(/ /g, '').toUpperCase()
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false
  const rearranged = compact.slice(4) + compact.slice(0, 4)
  let remainder = 0
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0)
    const value = code >= 65 ? String(code - 55) : ch
    for (const digit of value)
      remainder = (remainder * 10 + (digit.charCodeAt(0) - 48)) % 97
  }
  return remainder === 1
}

/** Shannon entropy in bits per character. */
export function shannonEntropy(value: string): number {
  if (!value) return 0
  const counts = new Map<string, number>()
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1)
  let bits = 0
  for (const count of counts.values()) {
    const p = count / value.length
    bits -= p * Math.log2(p)
  }
  return bits
}

// ── Detectors ──────────────────────────────────────────────────────────────

/** One repeated digit (`0000 0000 …`) passes Luhn and the ID check; it is never real. */
const isOneRepeatedDigit = (digits: string) => /^(\d)\1*$/.test(digits)

/**
 * Card issuer prefixes (Visa, Mastercard incl. 2-series, Amex, Discover,
 * JCB, Diners, UnionPay). Requiring one cuts the 1-in-10 Luhn pass rate of
 * arbitrary long numbers (order ids, tracking numbers) to almost nothing.
 */
const CARD_PREFIX =
  /^(?:4|5[1-5]|2(?:2[2-9]|[3-6]\d|7[01]|720)|3[47]|6011|65|35|3[068]|62)/

/** 13–19 digits, written whole or in groups split by single spaces or dashes. */
const CARD_CANDIDATE = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g

function findCards(text: string, out: SensitiveFinding[]): void {
  for (const m of text.matchAll(CARD_CANDIDATE)) {
    const digits = m[0].replace(/[ -]/g, '')
    if (
      !CARD_PREFIX.test(digits) ||
      isOneRepeatedDigit(digits) ||
      !luhnValid(digits)
    )
      continue
    out.push({
      kind: 'payment-card',
      severity: 'high',
      detector: 'checksum',
      start: m.index,
      end: m.index + m[0].length,
    })
  }
}

/** A word near an ID number that says what it is: Hebrew ת"ז / ת.ז / תעודת זהות, or English. */
const ID_CONTEXT =
  /(?:ת["'״.]?ז|תעודת\s+זהות|מספר\s+זהות|\bid\b|\bi\.d\.|identity|\bteudat\b)/i

/** How far before an ID number a context word may sit, in characters. */
const ID_CONTEXT_WINDOW = 30

function findIsraeliIds(text: string, out: SensitiveFinding[]): void {
  for (const m of text.matchAll(/(?<![\d-])\d{9}(?![\d-])/g)) {
    const digits = m[0]
    if (isOneRepeatedDigit(digits) || !israeliIdValid(digits)) continue
    // One nine-digit number in ten passes the check digit, so a bare number
    // is only medium; a labelled one is high.
    // A label belongs to the next number only: drop anything up to the last
    // digit before this one, so `ת"ז 039337423, 000000018` labels one ID.
    const before = text
      .slice(Math.max(0, m.index - ID_CONTEXT_WINDOW), m.index)
      .replace(/^[\s\S]*\d/, '')
    out.push({
      kind: 'israeli-id',
      severity: ID_CONTEXT.test(before) ? 'high' : 'medium',
      detector: 'checksum',
      start: m.index,
      end: m.index + digits.length,
    })
  }
}

/** Country code, check digits, then 11–30 letters/digits, optionally in groups of four. */
const IBAN_CANDIDATE = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{1,4}){3,8}\b/g

function findIbans(text: string, out: SensitiveFinding[]): void {
  for (const m of text.matchAll(IBAN_CANDIDATE)) {
    if (!ibanValid(m[0])) continue
    out.push({
      kind: 'iban',
      severity: 'high',
      detector: 'checksum',
      start: m.index,
      end: m.index + m[0].length,
    })
  }
}

/**
 * Israeli phone numbers. A mobile (05X) or VoIP (07X) number is ten digits
 * and is taken bare or grouped. A landline (02, 03, 04, 08, 09) is nine
 * digits, as many as an ID number or an order number, so it is taken only
 * written as a phone: a separator after the area code (`03-1234567`).
 * `+972` replaces the leading 0. The model also looks for phones, but it can
 * score one low (or the OCR around it can confuse it); a number in one of
 * these shapes is a phone whatever the text around it.
 */
const PHONE_CANDIDATE =
  /(?<![\d+])(?:(?:\+972[\s-]?|0)[57]\d(?:[\s-]?\d){7}|(?:\+972[\s-]?|0)[23489][\s-]\d(?:[\s-]?\d){6})(?!\d)/g

function findPhones(text: string, out: SensitiveFinding[]): void {
  for (const m of text.matchAll(PHONE_CANDIDATE)) {
    if (isOneRepeatedDigit(m[0].replace(/\D/g, '').slice(-7))) continue
    out.push({
      kind: 'phone',
      severity: 'medium',
      detector: 'pattern',
      start: m.index,
      end: m.index + m[0].length,
    })
  }
}

interface CredentialPattern {
  kind: SensitiveKind
  severity: SensitiveSeverity
  pattern: RegExp
}

/**
 * Published credential formats. Each must be specific enough to stand alone:
 * a pattern here is reported without any further check.
 */
const CREDENTIAL_PATTERNS: readonly CredentialPattern[] = [
  {
    kind: 'private-key',
    severity: 'high',
    pattern:
      /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/g,
  },
  {
    kind: 'aws-access-key',
    severity: 'high',
    pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  },
  {
    kind: 'github-token',
    severity: 'high',
    pattern:
      /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{60,255})\b/g,
  },
  {
    kind: 'stripe-key',
    severity: 'high',
    pattern: /\b[sr]k_live_[A-Za-z0-9]{20,}\b/g,
  },
  {
    kind: 'stripe-key',
    severity: 'medium',
    pattern: /\b[sr]k_test_[A-Za-z0-9]{20,}\b/g,
  },
  {
    kind: 'google-api-key',
    severity: 'high',
    pattern: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
  },
  {
    kind: 'slack-token',
    severity: 'high',
    pattern: /\bxox[abprs]-[0-9A-Za-z-]{10,}/g,
  },
  {
    kind: 'ai-api-key',
    severity: 'high',
    pattern: /\bsk-(?:ant-|proj-)[A-Za-z0-9_-]{20,}/g,
  },
  // A JWT expires, and many in docs are samples: worth a look, not an alarm.
  {
    kind: 'jwt',
    severity: 'medium',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  },
]

/** AWS's own documentation key ends in EXAMPLE and appears in countless READMEs. */
const PLACEHOLDER_VALUE =
  /EXAMPLE|x{6,}|your[_-]?|<[^>]*>|\$\{|process\.env|changeme|placeholder|redacted/i

function findCredentials(text: string, out: SensitiveFinding[]): void {
  for (const { kind, severity, pattern } of CREDENTIAL_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      if (kind === 'aws-access-key' && PLACEHOLDER_VALUE.test(m[0])) continue
      out.push({
        kind,
        severity,
        detector: 'pattern',
        start: m.index,
        end: m.index + m[0].length,
      })
    }
  }
}

/**
 * A key-like name, `:` or `=`, then a value. Only values after such a name
 * are checked: free-standing random strings (hashes, UUIDs, build ids) are
 * everywhere in code and are not secrets.
 */
const SECRET_ASSIGNMENT =
  /\b[\w.-]*(?:secret|token|passw(?:or)?d|pwd|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth)[\w.-]*["']?\s*[:=]\s*["']?([A-Za-z0-9+/_=.~-]{16,})/gi

/**
 * Bits per character a value needs to count as random. Base64 secrets sit
 * around 4.5–5.5, hex around 3.7–4, English words and placeholders under 3.5.
 */
export const SECRET_MIN_ENTROPY = 3.5

function findSecretAssignments(text: string, out: SensitiveFinding[]): void {
  for (const m of text.matchAll(SECRET_ASSIGNMENT)) {
    const value = m[1]
    if (
      PLACEHOLDER_VALUE.test(value) ||
      shannonEntropy(value) < SECRET_MIN_ENTROPY
    )
      continue
    const start = m.index + m[0].length - value.length
    out.push({
      kind: 'secret-assignment',
      severity: 'medium',
      detector: 'entropy',
      start,
      end: start + value.length,
    })
  }
}

/**
 * Keeps one finding per stretch of text: where two overlap, the one that
 * starts first stays, and of two that start together the more exact one
 * (checksum, then pattern, then entropy). A Stripe key inside a
 * `STRIPE_SECRET=` line is reported once, as a Stripe key.
 */
function dropOverlaps(findings: SensitiveFinding[]): SensitiveFinding[] {
  const rank: Record<SensitiveDetector, number> = {
    checksum: 0,
    pattern: 1,
    entropy: 2,
  }
  const sorted = [...findings].sort(
    (a, b) =>
      a.start - b.start || rank[a.detector] - rank[b.detector] || b.end - a.end
  )
  const kept: SensitiveFinding[] = []
  for (const finding of sorted) {
    const last = kept[kept.length - 1]
    if (last && finding.start < last.end) continue
    kept.push(finding)
  }
  return kept
}

/**
 * Every sensitive value the deterministic detectors find in `text`, in text
 * order, with no two overlapping.
 *
 * @example
 * detectSensitive('ת"ז 039337423')
 * // [{ kind: 'israeli-id', severity: 'high', detector: 'checksum', start: 4, end: 13 }]
 */
export function detectSensitive(text: string): SensitiveFinding[] {
  const found: SensitiveFinding[] = []
  // Patterns first so a credential containing digits isn't taken for a card.
  findCredentials(text, found)
  findCards(text, found)
  findIsraeliIds(text, found)
  findIbans(text, found)
  findPhones(text, found)
  findSecretAssignments(text, found)
  return dropOverlaps(found)
}
