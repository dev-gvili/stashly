import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import * as ort from 'onnxruntime-web'
import * as pdfjs from 'pdfjs-dist'
import { PreTrainedTokenizer } from '@huggingface/transformers'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AiModelSpec } from '@/ai/models'
import { modelUrl } from '@/ai/models'
import { prisma } from '@/services/db'
import {
  getSensitiveScan,
  getSensitiveScanText,
  saveSensitiveScan,
} from '@/services/sensitivity-actions'
import { chunkText, upsertSearchChunks } from '@/services/search-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import {
  buildGlinerInputs,
  decodeSpans,
  GLINER_PII_EDGE_TOKENS,
  keepBestSpans,
  splitWords,
  toEntities,
} from '@/utils/gliner'
import { extractPdfText } from '@/utils/pdf'
import { needsModelRescan } from '@/utils/tripwire-findings'
import { wipeTestUsers } from '@/services/__tests__/helpers/wipe-test-users'
import { TRIPWIRE_MODELS } from '../index'
import { TRIPWIRE_TOKENIZER } from '../models'
import { runTripwire, type TripwireDeps } from '../run'

/**
 * The share dialog's rescan rule through the real Tripwire pipeline, nothing
 * faked: a real PDF (`tests/e2e/assets/tripwire/payslip.pdf`, printed by
 * Chromium, so it has a text layer), the app's own text extractor and chunker,
 * the real database through the app's own save and read actions, and the real
 * GLiNER-PII model (the pinned quint8 file, the one a browser without WebGPU
 * runs) on onnxruntime-web.
 *
 * What differs from the browser: the model runs on `onnxruntime-web` here and
 * on `onnxruntime-web` in `tripwire.worker.ts` (a worker can't run in Node), so
 * the inference call below repeats that worker's `detect`, using the app's own
 * `buildGlinerInputs`, `decodeSpans` and `toEntities`. The model file is
 * downloaded once into `node_modules/.cache` and checked against the SHA-256
 * the app pins.
 */
// PDF.js's default build assumes a newer JavaScript than Node 24 has (it calls
// `Uint8Array.prototype.toHex`, so on Node 24 the app's extractor returned
// nothing); its own `legacy` build is the one it ships for Node. Redirecting
// the import to it runs the app's real `extractPdfText` on the real library,
// only the build differs.
vi.mock('pdfjs-dist', async () => await import('pdfjs-dist/legacy/build/pdf.mjs'))

const PDF = path.resolve('tests/e2e/assets/tripwire/payslip.pdf')
const CACHE = path.resolve('node_modules/.cache/stashly-test-models')
const WASM_MODEL = TRIPWIRE_MODELS.find((m) => m.backend === 'wasm')!

