import {
  captureException,
  getClient,
  getUserId,
  identify,
  init,
  page,
  reset,
  track,
} from '@vinktarhq/browser'
import { withoutPrivateCrumb, withoutPrivateText } from '@/utils/report-privacy'
import type { UnansweredProperties } from '@/utils/request-unanswered'

/** The signed-in user seen before `startVinktar` ran, identified once it does. */
let pendingUserId: string | undefined

/**
 * Starts Vinktar in the browser, once. The root loader hands over the key,
 * release and environment from the server's own, so they are runtime config
 * rather than values baked into the bundle at build time.
 *
 * Without a key (local dev with none set) it stays off.
 *
 * @param config - `key`: the project's public write key; `release`: the git SHA of
 *   the deploy; `environment`: `production`, `staging` or `development`.
 *
 * @example
 * useEffect(() => startVinktar(loaderData.vinktar), [])
 */
export function startVinktar(config: { key?: string; release?: string; environment?: string }) {
  if (getClient() || !config.key) return
  init({
    writeKey: config.key,
    release: config.release,
    environment: config.environment,
    // Our own requests carry the visit's device and session ids, which the
    // server's `vinktarRequest()` adopts.
    propagateIdentity: [window.location.origin],
    // `trackRouteView` sends them instead, named by route: the SDK's own carry
    // only the URL, whose ids split one page into a row per folder.
    autoPageviews: false,
    beforeSend: withoutPrivateText,
    beforeTrack: withoutPrivateText,
    beforeBreadcrumb: (crumb) => withoutPrivateCrumb(crumb, window.location.origin),
  })
  if (pendingUserId) identifyUser(pendingUserId)
}

/**
 * Links this visit to the signed-in user. Safe to call on every render of the
 * app layout: it only identifies when the user changes. Called before
 * `startVinktar` (child effects run before the root's), it waits for it.
 *
 * @param userId - The user's database id.
 *
 * @example
 * useEffect(() => identifyUser(user.id), [user.id])
 */
export function identifyUser(userId: string) {
  if (!getClient()) {
    pendingUserId = userId
    return
  }
  if (getUserId() !== userId) identify(userId)
}

/**
 * Forgets the user on sign-out and starts a new device id, so the next person
 * on this browser is not attributed to the previous one.
 *
 * @example
 * resetVinktarUser()
 */
export function resetVinktarUser() {
  pendingUserId = undefined
  reset()
}

/**
 * Records a page view named by the route it rendered, not its URL.
 *
 * @param view - `routeId`: the leaf route's id (`routes/stash/folder`);
 *   `pattern`: its path pattern (`/:me/stash/folders/:folderId`);
 *   `durationMs`: from the navigation starting to this render, or the time
 *   since the document started loading on the first view; `initial`: the
 *   document load rather than a client navigation; `from`: the route the
 *   previous view rendered, left out on the first view, which has none.
 *
 * @example
 * trackRouteView({ routeId: leaf.id, pattern, durationMs: 120, initial: false, from })
 */
export function trackRouteView(view: {
  routeId: string
  pattern: string
  durationMs: number
  initial: boolean
  from?: { routeId: string; pattern: string }
}) {
  if (!getClient()) return
  page(view.routeId, {
    route_id: view.routeId,
    route_pattern: view.pattern,
    duration_ms: Math.round(view.durationMs),
    initial: view.initial,
    ...(view.from && {
      from_route_id: view.from.routeId,
      from_route_pattern: view.from.pattern,
    }),
  })
}

/**
 * Records an error React Router caught: from drawing a page, or from code that
 * ran in the browser while loading one. The router hands these to an error
 * screen, so the SDK, which only hears uncaught ones, never saw them.
 *
 * May run before `startVinktar`: the SDK keeps calls until it is started.
 *
 * @param error - What was thrown.
 * @param info - `pattern`: the route pattern of the page.
 *
 * @example
 * if (isUnreportedError(error)) captureRouteError(error, { pattern })
 */
export function captureRouteError(error: unknown, info: { pattern?: string }) {
  captureException(error, {
    handled: true,
    tags: { caught_by: 'router', route_pattern: info.pattern ?? 'unknown' },
  })
}

/** Pressing the same thing again within this time is the same outage. */
const UNANSWERED_REPEAT_MS = 60_000
const unansweredAt = new Map<string, number>()

/**
 * Records a request that got no reply, once a minute per kind, route and
 * intent. With no connection the SDK holds it and sends it when there is one.
 *
 * @example
 * trackUnanswered({ kind: 'action', reason: 'offline', route_pattern: 'api/items', intent: 'trash_item' })
 */
export function trackUnanswered(properties: UnansweredProperties) {
  const what = [properties.kind, properties.route_pattern, properties.intent].join(' ')
  const now = Date.now()
  if (now - (unansweredAt.get(what) ?? -Infinity) < UNANSWERED_REPEAT_MS) return
  unansweredAt.set(what, now)
  track('request_unanswered', { ...properties })
}
