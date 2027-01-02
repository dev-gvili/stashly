// Real files on disk. `node bench/files.mjs`: files/<set>/drop/… for the sets below.
//   small  10,000 different notes of 2 to 3 KB, one in five a small JPEG
//   code   650 .ts and .tsx files in 70 folders (the app's own sources)
//   large  10,000 names for 12 different files of 4 to 20 MB of random bytes
import { execFileSync } from 'node:child_process'
import { copyFileSync, linkSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import path from 'node:path'

const root = 'bench/files'
const dir = (set, sub = '') => {
  const d = path.join(root, set, 'drop', sub)
  mkdirSync(d, { recursive: true })
  return d
}
const text = readdirSync('docs').filter((f) => f.endsWith('.md')).map((f) => readFileSync(`docs/${f}`, 'utf8')).join('\n')
mkdirSync(`${root}/photos`, { recursive: true })
const photos = Array.from({ length: 20 }, (_, i) => {
  const f = `${root}/photos/${i}.jpg`
  execFileSync('convert', ['-seed', `${i + 1}`, '-size', '480x360', 'plasma:fractal', '-quality', '60', f])
  return readFileSync(f)
})
for (const count of [100, 1000, 10000]) {
  const d = dir(`small-${count}`)
  for (let i = 0; i < count; i++) {
    const name = String(i).padStart(5, '0')
    const at = (i * 977) % (text.length - 3000)
    if (i % 5 === 4) writeFileSync(`${d}/${name}.jpg`, Buffer.concat([photos[i % 20], Buffer.from(`#${i}`)]))
    else writeFileSync(`${d}/${name}.md`, `# Note ${i}\n\n${text.slice(at, at + 2400)}`)
  }
}
const sources = execFileSync('git', ['ls-files', 'app'], { encoding: 'utf8' }).split('\n').filter((f) => /\.tsx?$/.test(f)).slice(0, 650)
for (const f of sources) copyFileSync(f, path.join(dir('code', path.dirname(f)), path.basename(f)))
mkdirSync(`${root}/large-src`, { recursive: true })
for (let i = 0; i < 12; i++) writeFileSync(`${root}/large-src/${i}`, randomBytes((4 + ((i * 5) % 17)) * 1024 * 1024))
const large = dir('large-10000')
for (let i = 0; i < 10000; i++) linkSync(`${root}/large-src/${i % 12}`, `${large}/${String(i).padStart(5, '0')}.bin`)
const some = dir('large-1000')
for (let i = 0; i < 1000; i++) linkSync(`${root}/large-src/${i % 12}`, `${some}/${String(i).padStart(5, '0')}.bin`)
console.log('files ready', sources.length, 'sources')