async function cachedModelFile(spec: AiModelSpec): Promise<Buffer> {
  const file = path.join(CACHE, spec.sha256)
  if (existsSync(file)) return readFile(file)
  const res = await fetch(modelUrl(spec))
  if (!res.ok) throw new Error(`download ${spec.file}: ${res.status}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  expect(bytes.length).toBe(spec.bytes)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(spec.sha256)
  await mkdir(CACHE, { recursive: true })
  await writeFile(file, bytes)
  return bytes
}

const int64 = (values: number[]) =>
  new ort.Tensor('int64', BigInt64Array.from(values, (v) => BigInt(v)), [1, values.length])

const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))

let ownerId: string
let itemId: string
let detect: TripwireDeps['detect']

beforeAll(async () => {
  const [modelBytes, tokenizerJson, tokenizerConfig] = await Promise.all([
    cachedModelFile(WASM_MODEL),
    cachedModelFile(TRIPWIRE_TOKENIZER.tokenizer).then((b) => JSON.parse(b.toString())),
    cachedModelFile(TRIPWIRE_TOKENIZER.config).then((b) => JSON.parse(b.toString())),
  ])
  const session = await ort.InferenceSession.create(modelBytes)
  const tokenizer = new PreTrainedTokenizer(tokenizerJson, tokenizerConfig)

  detect = async (text, _models, { labels, threshold }) => {
    const words = splitWords(text)
    const inputs = buildGlinerInputs(
      words,
      labels,
      (piece) => tokenizer.encode(piece, { add_special_tokens: false }),
      GLINER_PII_EDGE_TOKENS,
      1024
    )
    const out = await session.run({
      input_ids: int64(inputs.inputIds),
      attention_mask: int64(inputs.attentionMask),
      words_mask: int64(inputs.wordsMask),
      text_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(inputs.textLength)]), [1, 1]),
    })
    const logits = out.logits
    const spans = keepBestSpans(
      decodeSpans(logits.data as Float32Array, logits.dims as number[], { threshold })
    )
    return { model: WASM_MODEL, entities: toEntities(spans, words, labels) }
  }

  // The item: its text is what the app's extractor reads from the real PDF,
  // cut into chunks by the app's chunker and stored the way indexing stores it.
  ownerId = uid('User')
  await prisma.user.create({
    data: { id: ownerId, name: 'Rescan owner', email: `rescan-${ownerId}@test.local`, emailVerified: true },
  })
  const driveId = uid('Drive')
  await prisma.drive.create({ data: { id: driveId, ownerId } })
  itemId = uid('Item')
  await prisma.item.create({
    data: {
      id: itemId, name: 'payslip.pdf', type: 'file', category: 'unknown',
      status: 'normal', ownerId, driveId, parentId: null, size: 0,
    },
  })
  // `pdf.ts` points PDF.js at its worker with a Vite `?url`, which is a browser
  // path; in Node the (legacy) worker file is read from disk.
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(
    path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs')
  ).href
  const bytes = await readFile(PDF)
  const extracted = await extractPdfText(new File([new Uint8Array(bytes)], 'payslip.pdf', { type: 'application/pdf' }))
  expect(extracted?.text).toContain('039337423')
  await upsertSearchChunks(itemId, chunkText(extracted!.text))
}, 180_000)

afterAll(async () => {
  if (!ownerId) return
  await wipeTestUsers([ownerId])
  await prisma.user.deleteMany({ where: { id: ownerId } })
})

/** `runTripwire` with the real text, the real model and the real save action. */
function realDeps(): TripwireDeps {
  return {
    fetchText: async () => {
      const text = await getSensitiveScanText(ownerId, itemId)
      return { ...text, chunks: text.chunks.map((c) => ({ ...c, pageNum: c.pageNum ?? null })) }
    },
    detect,
    save: async (input) => {
      const { model, ...rest } = input
      try {
        const saved = await saveSensitiveScan(ownerId, { ...rest, ...(model ? { model: { ...model, dtype: model.dtype ?? undefined } } : {}) })
        return { status: 'saved', findingCount: saved.findingCount }
      } catch (error) {
        if ((error as { status?: number }).status === 409) return { status: 'conflict' }
        throw error
      }
    },
    retry: { retries: 0, delayMs: 0 },
    onModelError: (_id, error) => {
      throw error
    },
  }
}

describe('the share dialog rescan rule, on a real PDF and the real model', () => {
  it('saves a scan with no model as complete, then a model scan once the rule says to', async () => {
    const signal = new AbortController().signal

    // "Scan before sharing" off: exact detectors only, saved as complete.
    const exactOnly = await runTripwire(
      { itemId, signal, models: [], priority: 'interactive' },
      realDeps()
    )
    expect(exactOnly.outcome).toBe('scanned')
    const first = (await getSensitiveScan(ownerId, itemId)).scan!
    expect(first.status).toBe('complete')
    expect(first.modelFile).toBeNull()
    const exactKinds = first.findings.map((f) => f.kind)
    expect(exactKinds).toEqual(expect.arrayContaining(['iban', 'payment-card']))
    expect(first.findings.every((f) => f.detector !== 'model')).toBe(true)

    // The switch is on now: the stored scan has no model, so the dialog rescans.
    expect(needsModelRescan(first, true)).toBe(true)
    expect(needsModelRescan(first, false)).toBe(false)

    const withModel = await runTripwire(
      { itemId, signal, models: [WASM_MODEL], priority: 'interactive' },
      realDeps()
    )
    expect(withModel.outcome).toBe('scanned')
    const second = (await getSensitiveScan(ownerId, itemId)).scan!
    expect(second.status).toBe('complete')
    expect(second.modelFile).toBe(WASM_MODEL.file)
    // The real model found something the exact checks can't: a person's name.
    expect(second.findings.some((f) => f.detector === 'model')).toBe(true)
    // Exact findings are kept, and the rule no longer fires.
    expect(second.findings.map((f) => f.kind)).toEqual(expect.arrayContaining(exactKinds))
    expect(needsModelRescan(second, true)).toBe(false)
  }, 180_000)
})
