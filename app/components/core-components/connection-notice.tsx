import { useEffect, useState } from 'react'
import { useFetcher, useRevalidator } from 'react-router'
import { CheckIcon, CopyIcon, ExpandCollapsedIcon, RefreshIcon, WarningFillIcon } from '@/components/icons'
import { Button } from '@/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/collapsible'
import { useClipboard } from '@/hooks/useClipboard'
import { cn } from '@/utils/styles'
import {
  checkNow,
  closeLostRequest,
  loadApiRouteModules,
  reloadAfterLostReply,
  untilReachable,
  useConnection,
  type ConnectionState,
} from '@/utils/lost-reply'

const clock = (at: number) => new Date(at).toLocaleTimeString()

/** "Next check in 4 s", counted down while it is on screen. */
function LinkStatus({ link, nextCheckAt }: Pick<ConnectionState, 'link' | 'nextCheckAt'>) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (nextCheckAt === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [nextCheckAt])
  if (link === 'back') return 'Look at the page first, then try again if it isn’t done.'
  if (nextCheckAt === null) return 'Checking the connection…'
  return `Next check in ${Math.max(1, Math.ceil((nextCheckAt - now) / 1000))} s`
}

/**
 * Says that a request got no reply, over whatever page is open.
 *
 * Reading is retried by itself: once the server answers, the page's data is
 * loaded again. An action never is, because it may have gone through with only
 * its answer lost. The reload shows what really happened, and "Try again"
 * sends it once more. "Details" lists what was tried and when.
 */
export function ConnectionNotice() {
  const { lost, link, nextCheckAt, log } = useConnection()
  const fetcher = useFetcher<{ success?: boolean; error?: string }>()
  const { revalidate } = useRevalidator()
  const { copy, copied } = useClipboard()

  useEffect(() => {
    loadApiRouteModules()
  }, [])

  useEffect(() => {
    if (!lost) return
    let replaced = false
    untilReachable().then(async () => {
      if (replaced) return
      if (lost.kind === 'page') closeLostRequest()
      await reloadAfterLostReply(revalidate)
    })
    return () => {
      replaced = true
    }
  }, [lost])

  // The server's own answer to "Try again", when it said no.
  const refusal = !lost && fetcher.state === 'idle' ? fetcher.data?.error : undefined
  if (!lost && !refusal) return null

  const back = !!lost && link === 'back'
  const resend = lost?.resend
  const title = refusal
    ? 'That didn’t work'
    : back
      ? 'You’re connected again'
      : navigator.onLine
        ? 'Stashly isn’t answering'
        : 'You’re offline'

  return (
    <section
      aria-label="Connection"
      // An open menu turns pointer events off for the rest of the page.
      className="pointer-events-auto fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md overflow-hidden rounded-xl border border-input bg-popover text-popover-foreground shadow-stashly motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4"
    >
      <Collapsible>
        <div className="flex items-start gap-3 p-4">
          <div
            className={cn(
              'grid size-10 shrink-0 place-items-center rounded-md',
              back ? 'bg-success/15 text-success' : 'bg-warning/15 text-warning'
            )}
          >
            {back ? <CheckIcon className="size-5" /> : <WarningFillIcon className="size-5" />}
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div role="status" className="space-y-1">
              <p className="text-base">{title}</p>
              <p className="text-sm text-muted-foreground">
                {refusal ??
                  (lost?.kind === 'action'
                    ? `“${lost.name}” may not have gone through. Nothing is sent again unless you ask.`
                    : 'This page stays open and updates by itself.')}
              </p>
            </div>
            {lost && (
              <p className="text-xs text-muted-foreground">
                <LinkStatus link={link} nextCheckAt={nextCheckAt} />
              </p>
            )}
          </div>
        </div>

        <CollapsibleContent>
          <div className="flex items-start gap-2 border-t border-input bg-muted px-4 py-3">
            <ol className="max-h-40 min-w-0 flex-1 space-y-1 overflow-y-auto text-xs">
              {log.map((entry, index) => (
                <li key={index} className="flex gap-3">
                  <time className="shrink-0 text-muted-foreground">{clock(entry.at)}</time>
                  <span className="min-w-0 wrap-break-word">{entry.text}</span>
                </li>
              ))}
            </ol>
            <Button
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={copied ? 'Copied' : 'Copy details'}
              onClick={() => copy(log.map((entry) => `${clock(entry.at)}  ${entry.text}`).join('\n'))}
            >
              {copied ? <CheckIcon className="size-5" /> : <CopyIcon className="size-5" />}
            </Button>
          </div>
        </CollapsibleContent>

        <div className="flex items-center gap-2 border-t border-input p-2">
          {log.length > 0 && (
            <CollapsibleTrigger asChild>
              <Button variant="ghost" className="h-11">
                <ExpandCollapsedIcon className="size-5" />
                Details
              </Button>
            </CollapsibleTrigger>
          )}
          <Button
            variant="ghost"
            className="ml-auto h-11"
            onClick={() => {
              closeLostRequest()
              fetcher.reset()
            }}
          >
            Dismiss
          </Button>
          {resend && (
            <Button
              className="h-11"
              onClick={() => {
                closeLostRequest({ keepLog: true })
                fetcher.submit(resend.formData, {
                  method: resend.method,
                  action: resend.action,
                  encType: resend.encType,
                })
              }}
            >
              Try again
            </Button>
          )}
          {lost?.kind === 'page' && (
            <Button className="h-11" disabled={link !== 'waiting'} onClick={checkNow}>
              <RefreshIcon className="size-5" />
              Check now
            </Button>
          )}
        </div>
      </Collapsible>
    </section>
  )
}
