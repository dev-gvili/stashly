/**
 * OCR feature tests: the same cases as the legacy `ocr.machine.test.ts`
 * (pages saved one by one, chunks handed out, failure behaviour), against
 * `runOcr` with the OCR engine and the server stubbed.
 */
import { describe, expect, it, vi } from 'vitest'
import type { AiModelUse } from '../../../results'
import type { AiFeatureRun } from '../../../feature'
import { ocrFeature } from '../index'
import { runOcr, type OcrDeps } from '../run'

const pdf = () => new File(['x'], 'scan.pdf', { type: 'application/pdf' })

type Page = { pageNum: number; text: string }

const models: AiModelUse[] = [{ repo: 'o/rec', revision: 'a'.repeat(40), file: 'inference.onnx', dtype: 'fp32', backend: 'webgpu' }]

function setup(pages: Page[], overrides: Partial<OcrDeps> = {}, signal = new AbortController().signal) {
  const chunks: unknown[] = []
  const run: AiFeatureRun = {
    itemId: 'i1',
    file: pdf(),
    needsOcr: true,
    trigger: 'upload',
    signal,
    emitChunks: (c) => chunks.push(c),
  }
  const deps: OcrDeps = {
    streamPdf: vi.fn(async (_file, onPage) => {
      let characters = 0
      for (const page of pages) {
        await onPage({ ...page, models })
        characters += page.text.length
      }
      return { characters, complete: true, models }
    }),
    save: vi.fn(async (input) => ({ chunks: [{ id: `c${input.pageNum}`, content: input.text }] })),
    retry: { retries: 2, delayMs: 0 },
    onPageLost: vi.fn(),
    recordComplete: vi.fn(async () => {}),
    ...overrides,
  }
  return { run, deps, chunks }
}

const pages: Page[] = [
  { pageNum: 1, text: 'first page' },
  { pageNum: 2, text: 'second page' },
]

describe('ocrFeature', () => {
  it('applies only to a PDF the metadata step found no text in', () => {
    const target = { itemId: 'i1', file: pdf() }
    expect(ocrFeature.appliesTo({ ...target, needsOcr: true })).toBe(true)
    expect(ocrFeature.appliesTo({ ...target, needsOcr: false })).toBe(false)
  })
  it('is switched by "Read PDFs for search" and has no button', () => {
    expect(ocrFeature.gate).toBe('index')
    expect(ocrFeature.manual).toBeUndefined()
  })
})

describe('runOcr', () => {
  it('saves each page, hands out its passages, ends transcribed with the counts', async () => {
    const { run, deps, chunks } = setup(pages)
    expect(await runOcr(run, deps)).toEqual({
      outcome: 'transcribed',
      data: { characters: 21, pagesSaved: 2, pagesLost: 0 },
    })
    expect(deps.save).toHaveBeenNthCalledWith(1, { itemId: 'i1', pageNum: 1, text: 'first page', models }, run.signal)
    expect(deps.save).toHaveBeenNthCalledWith(2, { itemId: 'i1', pageNum: 2, text: 'second page', models }, run.signal)
    expect(chunks).toEqual([[{ id: 'c1', content: 'first page' }], [{ id: 'c2', content: 'second page' }]])
  })

  it('records the document as fully read, once, after the last page', async () => {
    const { run, deps } = setup(pages)
    await runOcr(run, deps)
    expect(deps.recordComplete).toHaveBeenCalledExactlyOnceWith('i1', models, run.signal)
  })

  it('records a scan with no text in it too, so it is not read again', async () => {
    const { run, deps } = setup([])
    await runOcr(run, deps)
    expect(deps.recordComplete).toHaveBeenCalledOnce()
  })

  it('leaves the document partial when a page was unread, lost or the run stopped', async () => {
    const unread = setup(pages, { streamPdf: vi.fn(async () => ({ characters: 0, complete: false, models })) })
    await runOcr(unread.run, unread.deps)
    expect(unread.deps.recordComplete).not.toHaveBeenCalled()

    const lost = setup(pages, { save: vi.fn().mockRejectedValue(new Error('500')) })
    await runOcr(lost.run, lost.deps)
    expect(lost.deps.recordComplete).not.toHaveBeenCalled()

    const stopped = setup(pages, {}, AbortSignal.abort())
    await runOcr(stopped.run, stopped.deps)
    expect(stopped.deps.recordComplete).not.toHaveBeenCalled()
  })

  it('hands out nothing for a page the server cut no passages from', async () => {
    const { run, deps, chunks } = setup(pages, { save: vi.fn(async () => ({ chunks: [] })) })
    expect((await runOcr(run, deps)).outcome).toBe('transcribed')
    expect(chunks).toEqual([])
  })

  it('retries a failed save and keeps the page', async () => {
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error('503'))
      .mockResolvedValue({ chunks: [] })
    const { run, deps } = setup([pages[0]], { save })
    expect(await runOcr(run, deps)).toMatchObject({ outcome: 'transcribed', data: { pagesSaved: 1, pagesLost: 0 } })
    expect(save).toHaveBeenCalledTimes(2)
  })

  it('keeps reading after a page cannot be saved, reports it, ends partial', async () => {
    const save = vi.fn(async (input: { pageNum: number }) => {
      if (input.pageNum === 1) throw new Error('500')
      return { chunks: [] }
    })
    const { run, deps } = setup(pages, { save })
    expect(await runOcr(run, deps)).toMatchObject({
      outcome: 'partial',
      data: { pagesSaved: 1, pagesLost: 1 },
    })
    expect(deps.onPageLost).toHaveBeenCalledOnce()
    expect(deps.onPageLost).toHaveBeenCalledWith('i1', 1, expect.any(Error))
  })

  it('throws when the engine breaks, so the runner ends the job failed', async () => {
    const { run, deps } = setup(pages, {
      streamPdf: vi.fn(async () => {
        throw new Error('no WebGPU')
      }),
    })
    await expect(runOcr(run, deps)).rejects.toThrow('no WebGPU')
    expect(deps.save).not.toHaveBeenCalled()
  })

  it('saves nothing and ends skipped once the run is aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const { run, deps } = setup(pages, {}, controller.signal)
    expect((await runOcr(run, deps)).outcome).toBe('skipped')
    expect(deps.save).not.toHaveBeenCalled()
  })
})
