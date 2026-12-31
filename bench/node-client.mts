// The upload manager itself, in Node, against the built server: no page, no browser. Quick check
// of the machine's own cost. node --import tsx bench/node-client.mts <set> [seconds]
import { readFileSync, readdirSync } from 'node:fs'
import { execFileSync, spawn } from 'node:child_process'
import path from 'node:path'
import { createActor } from 'xstate'
import { uploadMachine } from '@/machines/upload/upload.machine'
import { toMediaFile } from '@/utils/converters'

const out = console.log
console.log = () => {}
console.error = () => {}
const user = JSON.parse(execFileSync('pnpm', ['exec', 'tsx', 'bench/seed.mts', `${Date.now()}`.slice(-10)], { encoding: 'utf8' }).trim().split('\n').pop()!)
const kids = [
  spawn('node', ['bench/storage.mjs'], { stdio: 'inherit' }),
  spawn('node', ['server.js'], { env: { ...process.env, PORT: '8080', NODE_ENV: 'production' }, stdio: ['ignore', 'ignore', 'inherit'] }),
]
process.on('exit', () => kids.forEach((k) => k.kill('SIGKILL')))
for (let i = 0; i < 100; i++) {
  if (await fetch('http://localhost:8080/api/health').then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 200))
}
const real = globalThis.fetch
const bad = new Map<string, number>()
globalThis.fetch = (async (u: string, i: RequestInit = {}) => {
  const headers = new Headers(i.headers)
  if (u.startsWith('/')) {
    headers.set('cookie', `__Secure-better-auth.session_token=${user.cookie}`)
    u = `http://localhost:8080${u}`
  }
  const res = await real(u, { ...i, headers }).catch((e) => {
    bad.set(`${e} ${e.cause ?? ''} ${u}`.slice(0, 200), 1)
    throw e
  })
  if (!res.ok) bad.set(`${res.status} ${await res.clone().text()}`.slice(0, 200), 1)
  return res
}) as typeof fetch

const set = process.argv[2]!
const dir = `bench/files/${set}/drop`
const names = readdirSync(dir)
const manager = createActor(uploadMachine).start()
manager.send({ type: 'upload.config', config: { user: { ...user, name: 'Bench', email: 'bench@example.com', bucket: `bench-${user.id.slice(4, 14)}`, subscriptionId: 'sub_x', storagePlanId: 'splan_ci_free', emailVerified: true, createdAt: new Date(), updatedAt: new Date() } } } as never)
manager.subscribe((s) => { for (const f of s.context.mediaFiles.values()) if (f.error) bad.set(String(f.error).slice(0,200), 1) })
let rows = 0
let worst = 0
let last = performance.now()
const beat = setInterval(() => {
  worst = Math.max(worst, performance.now() - last)
  last = performance.now()
}, 5)
manager.on('items.created', () => rows++)
const t = performance.now()
for (const name of names) {
  const file = new File([readFileSync(path.join(dir, name))], name, { type: name.endsWith('.jpg') ? 'image/jpeg' : 'text/markdown' })
  manager.send({ type: 'upload.add', mediaFile: toMediaFile(file, user.rootId), skipQuotaCheck: true } as never)
}
const added = performance.now() - t
const until = Date.now() + Number(process.argv[3] ?? 60) * 1000
while (rows < names.length && Date.now() < until) await new Promise((r) => setTimeout(r, 50))
clearInterval(beat)
out(JSON.stringify({ set, addedMs: Math.round(added), rows, totalS: +((performance.now() - t) / 1000).toFixed(1), worstStallMs: Math.round(worst), bad: [...bad.keys()].slice(0, 3) }))
process.exit(0)
