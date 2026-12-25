import { AppContent } from '@/components/app-content'
import { AppSidebar } from '@/components/app-sidebar'
import { SidebarProvider } from '@/components/ui/sidebar'
import { authMiddleware, meMiddleware } from '@/services/middleware/auth'
import { listNotifications } from '@/services/notification-actions'
import { findAllMemberWorkspaces } from '@/services/workspace-actions'
import { getAiPreferences } from '@/services/settings-actions'
import { setAiGates } from '@/machines/indexing/ai-gates'
import { sidebarCookie } from '@/services/sidebar'
import { findStoragePlanOrDefault } from '@/services/storagePlan-actions'
import { Confirm } from '@/components/confirm-renderer'
import { DegradedNotice } from '@/components/core-components/degraded-notice'
import { ConnectionNotice } from '@/components/core-components/connection-notice'
import { UploadsOffNotice } from '@/components/core-components/uploads-off-notice'
import { Upload } from '@/components/upload'
import { UploadActorContext } from '@/machines/upload/upload.context'
import { UploadThumbnailRunner } from '@/components/upload/upload-thumbnail-runner'
import { sessionContext } from '@/.server/middleware/context'
import { log } from '@/services/log'
import { missingAccountFields } from '@/utils/account-setup'
import { useAiBackfill } from '@/hooks/useAiBackfill'
import { useEmbeddingBackfill } from '@/hooks/useEmbeddingBackfill'
import { useMetadataBackfill } from '@/hooks/useMetadataBackfill'
import { identifyUser } from '@/.client/vinktar'
import { useEffect } from 'react'
import { Outlet, type ShouldRevalidateFunction } from 'react-router'
import z from 'zod'
import type { Route } from './+types/layout'

export { ErrorBoundary } from '@/components/error-boundary'

// Every authenticated route hangs off this layout (see routes.ts), so these
// cover all of them and any route added later inherits them.
export const middleware: Route.MiddlewareFunction[] = [
  authMiddleware,
  meMiddleware,
]

export async function loader({ request, context }: Route.LoaderArgs) {
  // Resolved by the middleware above — no second getSession call.
  const session = context.get(sessionContext)
  // The user's plan, or the free plan when onboarding left none (or the id is stale).
  const plan = await findStoragePlanOrDefault(session.user.storagePlanId)

  // The sidebar's workspaces are read here, not in middleware: middleware runs
  // on every `.data` request, and this loader never revalidates, so a query
  // there ran on every navigation for a result nothing read (20 navigations,
  // 20 `WorkspaceMember` scans). This loader runs once per document load.
  const [sidebarCookieValue, notificationsPage, workspaces, aiPrefs] = await Promise.all([
    sidebarCookie.parse(request.headers.get('cookie')),
    listNotifications({ userId: session.user.id, limit: 30 }),
    findAllMemberWorkspaces(session.user.id),
    // The AI & privacy switches, so this tab's indexing queue honours them.
    getAiPreferences(session.user.id),
  ])

  // The page still opens without them, so this is the only trace of the fault.
  const missingFields = missingAccountFields(session.user)
  if (missingFields.length > 0) {
    log.error('account is missing fields uploads need', {
      user_id: session.user.id,
      fields: missingFields,
    })
  }

  return {
    user: session.user,
    uploadsOff: missingFields.length > 0,
    notifications: notificationsPage.notifications,
    workspaces: workspaces.map((member) => ({
      id: member.id,
      workspaceId: member.workspaceId,
      name: member.workspace.name,
      slug: member.workspace.slug || '',
      role: member.role,
      description: member.workspace.description,
    })),
    storagePlan: {
      id: plan.id,
      name: plan.name,
      tag: plan.tag,
      type: plan.type,
      storageLimit: z.coerce.number().parse(plan.storageLimit),
      priceCents: plan.priceCents,
    },
    sidebarState: sidebarCookieValue,
    aiPrefs,
  }
}

// The layout loader is heavy (storage plan, workspaces, notification seed), so
// it never revalidates on navigation. The notification bell stays live via the
// SSE stream (useNotificationStream) rather than by re-running this loader.
export const shouldRevalidate: ShouldRevalidateFunction = () => false

export default function StashlyLayout({ loaderData }: Route.ComponentProps) {
  const { user, uploadsOff, sidebarState, workspaces, aiPrefs } = loaderData
  // Seeds the AI gates the indexing queue reads (Settings → AI keeps them current).
  useEffect(() => setAiGates(aiPrefs), [aiPrefs])
  // Re-embeds chunks whose vectors never got written because a previous
  // session ended mid-run. Idle-scheduled and once per tab.
  useEmbeddingBackfill()
  // Reads the metadata of videos and audio whose upload-time step never ran.
  useMetadataBackfill()
  // Captions, OCR and scans that files saved earlier never got, while the app is idle.
  useAiBackfill()
  // Every signed-in page passes here: covers sign-in, sign-up and a restored session.
  useEffect(() => identifyUser(user.id), [user.id])
  return (
    // The upload manager's life is scoped to this layout on purpose. `auth/*`
    // sits under its own layout, so leaving the app for the sign-in page
    // unmounts this Provider, which stops the actor, its file machines, and
    // their in-flight requests.
    <UploadActorContext.Provider>
      <SidebarProvider defaultOpen={sidebarState}>
        <AppSidebar user={user} workspaces={workspaces} />
        <AppContent>
          <DegradedNotice />
          {uploadsOff && <UploadsOffNotice />}
          <Outlet />
          {/* Hands the upload machine its user; the floating upload panel
              that used to do this was retired for the header's New panel. */}
          <Upload user={user} hidden />
          <UploadThumbnailRunner />
          <ConnectionNotice />
          <Confirm />
        </AppContent>
      </SidebarProvider>
    </UploadActorContext.Provider>
  )
}
