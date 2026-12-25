import type { ServerBuild } from 'react-router'
import {
  DATABASE_UNAVAILABLE_MESSAGE,
  isDatabaseUnavailable,
  StashlyErrorCode,
  toRouteError,
} from '@/utils/api.errors'
import { log } from '@/services/log'

/**
 * Rethrows a lost database as a 503 that survives to the browser, and any other
 * error as it is. The page then waits and tries again by itself
 * (`app/utils/lost-reply.ts`) instead of showing an error screen.
 *
 * The real error is only logged: it can name the database's host.
 */
export function rethrowUnavailable(error: unknown): never {
  if (!isDatabaseUnavailable(error)) throw error
  log.error('database unreachable', { error })
  throw toRouteError(
    StashlyErrorCode.SERVICE_UNAVAILABLE,
    DATABASE_UNAVAILABLE_MESSAGE
  )
}

type Handler = (...args: never[]) => unknown

/** Runs a loader, action or middleware as it is, and looks at the error only if it throws. */
function guard<T extends Handler | undefined>(handler: T): T {
  if (!handler) return handler
  const guarded = async (...args: never[]) => {
    try {
      return await handler(...args)
    } catch (error) {
      rethrowUnavailable(error)
    }
  }
  return guarded as unknown as T
}

const guardedBuilds = new WeakMap<ServerBuild, ServerBuild>()

/**
 * Makes every route's loader, action and middleware answer 503 when the
 * database can't be reached, so no route has to check for it.
 *
 * It wraps the routes and not the Prisma client: an extension there ran on
 * every query and made a transaction 16% slower (25 Dec 2026).
 *
 * The server asks for its build on every request; one build is wrapped once.
 */
export function withDatabase503(build: ServerBuild): ServerBuild {
  const ready = guardedBuilds.get(build)
  if (ready) return ready
  const routes: ServerBuild['routes'] = {}
  for (const [id, route] of Object.entries(build.routes)) {
    if (!route) continue
    const { loader, action, middleware } = route.module
    routes[id] = {
      ...route,
      module: {
        ...route.module,
        loader: guard(loader),
        action: guard(action),
        middleware: middleware?.map(guard),
      },
    }
  }
  const guarded = { ...build, routes }
  guardedBuilds.set(build, guarded)
  return guarded
}
