import { describe, expect, it, vi } from 'vitest'
import type { AiModelSpec } from '@/ai/models'
import type { SensitiveFindingInput } from '@/schemas/api.schemas'
import { tripwireFeature, TRIPWIRE_MODELS } from '../index'
import {
  mergeFindings,
  runTripwire,
  TRIPWIRE_THRESHOLD,
  type TripwireDeps,
} from '../run'
import type { SaveScanInput, ScanText } from '../api'
import { needsRescan } from '@/utils/tripwire-findings'

const GPU_MODEL = TRIPWIRE_MODELS[0]

/** Two chunks: an IBAN and a name in the first, nothing exact in the second. */
const TEXT: ScanText = {
  textVersion: 'v1',
  truncated: false,
  chunks: [
    {
      ord: 0,
      content: 'Pay Dana Levi at IL620108000000099999999.',
      pageNum: 1,
      charStart: 0,
    },
    {
      ord: 1,
      content: 'Call 052-555-1234 tomorrow.',
      pageNum: 2,
      charStart: 1250,
    },
  ],
}

/** A model that finds a name in chunk 0 and a phone in chunk 1, at the offsets of `TEXT`. */
function fakeDetect(model: AiModelSpec = GPU_MODEL): TripwireDeps['detect'] {
  return vi.fn(async (text: string) => {
    if (text.startsWith('Pay')) {
      return {
        model,
        entities: [
          { label: 'name', start: 4, end: 13, score: 0.92 },
          // The model also calls the IBAN a bank account: the exact finding must win.
          { label: 'bank account', start: 17, end: 40, score: 0.71 },
        ],
      }
    }
    return {
      model,
      entities: [{ label: 'phone number', start: 5, end: 17, score: 0.8 }],
    }
  })
}

function setup(overrides: Partial<TripwireDeps> = {}) {
  const saved: SaveScanInput[] = []
  const deps: TripwireDeps = {
    fetchText: vi.fn(async () => TEXT),
    detect: fakeDetect(),
    save: vi.fn(async (input: SaveScanInput) => {
      saved.push(input)
      return { status: 'saved' as const, findingCount: input.findings.length }
    }),
    retry: { retries: 1, delayMs: 0 },
    onModelError: vi.fn(),
    ...overrides,
  }
  const run = (
    signal = new AbortController().signal,
    models: readonly AiModelSpec[] = TRIPWIRE_MODELS
  ) =>
    runTripwire(
      { itemId: 'item_1', signal, models, priority: 'background' },
      deps
    )
  return { deps, saved, run }
}

