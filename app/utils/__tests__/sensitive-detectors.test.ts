import { describe, expect, it } from 'vitest'
import {
  detectSensitive,
  ibanValid,
  israeliIdValid,
  luhnValid,
  shannonEntropy,
  type SensitiveFinding,
} from '../sensitive-detectors'

/** The scanned text of each finding, for readable assertions. */
const spans = (text: string, found: SensitiveFinding[]) =>
  found.map((f) => ({
    kind: f.kind,
    severity: f.severity,
    text: text.slice(f.start, f.end),
  }))

// Credential-shaped test values are assembled at runtime so secret scanners
// (GitHub push protection, pre-commit hooks) don't flag this file.
const join = (...parts: string[]) => parts.join('')
const RANDOM_36 = 'Q7m2Zx9Lk4Vb8Np1Rt6Yw3Hc5Jd0Fg2Sa7Ue'

describe('checksums', () => {
  it('luhnValid', () => {
    expect(luhnValid('4111111111111111')).toBe(true)
    expect(luhnValid('4111111111111112')).toBe(false)
    expect(luhnValid('4111 1111')).toBe(false)
  })

  it('israeliIdValid', () => {
    expect(israeliIdValid('039337423')).toBe(true)
    expect(israeliIdValid('000000018')).toBe(true)
    expect(israeliIdValid('039337424')).toBe(false)
    expect(israeliIdValid('39337423')).toBe(false)
  })

  it('ibanValid', () => {
    expect(ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true)
    expect(ibanValid('IL620108000000099999999')).toBe(true)
    expect(ibanValid('GB82 WEST 1234 5698 7654 33')).toBe(false)
    expect(ibanValid('GB82')).toBe(false)
  })

  it('shannonEntropy', () => {
    expect(shannonEntropy('')).toBe(0)
    expect(shannonEntropy('aaaa')).toBe(0)
    expect(shannonEntropy('abcd')).toBe(2)
  })
})

