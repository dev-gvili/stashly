import { useEffect, useState } from 'react'
import { attemptStore, countBackfill, featureLock, type BackfillCount } from '@/ai/backfill'
import type { AiBackfillFeatureId, AiBackfillWaiting } from '@/types/api.types'

const FEATURES: AiBackfillFeatureId[] = ['caption', 'ocr', 'tripwire', 'earmark']

const POLL_EVERY_MS = 2_000

export type BackfillProgress = Record<AiBackfillFeatureId, BackfillCount & { working: boolean }>

/**
 * What is left of the listed files, kept current while this or another tab
 * works through them. The tabs share localStorage (files tried) and Web Locks
 * (what runs now), so it polls those; the server isn't asked again.
 *
 * @param waiting - From `listAiBackfill`.
 * @returns Null until the first poll.
 *
 * @example
 * const progress = useBackfillProgress(waiting)
 */
export function useBackfillProgress(waiting: AiBackfillWaiting): BackfillProgress | null {
  const [progress, setProgress] = useState<BackfillProgress | null>(null)

  useEffect(() => {
    const attempts = attemptStore(localStorage)
    const read = () => FEATURES.map((id) => [id, attempts.finished(id)] as const)
    // Listed as left to do although this browser is finished with them.
    const skipped = new Map(read())
    const finished = new Map(read())
    let heldBefore = new Set<string>()
    let stopped = false

    const poll = async () => {
      // The store forgets its oldest files; this page doesn't.
      for (const [id, ids] of read()) ids.forEach((itemId) => finished.get(id)!.add(itemId))
      const locks = await navigator.locks?.query()
      if (stopped) return
      const held = new Set((locks?.held ?? []).map(({ name }) => name ?? ''))
      const entries = FEATURES.map((id) => {
        const lock = featureLock(id)
        // Between two files the lock is free for a moment.
        const working = held.has(lock) || heldBefore.has(lock)
        return [id, { ...countBackfill(waiting[id], skipped.get(id)!, finished.get(id)!), working }]
      })
      heldBefore = held
      setProgress(Object.fromEntries(entries) as BackfillProgress)
    }
    void poll()
    const timer = setInterval(() => void poll(), POLL_EVERY_MS)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [waiting])

  return progress
}
