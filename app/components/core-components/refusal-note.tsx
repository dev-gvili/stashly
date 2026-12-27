import type { RefObject } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/ui/popover'

/**
 * Why an action was refused, beside the control that was pressed: a card's
 * menu button, a toolbar, a pin. It stays until it is dismissed (a press
 * anywhere else, or Escape) or the next answer comes.
 *
 * For a control with no room of its own. A window shows the reason inside
 * itself instead and stays open.
 *
 * @example
 * const anchor = useRef<HTMLButtonElement>(null)
 * const refusal = useRefusal(fetcher.data)
 * <RefusalNote anchor={anchor} {...refusal} />
 */
export function RefusalNote({
  anchor,
  message,
  clear,
}: {
  anchor: RefObject<HTMLElement | null>
  message: string | null
  clear: () => void
}) {
  if (!message) return null
  return (
    <Popover open onOpenChange={(open) => !open && clear()}>
      <PopoverAnchor virtualRef={anchor as RefObject<HTMLElement>} />
      <PopoverContent
        role="alert"
        side="bottom"
        align="end"
        sideOffset={8}
        collisionPadding={8}
        className="w-max max-w-64 border-input px-3 py-2 font-stashly text-sm text-rejected-foreground shadow-stashly"
        // The focus stays on the page, and a menu closing elsewhere takes the
        // focus back without taking the reason away.
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onFocusOutside={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        {message}
      </PopoverContent>
    </Popover>
  )
}
