import type { AiTier } from '@/ai/capabilities'
import type { StashlyFeature } from '@/ai/roadmap/features'
import { featureFit, hardwareTier } from '@/ai/roadmap/roadmap'
import { CpuFillIcon, DropdownIcon } from '@/components/icons'
import type { RoadmapDevice } from '@/hooks/useAiRoadmapPrefs'
import { Button } from '@/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover'
import { cn } from '@/utils/styles'
import type { ReactNode } from 'react'
import { FIT_TONE, featureNumber } from './roadmap-parts'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right font-medium tabular-nums">
        {children}
      </span>
    </div>
  )
}

interface GpuPanelProps {
  /** Null until `detectAiDevice` answers. */
  local: RoadmapDevice | null
  /** The tier the page is planning for. */
  tier: AiTier
  /** The feature whose estimate is compared with the budget. */
  feature: StashlyFeature
}

/**
 * This browser's GPU, read from the same probe the AI queue uses, and one
 * feature's estimated peak against the tier the page plans for. Nothing here is
 * sampled: WebGPU reports no memory use, so the peak is the catalogue's estimate.
 */
export function GpuPanel({ local, tier, feature }: GpuPanelProps) {
  const plan = hardwareTier(tier)
  const fit = featureFit(feature, tier)
  const pct = Math.min(
    100,
    Math.round((feature.vramPeakMB / Math.max(1, plan.vramBudgetMB)) * 100)
  )
  const bar = {
    fits: 'bg-success',
    swaps: 'bg-warning',
    deferred: 'bg-warning',
    exceeds: 'bg-destructive',
  }[fit]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className="font-stashly bg-card!">
          <CpuFillIcon className="size-5" aria-hidden="true" />
          <span className="tabular-nums">
            {local ? `This GPU · ${local.tier}` : 'Checking GPU…'}
          </span>
          <DropdownIcon
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="font-stashly w-[min(26rem,calc(100vw-2rem))] p-0 text-xs"
      >
        <div className="border-b border-input px-4 py-3">
          <div className="text-sm uppercase">This browser&apos;s GPU</div>
          <div className="mt-0.5 truncate text-muted-foreground">
            {!local
              ? 'Asking the browser for its WebGPU adapter…'
              : local.device.webgpu
                ? (local.device.gpuName ??
                  'WebGPU adapter (the browser gives no name)')
                : 'No WebGPU here: models run in WebAssembly'}
          </div>
        </div>

        {local && (
          <div className="flex flex-col gap-1.5 border-b border-input px-4 py-3">
            <Row label="Tier">{local.tier}</Row>
            <Row label="shader-f16">
              {local.device.webgpu
                ? local.device.shaderF16
                  ? 'Yes'
                  : 'No'
                : '—'}
            </Row>
            <Row label="Largest buffer">
              {local.device.maxBufferSize
                ? `${Math.round(local.device.maxBufferSize / (1024 * 1024)).toLocaleString()} MB`
                : '—'}
            </Row>
            <Row label="Graphics memory">
              {local.device.webgpu ? local.memory : '—'}
            </Row>
            <Row label="Model budget">{local.budgetMB.toLocaleString()} MB</Row>
          </div>
        )}

        <div className="flex flex-col gap-2 px-4 py-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="truncate">
              {featureNumber(feature.num)} {feature.name} on {tier}
            </span>
            <span className={cn('font-medium', FIT_TONE[fit])}>{pct}%</span>
          </div>
          <div
            className="h-2 w-full overflow-hidden rounded-[4px] bg-muted"
            aria-hidden="true"
          >
            <div className={cn('h-full', bar)} style={{ width: `${pct}%` }} />
          </div>
          <div className="text-muted-foreground tabular-nums">
            Estimated peak {feature.vramPeakMB.toLocaleString()} MB of{' '}
            {plan.vramBudgetMB.toLocaleString()} MB. A roadmap estimate, not a
            measurement.
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
