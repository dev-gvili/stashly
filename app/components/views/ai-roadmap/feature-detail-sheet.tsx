import type { AiTier } from '@/ai/capabilities'
import {
  STASHLY_FEATURES,
  TIER_META,
  type StashlyFeature,
} from '@/ai/roadmap/features'
import { hardwareTier } from '@/ai/roadmap/roadmap'
import {
  AddIcon,
  CheckIcon,
  DropdownIcon,
  MinusFillIcon,
  RemoveIcon,
  WarningFillIcon,
} from '@/components/icons'
import { Button } from '@/ui/button'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/ui/sheet'
import type { ReactNode } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/table'
import { FitLabel, featureNumber } from './roadmap-parts'

const BY_NUM = new Map(STASHLY_FEATURES.map((f) => [f.num, f]))

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium tabular-nums">{children}</div>
    </div>
  )
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="font-stashly text-xs uppercase text-muted-foreground">
        {title}
      </h3>
      {children}
    </div>
  )
}

function FeatureLink({
  feature,
  done,
  onSelect,
}: {
  feature: StashlyFeature
  done?: boolean
  onSelect: (f: StashlyFeature) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(feature)}
      className="inline-flex items-center gap-1.5 text-xs font-medium hover:text-primary"
    >
      {done ? (
        <CheckIcon className="size-4 text-success-foreground" aria-hidden="true" />
      ) : (
        <DropdownIcon
          className="size-4 -rotate-90 text-muted-foreground"
          aria-hidden="true"
        />
      )}
      <span className="tabular-nums">#{feature.num}</span>
      <span>{feature.name}</span>
    </button>
  )
}

interface FeatureDetailSheetProps {
  feature: StashlyFeature | null
  selected: ReadonlySet<number>
  tier: AiTier
  onClose: () => void
  onSelectFeature: (feature: StashlyFeature) => void
  onToggle: (num: number) => void
  onOpenPipeline: (num: number) => void
}

