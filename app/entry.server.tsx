import { PassThrough } from 'node:stream'
import { createReadableStreamFromReadable } from '@react-router/node'
import { isbot } from 'isbot'
import {
  renderToPipeableStream,
  type RenderToPipeableStreamOptions,
} from 'react-dom/server'
import {
  isRouteErrorResponse,
  ServerRouter,
  type EntryContext,
  type HandleErrorFunction,
} from 'react-router'
import { log } from '@/services/log'

/**
 * Records every error React Router turns into a 500: from a loader, an action,
 * middleware or drawing a page. Its default writes them to `console` only, so
 * the browser got "Unexpected Server Error" and Vinktar got nothing.
 *
 * Answers (404, 405) are left out, and so is a request the browser gave up on.
 * A 503 is a lost database, which `rethrowUnavailable` has logged.
 * The request id, the route and the user are on the scope already.
 */
export const handleError: HandleErrorFunction = (error, { request }) => {
  if (request.signal.aborted) return
  if (isRouteErrorResponse(error)) {
    if (error.status < 500 || error.status === 503) return
    error = (error as { error?: Error }).error ?? error
  }
  log.error('request failed', { method: request.method, error })
}

/** How long a streamed page may keep loading before it is cut off. */
export const streamTimeout = 5_000

/** React Router's own default, except that a streaming error goes to `log`. */
export default function handleRequest(
  request: Request,
  responseStatusCode: number,
  responseHeaders: Headers,
  routerContext: EntryContext
) {
  // https://httpwg.org/specs/rfc9110.html#HEAD
  if (request.method.toUpperCase() === 'HEAD') {
    return new Response(null, {
      status: responseStatusCode,
      headers: responseHeaders,
    })
  }

  return new Promise<Response>((resolve, reject) => {
    let shellRendered = false
    const userAgent = request.headers.get('user-agent')
    // Crawlers don't run scripts, so they wait for the whole page.
    const readyOption: keyof RenderToPipeableStreamOptions =
      (userAgent && isbot(userAgent)) || routerContext.isSpaMode
        ? 'onAllReady'
        : 'onShellReady'

    // A second later than the data stream's own limit, so it can still send
    // the boundaries that were refused.
    let timeoutId: ReturnType<typeof setTimeout> | undefined = setTimeout(
      () => abort(),
      streamTimeout + 1000
    )

    const { pipe, abort } = renderToPipeableStream(
      <ServerRouter context={routerContext} url={request.url} />,
      {
        [readyOption]() {
          shellRendered = true
          const body = new PassThrough({
            final(callback) {
              clearTimeout(timeoutId)
              timeoutId = undefined
              callback()
            },
          })
          responseHeaders.set('Content-Type', 'text/html')
          pipe(body)
          resolve(
            new Response(createReadableStreamFromReadable(body), {
              headers: responseHeaders,
              status: responseStatusCode,
            })
          )
        },
        onShellError(error: unknown) {
          reject(error)
        },
        onError(error: unknown) {
          responseStatusCode = 500
          // Before the shell, the error is rejected and reaches `handleError`.
          if (shellRendered && !request.signal.aborted)
            log.error('page stream failed', { error })
        },
      }
    )
  })
}
