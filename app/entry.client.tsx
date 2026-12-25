import { startTransition, StrictMode } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { HydratedRouter } from 'react-router/dom'
import { captureRouteError } from '@/.client/vinktar'
import { isUnreportedError } from '@/utils/router-errors'

/**
 * React Router's own default entry, plus `onError`. It is called for every
 * error any error screen shows, the settings pages' and the root's included,
 * so no screen has to report its own.
 */
startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter
        onError={(error, info) =>
          isUnreportedError(error) && captureRouteError(error, info)
        }
      />
    </StrictMode>
  )
})
