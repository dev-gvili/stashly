/**
 * Earmark's model test page (plan v2, phase 0). Dev only: the loader answers
 * 404 in production.
 *
 * Add a few labelled clips, describe what is in each in English and Hebrew,
 * and run each candidate in turn. Each run happens in its own worker
 * (`earmark-bench.worker.ts`), which ends after the run so the GPU memory is
 * freed before the next candidate. Browsers report no GPU memory, so the
 * worker counts the WebGPU buffers it allocates; the operating system's GPU
 * monitor (Windows: Task Manager → Performance → GPU → Dedicated GPU memory)
 * can be typed in as well, for what the driver adds.
 *
 * Optionally, each Hebrew query is translated to English by one or both
 * translators first; every candidate then searches with those translations
 * too, scored as their own language.
 *
 * "Copy results" puts everything measured on the clipboard as JSON.
 */
import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  BENCH_CANDIDATES,
  BENCH_TRANSLATORS,
  uniqueBenchFiles,
  type BenchCandidateId,
  type BenchTranslatorId,
} from '@/ai/features/earmark/bench-models'
import type {
  BenchQuery,
  BenchRequest,
  BenchResponse,
  BenchResult,
  TranslateRequest,
  TranslationResult,
} from '@/workers/earmark-bench.worker'

export function loader() {
  if (process.env.NODE_ENV === 'production') throw new Response('Not found', { status: 404 })
  return null
}

export const meta = () => [{ title: 'Earmark model test' }]

const WINDOW_SECONDS = 10
const HOP_SECONDS = 5
/** Clips are decoded whole here; streaming is phase 2. Longer clips are refused. */
const MAX_CLIP_SECONDS = 600

/**
 * Queries for the six CC0 test clips, keyed by Freesound sound id, so that a
 * clip dropped in from the list gets its descriptions without retyping them.
 */
const KNOWN_CLIPS: Record<string, { english: string; hebrew: string }> = {
  '274471': { english: 'a dog barking', hebrew: 'כלב נובח' },
  '371302': { english: 'a baby laughing', hebrew: 'תינוק צוחק' },
  '630424': { english: 'heavy rain', hebrew: 'גשם כבד' },
  '440870': { english: 'a doorbell ringing', hebrew: 'צלצול בדלת' },
  '203368': { english: 'glass breaking', hebrew: 'זכוכית נשברת' },
  '462362': { english: 'people clapping', hebrew: 'מחיאות כפיים' },
}

/**
 * Public-domain clips from Wikimedia Commons (PDSounds collection), keyed by
 * their Commons title without the extension, in lower case.
 */
const COMMONS_CLIPS: Record<string, { english: string; hebrew: string }> = {
  'church bells - leverkusen, 2007': { english: 'church bells ringing', hebrew: 'פעמוני כנסייה מצלצלים' },
  'american police siren i': { english: 'a police siren', hebrew: 'סירנה של משטרה' },
  'typing medium speed': { english: 'typing on a keyboard', hebrew: 'הקלדה על מקלדת' },
  'purring cat bertie': { english: 'a cat purring', hebrew: 'חתול מגרגר' },
  'sheep bleating': { english: 'sheep bleating', hebrew: 'כבשים פועות' },
  'washing machine': { english: 'a washing machine', hebrew: 'מכונת כביסה' },
  'flushing the toilet': { english: 'a toilet flushing', hebrew: 'הורדת מים בשירותים' },
  'clock ticking': { english: 'a clock ticking', hebrew: 'שעון מתקתק' },
  'chainsaw 5': { english: 'a chainsaw', hebrew: 'מסור שרשרת' },
  'medium rooster crowing': { english: 'a rooster crowing', hebrew: 'תרנגול קורא' },
  'applause i': { english: 'people clapping', hebrew: 'מחיאות כפיים' },
  'rain against the window': { english: 'rain on a window', hebrew: 'גשם על החלון' },
}

/**
 * Freesound downloads are named `<id>__<user>__<title>`. Commons downloads keep
 * the page title, with underscores for spaces and sometimes a ` (1)` suffix.
 */
