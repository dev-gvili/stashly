import {
  aiBudgetMB,
  aiTier,
  describeGpuMemory,
  detectAiDevice,
  gpuMemoryGB,
  learnedGpuBudgetMB,
  storedGpuMemoryGB,
  type AiDevice,
  type AiTier,
} from '@/ai/capabilities'
import { DEFAULT_SELECTED } from '@/ai/roadmap/roadmap'
import { useCallback, useEffect, useState } from 'react'

const TIER_KEY = 'stashly:ai-roadmap-tier'
const STACK_KEY = 'stashly:ai-roadmap-stack'
const TIERS: readonly AiTier[] = ['T0', 'T1', 'T2', 'T3']

/** This browser's GPU as the AI queue sees it. */
export interface RoadmapDevice {
  device: AiDevice
  tier: AiTier
  /** The graphics memory and where the number came from, in words. */
  memory: string
  /** What loaded models may take together in this browser. */
  budgetMB: number
}

function readTier(): AiTier | null {
  try {
    const saved = localStorage.getItem(TIER_KEY)
    return TIERS.find((t) => t === saved) ?? null
  } catch {
    return null
  }
}

function readStack(): Set<number> | null {
  try {
    const parsed: unknown = JSON.parse(
      localStorage.getItem(STACK_KEY) ?? 'null'
    )
    if (!Array.isArray(parsed)) return null
    return new Set(parsed.filter((n): n is number => typeof n === 'number'))
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Blocked storage: the choice lasts until the page closes.
  }
}

/**
 * The AI roadmap page's choices, kept in this browser: the hardware tier the
 * page plans for and the features picked for the build stack. Until a tier is
 * chosen it is this browser's own, from `detectAiDevice`.
 */
export function useAiRoadmapPrefs() {
  const [tier, setTierState] = useState<AiTier>('T1')
  const [selected, setSelectedState] = useState<Set<number>>(
    () => new Set(DEFAULT_SELECTED)
  )
  const [local, setLocal] = useState<RoadmapDevice | null>(null)

  useEffect(() => {
    let cancelled = false
    const savedTier = readTier()
    if (savedTier) setTierState(savedTier)
    const savedStack = readStack()
    if (savedStack) setSelectedState(savedStack)

    void detectAiDevice().then((device) => {
      if (cancelled) return
      const chosenGB = storedGpuMemoryGB()
      const detected = aiTier(device, gpuMemoryGB(device))
      setLocal({
        device,
        tier: detected,
        memory: describeGpuMemory(device, chosenGB),
        budgetMB: aiBudgetMB(device, chosenGB, learnedGpuBudgetMB(device)),
      })
      if (!savedTier) setTierState(detected)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const setTier = useCallback((next: AiTier) => {
    setTierState(next)
    write(TIER_KEY, next)
  }, [])

  const setSelected = useCallback(
    (update: (prev: Set<number>) => Set<number>) => {
      setSelectedState((prev) => {
        const next = update(prev)
        write(STACK_KEY, JSON.stringify([...next]))
        return next
      })
    },
    []
  )

  const toggle = useCallback(
    (num: number) =>
      setSelected((prev) => {
        const next = new Set(prev)
        if (next.has(num)) next.delete(num)
        else next.add(num)
        return next
      }),
    [setSelected]
  )

  return { tier, setTier, selected, setSelected, toggle, local }
}
