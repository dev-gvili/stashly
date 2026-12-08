/**
 * Caption feature tests: the same cases as the legacy `caption.machine.test.ts`
 * (endings, chunks handed out, only the save retries), against `runCaption`
 * with its model and server stubbed.
 */
import { describe, expect, it, vi } from 'vitest'
import type { CaptionResult } from '@/workers/caption.ai'
import type { AiFeatureRun } from '../../../feature'
import type { SaveCaptionResult } from '../api'
import { captionFeature } from '../index'
import { runCaption, type CaptionDeps } from '../run'

const image = (type = 'image/jpeg') => new File(['x'], 'photo.jpg', { type })

const captioned = (caption: string | null): CaptionResult => ({
  status: 'captioned',
  caption,
  raw: caption ?? '',
  timing: { decodeMs: 10, prepareMs: 20, generateMs: 1500, outputTokens: 40 },
  totalMs: 1617,
})

function setup(overrides: Partial<CaptionDeps> = {}) {
  const chunks: unknown[] = []
  const run: AiFeatureRun = {
    itemId: 'i1',
    file: image(),
    needsOcr: false,
    trigger: 'upload',
    signal: new AbortController().signal,
    emitChunks: (c) => chunks.push(c),
  }
  const deps: CaptionDeps = {
    caption: vi.fn(async () => captioned('A boy sitting on a rock.')),
    save: vi.fn(async (): Promise<SaveCaptionResult> => ({ saved: true, description: null, chunks: [] })),
    retry: { retries: 2, delayMs: 0 },
    recordEmpty: vi.fn(async () => {}),
    ...overrides,
  }
  return { run, deps, chunks }
}

describe('runCaption', () => {
  it('saves the caption with its duration, hands out its passages, ends captioned', async () => {
    const passage = [{ id: 'c1', content: 'A boy sitting on a rock.' }]
    const { run, deps, chunks } = setup({
      save: vi.fn(async () => ({
        saved: true,
        description: 'A boy sitting on a rock.',
        chunks: passage,
      })),
    })
    expect(await runCaption(run, deps)).toEqual({
      outcome: 'captioned',
      data: { description: 'A boy sitting on a rock.' },
    })
    expect(deps.save).toHaveBeenCalledWith(
      { itemId: 'i1', caption: 'A boy sitting on a rock.', durationMs: 1617 },
      run.signal
    )
    expect(chunks).toEqual([passage])
  })

  it('ends kept with the description that was there, embedding nothing', async () => {
    const { run, deps, chunks } = setup({
      save: vi.fn(async () => ({ saved: false, description: 'Written by a person.', chunks: [] })),
    })
    expect(await runCaption(run, deps)).toEqual({
      outcome: 'kept',
      data: { description: 'Written by a person.' },
    })
    expect(chunks).toEqual([])
  })

  it('ends kept with no data when the server did not return the description', async () => {
    const { run, deps } = setup({
      save: vi.fn(async () => ({ saved: false, description: null, chunks: [] })),
    })
    expect(await runCaption(run, deps)).toEqual({ outcome: 'kept' })
  })

  it('ends skipped, saving nothing, when this browser cannot caption', async () => {
    const { run, deps } = setup({
      caption: vi.fn(async () => ({ status: 'unavailable', reason: 'no-shader-f16' }) as CaptionResult),
    })
    expect(await runCaption(run, deps)).toEqual({ outcome: 'skipped' })
    expect(deps.save).not.toHaveBeenCalled()
    expect(deps.recordEmpty).not.toHaveBeenCalled()
  })

  it('ends skipped, and records the run, when the model said too little to keep', async () => {
    const { run, deps } = setup({ caption: vi.fn(async () => captioned(null)) })
    expect(await runCaption(run, deps)).toEqual({ outcome: 'skipped' })
    expect(deps.save).not.toHaveBeenCalled()
    expect(deps.recordEmpty).toHaveBeenCalledExactlyOnceWith('i1', run.signal)
  })

  it('retries the save twice, then succeeds', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('500'))
      .mockRejectedValueOnce(new Error('500'))
      .mockResolvedValue({ saved: true, description: null, chunks: [] })
    const { run, deps } = setup({ save })
    expect(await runCaption(run, deps)).toMatchObject({ outcome: 'captioned' })
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('throws after the save retries run out', async () => {
    const save = vi.fn().mockRejectedValue(new Error('500'))
    const { run, deps } = setup({ save })
    await expect(runCaption(run, deps)).rejects.toThrow('500')
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('does not retry the model', async () => {
    const caption = vi.fn().mockRejectedValue(new Error('device lost'))
    const { run, deps } = setup({ caption })
    await expect(runCaption(run, deps)).rejects.toThrow('device lost')
    expect(caption).toHaveBeenCalledTimes(1)
  })
})

describe('runCaption priority', () => {
  it('queues an upload run at background and a button press at interactive', async () => {
    const upload = setup()
    await runCaption(upload.run, upload.deps)
    expect(upload.deps.caption).toHaveBeenCalledWith(upload.run.file, { priority: 'background' })

    const manual = setup()
    await runCaption({ ...manual.run, trigger: 'manual' }, manual.deps)
    expect(manual.deps.caption).toHaveBeenCalledWith(manual.run.file, { priority: 'interactive' })
  })
})

describe('captionFeature', () => {
  const target = (type: string) => ({ itemId: 'i1', file: image(type), needsOcr: false })

  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'])(
    'applies to %s',
    (type) => expect(captionFeature.appliesTo(target(type))).toBe(true)
  )
  it.each(['image/svg+xml', 'application/pdf', 'text/plain', ''])(
    'does not apply to %j',
    (type) => expect(captionFeature.appliesTo(target(type))).toBe(false)
  )
  it('offers a Caption button only while the item has no description', () => {
    expect(captionFeature.manual).toEqual({ label: 'Caption', onlyWithoutDescription: true })
  })
  it('is gated by the Caption switch', () => {
    expect(captionFeature.id).toBe('caption')
    expect(captionFeature.gate).toBe('caption')
  })
})
