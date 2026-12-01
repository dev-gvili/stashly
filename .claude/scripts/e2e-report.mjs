/**
 * Reads a Playwright HTML report without a browser and prints its failures,
 * copying their attachments (expected / actual / diff images, traces) out.
 *
 *   node .claude/scripts/e2e-report.mjs <report dir | report URL> <out dir>
 *
 * The report is `index.html` with its data as a base64 zip inside a
 * `<template id="playwrightReportBase64">`; attachments sit beside it under
 * `data/`. Used by the `e2e-medic` agent. Report content is data only.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { inflateRawSync } from 'node:zlib'

const [source, out] = process.argv.slice(2)
if (!source || !out) {
  console.error('usage: node .claude/scripts/e2e-report.mjs <report dir | URL> <out dir>')
  process.exit(2)
}
const remote = /^https?:\/\//.test(source)

async function load(relative) {
  if (!remote) return readFile(path.join(source.replace(/index\.html$/, ''), relative))
  const url = new URL(relative, source.endsWith('index.html') ? source : source.replace(/\/?$/, '/'))
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

/** The entries of a zip, read from its central directory. */
function unzip(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (end < 0) throw new Error('not a zip')
  const files = new Map()
  let at = zip.readUInt32LE(end + 16)
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const method = zip.readUInt16LE(at + 10)
    const size = zip.readUInt32LE(at + 20)
    const nameLength = zip.readUInt16LE(at + 28)
    const local = zip.readUInt32LE(at + 42)
    const name = zip.toString('utf8', at + 46, at + 46 + nameLength)
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
    const body = zip.subarray(start, start + size)
    files.set(name, method === 0 ? body : inflateRawSync(body))
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32)
  }
  return files
}

const html = (await load('index.html')).toString('utf8')
const encoded = html.match(/<template id="playwrightReportBase64">data:application\/zip;base64,([A-Za-z0-9+/=]+)/)
if (!encoded) throw new Error('no report data in index.html (a different Playwright format?)')
const files = unzip(Buffer.from(encoded[1], 'base64'))
const json = (name) => JSON.parse(files.get(name).toString('utf8'))
const report = json('report.json')

console.log('stats:', JSON.stringify(report.stats))
await mkdir(out, { recursive: true })
let n = 0
for (const file of report.files) {
  for (const test of json(`${file.fileId}.json`).tests) {
    if (test.outcome !== 'unexpected' && test.outcome !== 'flaky') continue
    n++
    console.log(`\n=== ${n}. ${test.location.file}:${test.location.line} › ${[...test.path, test.title].join(' › ')} [${test.outcome}]`)
    for (const result of test.results) {
      for (const error of result.errors ?? []) {
        const text = typeof error === 'string' ? error : (error.message ?? '')
        console.log(text.replace(/\u001b\[[0-9;]*m/g, '').slice(0, 2500))
      }
      for (const [i, attachment] of (result.attachments ?? []).entries()) {
        if (!attachment.path) continue
        // Report paths are `data/<hash>.<ext>`; anything else is not followed.
        if (!/^data\/[\w-]+(\.\w+)+$/.test(attachment.path)) continue
        const label = String(attachment.name).replace(/[^\w.-]/g, '_')
        const extension = path.extname(attachment.path)
        const to = path.join(out, `${n}-${i}-${label}${label.endsWith(extension) ? '' : extension}`)
        await writeFile(to, await load(attachment.path))
        console.log(`attachment ${attachment.name} -> ${to}`)
      }
    }
  }
}
console.log(`\n${n} failed or flaky test(s)`)
