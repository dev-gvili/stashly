import { describe, expect, it, vi } from 'vitest'
import type { AiGates } from '@/machines/indexing/ai-gates'
import type { AiBackfillCandidate } from '@/types/api.types'
import {
  attemptStore,
  countBackfill,
  drainBackfill,
  IDLE_AFTER_MS,
  isBackfillIdle,
  MAX_ATTEMPTS,
  type BackfillDeps,
} from '../backfill'
import { defineAiFeature, type AiFeature } from '../feature'

const file = (id: string, mimeType = 'image/png'): AiBackfillCandidate => ({
  id,
  name: `${id}.bin`,
  mimeType,
  url: `https://storage.test/${id}`,
})

const caption = defineAiFeature({
  id: 'caption',
  gate: 'caption',
  backfill: { id: 'caption', input: 'file', models: [] },
  appliesTo: ({ file }) => file.type.startsWith('image/'),
  run: async () => 'captioned',
})
const ocr = defineAiFeature({
  id: 'ocr',
  gate: 'index',
  backfill: { id: 'ocr', input: 'file', models: [] },
  appliesTo: ({ needsOcr }) => needsOcr,
  run: async () => 'transcribed',
})
const tripwire = defineAiFeature({
  id: 'tripwire',
  gate: 'shareScan',
  backfill: { id: 'tripwire', input: 'none', models: [] },
  appliesTo: () => true,
  run: async () => 'scanned',
})
const buttonOnly = defineAiFeature({ id: 'echo', appliesTo: () => true, run: async () => 'done' })

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  }
}

/** A server that keeps listing `files`, like one whose runs all ended without a result. */
function setup(files: Partial<Record<string, AiBackfillCandidate[]>>, overrides: Partial<BackfillDeps> = {}) {
  const gates: AiGates = { transcribe: true, transcribeVideo: true, caption: true, index: true, shareScan: true, soundSearch: true }
  const runs: string[] = []
  const deps: BackfillDeps = {
    features: [caption, ocr, tripwire, buttonOnly],
    gates: () => gates,
    waitUntilIdle: vi.fn(async () => {}),
    isReady: async () => true,
    next: async (featureId, after) => (files[featureId] ?? []).find(({ id }) => !after || id > after) ?? null,
    download: vi.fn(async ({ name, mimeType }) => new File(['x'], name, { type: mimeType })),
    needsOcr: async () => true,
    run: async (feature: AiFeature, { itemId }) => {
      runs.push(`${feature.id} ${itemId}`)
      return { itemId, featureId: feature.id, outcome: 'done' }
    },
    attempts: attemptStore(memoryStorage()),
    ...overrides,
  }
  return { deps, gates, runs, drain: (signal = new AbortController().signal) => drainBackfill(deps, signal) }
}

