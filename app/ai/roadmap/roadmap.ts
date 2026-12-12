/**
 * Pure helpers for the AI roadmap page: how a planned feature fits a hardware
 * tier, which upstream features a chosen set is missing, and the Markdown
 * export. Everything here works on the catalogue's estimates.
 */
import type { AiTier } from '@/ai/capabilities'
import {
  HARDWARE_TIERS,
  TIER_META,
  type FeatureTier,
  type HardwareTierSpec,
  type Modality,
  type StashlyFeature,
} from './features'

/** The order the page lists tiers in: the platform work first, the quick wins last. */
export const TIER_ORDER: readonly FeatureTier[] = [
  'advanced',
  'complex',
  'moonshot',
  'easy',
]

export const ALL_MODALITIES: readonly Modality[] = [
  'text',
  'pdf',
  'image',
  'audio',
  'video',
  'code',
]

/** The build stack a first visit starts with. */
export const DEFAULT_SELECTED: readonly number[] = [
  1, 4, 5, 6, 7, 13, 15, 9, 16, 19,
]

export type FeatureFit = 'fits' | 'swaps' | 'exceeds' | 'deferred'

export function hardwareTier(tier: AiTier): HardwareTierSpec {
  return HARDWARE_TIERS.find((t) => t.id === tier) ?? HARDWARE_TIERS[1]
}

/**
 * How a feature's estimated peak sits in a tier's budget. A peak above 75% of
 * the budget only fits by unloading other models first.
 */
export function featureFit(feature: StashlyFeature, tier: AiTier): FeatureFit {
  if (tier === 'T0' && feature.minGpuTier !== 'T0') return 'deferred'
  const budget = hardwareTier(tier).vramBudgetMB
  if (feature.vramPeakMB > budget) return 'exceeds'
  if (feature.vramPeakMB > budget * 0.75) return 'swaps'
  return 'fits'
}

export function featureFitLabel(fit: FeatureFit, tier: AiTier): string {
  switch (fit) {
    case 'deferred':
      return 'Deferred on T0'
    case 'exceeds':
      return `Exceeds ${tier}`
    case 'swaps':
      return 'Swaps models'
    case 'fits':
      return `Fits ${tier}`
  }
}

/** Upstream features the chosen ones need that aren't chosen, ascending. */
export function missingDependencies(
  selected: ReadonlySet<number>,
  catalogue: readonly StashlyFeature[]
): number[] {
  const missing = new Set<number>()
  for (const feature of catalogue) {
    if (!selected.has(feature.num)) continue
    for (const dep of feature.dependsOn) {
      if (!selected.has(dep)) missing.add(dep)
    }
  }
  return [...missing].sort((a, b) => a - b)
}

/** A feature matches when the query is empty or appears in its names, models, licences or modalities. */
export function matchesQuery(feature: StashlyFeature, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return [
    feature.name,
    feature.subtitle,
    feature.summary,
    feature.coreModelsSummary,
    ...feature.models.map((m) => `${m.id} ${m.licence}`),
    ...feature.modalities,
  ]
    .join(' ')
    .toLowerCase()
    .includes(q)
}

/** The roadmap as Markdown: a summary table, then one section per tier in `TIER_ORDER`. */
export function roadmapMarkdown(features: readonly StashlyFeature[]): string {
  const lines: string[] = [
    `# Stashly Local-AI Feature Roadmap (${features.length} features)`,
    '',
    '| # | Feature | Tier | Status | Effort | Core Models | VRAM (est.) | Download |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const f of features) {
    lines.push(
      `| ${f.num} | ${f.name}: ${f.subtitle} | ${TIER_META[f.tier].label} | ${f.isNew ? 'New' : 'Baseline'} | ${f.effort} | ${f.coreModelsSummary} | ${f.vramLabel} | ${f.downloadLabel} |`
    )
  }
  for (const tier of TIER_ORDER) {
    const group = features
      .filter((f) => f.tier === tier)
      .sort((a, b) => a.num - b.num)
    if (group.length === 0) continue
    lines.push('', `## ${TIER_META[tier].pluralLabel}`, '')
    for (const f of group) {
      lines.push(
        `### ${f.num}. ${f.name}: ${f.subtitle}${f.isNew ? ' (New)' : ''}`,
        '',
        `- **Effort:** ${f.effort} · **Min GPU:** ${f.minGpuTier} · **VRAM:** ${f.vramLabel} · **Download:** ${f.downloadLabel}`,
        `- **Modalities:** ${f.modalities.join(', ')} · **Triggers:** ${f.triggers.join(', ')}`,
        `- **Description:** ${f.description}`,
        `- **Use case:** ${f.useCase}`,
        `- **Implementation:** ${f.implementation}`,
        `- **Data honesty:** ${f.dataHonestyRule}`,
        ''
      )
    }
  }
  return lines.join('\n')
}
