import { describe, expect, it } from 'vitest'
import {
  backendOfModelFile,
  evidenceFor,
  findingLinkSearch,
  findingsFromDetectors,
  kindLabel,
  maskValue,
  needsRescan,
  toFindingRows,
  valueAt,
  type StoredFinding,
} from '../tripwire-findings'
import { SENSITIVE_DETECTORS_VERSION } from '../sensitive-detectors'

describe('maskValue', () => {
  it('keeps the first and last character, as the mockup shows an ID', () => {
    expect(maskValue('039337423')).toBe(`0${'•'.repeat(7)}3`)
  })

  it('collapses inner whitespace so a grouped card masks like a whole one', () => {
    expect(maskValue('4111 1111 1111 1111')).toBe(maskValue('4111111111111111'))
  })

  it('caps the bullets, so a long key does not show its length', () => {
    expect(maskValue('x'.repeat(60))).toBe(`x${'•'.repeat(8)}x`)
  })

  it('masks a short value completely', () => {
    expect(maskValue('abc')).toBe('•••')
  })

  it('masks Hebrew text the same way', () => {
    expect(maskValue('ישראל ישראלי')).toBe(`י${'•'.repeat(8)}י`)
  })
})

describe('valueAt', () => {
  const chunks = [
    { content: 'Pay IL620108000000099999999 now', charStart: 0 },
    // Overlaps the first chunk's tail, as search chunks share 250 characters.
    { content: 'now call 052-555-1234', charStart: 28 },
  ]

  it('cuts the value from the chunk that holds it', () => {
    expect(valueAt(chunks, 4, 27)).toBe('IL620108000000099999999')
    expect(valueAt(chunks, 37, 49)).toBe('052-555-1234')
  })

  it('returns null when no chunk holds the whole range', () => {
    expect(valueAt(chunks, 40, 80)).toBeNull()
    expect(valueAt([], 0, 3)).toBeNull()
  })
})

describe('evidenceFor', () => {
  it('names how a finding was established', () => {
    expect(evidenceFor({ detector: 'checksum', confidence: null })).toBe(
      'checksum ✓'
    )
    expect(evidenceFor({ detector: 'entropy', confidence: null })).toBe(
      'entropy'
    )
    expect(evidenceFor({ detector: 'model', confidence: 0.917 })).toBe(
      'model 0.92'
    )
  })
})

describe('kindLabel', () => {
  it('reads detector kinds and model labels, and leaves an unknown kind as stored', () => {
    expect(kindLabel('israeli-id')).toBe('Israeli ID')
    expect(kindLabel('address')).toBe('Address')
    expect(kindLabel('something-new')).toBe('something-new')
  })
})

describe('toFindingRows', () => {
  const text = [
    {
      content: 'Dana Levi, ID 039337423, card 4111 1111 1111 1111',
      charStart: 1000,
    },
  ]
  const finding = (f: Partial<StoredFinding>): StoredFinding => ({
    kind: 'name',
    severity: 'medium',
    detector: 'model',
    confidence: 0.9,
    pageNum: 1,
    charStart: 1000,
    charEnd: 1009,
    ...f,
  })

  it('lists high severity first, then in text order, with masked values', () => {
    const rows = toFindingRows(
      [
        finding({}),
        finding({
          kind: 'payment-card',
          severity: 'high',
          detector: 'checksum',
          confidence: null,
          charStart: 1030,
          charEnd: 1049,
        }),
        finding({
          kind: 'israeli-id',
          severity: 'high',
          detector: 'checksum',
          confidence: null,
          charStart: 1014,
          charEnd: 1023,
        }),
      ],
      text
    )
    expect(rows).toEqual([
      {
        kind: 'israeli-id',
        label: 'Israeli ID',
        severity: 'high',
        pageNum: 1,
        search: 'page=1',
        masked: `0${'•'.repeat(7)}3`,
        evidence: 'checksum ✓',
      },
      {
        kind: 'payment-card',
        label: 'Card number',
        severity: 'high',
        pageNum: 1,
        search: 'page=1',
        masked: `4${'•'.repeat(8)}1`,
        evidence: 'checksum ✓',
      },
      {
        kind: 'name',
        label: 'Name',
        severity: 'medium',
        pageNum: 1,
        search: 'page=1',
        masked: `D${'•'.repeat(6)}i`,
        evidence: 'model 0.90',
      },
    ])
  })

  it('shows no value when the text it pointed at is gone', () => {
    expect(
      toFindingRows([finding({ charStart: 5000, charEnd: 5009 })], text)[0]
        .masked
    ).toBeNull()
  })
})

describe('backendOfModelFile', () => {
  const models = [
    { file: 'onnx/model.onnx', backend: 'webgpu' as const },
    { file: 'onnx/model_quint8.onnx', backend: 'wasm' as const },
  ]

  it('looks the backend up in the declared models', () => {
    expect(backendOfModelFile('onnx/model.onnx', models)).toBe('WebGPU')
    expect(backendOfModelFile('onnx/model_quint8.onnx', models)).toBe('WASM')
  })

  it('says nothing for no model or a file no longer declared', () => {
    expect(backendOfModelFile(null, models)).toBeNull()
    expect(backendOfModelFile('onnx/old.onnx', models)).toBeNull()
  })
})

