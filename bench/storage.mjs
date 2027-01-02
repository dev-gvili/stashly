// Object storage that counts bytes and drops them, behind a line of a set speed.
import http from 'node:http'
import net from 'node:net'

const LATENCY = 40
const RATE = Number(process.env.LINE_MBIT || 0) * 125_000 || Infinity
const objects = new Map()
const uploads = new Map()
let next = 1
let puts = 0
let firstPut = null

http
  .createServer((q, r) => {
    const url = new URL(q.url, 'http://x')
    const key = decodeURIComponent(url.pathname)
    const id = url.searchParams.get('uploadId')
    let size = 0
    q.on('data', (d) => (size += d.length))
    q.on('end', () =>
      setTimeout(() => {
        r.setHeader('access-control-allow-origin', '*')
        r.setHeader('access-control-allow-methods', '*')
        r.setHeader('access-control-allow-headers', '*')
        r.setHeader('access-control-expose-headers', 'ETag')
        if (q.method === 'POST' && url.searchParams.has('uploads')) {
          const uploadId = `u${next++}`
          uploads.set(uploadId, 0)
          r.setHeader('content-type', 'application/xml')
          return r.end(`<?xml version="1.0"?><InitiateMultipartUploadResult><Bucket>${key.split('/')[1]}</Bucket><Key>${key.split('/').slice(2).join('/')}</Key><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`)
        }
        if (q.method === 'PUT' && url.searchParams.has('partNumber')) {
          uploads.set(id, (uploads.get(id) ?? 0) + size)
          puts++
          firstPut ??= Date.now()
          r.setHeader('etag', `"${'a'.repeat(32)}"`)
          return r.end()
        }
        if (q.method === 'POST' && id) {
          objects.set(key, uploads.get(id) ?? 0)
          uploads.delete(id)
          r.setHeader('content-type', 'application/xml')
          return r.end(`<?xml version="1.0"?><CompleteMultipartUploadResult><Bucket>${key.split('/')[1]}</Bucket><Key>${key.split('/').slice(2).join('/')}</Key><ETag>"${'b'.repeat(32)}-1"</ETag></CompleteMultipartUploadResult>`)
        }
        if (q.method === 'HEAD') {
          if (!objects.has(key)) r.statusCode = 404
          else {
            r.setHeader('content-length', objects.get(key))
            r.setHeader('etag', `"${'b'.repeat(32)}-1"`)
          }
          return r.end()
        }
        r.statusCode = 204
        r.end()
      }, LATENCY)
    )
  })
  .listen(9100, '127.0.0.1')

// One bucket of tokens for every byte sent to storage.
let sent = 0
let firstByte = null
let tokens = 0
let last = performance.now()
const queue = []
if (RATE !== Infinity)
  setInterval(() => {
    const now = performance.now()
    tokens = Math.min(tokens + ((now - last) / 1000) * RATE, RATE * 0.05)
    last = now
    while (queue.length && tokens > 0) {
      const job = queue.shift()
      tokens -= job.size
      job.go()
    }
  }, 4)
net
  .createServer({ noDelay: true }, (c) => {
    const s = net.connect({ port: 9100, host: '127.0.0.1', noDelay: true })
    c.on('error', () => s.destroy())
    s.on('error', () => c.destroy())
    s.pipe(c)
    c.on('data', (d) => {
      sent += d.length
      firstByte ??= Date.now()
      if (RATE === Infinity) {
        if (!s.write(d)) {
          c.pause()
          s.once('drain', () => c.resume())
        }
        return
      }
      c.pause()
      queue.push({ size: d.length, go: () => (s.write(d), c.resume()) })
    })
    c.on('end', () => s.end())
  })
  .listen(9201, '127.0.0.1')

http
  .createServer((_, r) => r.end(JSON.stringify({ sent, puts, firstPut, firstByte, objects: objects.size })))
  .listen(9202, '127.0.0.1')
