import type { AiTier } from '@/ai/capabilities'
import {
  HARDWARE_TIERS,
  STASHLY_FEATURES,
  TIER_META,
  type FeatureTier,
  type Modality,
  type StashlyFeature,
} from '@/ai/roadmap/features'
import {
  ALL_MODALITIES,
  DEFAULT_SELECTED,
  TIER_ORDER,
  hardwareTier,
  matchesQuery,
  missingDependencies,
  roadmapMarkdown,
} from '@/ai/roadmap/roadmap'
import {
  AddIcon,
  CheckIcon,
  ChevronRightIcon,
  DownloadIcon,
  DropdownIcon,
  FilterIcon,
  GridFillIcon,
  ListFillIcon,
  RefreshIcon,
  RemoveIcon,
  SearchIcon,
  SidebarIcon,
} from '@/components/icons'
import { useAiRoadmapPrefs } from '@/hooks/useAiRoadmapPrefs'
import { Button } from '@/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group'
import { SegmentedControl, SegmentedControlItem } from '@/ui/segmented-control'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/ui/sheet'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/table'
import { cn } from '@/utils/styles'
import { useMemo, useState, type ReactNode } from 'react'
import { CostLicencesPanel } from './cost-licences-panel'
import { FeatureDetailSheet } from './feature-detail-sheet'
import { GpuPanel } from './gpu-panel'
import { PipelineGraphPanel } from './pipeline-graph-panel'
import { FitLabel, PANEL, featureNumber } from './roadmap-parts'

type Section = 'all' | FeatureTier | 'pipeline-graph' | 'cost-licences'
type ViewMode = 'grid' | 'table'

const isTier = (s: Section): s is FeatureTier =>
  (TIER_ORDER as readonly string[]).includes(s)

const COUNTS: Record<'all' | FeatureTier, number> = {
  all: STASHLY_FEATURES.length,
  advanced: STASHLY_FEATURES.filter((f) => f.tier === 'advanced').length,
  complex: STASHLY_FEATURES.filter((f) => f.tier === 'complex').length,
  moonshot: STASHLY_FEATURES.filter((f) => f.tier === 'moonshot').length,
  easy: STASHLY_FEATURES.filter((f) => f.tier === 'easy').length,
}
const NEW_COUNT = STASHLY_FEATURES.filter((f) => f.isNew).length

const SECTION_LABELS: Record<Section, string> = {
  all: 'All tiers',
  advanced: 'Advanced',
  complex: 'Complex',
  moonshot: 'Moonshot',
  easy: 'Easy quick wins',
  'pipeline-graph': 'WebGPU pipeline graph',
  'cost-licences': 'Cost & licence audit',
}

