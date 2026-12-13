import { cn } from '@/utils/styles'
import { Badge } from '@/ui/badge'
import { Switch } from '@/ui/switch'
import { useEffect, useId, type ComponentType, type ReactNode, type SVGProps } from 'react'
import { useFetcher } from 'react-router'

/**
 * One settings switch row: optional icon tile (or a larger `visual` in its
 * place), label, description and a square switch. The switch shows a pending value at once (read from the
 * fetcher's submission); a failed write drops it back to the saved value and
 * calls `onError`. The row text labels and describes the switch but is not a
 * second click target.
 *
 * A row with `unavailable` stands for something not built yet: it shows that
 * text as a badge and draws its switch off and disabled, whatever is saved,
 * because the switch would run nothing either way.
 */
export function SettingsSwitchRow({
  intent,
  prefKey,
  label,
  description,
  checked,
  icon: Icon,
  visual,
  unavailable,
  onError,
}: {
  intent: string
  prefKey: string
  label: string
  description: string
  checked: boolean
  icon?: ComponentType<SVGProps<SVGSVGElement>>
  /** Replaces the icon tile, e.g. an animated vector. */
  visual?: ReactNode
  /** Badge text for a switch that does nothing yet, e.g. "Not built yet". */
  unavailable?: string
  onError: (failed: boolean) => void
}) {
  const fetcher = useFetcher<{ ok: true } | { error: string }>()
  const labelId = useId()
  const descriptionId = useId()
  const unavailableId = useId()

  const pending = fetcher.formData?.get('value')
  const value = !unavailable && (pending != null ? pending === 'true' : checked)

  useEffect(() => {
    if (fetcher.state !== 'idle' || !fetcher.data) return
    onError('error' in fetcher.data)
  }, [fetcher.state, fetcher.data, onError])

  return (
    <div className="flex items-center gap-4 border-b border-input px-5 py-4 last:border-b-0">
      {visual ? (
        <div className="flex shrink-0 items-center gap-1">{visual}</div>
      ) : Icon && (
        <div className="grid size-8.5 shrink-0 place-items-center rounded-md bg-secondary text-secondary-foreground">
          <Icon aria-hidden className="size-4" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <span id={labelId} className="text-sm text-foreground">
            {label}
          </span>
          {unavailable && <Badge id={unavailableId}>{unavailable}</Badge>}
        </span>
        <span id={descriptionId} className="text-xs text-muted-foreground">
          {description}
        </span>
      </div>
      <Switch
        shape="square"
        checked={value}
        disabled={!!unavailable}
        aria-labelledby={labelId}
        // A screen reader hears why the switch is disabled before what it would do.
        aria-describedby={unavailable ? `${unavailableId} ${descriptionId}` : descriptionId}
        onCheckedChange={(next) =>
          fetcher.submit({ intent, key: prefKey, value: String(next) }, { method: 'post' })
        }
        className={cn(
          'focus-visible:ring-3 focus-visible:ring-ring/50',
          // Indigo is spent on the checked track (the primitive draws it muted).
          'data-[state=checked]:bg-primary! **:data-[slot=switch-thumb]:data-[state=checked]:bg-primary-foreground!'
        )}
      />
    </div>
  )
}