const knownQueries = (fileName: string) => {
  const freesound = KNOWN_CLIPS[/^(\d+)__/.exec(fileName)?.[1] ?? '']
  if (freesound) return freesound
  const title = fileName
    // Every audio extension, for a clip saved again under a second one ("…2007.oga.mp3")
    .replace(/(\.(?:oga|ogg|opus|flac|wav|mp3|m4a|webm|mp4))+$/i, '')
    .replace(/ \(\d+\)$/, '')
    .replaceAll('_', ' ')
    .toLowerCase()
  return COMMONS_CLIPS[title] ?? { english: '', hebrew: '' }
}

interface Clip {
  name: string
  file: File
  seconds: number
  english: string
  hebrew: string
}

interface Run {
  status: 'idle' | 'running' | 'done' | 'failed'
  stage?: string
  loaded?: number
  total?: number
  error?: string
  result?: BenchResult
  /** Typed in from the operating system's GPU monitor. */
  peakGpuMB?: number
  idleGpuMB?: number
}

interface Translation {
  status: 'running' | 'done' | 'failed'
  stage?: string
  loaded?: number
  total?: number
  error?: string
  result?: TranslationResult
}

/** What the worker answers to each kind of request. */
interface WorkerAnswers {
  result: BenchResult
  translation: TranslationResult
}

const LANGUAGE_LABELS: Record<BenchQuery['language'], string> = {
  en: 'English',
  he: 'Hebrew',
  other: 'Other',
  'opus-tc-big-he-en': 'Hebrew translated by tc-big',
  'opus-mul-en': 'Hebrew translated by mul-en',
}

/**
 * Decodes to mono at `rate`, the way transformers.js's `load_audio` does (the
 * model cards load audio with it): stereo is summed and scaled by 1/sqrt(2),
 * as FFmpeg's `-ac 1` does, and any other layout keeps its first channel. The
 * context resamples while decoding.
 */
async function decodeMono(file: File, rate: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, rate)
  const decoded = await context.decodeAudioData(await file.arrayBuffer())
  // A copy, since the samples are transferred to the worker
  if (decoded.numberOfChannels !== 2) return decoded.getChannelData(0).slice()
  const left = decoded.getChannelData(0)
  const right = decoded.getChannelData(1)
  const mono = new Float32Array(decoded.length)
  for (let i = 0; i < mono.length; i++) mono[i] = (Math.SQRT2 * (left[i]! + right[i]!)) / 2
  return mono
}

/**
 * Each clip's English and Hebrew queries, then each translator's English for
 * the Hebrew. A Hebrew query edited after translating has no translation until
 * it is translated again.
 */
function queriesOf(clips: Clip[], translations: Partial<Record<BenchTranslatorId, Translation>>): BenchQuery[] {
  const own = clips.flatMap((clip) => [
    ...(clip.english.trim() ? [{ text: clip.english.trim(), expected: clip.name, language: 'en' as const }] : []),
    ...(clip.hebrew.trim() ? [{ text: clip.hebrew.trim(), expected: clip.name, language: 'he' as const }] : []),
  ])
  const translated = BENCH_TRANSLATORS.flatMap(({ id }) => {
    const done = translations[id]?.result?.translations ?? []
    return clips.flatMap((clip) => {
      const english = done.find(({ text }) => text === clip.hebrew.trim())?.english
      return english ? [{ text: english, expected: clip.name, language: id }] : []
    })
  })
  return [...own, ...translated]
}

/** The same text from two sources (a translation that matches the English) is embedded once. */
const uniqueTexts = (queries: BenchQuery[]) => [...new Map(queries.map((query) => [query.text, query])).values()]

/** Per language: how many queries ranked their own clip first, and the mean lead over the runner-up. */
function summarize(result: BenchResult, queries: BenchQuery[], key: 'score' | 'score512' = 'score') {
  const byLanguage: Record<string, { hits: number; total: number; lead: number }> = {}
  for (const query of queries) {
    if (!query.expected) continue
    const ranked = result.scores
      .filter((score) => score.query === query.text)
      .sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1))
    const entry = (byLanguage[query.language] ??= { hits: 0, total: 0, lead: 0 })
    entry.total++
    if (ranked[0]?.clip === query.expected) {
      entry.hits++
      entry.lead += (ranked[0][key] ?? 0) - (ranked[1]?.[key] ?? 0)
    }
  }
  // With one clip there is nothing to beat, so neither hits nor lead mean anything.
  const comparable = new Set(result.scores.map((score) => score.clip)).size > 1
  return Object.entries(byLanguage).map(([language, { hits, total, lead }]) => ({
    language,
    hits,
    total,
    meanLead: comparable && hits ? lead / hits : null,
  }))
}