function downloadMarkdown(features: readonly StashlyFeature[]) {
  const url = URL.createObjectURL(
    new Blob([roadmapMarkdown(features)], {
      type: 'text/markdown;charset=utf-8',
    })
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'stashly-local-ai-roadmap.md'
  a.click()
  URL.revokeObjectURL(url)
}

/** The local-AI roadmap: every planned on-device feature, its cost and fit, as one page. */
export function AiRoadmapView() {
  const { tier, setTier, selected, setSelected, toggle, local } =
    useAiRoadmapPrefs()
  const [section, setSection] = useState<Section>('all')
  const [view, setView] = useState<ViewMode>('grid')
  const [query, setQuery] = useState('')
  const [modality, setModality] = useState<Modality | 'all'>('all')
  const [onlyNew, setOnlyNew] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const [inspected, setInspected] = useState<StashlyFeature | null>(null)
  const [graphNum, setGraphNum] = useState(5)

  const plan = hardwareTier(tier)
  const chosen = useMemo(
    () => STASHLY_FEATURES.filter((f) => selected.has(f.num)),
    [selected]
  )
  const missing = useMemo(
    () => missingDependencies(selected, STASHLY_FEATURES),
    [selected]
  )
  const downloadMB = chosen.reduce((sum, f) => sum + f.downloadEstMB, 0)
  const peakMB = chosen.reduce((max, f) => Math.max(max, f.vramPeakMB), 0)

  const filtered = useMemo(
    () =>
      STASHLY_FEATURES.filter(
        (f) =>
          (!isTier(section) || f.tier === section) &&
          (!onlyNew || f.isNew) &&
          (modality === 'all' || f.modalities.includes(modality)) &&
          matchesQuery(f, query)
      ),
    [section, onlyNew, modality, query]
  )

  const groups = useMemo(
    () =>
      (section === 'all' ? TIER_ORDER : isTier(section) ? [section] : [])
        .map((t) => ({
          tier: t,
          items: filtered
            .filter((f) => f.tier === t)
            .sort((a, b) => a.num - b.num),
        }))
        .filter((g) => g.items.length > 0),
    [section, filtered]
  )

  const graphFeature =
    STASHLY_FEATURES.find((f) => f.num === graphNum) ?? STASHLY_FEATURES[0]
  const showsFeatures =
    section !== 'pipeline-graph' && section !== 'cost-licences'

  const go = (next: Section) => {
    setSection(next)
    setNavOpen(false)
  }

  const resetFilters = () => {
    setQuery('')
    setModality('all')
    setOnlyNew(false)
    setSection('all')
  }

  const sideColumn = (
    <SideColumn
      section={section}
      onSection={go}
      tier={tier}
      onTier={setTier}
      chosenCount={chosen.length}
      downloadMB={downloadMB}
      peakMB={peakMB}
      missing={missing}
      onReset={() => setSelected(() => new Set(DEFAULT_SELECTED))}
      onAddMissing={() =>
        setSelected((prev) => {
          const next = new Set(prev)
          for (const n of missing) next.add(n)
          return next
        })
      }
    />
  )

  return (
    <div className="font-stashly relative mx-auto flex w-full max-w-7xl gap-8 px-4 pt-9 pb-30 sm:px-6">
      <aside className="sticky top-20 hidden h-max w-60 shrink-0 lg:block">
        {sideColumn}
      </aside>

      <Sheet open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent
          side="left"
          className="w-72 overflow-y-auto bg-sidebar p-4"
        >
          <SheetHeader className="flex-row items-center justify-between p-0">
            <SheetTitle className="font-stashly text-sm uppercase">
              Local AI roadmap
            </SheetTitle>
            <SheetClose asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close"
                className="size-7"
              >
                <RemoveIcon className="size-4" />
              </Button>
            </SheetClose>
            <SheetDescription className="sr-only">
              Sections, target tier and build stack
            </SheetDescription>
          </SheetHeader>
          {sideColumn}
        </SheetContent>
      </Sheet>

      <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex max-w-2xl flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Button
                variant="outline"
                size="icon-sm"
                className="mr-1 bg-card! lg:hidden"
                aria-label="Open roadmap sections"
                onClick={() => setNavOpen(true)}
              >
                <SidebarIcon className="size-4" />
              </Button>
              <span>Local AI roadmap</span>
              <ChevronRightIcon className="size-3.5" aria-hidden="true" />
              <span className="font-medium text-foreground">
                {SECTION_LABELS[section]}
              </span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tighter text-balance">
              On-device AI architecture & tier roadmap
            </h1>
            <p className="text-sm text-pretty text-muted-foreground">
              {STASHLY_FEATURES.length} private WebGPU and WASM pipelines across
              four tiers, with no inference in the cloud.{' '}
              {STASHLY_FEATURES.length - NEW_COUNT} from the first report,{' '}
              {NEW_COUNT} new.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <GpuPanel local={local} tier={tier} feature={graphFeature} />
            <Button
              onClick={() =>
                downloadMarkdown(
                  showsFeatures && filtered.length > 0
                    ? filtered
                    : STASHLY_FEATURES
                )
              }
            >
              <DownloadIcon className="size-5" />
              Export Markdown
            </Button>
          </div>
        </header>

        <section
          aria-label="Roadmap summary"
          className={cn(
            PANEL,
            'grid grid-cols-2 divide-input lg:grid-cols-4 lg:divide-x'
          )}
        >
          <Kpi label="Catalogue" value={`${STASHLY_FEATURES.length} features`}>
            {COUNTS.advanced} Advanced · {COUNTS.complex} Complex ·{' '}
            {COUNTS.moonshot} Moonshot · {COUNTS.easy} Easy
          </Kpi>
          <Kpi
            label="Build stack"
            value={`${chosen.length} chosen`}
            className="border-l border-input lg:border-l-0"
          >
            {missing.length === 0
              ? 'Every dependency included'
              : `${missing.length} missing upstream`}
          </Kpi>
          <Kpi
            label="First-run model download"
            value={`${(downloadMB / 1024).toFixed(2)} GB`}
            className="border-t border-input lg:border-t-0"
          >
            Estimated, cached once per browser
          </Kpi>
          <Kpi
            label={`Largest job vs. ${tier} budget`}
            value={`${peakMB.toLocaleString()} MB`}
            className="border-t border-l border-input lg:border-t-0 lg:border-l-0"
          >
            <span
              className={
                peakMB <= plan.vramBudgetMB ? 'text-success-foreground' : 'text-warning-foreground'
              }
            >
              {tier === 'T0'
                ? 'GPU jobs wait for a WebGPU device'
                : `${peakMB <= plan.vramBudgetMB ? 'Within' : 'Over'} ${plan.vramBudgetMB.toLocaleString()} MB`}
            </span>
          </Kpi>
        </section>

        {section === 'cost-licences' ? (
          <CostLicencesPanel />
        ) : section === 'pipeline-graph' ? (
          <PipelineGraphPanel
            featureNum={graphNum}
            onFeatureNumChange={setGraphNum}
            tier={tier}
            onInspect={setInspected}
          />
        ) : (
          <>
            <section
              aria-label="Filter features"
              className={cn(PANEL, 'flex flex-col gap-3 p-4')}
            >
              <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
                <SegmentedControl
                  aria-label="Tier"
                  value={section}
                  onValueChange={(v) => setSection(v as Section)}
                >
                  <SegmentedControlItem value="all">
                    All ({COUNTS.all})
                  </SegmentedControlItem>
                  {TIER_ORDER.map((t) => (
                    <SegmentedControlItem key={t} value={t}>
                      {TIER_META[t].label} ({COUNTS[t]})
                    </SegmentedControlItem>
                  ))}
                </SegmentedControl>
                <div className="flex flex-wrap items-center gap-2">
                  <InputGroup className="min-w-0 flex-1 sm:w-64 sm:flex-none">
                    <InputGroupAddon>
                      <SearchIcon />
                    </InputGroupAddon>
                    <InputGroupInput
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Features, models, licences…"
                      aria-label="Search features, models or licences"
                    />
                  </InputGroup>
                  <SegmentedControl
                    aria-label="Layout"
                    value={view}
                    onValueChange={(v) => setView(v as ViewMode)}
                  >
                    <SegmentedControlItem value="grid">
                      <GridFillIcon className="size-4" />
                      Cards
                    </SegmentedControlItem>
                    <SegmentedControlItem value="table">
                      <ListFillIcon className="size-4" />
                      Table
                    </SegmentedControlItem>
                  </SegmentedControl>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-input pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <FilterIcon className="size-4" aria-hidden="true" />
                    Modality
                  </span>
                  <SegmentedControl
                    size="sm"
                    aria-label="Modality"
                    value={modality}
                    onValueChange={(v) => setModality(v as Modality | 'all')}
                  >
                    <SegmentedControlItem value="all">All</SegmentedControlItem>
                    {ALL_MODALITIES.map((m) => (
                      <SegmentedControlItem
                        key={m}
                        value={m}
                        className="capitalize"
                      >
                        {m}
                      </SegmentedControlItem>
                    ))}
                  </SegmentedControl>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="bg-card!"
                  aria-pressed={onlyNew}
                  onClick={() => setOnlyNew((v) => !v)}
                >
                  {onlyNew && <CheckIcon className="size-4" />}
                  Only the {NEW_COUNT} new
                </Button>
              </div>
            </section>

            {filtered.length === 0 ? (
              <div className={cn(PANEL, 'px-6 py-12 text-center')}>
                <h2 className="text-base font-semibold">
                  No feature matches these filters
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Change the search, the modality or the tier.
                </p>
                <Button className="mt-4" onClick={resetFilters}>
                  Reset filters
                </Button>
              </div>
            ) : view === 'table' ? (
              <section className={PANEL}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-14 px-4">#</TableHead>
                      <TableHead>Feature</TableHead>
                      <TableHead>Tier</TableHead>
                      <TableHead>Effort</TableHead>
                      <TableHead>Core models</TableHead>
                      <TableHead className="text-right">VRAM</TableHead>
                      <TableHead className="text-right">Download</TableHead>
                      <TableHead>On {tier}</TableHead>
                      <TableHead className="px-4 text-right">Stack</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groups
                      .flatMap((g) => g.items)
                      .map((f) => (
                        <TableRow
                          key={f.id}
                          className="cursor-pointer"
                          onClick={() => setInspected(f)}
                        >
                          <TableCell className="px-4 text-xs text-muted-foreground tabular-nums">
                            {featureNumber(f.num)}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2">
                              <span className="font-medium">{f.name}</span>
                              {f.isNew && (
                                <span className="text-xs font-medium text-info-foreground">
                                  New
                                </span>
                              )}
                            </div>
                            <div className="max-w-56 truncate text-xs text-muted-foreground">
                              {f.subtitle}
                            </div>
                          </TableCell>
                          <TableCell className="text-xs">
                            {TIER_META[f.tier].label}
                          </TableCell>
                          <TableCell className="text-xs tabular-nums">
                            {f.effort}
                          </TableCell>
                          <TableCell className="min-w-44 text-xs whitespace-normal text-muted-foreground">
                            {f.coreModelsSummary}
                          </TableCell>
                          <TableCell className="min-w-24 text-right text-xs whitespace-normal tabular-nums">
                            {f.vramLabel}
                          </TableCell>
                          <TableCell className="min-w-24 text-right text-xs whitespace-normal tabular-nums">
                            {f.downloadLabel}
                          </TableCell>
                          <TableCell className="text-xs">
                            <FitLabel feature={f} tier={tier} />
                          </TableCell>
                          <TableCell
                            className="px-4 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <StackToggle
                              feature={f}
                              included={selected.has(f.num)}
                              onToggle={toggle}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                  </TableBody>
                </Table>
              </section>
            ) : (
              <div className="flex flex-col gap-10">
                {groups.map((g) => (
                  <section key={g.tier} className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1 border-b border-input pb-2">
                      <div className="flex items-baseline gap-3">
                        <h2 className="text-sm uppercase">
                          {TIER_META[g.tier].pluralLabel}
                        </h2>
                        <span className="text-sm text-muted-foreground tabular-nums">
                          {g.items.length}{' '}
                          {g.items.length === 1 ? 'feature' : 'features'} ·{' '}
                          {TIER_META[g.tier].effortWindow}
                        </span>
                      </div>
                      <p className="max-w-3xl text-xs text-muted-foreground">
                        {TIER_META[g.tier].description}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                      {g.items.map((f) => (
                        <FeatureTile
                          key={f.id}
                          feature={f}
                          tier={tier}
                          included={selected.has(f.num)}
                          onToggle={toggle}
                          onInspect={setInspected}
                        />
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <FeatureDetailSheet
        feature={inspected}
        selected={selected}
        tier={tier}
        onClose={() => setInspected(null)}
        onSelectFeature={setInspected}
        onToggle={toggle}
        onOpenPipeline={(num) => {
          setGraphNum(num)
          setSection('pipeline-graph')
          setInspected(null)
        }}
      />
    </div>
  )
}

function Kpi({
  label,
  value,
  children,
  className,
}: {
  label: string
  value: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1 p-4 sm:px-5', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      <div className="text-xs text-muted-foreground tabular-nums">
        {children}
      </div>
    </div>
  )
}

function StackToggle({
  feature,
  included,
  onToggle,
}: {
  feature: StashlyFeature
  included: boolean
  onToggle: (num: number) => void
}) {
  return (
    <Button
      size="sm"
      variant={included ? 'default' : 'secondary'}
      aria-pressed={included}
      aria-label={`${included ? 'Remove' : 'Add'} ${feature.name} ${included ? 'from' : 'to'} the build stack`}
      onClick={() => onToggle(feature.num)}
    >
      {included ? (
        <CheckIcon className="size-4" />
      ) : (
        <AddIcon className="size-4" />
      )}
      {included ? 'Included' : 'Include'}
    </Button>
  )
}

function FeatureTile({
  feature,
  tier,
  included,
  onToggle,
  onInspect,
}: {
  feature: StashlyFeature
  tier: AiTier
  included: boolean
  onToggle: (num: number) => void
  onInspect: (feature: StashlyFeature) => void
}) {
  return (
    <article className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-border/50 bg-card transition-colors hover:border-border">
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 truncate text-xs text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">
              {featureNumber(feature.num)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{feature.effort}</span>
            {feature.isNew && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-info-foreground">New</span>
              </>
            )}
          </div>
          <StackToggle
            feature={feature}
            included={included}
            onToggle={onToggle}
          />
        </div>
        <button
          type="button"
          onClick={() => onInspect(feature)}
          className="block w-full rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <h3 className="text-base font-semibold transition-colors group-hover:text-primary">
            {feature.name}
          </h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {feature.subtitle}
          </p>
          <p className="mt-2.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
            {feature.summary}
          </p>
        </button>
      </div>
      <div className="flex flex-col gap-2 border-t border-border/50 px-5 py-3.5 text-xs">
        <div className="truncate text-muted-foreground">
          {feature.coreModelsSummary}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-muted-foreground tabular-nums">
            {feature.vramLabel} / {feature.downloadLabel}
          </span>
          <FitLabel feature={feature} tier={tier} className="shrink-0" />
        </div>
        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="truncate text-muted-foreground">
            {feature.modalities.join(' · ')}
          </span>
          <button
            type="button"
            onClick={() => onInspect(feature)}
            className="inline-flex shrink-0 items-center gap-0.5 font-medium hover:text-primary"
          >
            Inspect specs
            <DropdownIcon className="size-4 -rotate-90" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  )
}

interface SideColumnProps {
  section: Section
  onSection: (s: Section) => void
  tier: AiTier
  onTier: (t: AiTier) => void
  chosenCount: number
  downloadMB: number
  peakMB: number
  missing: number[]
  onReset: () => void
  onAddMissing: () => void
}

function NavItem({
  active,
  onClick,
  children,
  count,
}: {
  active: boolean
  onClick: () => void
  children: ReactNode
  count?: number
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      onClick={onClick}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-sm whitespace-nowrap transition-colors',
        active
          ? 'bg-muted font-medium text-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      )}
    >
      <span className="truncate">{children}</span>
      {count !== undefined && (
        <span className="text-xs tabular-nums">{count}</span>
      )}
    </button>
  )
}

function SideColumn({
  section,
  onSection,
  tier,
  onTier,
  chosenCount,
  downloadMB,
  peakMB,
  missing,
  onReset,
  onAddMissing,
}: SideColumnProps) {
  const plan = hardwareTier(tier)
  return (
    <div className="font-stashly flex flex-col gap-6">
      <nav aria-label="Roadmap sections" className="flex flex-col gap-1">
        <div className="px-2 pb-1 text-xs text-muted-foreground uppercase">
          Feature tiers
        </div>
        <NavItem
          active={section === 'all'}
          onClick={() => onSection('all')}
          count={COUNTS.all}
        >
          All tiers
        </NavItem>
        {TIER_ORDER.map((t) => (
          <NavItem
            key={t}
            active={section === t}
            onClick={() => onSection(t)}
            count={COUNTS[t]}
          >
            {SECTION_LABELS[t]}
          </NavItem>
        ))}
        <div className="mt-3 flex flex-col gap-1 border-t border-input pt-3">
          <div className="px-2 pb-1 text-xs text-muted-foreground uppercase">
            Architecture
          </div>
          <NavItem
            active={section === 'pipeline-graph'}
            onClick={() => onSection('pipeline-graph')}
          >
            {SECTION_LABELS['pipeline-graph']}
          </NavItem>
          <NavItem
            active={section === 'cost-licences'}
            onClick={() => onSection('cost-licences')}
          >
            {SECTION_LABELS['cost-licences']}
          </NavItem>
        </div>
      </nav>

      <div className="flex flex-col gap-2 border-t border-input pt-4">
        <div className="px-2 text-xs text-muted-foreground uppercase">
          Plan for tier
        </div>
        <div
          className="flex flex-col gap-1"
          role="radiogroup"
          aria-label="Target hardware tier"
        >
          {HARDWARE_TIERS.map((hw) => (
            <button
              key={hw.id}
              type="button"
              role="radio"
              aria-checked={tier === hw.id}
              onClick={() => onTier(hw.id)}
              className={cn(
                'flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors',
                tier === hw.id
                  ? 'border-input bg-muted font-medium text-foreground'
                  : 'border-transparent text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <span className="whitespace-nowrap">{hw.label}</span>
              <span className="tabular-nums">
                {hw.id === 'T0'
                  ? 'WASM'
                  : `${(hw.vramBudgetMB / 1000).toFixed(1)} GB`}
              </span>
            </button>
          ))}
        </div>
        <p className="px-2 text-xs leading-relaxed text-muted-foreground">
          {plan.runtimeBehavior}
        </p>
      </div>

      <div className="flex flex-col gap-3 border-t border-input px-2 pt-4">
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase">Build stack</span>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={onReset}
          >
            <RefreshIcon className="size-3.5" />
            Reset
          </Button>
        </div>
        <dl className="flex flex-col gap-1.5 text-xs">
          <div className="flex justify-between text-muted-foreground">
            <dt>Chosen</dt>
            <dd className="font-medium text-foreground tabular-nums">
              {chosenCount} / {STASHLY_FEATURES.length}
            </dd>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <dt>Model download</dt>
            <dd className="font-medium text-foreground tabular-nums">
              {(downloadMB / 1024).toFixed(2)} GB
            </dd>
          </div>
          <div className="flex justify-between text-muted-foreground">
            <dt>Largest job</dt>
            <dd className="font-medium text-foreground tabular-nums">
              {peakMB.toLocaleString()} MB
            </dd>
          </div>
        </dl>
        {missing.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-input pt-2">
            <p className="text-xs text-warning-foreground">
              Missing {missing.length} upstream{' '}
              {missing.length === 1 ? 'feature' : 'features'} (#
              {missing.join(', #')}).
            </p>
            <Button variant="secondary" size="sm" onClick={onAddMissing}>
              Add what&apos;s missing
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
