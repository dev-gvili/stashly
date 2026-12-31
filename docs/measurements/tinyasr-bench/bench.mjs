// The app's own speech worker in a real Chromium: words wrong, speed, and the
// page's longest stall. No server, database or storage of the app is used.
//
//   node docs/measurements/tinyasr-bench/bench.mjs <clips folder> <clip>...
//
//   --chrome=<path>   a browser other than Playwright's own
//   --models=<dir>    serve the Hugging Face files from here instead (checked by SHA-256 all the same)
//   --resume          cut each clip after every bite and go on from there: are words lost or doubled?
//   --slow=4          slow the page's processor this many times (the worker isn't slowed)
//
// The clips folder holds the recordings and a clips.json with what is said in
// them: { "he": { "text": "…" } }. A clip not listed there is timed, not scored.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { wer } from './wer.mjs'

const flags = Object.fromEntries(
  process.argv
    .filter((a) => a.startsWith('--'))
    .map((a) => a.slice(2).split('='))
)
const [folder, ...clips] = process.argv
  .slice(2)
  .filter((a) => !a.startsWith('--'))
const root = path.resolve(import.meta.dirname, '../../..')
const said = JSON.parse(readFileSync(path.join(folder, 'clips.json'), 'utf8'))

/** Memory of the browser's largest process, the page's own with its workers. */
const rss = () =>
  Math.max(
    0,
    ...readdirSync('/proc')
      .filter((pid) => /^\d+$/.test(pid))
      .map((pid) => {
        try {
          if (
            !readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(
              'type=renderer'
            )
          )
            return 0
          return (
            Number(
              /VmRSS:\s+(\d+)/.exec(
                readFileSync(`/proc/${pid}/status`, 'utf8')
              )[1]
            ) / 1024
          )
        } catch {
          return 0
        }
      })
  )

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  resolve: { tsconfigPaths: true },
  // Without watching: an edit saved meanwhile would reload the page and end a long run.
  server: { port: 0, host: 'localhost', hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  plugins: [
    {
      name: 'clips',
      configureServer: ({ middlewares }) =>
        void middlewares.use('/clips', (req, res) =>
          res.end(readFileSync(path.join(folder, path.basename(req.url))))
        ),
    },
  ],
})
await server.listen()
const browser = await chromium.launch({ executablePath: flags.chrome })
try {
  const context = await browser.newContext()
  if (flags.models)
    await context.route('https://huggingface.co/**', (route) => {
      const file = path.join(
        flags.models,
        route.request().url().split('/').slice(7).join('/')
      )
      return existsSync(file)
        ? route.fulfill({
            body: readFileSync(file),
            headers: { 'access-control-allow-origin': '*' },
          })
        : route.abort()
    })
  const page = await context.newPage()
  page.on('pageerror', (error) => console.error('page:', error.message))
  page.on(
    'console',
    (message) =>
      message.type() === 'error' && console.error('console:', message.text())
  )
  await page.goto(
    `${server.resolvedUrls.local[0]}docs/measurements/tinyasr-bench/page.html`
  )
  await page.waitForFunction('window.ready')
  if (flags.slow)
    await (
      await context.newCDPSession(page)
    ).send('Emulation.setCPUThrottlingRate', { rate: Number(flags.slow) })
  console.log('IDLE', JSON.stringify(await page.evaluate('window.idle(5000)')))
  for (const clip of clips) {
    const file = readdirSync(folder).find(
      (name) => name !== 'clips.json' && path.parse(name).name === clip
    )
    if ('resume' in flags) {
      const { text, end, cuts } = await page.evaluate(
        (name) => window.resumed(name),
        file
      )
      const score = (t) => (said[clip] ? wer(said[clip].text, t) : null)
      console.log(
        'WHOLE',
        JSON.stringify({ clip, end, wrongIn100: score(text) })
      )
      for (const cut of cuts)
        console.log(
          'RESUMED',
          JSON.stringify({
            clip,
            from: +cut.from.toFixed(2),
            firstAt: cut.firstAt,
            end: cut.end,
            wrongIn100: score(cut.text),
            otherWordsThanWhole: wer(text, cut.text),
            around: cut.around,
          })
        )
      continue
    }
    let peak = 0
    const watch = setInterval(() => (peak = Math.max(peak, rss())), 500)
    const run = await page.evaluate((name) => window.run(name), file)
    clearInterval(watch)
    const { text, bites, result, stall, ms } = run
    const score = said[clip] ? wer(said[clip].text, text) : null
    console.log(
      'CLIP',
      JSON.stringify({
        clip,
        MB: +(statSync(path.join(folder, file)).size / 1e6).toFixed(1),
        ...result,
        wrongIn100: score,
        words: run.words,
        s: +(ms / 1000).toFixed(1),
        timesRealTime: +(result.seconds / (ms / 1000)).toFixed(1),
        firstWordsS: +(run.firstWords / 1000).toFixed(1),
        longestBiteS: Math.max(...bites.map((b) => b.ms)) / 1000,
        stall: {
          ...stall,
          frame: Math.round(stall.frame),
          timer: Math.round(stall.timer),
        },
        peakMB: Math.round(peak),
      })
    )
    if ('text' in flags) console.log(text)
  }
} finally {
  await browser.close()
  await server.close()
}
