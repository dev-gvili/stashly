import { useSyncExternalStore } from 'react'
import { isRouteErrorResponse, type DataStrategyResult } from 'react-router'
import { capitalize } from '@/utils/formaters'
import { isSearchIndexSubmission } from '@/utils/revalidation'
import { unansweredProperties } from '@/utils/request-unanswered'
import { trackUnanswered } from '@/.client/vinktar'

/**
 * Requests to our server that got no proper reply: the phone lost its signal,
 * or the server was being replaced.
 *
 * React Router shows the nearest error screen for any request that throws,
 * even one a small button sent, so a single lost request replaced the whole
 * page. `keepPageOnLostReply` runs in the root route's client middleware,
 * which every such request passes through, and turns those errors into
 * something the open page can live with. `ConnectionNotice` tells the person.
 */

export const LOST_REPLY_MESSAGE = "Couldn't reach Stashly. Your last action may not have gone through."

/** What `fetch` says when nothing came back, in Chrome, Firefox and Safari. */
const FETCH_FAILURES =
  /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed|network error|The network connection was lost|The Internet connection appears to be offline)/i

/** What a proxy answers for a server that is away. */
const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 503, 504])

/**
 * True when an error means "no reply from our server", false for an error our
 * server answered with and for a bug in our own code.
 *
 * @example
 * isLostReply(new TypeError('Failed to fetch')) // → true
 * isLostReply(new TypeError('x is not a function')) // → false
 */
export function isLostReply(error: unknown): boolean {
  if (isRouteErrorResponse(error)) return GATEWAY_STATUSES.has(error.status)
  if (!(error instanceof Error)) return false
  // The reply was cut off half way.
  if (error.message === 'Unable to decode turbo-stream response') return true
  return error instanceof TypeError && FETCH_FAILURES.test(error.message)
}

/** React Router wraps an action's result, a thrown error included, in `data()`. */
function errorOf(result: DataStrategyResult): unknown {
  const value = result.result
  if (value && typeof value === 'object' && 'type' in value && value.type === 'DataWithResponseInit' && 'data' in value) {
    return value.data
  }
  return value
}

let onScreen: string | null = null

/** Remembers which page is drawn, as path and search. Called by the root route. */
export function setPageOnScreen(path: string) {
  onScreen = path
}

/**
 * The URL of the page that is drawn. The browser's address isn't it: on Back it
 * changes before the page's data has arrived.
 *
 * @param address - `window.location.href`, for before the first page is drawn.
 */
export function pageOnScreen(address: string): string {
  return onScreen === null ? address : new URL(onScreen, address).href
}

export interface LostReplies {
  results: Record<string, DataStrategyResult>
  /** What was lost: an action, the open page's own data, or neither. */
  lost: 'action' | 'page' | 'load' | null
  /** The first lost request's error, also when `lost` is null: a page that never opened. */
  error?: unknown
}

/**
 * Replaces the lost replies among a request's results.
 *
 * - An action answers `{ success: false, error }`, the shape our routes refuse
 *   with, so the screen that sent it handles it like any refusal.
 * - The open page reloading itself keeps the data it has: the router uses what
 *   it holds for a route that has no result.
 * - A resource route's load (`/api/…`) answers nothing, once the server is
 *   back (see `lostReplyMiddleware`).
 * - Moving to another page stays an error: there is nothing to show for it.
 *   The error screen tries again by itself.
 *
 * @param request - The method and URL asked for, and the page that is drawn.
 */
export function keepPageOnLostReply(
  results: Record<string, DataStrategyResult>,
  request: { method: string; url: string; pageUrl: string }
): LostReplies {
  const failed = Object.entries(results).filter(
    ([, result]) => result.type === 'error' && isLostReply(errorOf(result))
  )
  if (failed.length === 0) return { results, lost: null }

  const kept = { ...results }
  const error = errorOf(failed[0][1])
  const target = new URL(request.url)
  const page = new URL(request.pageUrl)
  if (request.method !== 'GET') {
    for (const [id] of failed) {
      kept[id] = { type: 'data', result: { success: false, error: LOST_REPLY_MESSAGE } }
    }
    return { results: kept, lost: 'action', error }
  }
  if (target.pathname.startsWith('/api/')) {
    for (const [id] of failed) kept[id] = { type: 'data', result: undefined }
    return { results: kept, lost: 'load', error }
  }
  if (target.pathname === page.pathname && target.search === page.search) {
    for (const [id] of failed) delete kept[id]
    return { results: kept, lost: 'page', error }
  }
  return { results, lost: null, error }
}

