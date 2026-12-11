/**
 * Earmark's model test page (plan v2, phase 0). Dev only: the loader answers
 * 404 in production.
 *
 * Add a few labelled clips, describe what is in each in English and Hebrew,
 * and run each candidate in turn. Each run happens in its own worker
 * (`earmark-bench.worker.ts`), which ends after the run so the GPU memory is
 * freed before the next candidate. GPU memory can't be read from a page, so
 * the page asks for the peak shown in the operating system's GPU monitor
 * (Windows: Task Manager → Performance → GPU → Dedicated GPU memory).
 *
 * "Copy results" puts everything measured on the clipboard as JSON.
 */
import { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { BENCH_CANDIDATES, uniqueBenchFiles, type BenchCandidateId } from '@/ai/features/earmark/bench-models'
import type { BenchQuery, BenchResponse, BenchResult } from '@/workers/earmark-bench.worker'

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

/** Freesound downloads are named `<id>__<user>__<title>`. */
const knownQueries = (fileName: string) => KNOWN_CLIPS[/^(\d+)__/.exec(fileName)?.[1] ?? ''] ?? { english: '', hebrew: '' }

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
  /** Typed in from the GPU monitor. */
  peakGpuMB?: number
  idleGpuMB?: number
}

/** Decodes to mono at `rate`. The context resamples while decoding. */
async function decodeMono(file: File, rate: number): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, 1, rate)
  const decoded = await context.decodeAudioData(await file.arrayBuffer())
  const mono = new Float32Array(decoded.length)
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    const data = decoded.getChannelData(channel)
    for (let i = 0; i < data.length; i++) mono[i]! += data[i]! / decoded.numberOfChannels
  }
  return mono
}

function queriesOf(clips: Clip[]): BenchQuery[] {
  return clips.flatMap((clip) => [
    ...(clip.english.trim() ? [{ text: clip.english.trim(), expected: clip.name, language: 'en' as const }] : []),
    ...(clip.hebrew.trim() ? [{ text: clip.hebrew.trim(), expected: clip.name, language: 'he' as const }] : []),
  ])
}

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
  const [copied, setCopied] = useState(false)
  const running = Object.values(runs).some((run) => run?.status === 'running')
  const queries = useMemo(() => queriesOf(clips), [clips])
  const worker = useRef<Worker | null>(null)
  const totalBytes = useMemo(() => uniqueBenchFiles(BENCH_CANDIDATES).reduce((sum, file) => sum + file.bytes, 0), [])

  const update = (id: BenchCandidateId, change: Partial<Run>) =>
    setRuns((current) => ({ ...current, [id]: { status: 'idle', ...current[id], ...change } }))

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
      const started = new Worker(new URL('../../workers/earmark-bench.worker.ts', import.meta.url), { type: 'module' })
      worker.current = started
      const result = await new Promise<BenchResult>((resolve, reject) => {
        started.onmessage = ({ data }: MessageEvent<BenchResponse>) => {
          if (data.type === 'progress') update(id, { stage: data.stage, loaded: data.loaded, total: data.total })
          else if (data.type === 'result') resolve(data.result)
          else reject(new Error(data.message))
        }
        started.onerror = (event) => reject(new Error(event.message || 'The worker stopped'))
        started.postMessage(
          { candidate: id, clips: decoded, queries, windowSeconds: WINDOW_SECONDS, hopSeconds: HOP_SECONDS },
          decoded.map(({ samples }) => samples.buffer)
        )
      })
      update(id, { status: 'done', result })
    } catch (error) {
      update(id, { status: 'failed', error: error instanceof Error ? error.message : String(error) })
    } finally {
      worker.current?.terminate()
      worker.current = null
    }
  }

  async function copyResults() {
    const report = {
      measuredAt: new Date().toISOString(),
      windowSeconds: WINDOW_SECONDS,
      hopSeconds: HOP_SECONDS,
      clips: clips.map(({ name, seconds, english, hebrew }) => ({ name, seconds, english, hebrew })),
      runs: Object.entries(runs).map(([id, run]) => ({
        id,
        status: run?.status,
        error: run?.error,
        idleGpuMB: run?.idleGpuMB ?? null,
        peakGpuMB: run?.peakGpuMB ?? null,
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
          accept="audio/*,video/*"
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
        <h2 className="font-medium">2. Candidates</h2>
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
                  {summarize(result, queries).map(({ language, hits, total, meanLead }) => (
                    <span key={language}>
                      {language === 'he' ? 'Hebrew' : 'English'}: {hits} of {total} queries found their clip first
                      {meanLead === null ? '' : `, lead ${meanLead.toFixed(3)}`}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-3 text-sm">
                <label className="flex items-center gap-2">
                  GPU memory before (MB)
                  <input
                    type="number"
                    className="w-24 rounded-md border border-input bg-transparent px-2 py-1"
                    value={run?.idleGpuMB ?? ''}
                    onChange={(event) => update(candidate.id, { idleGpuMB: Number(event.target.value) || undefined })}
                  />
                </label>
                <label className="flex items-center gap-2">
                  Peak during the run (MB)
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
        <h2 className="font-medium">3. Results</h2>
        <div>
          <Button variant="outline" disabled={!Object.values(runs).some((run) => run?.result)} onClick={() => void copyResults()}>
            {copied ? 'Copied' : 'Copy results'}
          </Button>
        </div>
      </section>
    </main>
  )
}
