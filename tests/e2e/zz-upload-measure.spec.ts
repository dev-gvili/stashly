/**
 * TEMPORARY, removed before the merge: times a large upload and how soon its
 * files can be found by meaning. 100 real source files and one 120 MB file over
 * a 20 Mbit/s uplink, the real embedding model on Chromium's software WebGPU.
 */
import { execSync } from 'node:child_process'
import { basename } from 'node:path'
import { chromium, test } from '@playwright/test'
import { TEST_USER_ID } from './constants'
import { sessionFile } from './global-setup'
import { createEmptyFolder } from './helpers/thumbnail-machine'
import { UploadPage } from './pages/upload.page'

const RUNS = 2
const FILES = 100
const BIG_MB = 120
const UPLINK_BYTES = 2_500_000

const files = execSync(
  `find app docs scripts server \\( -name '*.ts' -o -name '*.md' -o -name '*.css' \\) -size +1c -not -path '*prisma*' -printf '%s %p\\n' | awk '$1>=700 && $1<=2600' | sort -k2`,
  { encoding: 'utf8' }
)
  .trim()
  .split('\n')
  .map((line) => line.slice(line.indexOf(' ') + 1))
  .slice(0, FILES)

test.describe.configure({ mode: 'serial', timeout: 14 * 60_000 })

for (let run = 1; run <= RUNS; run++) {
  test(`measure ${run}`, async ({}, testInfo) => {
    const browser = await chromium.launch({
      channel: 'chromium',
      args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'],
    })
    const context = await browser.newContext({
      baseURL: 'http://localhost',
      storageState: sessionFile(testInfo.parallelIndex),
    })
    const page = await context.newPage()
    page.on('console', (m) => {
      if (/indexing|embed|webgpu|device/i.test(m.text())) console.log(`[page ${m.type()}] ${m.text().slice(0, 300)}`)
    })
    const upload = new UploadPage(page)
    const folderId = await createEmptyFolder(page, `e2e-upload-measure-${Date.now()}`)
    await upload.gotoFolder(TEST_USER_ID, folderId)
    console.log('adapter', await page.evaluate(async () => {
      const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<{ info?: { vendor: string; architecture: string; description: string } } | null> } }).gpu
      const info = (await gpu?.requestAdapter())?.info
      return info ? `${info.vendor} ${info.architecture} ${info.description}` : 'none'
    }))

    const times: Record<string, number[]> = { row: [], metadata: [], vectors: [], refused: [] }
    let t0 = 0
    let chunks = 0
    page.on('response', (response) => {
      const request = response.request()
      if (request.method() !== 'POST' || !request.url().endsWith('/api/items')) return
      const body = request.postData() ?? ''
      const kind = body.includes('create_upload_item') ? 'row' : body.includes('save_media_metadata') ? 'metadata' : body.includes('save_search_chunk_embeddings') ? 'vectors' : null
      if (!kind) return
      times[response.ok() ? kind : 'refused']!.push((Date.now() - t0) / 1000)
      if (kind === 'vectors') chunks += body.split('chunkId').length - 1
    })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.enable')
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: UPLINK_BYTES })

    await upload.dropFilesFromDisk(files.slice(0, 1).map((path) => ({ path, name: `warm-${basename(path)}`, type: 'text/plain' })))
    await test.expect.poll(() => times.vectors!.length, { timeout: 5 * 60_000 }).toBe(1)
    console.log('model loaded and first file read')
    for (const list of Object.values(times)) list.length = 0
    chunks = 0

    const { readFileSync } = await import('node:fs')
    const payload = files.map((path, i) => ({ name: `${i}-${basename(path)}`, text: readFileSync(path, 'utf8') }))
    await upload.openPanel()
    t0 = Date.now()
    await page.evaluate(
      ({ payload, bigMB }) => {
        const data = new DataTransfer()
        const big = new Uint8Array(bigMB * 1_000_000)
        for (let i = 0; i < big.length; i += 65_536) crypto.getRandomValues(big.subarray(i, Math.min(i + 65_536, big.length)))
        data.items.add(new File([big], 'big.bin', { type: 'application/octet-stream' }))
        for (const { name, text } of payload) data.items.add(new File([text], name, { type: 'text/plain' }))
        document.querySelector('[data-testid="upload-drop-area"]')!.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }))
      },
      { payload, bigMB: BIG_MB }
    )
    await test.expect.poll(() => times.row!.length, { timeout: 5 * 60_000, intervals: [500] }).toBe(FILES + 1)
    await test.expect.poll(() => times.vectors!.length, { timeout: 8 * 60_000, intervals: [1000] }).toBeGreaterThanOrEqual(times.metadata!.length).catch(() => {})
    const lastRow = Math.max(...times.row!)
    const during = (list: number[]) => list.filter((t) => t <= lastRow).length
    console.log(
      `MEASURE ${JSON.stringify({
        run,
        rows: times.row!.length,
        row100: times.row![99],
        lastRow,
        metadata: times.metadata!.length,
        metadataByLastRow: during(times.metadata!),
        lastMetadata: times.metadata!.at(-1),
        vectors: times.vectors!.length,
        chunks,
        vectorsByLastRow: during(times.vectors!),
        firstVector: times.vectors![0],
        vector50: times.vectors![49],
        lastVector: times.vectors!.at(-1),
        refused: times.refused!.length,
      })}`
    )
    await browser.close()
  })
}
