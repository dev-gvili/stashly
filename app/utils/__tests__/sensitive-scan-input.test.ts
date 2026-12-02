import { describe, expect, it } from 'vitest'
import {
  itemsApiRouteInput,
  SENSITIVE_FINDINGS_MAX,
} from '@/schemas/api.schemas'
import { isSearchIndexSubmission } from '../revalidation'

/** `save_sensitive_scan` as the browser sends it: form fields, findings as JSON. */
const form = (overrides: Record<string, unknown> = {}) => ({
  intent: 'save_sensitive_scan',
  itemId: 'item_1',
  status: 'complete',
  chunksScanned: '3',
  detectorsVersion: '1',
  textVersion: '9f86d081884c7d659a2feaa0c55ad015',
  findings: JSON.stringify([
    {
      kind: 'iban',
      severity: 'high',
      detector: 'checksum',
      charStart: 19,
      charEnd: 42,
    },
    {
      kind: 'name',
      severity: 'medium',
      detector: 'model',
      confidence: 0.92,
      pageNum: 1,
      charStart: 0,
      charEnd: 9,
    },
  ]),
  ...overrides,
})

describe('save_sensitive_scan input', () => {
  it('parses the findings JSON into typed findings', () => {
    const parsed = itemsApiRouteInput.parse(form())
    expect(parsed).toMatchObject({
      intent: 'save_sensitive_scan',
      chunksScanned: 3,
      detectorsVersion: 1,
    })
    if (parsed.intent !== 'save_sensitive_scan') throw new Error('wrong intent')
    expect(parsed.findings).toHaveLength(2)
    expect(parsed.findings[1]).toMatchObject({
      detector: 'model',
      confidence: 0.92,
    })
  })

  it('accepts a clean scan', () => {
    expect(() =>
      itemsApiRouteInput.parse(form({ findings: '[]' }))
    ).not.toThrow()
  })

  it.each([
    ['findings that are not JSON', { findings: '{oops' }],
    [
      'an unknown detector',
      {
        findings: JSON.stringify([
          {
            kind: 'x',
            severity: 'high',
            detector: 'guess',
            charStart: 0,
            charEnd: 1,
          },
        ]),
      },
    ],
    [
      'an unknown severity',
      {
        findings: JSON.stringify([
          {
            kind: 'x',
            severity: 'low',
            detector: 'pattern',
            charStart: 0,
            charEnd: 1,
          },
        ]),
      },
    ],
    [
      'a confidence above 1',
      {
        findings: JSON.stringify([
          {
            kind: 'x',
            severity: 'high',
            detector: 'model',
            confidence: 1.5,
            charStart: 0,
            charEnd: 1,
          },
        ]),
      },
    ],
    [
      'a negative offset',
      {
        findings: JSON.stringify([
          {
            kind: 'x',
            severity: 'high',
            detector: 'pattern',
            charStart: -1,
            charEnd: 1,
          },
        ]),
      },
    ],
    ['an unknown status', { status: 'done' }],
  ])('rejects %s', (_label, overrides) => {
    expect(() => itemsApiRouteInput.parse(form(overrides))).toThrow()
  })

  it(`caps a scan at ${SENSITIVE_FINDINGS_MAX} findings`, () => {
    const one = {
      kind: 'iban',
      severity: 'high',
      detector: 'checksum',
      charStart: 0,
      charEnd: 1,
    }
    const at = JSON.stringify(
      Array.from({ length: SENSITIVE_FINDINGS_MAX }, () => one)
    )
    const over = JSON.stringify(
      Array.from({ length: SENSITIVE_FINDINGS_MAX + 1 }, () => one)
    )
    expect(() => itemsApiRouteInput.parse(form({ findings: at }))).not.toThrow()
    expect(() => itemsApiRouteInput.parse(form({ findings: over }))).toThrow()
  })

  it('does not revalidate the page: only the share dialog reads scans', () => {
    const body = new FormData()
    body.set('intent', 'save_sensitive_scan')
    expect(isSearchIndexSubmission(body)).toBe(true)
  })
})