// ── What the notice shows ──

/** Intents whose own words don't say what the person pressed. */
const ACTION_NAMES: Record<string, string> = {
  trash_item: 'Move to trash',
  trash_items: 'Move to trash',
  delete_item: 'Delete permanently',
  delete_items: 'Delete permanently',
  create_folder_inline: 'Create folder',
}

/**
 * Names an action for the person who pressed it, from the form's `intent`.
 *
 * @example
 * actionName('trash_item') // → 'Move to trash'
 * actionName('rename_item') // → 'Rename item'
 * actionName(null) // → 'Your last action'
 */
export function actionName(intent: unknown): string {
  if (typeof intent !== 'string' || !intent) return 'Your last action'
  return ACTION_NAMES[intent] ?? capitalize(intent.replaceAll('_', ' '))
}

/** Says in plain words how a reply was lost. */
export function lossReason(error: unknown, online: boolean): string {
  if (!online) return 'This device has no connection'
  if (isRouteErrorResponse(error)) return `The server was unavailable (${error.status})`
  if (error instanceof Error && error.message.startsWith('Unable to decode')) return 'The reply was cut off'
  return 'No reply from the server'
}

export interface LostRequest {
  kind: 'action' | 'page'
  /** What was asked for, e.g. "Move to trash". */
  name: string
  /** The lost action, to send again if the person asks. */
  resend?: { formData: FormData; method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; action: string; encType: 'application/x-www-form-urlencoded' | 'multipart/form-data' }
}

export interface ConnectionState {
  lost: LostRequest | null
  /** `waiting` between checks, `checking` during one, `back` once answered. */
  link: 'waiting' | 'checking' | 'back'
  /** When the next check runs, as `Date.now()`. Null unless waiting. */
  nextCheckAt: number | null
  /** What happened, oldest first. */
  log: { at: number; text: string }[]
}

const LOG_LIMIT = 20
const IDLE: ConnectionState = { lost: null, link: 'back', nextCheckAt: null, log: [] }
let state = IDLE
let reloading = false
const listeners = new Set<() => void>()

function update(patch: Partial<ConnectionState>, event?: string) {
  const log = event ? [...state.log, { at: Date.now(), text: event }].slice(-LOG_LIMIT) : state.log
  state = { ...state, log, ...patch }
  for (const listener of listeners) listener()
}

/** Shows the notice for a lost request, and adds it to the notice's log. */
export function reportLostRequest(lost: LostRequest, reason: string) {
  // A page that failed to reload must not hide the action lost just before it.
  const shown = lost.kind === 'page' && state.lost?.kind === 'action' ? state.lost : lost
  update({ lost: shown }, `${lost.name}: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}`)
}

/** Closes the notice. The log is kept for a retry, and dropped otherwise. */
export function closeLostRequest({ keepLog = false } = {}) {
  update({ lost: null, ...(keepLog ? {} : { log: [] }) }, undefined)
}

export function useConnection(): ConnectionState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
    () => IDLE
  )
}

/**
 * True while the page is being reloaded after a lost reply. A route whose
 * `shouldRevalidate` skips a reload of the same URL must let this one through.
 */
export function isReloadingAfterLostReply(): boolean {
  return reloading
}

export async function reloadAfterLostReply(revalidate: () => Promise<void>) {
  reloading = true
  try {
    await revalidate()
  } finally {
    reloading = false
  }
}

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15_000]
let reachable: Promise<void> | null = null
let skipDelay: (() => void) | null = null

/** Checks the connection at once instead of waiting for the next check. */
export function checkNow() {
  skipDelay?.()
}

