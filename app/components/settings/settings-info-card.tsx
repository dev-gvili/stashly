import { Card } from '@/ui/card'
import { cn } from '@/utils/styles'
import { useId, type ReactNode } from 'react'
import { SETTINGS_CARD } from './settings-layout'

/** A settings card with a title, a note beside it, and `SettingsInfoRow`s. */
export function SettingsInfoCard({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  const titleId = useId()
  return (
    <Card role="region" aria-labelledby={titleId} className={cn(SETTINGS_CARD, 'gap-0 overflow-hidden p-0')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-input px-5 py-4">
        <h3 id={titleId} className="text-sm text-foreground">
          {title}
        </h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
      </div>
      {children}
    </Card>
  )
}

/** One row: a label over a description, with a value and a control on the right (below them on a phone). */
export function SettingsInfoRow({
  label,
  description,
  children,
}: {
  label: string
  description: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-input px-5 py-3.5 last:border-b-0">
      <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
        <span className="text-sm text-foreground">{label}</span>
        <span className="text-xs text-muted-foreground">{description}</span>
      </div>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">{children}</div>
    </div>
  )
}
