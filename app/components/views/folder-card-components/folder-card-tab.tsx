import { memo } from 'react'
import { FolderIcon } from '@/components/icons'
import { ItemCard, type ItemCardProps } from '@/components/stash/item-card'
import { useItemCard } from '@/hooks/useItemCard'
import { formatMediaDate, formatSize } from '@/utils/formaters'
import { cn } from '@/utils/styles'
import { folderPathLeft } from '@/utils/folder-shape'

// 1:1 viewBox; tab notch top-left, cover strip showing above the folder body.
const VIEW = 300
const TAB_T = 62
const TAB_R = 200
const BODY_T = 100
const FOLDER_PATH = folderPathLeft(VIEW, VIEW, TAB_T, TAB_R, BODY_T)

/** On the folder's tab and body; under `sm`, a name over one line of details. */
function FolderTabText() {
  const { name, createdAt, folder, inclusiveSize } = useItemCard()
  const count = folder?.inclusiveChildCount ?? folder?.childCount
  const [sizeNum, sizeUnit] = formatSize('byte', 'unit', inclusiveSize).split(
    ' '
  )

  return (
    <div className="max-sm:flex max-sm:min-w-0 max-sm:flex-1 max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-3 sm:contents">
      {/* top-[20.7%] = tab top (62/300) — the title sits on the tab itself */}
      <div className="max-sm:contents sm:absolute sm:left-[6.5%] sm:top-[20.7%] sm:w-[52%] sm:pt-2">
        <div className="truncate text-lg font-semibold tracking-tight text-card-foreground max-sm:w-full max-sm:text-base">
          {name}
        </div>
        <div className="mt-0.5 font-stashly text-xs text-muted-foreground">
          {formatMediaDate(createdAt)}
        </div>
      </div>
      <div className="flex items-baseline justify-between max-sm:mt-0.5 max-sm:gap-3 sm:absolute sm:bottom-[7.5%] sm:left-[6.5%] sm:right-[6.5%]">
        <div className="flex items-baseline gap-1.5">
          <span className="text-sm font-bold leading-none tracking-tight text-card-foreground max-sm:text-xs">
            {sizeNum}
          </span>
          <span className="text-sm text-muted-foreground max-sm:text-xs">{sizeUnit}</span>
        </div>
        {typeof count === 'number' && (
          <span className="font-stashly text-xs text-muted-foreground">
            {count.toLocaleString()} items
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * Variant B — Tab. Square card: accent cover strip on top, edge-to-edge
 * folder body with tab notch, size + item count footer.
 * Under `sm`, where a grid is one column and a square fills the screen, it is a
 * short row instead: checkbox, icon, name over details, menu.
 * Wraps `ItemCard` so it inherits navigation, drag-and-drop, and selection.
 * Memoized like `FileCardDetail`: new rows must not redraw the cards beside them.
 */
export const FolderCardTab = memo(function FolderCardTab({ className, children, ...item }: ItemCardProps) {
  return (
    <ItemCard
      {...item}
      className={cn(
        'h-full border-none! bg-card flex flex-col gap-0 rounded-2xl! p-2 has-[[data-slot=item-checkbox][data-state=checked]]:ring-inset has-[[data-slot=item-checkbox][data-state=checked]]:ring-primary/50',
        className
      )}
    >
      {/* h-full stretches to match sibling ItemCards in the row; aspect-square
          only kicks in as the intrinsic size when the row has no file cards.
          rounded-sm (8px) = the card's 16px (FileCardDetail's corner) minus
          its p-2 (8px) gutter. The ring lives here, on the square wrapper —
          not on the <svg>, which only draws the folder path. */}
      <div className="relative aspect-square h-full w-full overflow-hidden rounded-sm border-none! bg-card max-sm:flex max-sm:aspect-auto max-sm:items-center max-sm:gap-3 max-sm:px-1">
        {/* Accent cover strip. Only the area above the folder body (y < 100/300)
            is ever exposed — keep the bright layer out of the lower card so
            sub-pixel seams from the non-uniformly scaled SVG can't bleed white
            through the bottom edge. h-2/5 overlaps the body top with margin. */}
        <svg
          viewBox={`0 0 ${VIEW} ${VIEW}`}
          width="100%"
          height="100%"
          preserveAspectRatio="none"
          className="absolute inset-0 block fill-muted stroke-muted stroke-[1.5] max-sm:hidden"
        >
          <path d={FOLDER_PATH} />
        </svg>
        <FolderIcon aria-hidden className="size-6 shrink-0 text-muted-foreground sm:hidden" />
        <FolderTabText />
        <ItemCard.Header className="absolute inset-x-0 top-0 flex invisible items-start justify-between py-2.5 pr-1.5 pl-2 group-hover/card:visible pointer-coarse:visible has-[[data-slot=dropdown-menu-trigger]:is([data-state=open],[data-refused])]:visible has-[[data-slot=item-checkbox][data-state=checked]]:visible max-sm:contents max-sm:visible">
          <ItemCard.Checkbox name="selectedItems" className="backdrop-blur-sm group-hover/card:flex! max-sm:order-first max-sm:place-self-center" />
          {/* Actions trigger sits on the accent cover strip — pair it with
              primary-foreground so it stays legible in both themes. */}
          <ItemCard.Actions className="has-[[data-slot=dropdown-menu-trigger]:is([data-state=open],[data-refused])]:flex! has-[[data-slot=dropdown-menu-trigger][data-state=open]]:bg-primary! data-[state=open]:flex! data-refused:flex!">
            {children}
          </ItemCard.Actions>
        </ItemCard.Header>
      </div>
    </ItemCard>
  )
})
