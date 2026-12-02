import { InfoFillIcon, LoaderIcon, WarningFillIcon } from '@/components/icons'
import {
  tripwireHasFindings,
  type TripwireScanState,
} from '@/hooks/useTripwireScan'
import { Button } from '@/ui/button'
import { INVITE_SUBMIT } from '@/components/views/invitations/invite-form-fields'
import { cn } from '@/utils/styles'

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
})

/** "WebGPU · 2 Dec": where and when the stored scan ran (the mockup's device · time chip). */
function ScanChip({ state }: { state: TripwireScanState }) {
  if (state.phase === 'scanning') {
    return state.total > 0 ? (
      <span className="shrink-0 rounded-[4px] border border-input px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
        {state.done}/{state.total}
      </span>
    ) : null
  }
  if (state.phase !== 'ready') return null
  const parts = [
    state.backend ?? 'exact checks',
    dateFormat.format(new Date(state.scannedAt)),
  ]
  return (
    <span className="shrink-0 rounded-[4px] border border-input px-2 py-0.5 text-xs text-muted-foreground">
      {parts.join(' · ')}
    </span>
  )
}

function headline(state: TripwireScanState): string {
  const count = 'rows' in state ? state.rows.length : 0
  const things = `${count} ${count === 1 ? 'thing' : 'things'}`
  switch (state.phase) {
    case 'loading':
      return 'Tripwire is checking this file…'
    case 'no-text':
      return 'Tripwire has no text to scan in this file'
    case 'scanning':
      return count > 0
        ? `Tripwire found ${things} so far, still scanning`
        : 'Tripwire is scanning this file locally…'
    case 'error':
      return count > 0
        ? `Tripwire found ${things} but could not finish`
        : 'Tripwire could not scan this file'
    case 'ready':
      if (count > 0)
        return `Tripwire found ${things} in this file, scanned locally`
      return state.status === 'complete'
        ? 'Tripwire scanned this file locally: nothing found'
        : 'Tripwire partly scanned this file: nothing found so far'
  }
}

/**
 * Tripwire's result in the share dialog (docs/images/local-ai-features/
 * proto-01-tripwire.png): what was found in the file, masked, with the
 * evidence. While `blocked`, it stands in for the sharing controls and offers
 * "Share anyway"; the dialog shows them again once that is pressed.
 */
export function TripwirePanel({
  state,
  blocked,
  modelOff,
  onShareAnyway,
}: {
  state: TripwireScanState
  blocked: boolean
  /** "Scan before sharing" is off: only the exact checks ran. */
  modelOff: boolean
  onShareAnyway: () => void
}) {
  const hasFindings = tripwireHasFindings(state)
  const busy = state.phase === 'loading' || state.phase === 'scanning'
  const Icon = hasFindings ? WarningFillIcon : InfoFillIcon

  return (
    <section aria-label="Tripwire" className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-xl border border-input bg-muted/40 p-4 font-stashly text-sm">
        <div className="flex items-center gap-3">
          {busy ? (
            <LoaderIcon
              aria-hidden
              className="size-4 shrink-0 animate-spin text-muted-foreground"
            />
          ) : (
            <Icon
              aria-hidden
              className={cn(
                'size-4 shrink-0',
                hasFindings ? 'text-destructive' : 'text-muted-foreground'
              )}
            />
          )}
          <p className="min-w-0 flex-1 text-foreground">{headline(state)}</p>
          <ScanChip state={state} />
        </div>

        {'rows' in state && state.rows.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {state.rows.map((row, index) => (
              <li
                key={index}
                className="flex min-w-0 flex-wrap items-baseline gap-x-1.5"
              >
                <span aria-hidden className="text-xs text-muted-foreground">
                  ▸
                </span>
                <span
                  className={
                    row.severity === 'high'
                      ? 'text-destructive'
                      : 'text-foreground'
                  }
                >
                  {row.label}
                </span>
                {row.pageNum !== null && (
                  <span className="text-muted-foreground">
                    · p.{row.pageNum}
                  </span>
                )}
                {row.masked !== null && (
                  <span className="text-foreground">· {row.masked}</span>
                )}
                <span className="text-muted-foreground">({row.evidence})</span>
              </li>
            ))}
          </ul>
        )}

        {modelOff && state.phase !== 'no-text' && (
          <p className="text-xs text-muted-foreground">
            Exact checks only. Turn on Scan before sharing to also find names
            and addresses.
          </p>
        )}
      </div>

      {blocked && (
        <div className="flex">
          <Button
            type="button"
            variant="outline"
            onClick={onShareAnyway}
            className={INVITE_SUBMIT}
          >
            Share anyway
          </Button>
        </div>
      )}
    </section>
  )
}
