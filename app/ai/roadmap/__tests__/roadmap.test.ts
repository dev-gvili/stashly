import { describe, expect, it } from 'vitest'
import { STASHLY_FEATURES, type StashlyFeature } from '../features'
import { buildPipelineGraph } from '../pipeline-graph'
import {
  featureFit,
  matchesQuery,
  missingDependencies,
  roadmapMarkdown,
  TIER_ORDER,
} from '../roadmap'

// Every test runs on the real catalogue the page shows.
function feature(num: number): StashlyFeature {
  const found = STASHLY_FEATURES.find((f) => f.num === num)
  if (!found) throw new Error(`No feature #${num} in the catalogue`)
  return found
}

describe('the catalogue', () => {
  it('holds features 1 to 20 once each, every one in a listed tier', () => {
    const nums = STASHLY_FEATURES.map((f) => f.num).sort((a, b) => a - b)
    expect(nums).toEqual(Array.from({ length: 20 }, (_, i) => i + 1))
    for (const f of STASHLY_FEATURES) expect(TIER_ORDER).toContain(f.tier)
  })

  it('only depends on and unlocks features that exist', () => {
    const nums = new Set(STASHLY_FEATURES.map((f) => f.num))
    for (const f of STASHLY_FEATURES) {
      for (const n of [...f.dependsOn, ...f.unlocks])
        expect(nums.has(n), `#${f.num} → #${n}`).toBe(true)
    }
  })
})

describe('featureFit', () => {
  it('defers a GPU-only feature on T0, and fits one that runs without a GPU', () => {
    expect(feature(9).minGpuTier).not.toBe('T0')
    expect(featureFit(feature(9), 'T0')).toBe('deferred')
    // Swarm runs on T0 and declares no peak of its own.
    expect(feature(20).minGpuTier).toBe('T0')
    expect(featureFit(feature(20), 'T0')).toBe('fits')
  })

  it('compares the estimated peak with the tier budget', () => {
    // Witness peaks at the T1 budget's edge; One Space sits well inside it.
    const witness = feature(9)
    expect(witness.vramPeakMB).toBeGreaterThan(3000 * 0.75)
    expect(featureFit(witness, 'T1')).toBe(
      witness.vramPeakMB > 3000 ? 'exceeds' : 'swaps'
    )
    expect(featureFit(feature(5), 'T1')).toBe('fits')
    expect(featureFit(witness, 'T3')).toBe('fits')
  })
})

describe('missingDependencies', () => {
  it('lists the upstream features a chosen set lacks, ascending', () => {
    // Witness (#9) builds on One Space (#5).
    expect(feature(9).dependsOn).toContain(5)
    expect(missingDependencies(new Set([9]), STASHLY_FEATURES)).toContain(5)
    expect(
      missingDependencies(
        new Set([9, ...feature(9).dependsOn]),
        STASHLY_FEATURES
      )
    ).toEqual([])
  })
})

describe('matchesQuery', () => {
  it('finds a feature by model id and by licence, case-insensitively', () => {
    expect(matchesQuery(feature(5), 'EMBEDDINGGEMMA')).toBe(true)
    expect(matchesQuery(feature(5), 'apache-2.0')).toBe(true)
    expect(matchesQuery(feature(5), 'no such words')).toBe(false)
    expect(matchesQuery(feature(5), '   ')).toBe(true)
  })
})

describe('roadmapMarkdown', () => {
  it('writes one table row and one section per feature, in tier order', () => {
    const md = roadmapMarkdown(STASHLY_FEATURES)
    expect(md.match(/^\| \d+ \|/gm)).toHaveLength(20)
    expect(md.match(/^### \d+\. /gm)).toHaveLength(20)
    const headings = [...md.matchAll(/^## (.+)$/gm)].map((m) => m[1])
    expect(headings).toEqual([
      'Advanced Tier',
      'Complex Tier',
      'Moonshot Tier',
      'Easy Tier (Quick Wins)',
    ])
  })
})

describe('buildPipelineGraph', () => {
  it('connects only nodes it defines, for every feature on every tier', () => {
    for (const f of STASHLY_FEATURES) {
      for (const tier of ['T0', 'T1', 'T2', 'T3'] as const) {
        const graph = buildPipelineGraph(f, tier)
        const ids = new Set(graph.nodes.map((n) => n.id))
        expect(ids.size).toBe(graph.nodes.length)
        for (const e of graph.edges) {
          expect(
            ids.has(e.from) && ids.has(e.to),
            `${f.name} ${tier} ${e.id}`
          ).toBe(true)
        }
        expect(graph.executionSummary).toContain(f.name)
      }
    }
  })
})
