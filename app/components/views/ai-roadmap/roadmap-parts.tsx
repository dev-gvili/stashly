import type { AiTier } from '@/ai/capabilities'
import type { StashlyFeature } from '@/ai/roadmap/features'
import {
  featureFit,
  featureFitLabel,
  type FeatureFit,
} from '@/ai/roadmap/roadmap'
import { cn } from '@/utils/styles'
import type { ReactNode } from 'react'

/** Theme tokens, so the colours hold in light and dark mode. */
export const FIT_TONE: Record<FeatureFit, string> = {
  fits: 'text-success-foreground',
  swaps: 'text-warning-foreground',
  deferred: 'text-warning-foreground',
  exceeds: 'text-destructive',
}

/** "#05": the catalogue number, padded so columns line up. */
export function featureNumber(num: number): string {
  return `#${String(num).padStart(2, '0')}`
}

export function FitLabel({
  feature,
  tier,
  className,
}: {
  feature: StashlyFeature
  tier: AiTier
  className?: string
}) {
  const fit = featureFit(feature, tier)
  return (
    <span
      className={cn('font-medium whitespace-nowrap', FIT_TONE[fit], className)}
    >
      {featureFitLabel(fit, tier)}
    </span>
  )
}

/** A panel section's label row: uppercase title, muted descriptor on the same baseline. */
export function SectionHeading({
  title,
  description,
  children,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-baseline justify-between gap-3 border-b border-input px-4 py-4',
        className
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="font-stashly text-sm uppercase">{title}</h2>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {children}
    </div>
  )
}

/** The panel surface every section of the page sits on. */
export const PANEL = 'overflow-hidden rounded-md border border-input bg-card'