describe('findingsFromDetectors', () => {
  it('reports exact findings once across overlapping chunks, offsets into the whole text', () => {
    const chunks = [
      {
        content: 'IBAN IL620108000000099999999 and more',
        pageNum: 1,
        charStart: 0,
      },
      // The same IBAN again in the overlapping start of the next chunk.
      {
        content: 'IL620108000000099999999 and more, ID 039337423',
        pageNum: 1,
        charStart: 5,
      },
    ]
    expect(findingsFromDetectors(chunks)).toEqual([
      {
        kind: 'iban',
        severity: 'high',
        detector: 'checksum',
        confidence: null,
        pageNum: 1,
        charStart: 5,
        charEnd: 28,
      },
      {
        kind: 'israeli-id',
        // Labelled by the word "ID" before it, so high.
        severity: 'high',
        detector: 'checksum',
        confidence: null,
        pageNum: 1,
        charStart: 42,
        charEnd: 51,
      },
    ])
  })
})

describe('OCR pages, whose chunk offsets each start at 0', () => {
  // Every OCR page is chunked on its own, so page 2's text starts at 0 too:
  // only the page number tells two findings at the same offset apart.
  const pages = [
    { content: 'Page one text here', pageNum: 1, charStart: 0 },
    { content: 'ID 039337423 on two', pageNum: 2, charStart: 0 },
  ]

  it("cuts the value from the chunk on the finding's page", () => {
    const rows = toFindingRows(
      [
        {
          kind: 'israeli-id',
          severity: 'high',
          detector: 'checksum',
          confidence: null,
          pageNum: 2,
          charStart: 3,
          charEnd: 12,
        },
      ],
      pages
    )
    expect(rows[0].masked).toBe(`0${'•'.repeat(7)}3`)
  })

  it('keeps findings at the same offset on different pages', () => {
    const twoPages = [
      { content: 'IBAN IL620108000000099999999', pageNum: 1, charStart: 0 },
      { content: 'IBAN IL620108000000099999999', pageNum: 2, charStart: 0 },
    ]
    expect(findingsFromDetectors(twoPages).map((f) => f.pageNum)).toEqual([
      1, 2,
    ])
  })
})

describe('findingLinkSearch', () => {
  // Findings as the dev database stores them (19 Dec 2026), read from the real
  // scans of PDFs uploaded that day: the model found a name on page 10 of
  // Juggling_Private_AI_Inside_Your_Browser.pdf and on page 11 of
  // Stashly_Private_Intelligent_Drive.pdf.
  const juggling = { kind: 'name', detector: 'model', pageNum: 10, charStart: 154, charEnd: 161 }
  const drive = { kind: 'name', detector: 'model', pageNum: 11, charStart: 463, charEnd: 480 }

  it('opens a finding on its page, in the permalink contract the viewer reads', () => {
    expect(findingLinkSearch(juggling)).toBe('page=10')
    expect(findingLinkSearch(drive)).toBe('page=11')
  })

  it('gives a finding with no page no link, rather than a guessed place', () => {
    // The text-layer payslip's scan (tests/e2e/assets/tripwire/payslip.pdf): its
    // text is indexed as one body, so its findings carry no page.
    expect(findingLinkSearch({ pageNum: null })).toBeNull()
  })

  it('refuses a page that is not a positive whole number', () => {
    expect(findingLinkSearch({ pageNum: 0 })).toBeNull()
    expect(findingLinkSearch({ pageNum: -3 })).toBeNull()
    expect(findingLinkSearch({ pageNum: 2.5 })).toBeNull()
  })

  it('puts the link on the row the dialog lists', () => {
    const chunks = [{ content: 'Prepared by Roee Natan and team', charStart: 100, pageNum: 10 }]
    const rows = toFindingRows(
      [{ ...juggling, severity: 'medium', confidence: 0.6, charStart: 112, charEnd: 123 }],
      chunks
    )
    expect(rows[0]).toMatchObject({ pageNum: 10, search: 'page=10' })
    const noPage = toFindingRows(
      [{ kind: 'iban', severity: 'high', detector: 'checksum', confidence: null, pageNum: null, charStart: 0, charEnd: 5 }],
      [{ content: 'GB82W', charStart: 0, pageNum: null }]
    )
    expect(noPage[0].search).toBeNull()
  })
})

describe('needsRescan', () => {
  const current = SENSITIVE_DETECTORS_VERSION
  const scan = (over: { status?: string; detectorsVersion?: number; modelFile?: string | null }) => ({
    status: 'complete',
    detectorsVersion: current,
    modelFile: 'onnx/model.onnx',
    ...over,
  })

  it('shows a complete scan from the current detectors that ran the model', () => {
    expect(needsRescan(scan({}), true)).toBe(false)
    expect(needsRescan(scan({}), false)).toBe(false)
  })

  it('scans again when the stored scan ran no model and the switch is on', () => {
    expect(needsRescan(scan({ modelFile: null }), true)).toBe(true)
    expect(needsRescan(scan({ modelFile: null }), false)).toBe(false)
  })

  it('scans again when the stored scan is partial and the switch is on', () => {
    expect(needsRescan(scan({ status: 'partial' }), true)).toBe(true)
    // Switch off: the scan the dialog would make runs no model either.
    expect(needsRescan(scan({ status: 'partial' }), false)).toBe(false)
  })

  it('scans again when older detectors made the stored scan, whatever the switch', () => {
    expect(needsRescan(scan({ detectorsVersion: current - 1 }), true)).toBe(true)
    expect(needsRescan(scan({ detectorsVersion: current - 1, modelFile: null }), false)).toBe(true)
  })

  it('has nothing to rescan without a stored scan', () => {
    expect(needsRescan(null, true)).toBe(false)
  })
})