describe('runTripwire', () => {
  it('merges exact and model findings into one scan, offsets into the whole text', async () => {
    const { saved, run } = setup()
    const result = await run()
    expect(result).toEqual({
      outcome: 'scanned',
      data: {
        findingCount: 3,
        highCount: 1,
        chunksScanned: 2,
        modelFile: 'onnx/model.onnx',
      },
    })
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({
      itemId: 'item_1',
      status: 'complete',
      chunksScanned: 2,
      detectorsVersion: 2,
      textVersion: 'v1',
      model: {
        repo: GPU_MODEL.repo,
        revision: GPU_MODEL.revision,
        file: 'onnx/model.onnx',
      },
    })
    expect(saved[0].findings).toEqual([
      {
        kind: 'name',
        severity: 'medium',
        detector: 'model',
        confidence: 0.92,
        pageNum: 1,
        charStart: 4,
        charEnd: 13,
      },
      {
        kind: 'iban',
        severity: 'high',
        detector: 'checksum',
        pageNum: 1,
        charStart: 17,
        charEnd: 40,
      },
      // The model found it too; the exact detector's finding is kept.
      {
        kind: 'phone',
        severity: 'medium',
        detector: 'pattern',
        pageNum: 2,
        charStart: 1255,
        charEnd: 1267,
      },
    ])
  })

  it('never asks the model for passwords: it reads code identifiers as passwords', async () => {
    const { deps, run } = setup()
    await run()
    const [, , options] = vi.mocked(deps.detect).mock.calls[0]
    expect(options.labels).not.toContain('password')
  })

  it('asks the model for every label at the configured threshold', async () => {
    const { deps, run } = setup()
    await run()
    expect(deps.detect).toHaveBeenCalledWith(
      TEXT.chunks[0].content,
      TRIPWIRE_MODELS,
      {
        labels: expect.arrayContaining([
          'name',
          'national id number',
          'credit card',
        ]),
        threshold: TRIPWIRE_THRESHOLD,
        priority: 'background',
      }
    )
  })

  it('drops a national-ID guess under its own 0.65 floor, keeps one above it', async () => {
    const detect = vi.fn(async (text: string) => ({
      model: GPU_MODEL,
      entities: text.startsWith('Pay')
        ? [{ label: 'national id number', start: 0, end: 3, score: 0.6 }]
        : [{ label: 'national id number', start: 0, end: 4, score: 0.8 }],
    }))
    const { saved, run } = setup({ detect })
    await run()
    expect(saved[0].findings.filter((f) => f.kind === 'national-id')).toEqual([
      expect.objectContaining({ charStart: 1250, confidence: 0.8 }),
    ])
  })

  it('reports progress through the model chunks', async () => {
    const { deps } = setup()
    const onProgress = vi.fn()
    await runTripwire(
      {
        itemId: 'item_1',
        signal: new AbortController().signal,
        models: TRIPWIRE_MODELS,
        priority: 'interactive',
        onProgress,
      },
      deps
    )
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ])
  })

  it('scans again with the model only when the stored scan ran none and the switch is on', async () => {
    const stored = (saved: SaveScanInput) => ({
      status: saved.status,
      detectorsVersion: saved.detectorsVersion,
      modelFile: saved.model?.file ?? null,
    })
    const noModel = setup()
    await noModel.run(undefined, [])
    const withModel = setup()
    await withModel.run()

    const exactOnly = stored(noModel.saved[0])
    expect(exactOnly.modelFile).toBeNull()
    expect(needsRescan(exactOnly, true)).toBe(true)
    expect(needsRescan(exactOnly, false)).toBe(false)
    expect(needsRescan(stored(withModel.saved[0]), true)).toBe(false)
    expect(needsRescan(null, true)).toBe(false)
  })

  it('runs only the exact detectors when given no models, and says so', async () => {
    const { deps, saved, run } = setup()
    const result = await run(undefined, [])
    expect(deps.detect).not.toHaveBeenCalled()
    expect(result.outcome).toBe('scanned')
    expect(saved[0].model).toBeNull()
    expect(saved[0].findings.map((f) => f.kind)).toEqual(['iban', 'phone'])
  })

  it('saves what it has as partial when stopped mid-way', async () => {
    const controller = new AbortController()
    const detect = vi.fn(async (text: string) => {
      controller.abort() // the share dialog's budget ran out during chunk 0
      return {
        model: GPU_MODEL,
        entities: text.startsWith('Pay')
          ? [{ label: 'name', start: 4, end: 13, score: 0.9 }]
          : [],
      }
    })
    const { saved, run } = setup({ detect })
    const result = await run(controller.signal)
    expect(detect).toHaveBeenCalledTimes(1)
    expect(result.outcome).toBe('partial')
    expect(saved[0].status).toBe('partial')
    expect(saved[0].findings.map((f) => f.kind)).toEqual(['name', 'iban', 'phone'])
  })

  it('keeps the exact findings and saves partial when the model fails', async () => {
    const onModelError = vi.fn()
    const { saved, run } = setup({
      detect: vi.fn(async () => Promise.reject(new Error('device lost'))),
      onModelError,
    })
    const result = await run()
    expect(result.outcome).toBe('partial')
    expect(onModelError).toHaveBeenCalledWith('item_1', expect.any(Error))
    expect(saved[0]).toMatchObject({ status: 'partial', model: null })
    expect(saved[0].findings.map((f) => f.kind)).toEqual(['iban', 'phone'])
  })

  it('falls back to exact detectors when no declared model runs in this browser', async () => {
    const { saved, run } = setup({ detect: vi.fn(async () => null) })
    expect((await run()).outcome).toBe('partial')
    expect(saved[0]).toMatchObject({ status: 'partial', model: null })
  })

  it('records the WASM model when that is what ran', async () => {
    const { saved, run } = setup({ detect: fakeDetect(TRIPWIRE_MODELS[1]) })
    await run()
    expect(saved[0].model?.file).toBe('onnx/model_quint8.onnx')
  })

  it('marks a text cut at the chunk limit as partial', async () => {
    const { saved, run } = setup({
      fetchText: vi.fn(async () => ({ ...TEXT, truncated: true })),
    })
    expect((await run()).outcome).toBe('partial')
    expect(saved[0].status).toBe('partial')
  })

  it('skips an item with no indexed text and saves nothing', async () => {
    const { deps, run } = setup({
      fetchText: vi.fn(async () => ({
        textVersion: null,
        truncated: false,
        chunks: [],
      })),
    })
    expect(await run()).toEqual({ outcome: 'skipped' })
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('reports stale, without retrying, when the text changed while scanning', async () => {
    const save = vi.fn(async () => ({ status: 'conflict' as const }))
    const { run } = setup({ save })
    expect(await run()).toEqual({ outcome: 'stale' })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('retries a failed save', async () => {
    const save = vi
      .fn<TripwireDeps['save']>()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValueOnce({ status: 'saved', findingCount: 3 })
    const { run } = setup({ save })
    expect((await run()).outcome).toBe('scanned')
    expect(save).toHaveBeenCalledTimes(2)
  })
})

describe('mergeFindings', () => {
  const f = (
    kind: string,
    charStart: number,
    charEnd: number,
    extra: Partial<SensitiveFindingInput> = {}
  ): SensitiveFindingInput => ({
    kind,
    severity: 'medium',
    detector: 'model',
    charStart,
    charEnd,
    ...extra,
  })

  it('reports a value found in two overlapping chunks once', () => {
    expect(
      mergeFindings(
        [
          f('iban', 10, 30, { detector: 'checksum' }),
          f('iban', 10, 30, { detector: 'checksum' }),
        ],
        []
      )
    ).toHaveLength(1)
  })

  it('keeps findings at the same offset on different OCR pages', () => {
    const merged = mergeFindings(
      [
        f('iban', 5, 28, { detector: 'checksum', pageNum: 1 }),
        f('israeli-id', 5, 14, { detector: 'checksum', pageNum: 2 }),
      ],
      [f('email', 5, 20, { pageNum: 2, confidence: 0.7 })]
    )
    expect(merged.map((m) => [m.kind, m.pageNum])).toEqual([
      ['iban', 1],
      ['israeli-id', 2],
    ])
  })

  it('keeps the likelier of two overlapping model guesses', () => {
    const merged = mergeFindings(
      [],
      [
        f('phone', 0, 12, { confidence: 0.6 }),
        f('national-id', 0, 12, { confidence: 0.9 }),
      ]
    )
    expect(merged.map((m) => m.kind)).toEqual(['national-id'])
  })
})

describe('tripwireFeature', () => {
  const target = (type: string, needsOcr = false) => ({
    itemId: 'i',
    file: new File(['x'], 'f', { type }),
    needsOcr,
  })

  it('is gated by "Scan before sharing" and runs at share time', () => {
    expect(tripwireFeature.gate).toBe('shareScan')
    expect(tripwireFeature.share).toBeDefined()
  })

  it('declares fp32 on WebGPU first and quint8 on WASM second, both pinned', () => {
    expect(TRIPWIRE_MODELS.map((m) => [m.file, m.backend])).toEqual([
      ['onnx/model.onnx', 'webgpu'],
      ['onnx/model_quint8.onnx', 'wasm'],
    ])
    for (const m of TRIPWIRE_MODELS)
      expect(m.revision).toMatch(/^[0-9a-f]{40}$/)
  })

  it('scans documents at upload, but not scanned PDFs (OCR rewrites them) or media', () => {
    expect(tripwireFeature.appliesTo(target('application/pdf'))).toBe(true)
    expect(tripwireFeature.appliesTo(target('text/plain'))).toBe(true)
    expect(tripwireFeature.appliesTo(target('application/pdf', true))).toBe(
      false
    )
    expect(tripwireFeature.appliesTo(target('image/png'))).toBe(false)
    expect(tripwireFeature.appliesTo(target('video/mp4'))).toBe(false)
  })
})
