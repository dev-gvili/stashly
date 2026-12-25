/**
 * What must not leave the browser with an error report or an event.
 *
 * Vinktar's SDK adds the page title, the referrer and a trail of recent clicks,
 * requests and console lines to what it sends. In Stashly those hold user
 * content: the title is "Stashly - {name}'s Stash", a search page's address is
 * the search text, and labels, storage addresses and console lines name files.
 */
import type { Breadcrumb } from '@vinktarhq/browser'

const withoutQuery = (url: unknown) =>
  typeof url === 'string' ? url.split(/[?#]/)[0] : url

/** An event or error report without the page title and any referrer's query. */
export function withoutPrivateText(
  report: Record<string, unknown>
): Record<string, unknown> {
  const { page_title: _title, ...context } = (report.context ?? {}) as Record<
    string,
    unknown
  >
  const payload = report.payload as Record<string, unknown> | undefined
  return {
    ...report,
    context: {
      ...context,
      ...('$referrer' in context && {
        $referrer: withoutQuery(context.$referrer),
      }),
    },
    ...(payload && {
      payload: {
        ...payload,
        ...('$initial_referrer' in payload && {
          $initial_referrer: withoutQuery(payload.$initial_referrer),
        }),
      },
    }),
  }
}

/** A click's `[aria-label="…"]`, up to the bracket that closes it. */
const LABEL = /\[aria-label="[\s\S]*?"\](?= > |$)/g

/**
 * One step of the trail without the user content in it, or null to drop it.
 *
 * @param origin - Our own origin. Its addresses hold ids; any other host is
 *   storage, whose path is the person's file.
 */
export function withoutPrivateCrumb(
  crumb: Breadcrumb,
  origin: string
): Breadcrumb | null {
  if (crumb.category === 'console') return null
  if (crumb.category === 'ui.click')
    return { ...crumb, message: crumb.message.replace(LABEL, '') }
  const url = crumb.data?.url
  if (
    crumb.category === 'http' &&
    typeof url === 'string' &&
    URL.canParse(url)
  ) {
    const host = new URL(url).origin
    if (host !== origin) {
      return {
        ...crumb,
        message: `${crumb.data?.method} ${host}`,
        data: { ...crumb.data, url: host },
      }
    }
  }
  return crumb
}