/** Everything the catalogue says about one feature, beside the roadmap. */
export function FeatureDetailSheet({
  feature,
  selected,
  tier,
  onClose,
  onSelectFeature,
  onToggle,
  onOpenPipeline,
}: FeatureDetailSheetProps) {
  return (
    <Sheet open={feature !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-2xl"
      >
        {feature && (
          <FeatureDetail
            feature={feature}
            selected={selected}
            tier={tier}
            onSelectFeature={onSelectFeature}
            onToggle={onToggle}
            onOpenPipeline={onOpenPipeline}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function FeatureDetail({
  feature,
  selected,
  tier,
  onSelectFeature,
  onToggle,
  onOpenPipeline,
}: Omit<FeatureDetailSheetProps, 'feature' | 'onClose'> & {
  feature: StashlyFeature
}) {
  const isSelected = selected.has(feature.num)
  const missing = feature.dependsOn.filter((n) => !selected.has(n))
  const budget = hardwareTier(tier).vramBudgetMB

  return (
    <div className="font-stashly flex flex-col">
      <SheetHeader className="sticky top-0 z-10 gap-3 border-b border-input bg-sidebar px-6 py-5 pr-12">
        <SheetClose asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close"
            className="absolute top-4 right-4 size-7"
          >
            <RemoveIcon className="size-4" />
          </Button>
        </SheetClose>
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
          <span>{featureNumber(feature.num)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-foreground">
            {TIER_META[feature.tier].label}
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
        <div>
          <SheetTitle className="text-xl font-semibold tracking-tight">
            {feature.name}
          </SheetTitle>
          <SheetDescription className="mt-0.5">
            {feature.subtitle}
          </SheetDescription>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onOpenPipeline(feature.num)}
          >
            Pipeline graph
          </Button>
          <Button
            variant={isSelected ? 'default' : 'secondary'}
            size="sm"
            aria-pressed={isSelected}
            onClick={() => onToggle(feature.num)}
          >
            {isSelected ? (
              <MinusFillIcon className="size-4" />
            ) : (
              <AddIcon className="size-4" />
            )}
            {isSelected ? 'In build stack' : 'Add to stack'}
          </Button>
        </div>
      </SheetHeader>

      <div className="flex flex-col gap-6 px-6 py-6">
        <div className="grid grid-cols-2 gap-4 border-b border-input pb-6 sm:grid-cols-4">
          <Fact label="Estimated VRAM">{feature.vramLabel}</Fact>
          <Fact label="First-run download">{feature.downloadLabel}</Fact>
          <Fact label="Min GPU tier">{feature.minGpuTier}</Fact>
          <Fact label={`On ${tier} (${budget.toLocaleString()} MB)`}>
            <FitLabel feature={feature} tier={tier} className="text-xs" />
          </Fact>
        </div>

        <Block title="What it does">
          <p className="text-sm leading-relaxed">{feature.description}</p>
        </Block>
        <Block title="Real-world use">
          <p className="text-sm leading-relaxed">{feature.useCase}</p>
        </Block>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-muted-foreground">
          <span>
            <strong className="font-medium text-foreground">Modalities:</strong>{' '}
            {feature.modalities.join(', ')}
          </span>
          <span>
            <strong className="font-medium text-foreground">Triggers:</strong>{' '}
            {feature.triggers.join(', ')}
          </span>
        </div>

        {(feature.dependsOn.length > 0 || feature.unlocks.length > 0) && (
          <div className="flex flex-col gap-3 border-t border-input pt-5">
            {isSelected && missing.length > 0 && (
              <div className="flex items-start gap-2 rounded-md bg-warning/10 px-3 py-2.5 text-xs text-warning-foreground">
                <WarningFillIcon
                  className="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  The build stack is missing what this needs:{' '}
                  {missing
                    .map((n) => `#${n} ${BY_NUM.get(n)?.name ?? ''}`)
                    .join(', ')}
                  .
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Block title="Requires">
                {feature.dependsOn.length === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    Nothing upstream
                  </span>
                ) : (
                  <div className="flex flex-col items-start gap-1">
                    {feature.dependsOn.map((n) => {
                      const dep = BY_NUM.get(n)
                      return dep ? (
                        <FeatureLink
                          key={n}
                          feature={dep}
                          done={selected.has(n)}
                          onSelect={onSelectFeature}
                        />
                      ) : null
                    })}
                  </div>
                )}
              </Block>
              <Block title="Unlocks">
                {feature.unlocks.length === 0 ? (
                  <span className="text-xs text-muted-foreground">
                    Nothing downstream
                  </span>
                ) : (
                  <div className="flex flex-col items-start gap-1">
                    {feature.unlocks.map((n) => {
                      const child = BY_NUM.get(n)
                      return child ? (
                        <FeatureLink
                          key={n}
                          feature={child}
                          onSelect={onSelectFeature}
                        />
                      ) : null
                    })}
                  </div>
                )}
              </Block>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-input pt-5">
          <h3 className="font-stashly text-xs uppercase text-muted-foreground">
            Models and licences
          </h3>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-0">Model</TableHead>
                <TableHead>Licence</TableHead>
                <TableHead>Dtype</TableHead>
                <TableHead className="pr-0 text-right">Size</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feature.models.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="pl-0 align-top text-xs whitespace-normal">
                    <div className="break-all">{m.id}</div>
                    <div className="mt-0.5 text-muted-foreground">{m.role}</div>
                  </TableCell>
                  <TableCell className="align-top text-xs">
                    {m.licence}
                  </TableCell>
                  <TableCell className="align-top text-xs">{m.dtype}</TableCell>
                  <TableCell className="pr-0 text-right align-top text-xs tabular-nums whitespace-normal">
                    {m.sizeLabel}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {feature.avoidModels && feature.avoidModels.length > 0 && (
            <p className="text-xs text-destructive">
              <strong className="font-medium">Not used:</strong>{' '}
              {feature.avoidModels.join(' · ')}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-4 border-t border-input pt-5">
          <Block title="Implementation and storage">
            <p className="text-sm leading-relaxed">{feature.implementation}</p>
            <p className="text-xs text-muted-foreground">
              {feature.costSummary}
            </p>
          </Block>
          <Block title="Data honesty">
            <p className="text-sm leading-relaxed">{feature.dataHonestyRule}</p>
          </Block>
          {feature.codeSnippet && (
            <Block title="Contract sketch">
              <pre className="overflow-x-auto rounded-md border border-input bg-muted p-3.5 text-xs leading-relaxed">
                <code>{feature.codeSnippet}</code>
              </pre>
            </Block>
          )}
        </div>
      </div>
    </div>
  )
}