const median = (values: number[]) => {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]!
}

const mb = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`

export default function EarmarkBench() {
  const [clips, setClips] = useState<Clip[]>([])
  const [runs, setRuns] = useState<Partial<Record<BenchCandidateId, Run>>>({})
  const [translations, setTranslations] = useState<Partial<Record<BenchTranslatorId, Translation>>>({})
  const [copied, setCopied] = useState(false)
  const running =
    Object.values(runs).some((run) => run?.status === 'running') ||
    Object.values(translations).some((translation) => translation?.status === 'running')
  const queries = useMemo(() => queriesOf(clips, translations), [clips, translations])
  const hebrewTexts = useMemo(() => [...new Set(clips.map((clip) => clip.hebrew.trim()).filter(Boolean))], [clips])
  const worker = useRef<Worker | null>(null)
  const totalBytes = useMemo(
    () => uniqueBenchFiles([...BENCH_CANDIDATES, ...BENCH_TRANSLATORS]).reduce((sum, file) => sum + file.bytes, 0),
    []
  )

  const update = (id: BenchCandidateId, change: Partial<Run>) =>
    setRuns((current) => ({ ...current, [id]: { status: 'idle', ...current[id], ...change } }))
  const updateTranslation = (id: BenchTranslatorId, change: Partial<Translation>) =>
    setTranslations((current) => ({ ...current, [id]: { status: 'running', ...current[id], ...change } }))

  /**
   * Runs one request in a fresh worker and ends the worker after, so its
   * memory is freed before the next model loads.
   */
  async function inWorker<T extends keyof WorkerAnswers>(
    request: BenchRequest | TranslateRequest,
    transfer: Transferable[],
    answer: T,
    onProgress: (progress: { stage: string; loaded?: number; total?: number }) => void
  ): Promise<WorkerAnswers[T]> {
    const started = new Worker(new URL('../../workers/earmark-bench.worker.ts', import.meta.url), { type: 'module' })
    worker.current = started
    try {
      return await new Promise<WorkerAnswers[T]>((resolve, reject) => {
        started.onmessage = ({ data }: MessageEvent<BenchResponse>) => {
          if (data.type === 'progress') onProgress(data)
          else if (data.type === answer) resolve((data as unknown as { result: WorkerAnswers[T] }).result)
          else if (data.type === 'error') reject(new Error(data.message))
        }
        started.onerror = (event) => reject(new Error(event.message || 'The worker stopped'))
        started.postMessage(request, transfer)
      })
    } finally {
      started.terminate()
      worker.current = null
    }
  }

  async function runTranslator(id: BenchTranslatorId) {
    setCopied(false)
    updateTranslation(id, { status: 'running', stage: 'Starting', error: undefined, result: undefined })
    try {
      const result = await inWorker({ translator: id, texts: hebrewTexts }, [], 'translation', (progress) =>
        updateTranslation(id, progress)
      )
      updateTranslation(id, { status: 'done', result })
    } catch (error) {
      updateTranslation(id, { status: 'failed', error: error instanceof Error ? error.message : String(error) })
    }
  }

  async function addFiles(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      try {
        const samples = await decodeMono(file, 16_000)
        const seconds = samples.length / 16_000
        if (seconds > MAX_CLIP_SECONDS) {
          window.alert(`${file.name} is ${Math.round(seconds)} s; the test takes clips up to ${MAX_CLIP_SECONDS} s.`)
          continue
        }
        setClips((current) => [...current, { name: file.name, file, seconds, ...knownQueries(file.name) }])
      } catch (error) {
        window.alert(`${file.name} could not be decoded: ${String(error)}`)
      }
    }
  }

  async function runCandidate(id: BenchCandidateId) {
    const candidate = BENCH_CANDIDATES.find((entry) => entry.id === id)!
    setCopied(false)
    update(id, { status: 'running', stage: 'Decoding clips', error: undefined, result: undefined })
    try {
      const decoded = await Promise.all(
        clips.map(async (clip) => ({ name: clip.name, samples: await decodeMono(clip.file, candidate.sampleRate) }))
      )
      const result = await inWorker(
        { candidate: id, clips: decoded, queries: uniqueTexts(queries), windowSeconds: WINDOW_SECONDS, hopSeconds: HOP_SECONDS },
        decoded.map(({ samples }) => samples.buffer),
        'result',
        (progress) => update(id, progress)
      )
      update(id, { status: 'done', result })
    } catch (error) {
      update(id, { status: 'failed', error: error instanceof Error ? error.message : String(error) })
    }
  }

  async function copyResults() {
    const report = {
      measuredAt: new Date().toISOString(),
      windowSeconds: WINDOW_SECONDS,
      hopSeconds: HOP_SECONDS,
      clips: clips.map(({ name, seconds, english, hebrew }) => ({ name, seconds, english, hebrew })),
      translations: Object.values(translations).map((translation) => ({
        status: translation?.status,
        error: translation?.error,
        ...translation?.result,
      })),
      runs: Object.entries(runs).map(([id, run]) => ({
        id,
        status: run?.status,
        error: run?.error,
        idleGpuMB: run?.idleGpuMB ?? null,
        peakGpuMB: run?.peakGpuMB ?? null,
        gpuBuffers: run?.result?.gpuBuffers ?? null,
        summary: run?.result ? summarize(run.result, queries) : undefined,
        summary512: run?.result && id.startsWith('gemma2') ? summarize(run.result, queries, 'score512') : undefined,
        result: run?.result,
      })),
    }
    await navigator.clipboard.writeText(JSON.stringify(report, null, 2))
    setCopied(true)
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-6 p-4 text-foreground sm:p-8">
      <header className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">Earmark model test</h1>
        <p className="text-sm text-muted-foreground">
          Compares the sound-search candidates on this computer. The first run of each downloads its files
          ({mb(totalBytes)} for all of them), checks each one, and keeps it in the browser.
          Close other Stashly tabs first, so nothing else uses the GPU.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">1. Clips</h2>
        <input
          type="file"
          accept="audio/*,video/*,.oga,.ogg,.opus,.flac"
          multiple
          disabled={running}
          onChange={(event) => void addFiles(event.target.files)}
          className="text-sm"
        />
        {clips.map((clip, index) => (
          <div key={clip.name} className="flex flex-col gap-2 rounded-md border border-border p-3">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="truncate font-medium">{clip.name}</span>
              <span className="shrink-0 text-muted-foreground">{clip.seconds.toFixed(1)} s</span>
            </div>
            <input
              className="rounded-md border border-input bg-transparent px-2 py-1 text-sm"
              placeholder="What it sounds like, in English (a dog barking)"
              value={clip.english}
              onChange={(event) =>
                setClips((current) => current.map((entry, i) => (i === index ? { ...entry, english: event.target.value } : entry)))
              }
            />
            <input
              dir="rtl"
              className="rounded-md border border-input bg-transparent px-2 py-1 text-sm"
              placeholder="אותו דבר בעברית (כלב נובח)"
              value={clip.hebrew}
              onChange={(event) =>
                setClips((current) => current.map((entry, i) => (i === index ? { ...entry, hebrew: event.target.value } : entry)))
              }
            />
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">2. Translate the Hebrew (optional)</h2>
        <p className="text-sm text-muted-foreground">
          Each translator turns the Hebrew queries into English once. Candidates run after this also search with
          those translations, scored on their own line.
        </p>
        {BENCH_TRANSLATORS.map((translator) => {
          const translation = translations[translator.id]
          const done = translation?.result?.translations ?? []
          return (
            <div key={translator.id} className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{translator.name}</span>
                <Button size="sm" disabled={running || hebrewTexts.length === 0} onClick={() => void runTranslator(translator.id)}>
                  {translation?.status === 'done' ? 'Translate again' : 'Translate'}
                </Button>
              </div>
              <span className="text-muted-foreground">
                {mb(translator.files.reduce((sum, file) => sum + file.bytes, 0))} · {translator.licence}
              </span>
              {translation?.status === 'running' && (
                <span>
                  {translation.stage}
                  {translation.total ? ` ${Math.round(((translation.loaded ?? 0) / translation.total) * 100)}%` : ''}
                </span>
              )}
              {translation?.status === 'failed' && <span className="text-destructive">{translation.error}</span>}
              {translation?.result && (
                <span>
                  Load {(translation.result.loadMs / 1000).toFixed(1)} s · median{' '}
                  {median(done.map(({ ms }) => ms)).toFixed(0)} ms per query
                </span>
              )}
              {done.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {done.map(({ text, english }) => (
                    <li key={text} className="flex flex-wrap gap-x-2">
                      <span dir="rtl">{text}</span>
                      <span className="text-muted-foreground">→</span>
                      <span>{english}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">3. Candidates</h2>
        {clips.length < 2 && (
          <p className="text-sm text-muted-foreground">
            Add at least two clips. With one, every model finds it first, so the ranking says nothing.
          </p>
        )}
        {BENCH_CANDIDATES.map((candidate) => {
          const run = runs[candidate.id]
          const result = run?.result
          return (
            <div key={candidate.id} className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{candidate.name}</span>
                <Button
                  size="sm"
                  disabled={running || queries.length === 0}
                  onClick={() => void runCandidate(candidate.id)}
                >
                  {run?.status === 'done' ? 'Run again' : 'Run'}
                </Button>
              </div>
              <span className="text-muted-foreground">
                {mb(candidate.files.reduce((sum, file) => sum + file.bytes, 0))} · {candidate.licence}
              </span>
              {run?.status === 'running' && (
                <span>
                  {run.stage}
                  {run.total ? ` ${Math.round(((run.loaded ?? 0) / run.total) * 100)}%` : ''}
                </span>
              )}
              {run?.status === 'failed' && <span className="text-destructive">{run.error}</span>}
              {result && (
                <div className="flex flex-col gap-1">
                  <span>
                    Load {(result.loadMs / 1000).toFixed(1)} s · warm-up {(result.warmupMs / 1000).toFixed(1)} s · median window {median(result.windowMs).toFixed(0)} ms ·{' '}
                    {result.realtimeFactor.toFixed(1)}× real time · median query {median(result.queryMs).toFixed(0)} ms
                  </span>
                  <span>
                    {result.gpuBuffers
                      ? `GPU buffers: ${result.gpuBuffers.afterLoadMB} MB after loading, ${result.gpuBuffers.peakMB} MB at peak`
                      : 'GPU buffers: none (ran on the CPU)'}
                  </span>
                  {summarize(result, queries).map(({ language, hits, total, meanLead }) => (
                    <span key={language}>
                      {LANGUAGE_LABELS[language as BenchQuery['language']] ?? language}: {hits} of {total} queries found their clip first
                      {meanLead === null ? '' : `, lead ${meanLead.toFixed(3)}`}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2">
                  Task Manager GPU memory before (MB, optional)
                  <input
                    type="number"
                    className="w-24 rounded-md border border-input bg-transparent px-2 py-1"
                    value={run?.idleGpuMB ?? ''}
                    onChange={(event) => update(candidate.id, { idleGpuMB: Number(event.target.value) || undefined })}
                  />
                </label>
                <label className="flex items-center gap-2">
                  Task Manager peak (MB, optional)
                  <input
                    type="number"
                    className="w-24 rounded-md border border-input bg-transparent px-2 py-1"
                    value={run?.peakGpuMB ?? ''}
                    onChange={(event) => update(candidate.id, { peakGpuMB: Number(event.target.value) || undefined })}
                  />
                </label>
              </div>
            </div>
          )
        })}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">4. Results</h2>
        <div>
          <Button variant="outline" disabled={!Object.values(runs).some((run) => run?.result) && !Object.values(translations).some((t) => t?.result)} onClick={() => void copyResults()}>
            {copied ? 'Copied' : 'Copy results'}
          </Button>
        </div>
      </section>
    </main>
  )
}
