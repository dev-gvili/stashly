/**
 * The browser half of the weak-device test (`run.ts`). It calls the app's own
 * client of One Space's text model, so the batch sizes, the queue, the pinned
 * download and the worker are the ones people would get.
 *
 * Every finished step is sent at once: a crash keeps what was measured before it.
 */
import { aiBudgetMB, detectAiDevice, learnedGpuBudgetMB, storedGpuMemoryGB } from '@/ai/capabilities'
import { spaceBatchFor } from '@/utils/space'
import { embedSpacePassages, embedSpaceQuery } from '@/workers/space-text.ai'
import fixture from '../../app/.server/__tests__/fixtures/space-text.json'

/** The app's passage size. */
const PASSAGE_CHARS = 1_500
/** A batch slower than this means a larger one could stall the whole screen. */
const TOO_SLOW_MS = 20_000

const send = (step: string, data: object) =>
  fetch('/report', { method: 'POST', body: JSON.stringify({ step, at: Date.now(), ...data }) })

/** The fixture keeps the CPU's vectors as base64 float32. */
const decode = (text: string) => new Float32Array(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer)

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!
    aa += a[i]! ** 2
    bb += b[i]! ** 2
  }
  return dot / Math.sqrt(aa * bb)
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!

async function timed<T>(work: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now()
  const result = await work()
  return [result, Math.round(performance.now() - start)]
}

/** `count` passages of the app's size, cut from the fixture's real Hebrew text. */
function longPassages(count: number): string[] {
  const text = fixture.he.map((passage) => passage.text).join(' ')
  const step = Math.floor((text.length - PASSAGE_CHARS) / Math.max(count - 1, 1))
  return Array.from({ length: count }, (_, i) => text.slice(i * step, i * step + PASSAGE_CHARS))
}

/** The first visit downloads and checks the model; the reload starts it from the stored files. */
async function download() {
  const [, ms] = await timed(() => embedSpaceQuery(fixture.queries[0]!.text))
  await send('download, start and first search', { ms })
  location.search = '?measure'
}

async function measure() {
  const device = await detectAiDevice()
  const budgetMB = aiBudgetMB(device, storedGpuMemoryGB(), learnedGpuBudgetMB(device))
  const batch = spaceBatchFor(budgetMB)

  const [, startMs] = await timed(() => embedSpaceQuery(fixture.queries[0]!.text))
  await send('start from stored files and first search', { ms: startMs })

  const searchMs: number[] = []
  const searchMatch: number[] = []
  for (const query of fixture.queries) {
    const [vector, ms] = await timed(() => embedSpaceQuery(query.text))
    searchMs.push(ms)
    searchMatch.push(cosine(vector, decode(query.vector)))
  }
  await send('searches', {
    count: searchMs.length,
    medianMs: median(searchMs),
    slowestMs: Math.max(...searchMs),
    lowestMatchWithCpu: Math.min(...searchMatch),
  })

  const known = fixture.he.slice(0, 4)
  const passageMatch: number[] = []
  for (const { text, vector } of known) passageMatch.push(cosine((await embedSpacePassages([text]))[0]!, decode(vector)))
  await send('passages checked', { count: known.length, lowestMatchWithCpu: Math.min(...passageMatch) })

  // Small first, and never more than the app would choose here.
  for (const size of [1, 4, 8, 16].filter((size) => size <= batch.size)) {
    const passages = longPassages(size)
    const [, firstMs] = await timed(() => embedSpacePassages(passages))
    await send(`read ${size} at once, first time`, { ms: firstMs })
    if (firstMs > TOO_SLOW_MS) {
      await send('stopped', { reason: `${size} at once took over ${TOO_SLOW_MS / 1000} s, so no larger batch was tried` })
      break
    }
    const again: number[] = []
    for (let i = 0; i < 3; i++) again.push((await timed(() => embedSpacePassages(passages)))[1])
    await send(`read ${size} at once`, { medianMs: median(again), msPerPassage: Math.round(median(again) / size) })
  }
  await send('done', {})
}

async function main() {
  const device = await detectAiDevice()
  if (location.search === '') {
    const batch = spaceBatchFor(aiBudgetMB(device, storedGpuMemoryGB(), learnedGpuBudgetMB(device)))
    await send('device', { device, browser: navigator.userAgent, appBatch: batch })
  }
  if (!device.webgpu) return send('failed', { error: 'This browser has no WebGPU here' })
  await (location.search === '' ? download() : measure())
}

main().catch((err) => send('failed', { error: err instanceof Error ? err.message : String(err) }))
