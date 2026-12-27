import { LayoutMenu, LayoutMenuItem } from './ui/layout-menu'
import { cn } from '@/utils/styles'
import { useLocation, useSearchParams } from 'react-router'
import {
  WaterfallFillIcon,
  GridFillIcon,
  ListFillIcon,
  RiverFillIcon,
} from './icons'

/**
 * Pages with one way to show their content, by the part of the path after
 * `/:me`. The switch did nothing there and took room from a phone's header
 * (docs/ui-debt.md, item 23). Shares belongs here too, with new baselines for
 * `visual.spec.ts`'s shares-empty pictures.
 */
const PAGES_WITHOUT_LAYOUTS =
  /^\/[^/]+\/(settings|stash\/(storage|trash|invitations|demo|ai))(\/|$)/

const LayoutToggle = ({
  className,
  children,
  value,
  ...props
}: React.ComponentPropsWithoutRef<typeof LayoutMenu>) => {
  let location = useLocation()
  // Before any return: the header outlives route changes, so the hook count
  // must not depend on the path.
  let [searchParams] = useSearchParams()
  if (location.pathname.includes('/files')) return null
  if (PAGES_WITHOUT_LAYOUTS.test(location.pathname)) return null
  // The Images page opens on Waterfall; everywhere else defaults to Grid.
  const defaultLayout = location.pathname.endsWith('/images') ? 'waterfall' : 'grid'

  value = value ?? searchParams.get('layout') ?? defaultLayout
  return (
    <LayoutMenu
      className={cn('font-stashly', className)}
      value={value}
      defaultLayout={defaultLayout}
      variant="outline"
      {...props}
    >
      {children}
    </LayoutMenu>
  )
}

export function River() {
  let location = useLocation()
  if (
    !location.pathname.includes('/images') &&
    !location.pathname.includes('/videos')
  )
    return null
  return (
    <LayoutMenuItem tooltip="River view" value="river">
      <RiverFillIcon className="size-5! rotate-90" />
    </LayoutMenuItem>
  )
}

export function Waterfall() {
  let location = useLocation()
  if (
    !location.pathname.includes('/images') &&
    !location.pathname.includes('/videos')
  )
    return null
  return (
    <LayoutMenuItem tooltip="Waterfall view" value="waterfall">
      <WaterfallFillIcon className="size-5!" />
    </LayoutMenuItem>
  )
}

export function Grid() {
  return (
    <LayoutMenuItem tooltip="Grid view" value="grid">
      <GridFillIcon className="size-5!" />
    </LayoutMenuItem>
  )
}

export function List() {
  let location = useLocation()
  if (
    location.pathname.includes('/images') ||
    location.pathname.includes('/videos')
  )
    return null
  return (
    <LayoutMenuItem tooltip="List view" value="list">
      <ListFillIcon className="size-5! rotate-90" />
    </LayoutMenuItem>
  )
}

export { LayoutToggle }