describe('detectSensitive', () => {
  it('finds a card written in groups, and not an order number', () => {
    const text = 'Card 4111 1111 1111 1111 exp 04/29. Order 1234567890123456.'
    expect(spans(text, detectSensitive(text))).toEqual([
      { kind: 'payment-card', severity: 'high', text: '4111 1111 1111 1111' },
    ])
  })

  it('ignores a repeated digit that passes Luhn', () => {
    expect(detectSensitive('0000 0000 0000 0000')).toEqual([])
  })

  it('rates a labelled Israeli ID high and a bare one medium', () => {
    const text = 'ת"ז 039337423 and later 000000018'
    expect(spans(text, detectSensitive(text))).toEqual([
      { kind: 'israeli-id', severity: 'high', text: '039337423' },
      { kind: 'israeli-id', severity: 'medium', text: '000000018' },
    ])
  })

  it('does not read nine digits inside a longer number as an ID', () => {
    expect(detectSensitive('Tracking 0393374231')).toEqual([])
  })

  it('finds IBANs with and without spaces', () => {
    const text =
      'Pay to IL620108000000099999999 or GB82 WEST 1234 5698 7654 32.'
    expect(spans(text, detectSensitive(text)).map((s) => s.text)).toEqual([
      'IL620108000000099999999',
      'GB82 WEST 1234 5698 7654 32',
    ])
  })

  it('finds a private key header', () => {
    const text = join(
      '-----BEGIN ',
      'OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXk='
    )
    expect(detectSensitive(text)[0]).toMatchObject({
      kind: 'private-key',
      severity: 'high',
    })
  })

  it('finds cloud credentials by their published prefixes', () => {
    const aws = join('AKIA', 'Q7M2ZX9LK4VB8NP1')
    const github = join('ghp', '_', RANDOM_36)
    const stripeLive = join('sk', '_live_', RANDOM_36)
    const stripeTest = join('sk', '_test_', RANDOM_36)
    const google = join('AI', 'za', RANDOM_36.slice(0, 35))
    const text = [aws, github, stripeLive, stripeTest, google].join(' ; ')
    expect(
      spans(text, detectSensitive(text)).map(({ kind, severity }) => [
        kind,
        severity,
      ])
    ).toEqual([
      ['aws-access-key', 'high'],
      ['github-token', 'high'],
      ['stripe-key', 'high'],
      ['stripe-key', 'medium'],
      ['google-api-key', 'high'],
    ])
  })

  it("skips AWS's documentation key", () => {
    expect(detectSensitive(join('AKIA', 'IOSFODNN7EXAMPLE'))).toEqual([])
  })

  it('rates a JWT medium', () => {
    const jwt = join(
      'eyJ',
      'hbGciOiJIUzI1NiJ9',
      '.',
      'eyJ',
      'zdWIiOiIxMjM0In0',
      '.',
      'dozjgNryP4J3jVmNHl0w5N'
    )
    expect(detectSensitive(`Authorization: Bearer ${jwt}`)).toEqual([
      expect.objectContaining({ kind: 'jwt', severity: 'medium' }),
    ])
  })

  it('finds a random value assigned to a key-like name', () => {
    const text = `DB_PASSWORD="${RANDOM_36}"`
    expect(spans(text, detectSensitive(text))).toEqual([
      { kind: 'secret-assignment', severity: 'medium', text: RANDOM_36 },
    ])
  })

  it('skips placeholders and low-entropy values after key-like names', () => {
    const text = [
      'API_KEY=your_api_key_here_please',
      'token: ${GITHUB_TOKEN_FROM_ENV}',
      'password = passwordpassword1234',
      'SECRET=xxxxxxxxxxxxxxxxxxxxxxxx',
    ].join('\n')
    expect(detectSensitive(text)).toEqual([])
  })

  it('reports a credential inside an assignment once, by its kind', () => {
    const key = join('sk', '_live_', RANDOM_36)
    const text = `STRIPE_SECRET_KEY=${key}`
    expect(spans(text, detectSensitive(text))).toEqual([
      { kind: 'stripe-key', severity: 'high', text: key },
    ])
  })

  it('finds Israeli phone numbers, bare, grouped and with +972', () => {
    const phones = (text: string) =>
      detectSensitive(text)
        .filter((f) => f.kind === 'phone')
        .map((f) => text.slice(f.start, f.end))
    expect(phones('נייד: 054-8812345')).toEqual(['054-8812345'])
    expect(phones('call 0501234567 today')).toEqual(['0501234567'])
    expect(phones('+972 52 555 0199')).toEqual(['+972 52 555 0199'])
    expect(phones('+972-3-6123456')).toEqual(['+972-3-6123456'])
    expect(phones('office 03-6123456')).toEqual(['03-6123456'])
    expect(phones('VoIP 077 412 3456')).toEqual(['077 412 3456'])
    for (const f of detectSensitive('054-8812345'))
      expect(f).toMatchObject({ kind: 'phone', severity: 'medium', detector: 'pattern' })
  })

  it('does not read IDs, order numbers or longer numbers as phones', () => {
    const kinds = (text: string) => detectSensitive(text).map((f) => f.kind)
    // Nine bare digits after an area code are an ID or an order number.
    expect(kinds('order 036123456')).toEqual([])
    expect(kinds('ת"ז 039337423')).toEqual(['israeli-id'])
    expect(kinds('ref 105012345678')).toEqual([])
    expect(kinds('serial 9054881234')).toEqual([])
    expect(kinds('050-0000000')).toEqual([])
  })

  it('returns findings in text order with offsets, never the value', () => {
    const text = 'id 039337423, card 4111111111111111'
    const found = detectSensitive(text)
    expect(found.map((f) => f.start)).toEqual([3, 19])
    for (const f of found)
      expect(Object.keys(f).sort()).toEqual([
        'detector',
        'end',
        'kind',
        'severity',
        'start',
      ])
  })

  it('finds nothing in ordinary prose', () => {
    expect(
      detectSensitive(
        'The Q3 report covers 12 regions and 1,250 stores, up 4.2% on 2025.'
      )
    ).toEqual([])
  })
})