/**
 * Resolves once our server answers again. Every caller shares one check, so a
 * page with many lost requests asks once per delay, not once per request.
 */
export function untilReachable(): Promise<void> {
  reachable ??= (async () => {
    for (let attempt = 0; ; attempt++) {
      const delay = RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]
      update({ link: 'waiting', nextCheckAt: Date.now() + delay })
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          window.removeEventListener('online', done)
          skipDelay = null
          resolve()
        }
        const timer = setTimeout(done, delay)
        window.addEventListener('online', done)
        skipDelay = done
      })
      update({ link: 'checking', nextCheckAt: null })
      const answered = await fetch('/api/health', { cache: 'no-store' }).then(
        (response) => response.ok,
        () => false
      )
      if (answered) return update({ link: 'back' }, 'Checked: Stashly answered')
      update({}, navigator.onLine ? 'Checked: no answer yet' : 'Checked: still no connection')
    }
  })().finally(() => {
    reachable = null
  })
  return reachable
}

/** The parts of React Router's route manifest this reads. */
interface RouteManifest {
  routes: Record<string, { id: string; module: string; hasDefaultExport?: boolean }>
}

/**
 * The browser files of the `/api/…` routes that pages send requests to.
 *
 * `stripe` is left out: only Stripe calls it, and its file is 210 KB. The rest
 * are empty or close to it.
 */
export function apiRouteModules(manifest: RouteManifest): string[] {
  return Object.values(manifest.routes)
    .filter((route) => route.id.startsWith('routes/api/') && route.id !== 'routes/api/stripe')
    .map((route) => route.module)
}

/**
 * Loads those files while the server is there to answer.
 *
 * React Router fetches a route's file the first time something is sent to it,
 * and reloads the whole page if that fails, dropping the action. The press on
 * Trash is often the first one, and after a deploy the old file name is gone
 * for good. A file the browser has imported once is never fetched again.
 */
export async function loadApiRouteModules() {
  const manifest = (window as { __reactRouterManifest?: RouteManifest }).__reactRouterManifest
  if (!manifest) return
  await Promise.allSettled(apiRouteModules(manifest).map((url) => import(/* @vite-ignore */ url)))
}

const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data'] as const

/** The root route's client middleware: see the top of this file. */
export async function lostReplyMiddleware(
  { request, pattern }: { request: Request; pattern: string },
  next: () => Promise<Record<string, DataStrategyResult>>
): Promise<Record<string, DataStrategyResult>> {
  const type = request.headers.get('content-type') ?? ''
  const encType = FORM_TYPES.find((t) => type.startsWith(t))
  // Copied first: sending the request uses up its body.
  const copy = request.method !== 'GET' && encType ? request.clone() : null
  const pageUrl = pageOnScreen(window.location.href)

  const { results, lost, error } = keepPageOnLostReply(await next(), {
    method: request.method,
    url: request.url,
    pageUrl,
  })
  if (!error) return results
  const formData = lost === 'action' ? await copy?.formData() : undefined
  // Background work nobody asked for retries on its own terms.
  const background = isSearchIndexSubmission(formData)
  if (!background) {
    const intent = formData?.get('intent')
    trackUnanswered(unansweredProperties({ lost, error, online: navigator.onLine, pattern, intent }))
  }
  if (!lost) return results
  const reason = lossReason(error, navigator.onLine)
  if (lost === 'page') reportLostRequest({ kind: 'page', name: 'Refresh this page' }, reason)
  if (lost === 'load') {
    reportLostRequest({ kind: 'page', name: 'Load part of this page' }, reason)
    // Answered at once, a dialog would show its empty state ("no links yet") as if
    // that were true. It stays loading; the reload that follows asks again.
    await untilReachable()
  }
  if (lost === 'action' && !background) {
    const url = new URL(request.url)
    reportLostRequest(
      {
        kind: 'action',
        name: actionName(formData?.get('intent')),
        resend: formData && encType
          ? { formData, method: request.method as 'POST', action: url.pathname + url.search, encType }
          : undefined,
      },
      reason
    )
  }
  return results
}