describe('drainBackfill', () => {
  it('runs each feature on its files in order, downloading only for those that read the file', async () => {
    const { deps, drain, runs } = setup({
      caption: [file('a'), file('b')],
      ocr: [file('c', 'application/pdf')],
      tripwire: [file('c', 'application/pdf')],
    })
    expect(await drain()).toBe(4)
    expect(runs).toEqual(['caption a', 'caption b', 'ocr c', 'tripwire c'])
    expect(deps.download).toHaveBeenCalledTimes(3)
  })

  it('skips a feature that is switched off, and stops one switched off half-way', async () => {
    const { drain, runs, gates, deps } = setup({ caption: [file('a'), file('b')], tripwire: [file('c')] })
    gates.shareScan = false
    const run = deps.run
    deps.run = async (...args) => {
      gates.caption = false
      return run(...args)
    }
    await drain()
    expect(runs).toEqual(['caption a'])
  })

  it('asks for no file when the feature would need a download', async () => {
    const next = vi.fn(async () => null)
    const { drain } = setup({}, { isReady: async () => false, next })
    expect(await drain()).toBe(0)
    expect(next).not.toHaveBeenCalled()
  })

  it('waits for a quiet moment again after the download, before the model runs', async () => {
    const order: string[] = []
    const { drain } = setup(
      { caption: [file('a')] },
      {
        features: [caption],
        waitUntilIdle: async () => void order.push('idle'),
        download: async () => {
          order.push('download')
          return new File(['x'], 'a.png', { type: 'image/png' })
        },
        run: async () => {
          order.push('run')
          return { itemId: 'a', featureId: 'caption', outcome: 'captioned' }
        },
      }
    )
    await drain()
    expect(order).toEqual(['idle', 'download', 'idle', 'run', 'idle'])
  })

  it('runs a file once, however it ended', async () => {
    const { drain, runs } = setup({ caption: [file('a'), file('b')] })
    await drain()
    expect(await drain()).toBe(0)
    expect(runs).toEqual(['caption a', 'caption b'])
  })

  it('leaves a PDF with a text layer, a damaged one and a missing file alone, and does not fetch them again', async () => {
    for (const overrides of [
      { needsOcr: async () => false },
      { needsOcr: async () => Promise.reject(new Error('Invalid PDF')) },
      { download: vi.fn(async () => null) },
    ]) {
      const { deps, drain } = setup({ ocr: [file('a', 'application/pdf')] }, overrides)
      expect(await drain()).toBe(0)
      expect(await drain()).toBe(0)
      expect(deps.download).toHaveBeenCalledTimes(1)
    }
  })

  it('stops without throwing when the tab lost WebGPU, and keeps the file for a later tab', async () => {
    // A lost device that reaches the feature means the AI queue's one retry
    // failed too, so WebGPU is off for the tab and isReady turns false.
    let gpu = true
    const lost = vi.fn(async () => {
      gpu = false
      return {
        itemId: 'a',
        featureId: 'caption',
        outcome: 'failed',
        failureReason: 'A valid external Instance reference no longer exists: [Device] is lost.',
      }
    })
    const { deps, drain } = setup({ caption: [file('a'), file('b')] }, { run: lost, isReady: async () => gpu })
    expect(await drain()).toBe(1)
    expect(await drain()).toBe(0)
    expect(lost).toHaveBeenCalledTimes(1)
    expect(deps.attempts.get('caption:a')).toBe(1)
    expect(deps.attempts.get('caption:b')).toBe(0)
  })

  it('does not hold a file responsible for a model that stopped working', async () => {
    let ready = true
    const { deps, drain } = setup(
      { tripwire: [file('a'), file('b')] },
      {
        isReady: async () => ready,
        run: async () => {
          ready = false
          return { itemId: 'a', featureId: 'tripwire', outcome: 'partial' }
        },
      }
    )
    expect(await drain()).toBe(1)
    expect(deps.attempts.get('tripwire:a')).toBe(1)
  })

  it('stops when the page closes', async () => {
    const controller = new AbortController()
    const { drain, runs } = setup(
      { caption: [file('a')] },
      { waitUntilIdle: async (signal) => signal.throwIfAborted() }
    )
    controller.abort()
    await expect(drain(controller.signal)).rejects.toThrow()
    expect(runs).toEqual([])
  })
})

describe('countBackfill', () => {
  it('drops finished files, and counts those finished before the list was made as skipped', () => {
    const { attempts } = setup({}).deps
    attempts.set('caption:b', MAX_ATTEMPTS)
    attempts.set('caption:c', MAX_ATTEMPTS - 1)
    attempts.set('ocr:c', MAX_ATTEMPTS)
    const skipped = attempts.finished('caption')
    expect(skipped).toEqual(new Set(['b']))
    expect(countBackfill(['a', 'b', 'c'], skipped, skipped)).toEqual({ left: 2, skipped: 1 })
    attempts.set('caption:a', MAX_ATTEMPTS)
    expect(countBackfill(['a', 'b', 'c'], skipped, attempts.finished('caption'))).toEqual({ left: 1, skipped: 1 })
  })
})

describe('attemptStore', () => {
  it('remembers the newest 1,000 files and survives a damaged value', () => {
    const storage = memoryStorage()
    storage.setItem('stashly:ai-backfill-attempts', '{broken')
    const store = attemptStore(storage)
    for (let i = 0; i <= 1_000; i++) store.set(`caption:${i}`, 1)
    expect(store.get('caption:0')).toBe(0)
    expect(store.get('caption:1')).toBe(1)
    expect(attemptStore(storage).get('caption:1000')).toBe(1)
  })
})

describe('isBackfillIdle', () => {
  const idle = { sinceInputMs: IDLE_AFTER_MS, aiWaiting: 0, aiRunning: false, indexingIdle: true, charging: true }

  it('runs when nobody is using the app, the queues are empty and the device is plugged in', () => {
    expect(isBackfillIdle(idle)).toBe(true)
  })

  it('waits on battery power', () => {
    expect(isBackfillIdle({ ...idle, charging: false })).toBe(false)
  })

  it("doesn't wait where the browser has no Battery API", () => {
    expect(isBackfillIdle({ ...idle, charging: null })).toBe(true)
  })

  it.each([
    ['recent input', { sinceInputMs: IDLE_AFTER_MS - 1 }],
    ['a waiting AI job', { aiWaiting: 1 }],
    ['a running AI job', { aiRunning: true }],
    ['uploading or indexing', { indexingIdle: false }],
  ])('waits for %s', (_name, change) => {
    expect(isBackfillIdle({ ...idle, ...change })).toBe(false)
  })
})
