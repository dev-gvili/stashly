import { isRouteErrorResponse, useNavigate, useRevalidator, useRouteError } from 'react-router'
import type { Route } from '../+types/root'
import { useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from './ui/alert'
import { ButtonGroup } from './ui/button-group'
import { Button } from './ui/button'
import { ScrollArea } from './ui/scroll-area'
import { CopyFillIcon, ExpandCollapsedIcon, HomeFillIcon, RefreshIcon } from './icons'
import { isStashlyError } from '@/utils/api.errors'
import { isLostReply, reloadAfterLostReply, untilReachable } from '@/utils/lost-reply'

export function ErrorBoundary({
  error,
}: Route.ErrorBoundaryProps) {
  error = error ?? useRouteError()

  const navigate = useNavigate()
  const titleRef = useRef<HTMLHeadingElement | null>(null)
  const [showDetails, setShowDetails] = useState(false)
  useEffect(() => {
    titleRef.current?.focus()
  }, [])
  // The page never arrived. Loads it once the server answers again.
  const lost = isLostReply(error)
  const { revalidate } = useRevalidator()
  useEffect(() => {
    if (!lost) return
    let left = false
    untilReachable().then(() => {
      if (!left) reloadAfterLostReply(revalidate)
    })
    return () => {
      left = true
    }
  }, [lost, error])
  let message = 'Error!'
  let details = 'An unexpected error occurred.'
  let stack: string | undefined
  let status: number | undefined

  console.error('ErrorBoundary caught an error:', error)
  if (lost) {
    message = 'No connection'
    details = "Couldn't reach Stashly. Trying again…"
  } else if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? '404' : 'Error'
    status = error.status
    details = 
          // `throw data(msg, { status })` puts the message on `error.data`;
          // `statusText` defaults to 'Internal Server Error' whatever the
          // status, so reading it first would label a 403 as a server error.
          (typeof error.data === 'string' ? error.data : null) ||
          error.statusText ||
          details
  } else if (isStashlyError(error)) {
    message = error.name
    status = error.status
    details = error.message
    stack = error.stack
  } else if (import.meta.env.DEV && error instanceof Error) {
    message = error.name
    details = error.message
    stack = error.stack
  }

  return (
    <main className="w-full" role="alert" aria-live="assertive">
      <Alert className="bg-muted font-stashly">
        <AlertTitle
          className="flex justify-between w-full"
          ref={titleRef}
          tabIndex={-1}
        >
          <span className="text-md text-muted-foreground">{message}</span>
          <ButtonGroup>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-xs"
              aria-label="Reload"
              onClick={() => window.location.reload()}
            >
              <RefreshIcon className="size-5" />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-xs"
              aria-label="Go home"
              onClick={() => navigate('/')}
            >
              <HomeFillIcon className="size-5" />
            </Button>

            {stack && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-xs"
                aria-label="Copy error details"
                onClick={() => navigator.clipboard?.writeText(stack)}
              >
                <CopyFillIcon className="size-5" />
              </Button>
            )}

            <Button
              variant="ghost"
              size="icon-sm"
              className="text-xs"
              hidden={!stack}
              aria-label={showDetails ? 'Hide details' : 'Show details'}
              aria-expanded={showDetails}
              onClick={() => setShowDetails((s) => !s)}
            >
              <ExpandCollapsedIcon className="size-5" />
            </Button>
          </ButtonGroup>
        </AlertTitle>
        <AlertDescription>
          <span className="text-primary">{details}</span>
          {showDetails && stack && (
            <ScrollArea className="h-60 w-full">
              <div className="mt-8 w-full font-stashly text-sm text-foreground! flex flex-col gap-y-1">
                {stack.split('\n').map((line, index) => {
                  return (
                    <span key={index} className="w-full">
                      <span className="font-stashly text-muted-foreground/40 ">
                        {index}.{' '}
                      </span>
                      {line.trim()}
                      {index < stack.split('\n').length - 1 && <br />}
                    </span>
                  )
                })}
              </div>
            </ScrollArea>
          )}
        </AlertDescription>
      </Alert>
    </main>
  )
}
