import { Outlet } from 'react-router'
import { BrandLogo } from '@/components/views/sign-in/brand-logo'
import { optionalAuthMiddleware } from '@/services/middleware/auth'
import { sharePageHeaders } from '@/services/share-visitor'
import type { Route } from './+types/layout'

export { ErrorBoundary } from '@/components/error-boundary'

export const middleware: Route.MiddlewareFunction[] = [
  sharePageHeaders,
  optionalAuthMiddleware,
]

/** The frame of every share page: no sidebar, nothing of the owner's stash. */
export default function ShareLayout() {
  return (
    // The body never scrolls, so the page does.
    <div className="flex h-dvh flex-col overflow-y-auto bg-background font-stashly text-foreground">
      <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center border-b border-input bg-sidebar px-4">
        <BrandLogo />
      </header>
      <Outlet />
    </div>
  )
}
