import { fromPromise } from 'xstate'
import type { z } from 'zod'
import type { Subscription } from '@/prisma/client'
import type { subscriptionApiRouteInput, updatePlanOutput } from '@/schemas/api.schemas'

const SUBSCRIPTION_ROUTE = '/api/subscription'

type SubscriptionIntent = z.infer<typeof subscriptionApiRouteInput>
type PlanChoice = Omit<Extract<SubscriptionIntent, { intent: 'update_plan' }>, 'intent'>

/** The route reads a form with an `intent`; whose subscription it is comes from the session. */
function post(values: SubscriptionIntent) {
  const body = new FormData()
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) body.append(key, value)
  }
  return fetch(SUBSCRIPTION_ROUTE, { method: 'POST', body })
}

/** The answer's JSON. A refusal is `{ error }`, thrown with the route's own words. */
async function readAnswer(res: Response, fallback: string) {
  if (!res.ok) {
    const refusal = await res.json().catch(() => null)
    throw new Error(refusal?.error || fallback)
  }
  return res.json()
}

/**
 * Fetches the signed-in user's active subscription, or null when there is none.
 */
export const fetchSubscriptionActor = fromPromise<Subscription | null>(
  async () => {
    const res = await fetch(SUBSCRIPTION_ROUTE)
    const { subscription } = await readAnswer(res, 'Failed to fetch subscription')
    return subscription
  }
)

/**
 * Moves the signed-in user to another storage plan, named by id or type, and
 * returns that plan.
 */
export const updateSubscriptionActor = fromPromise<
  z.infer<typeof updatePlanOutput>['plan'],
  PlanChoice
>(async ({ input }) => {
  const res = await post({ intent: 'update_plan', ...input })
  const { plan } = await readAnswer(res, 'Failed to update subscription')
  return plan
})

/**
 * Cancels the signed-in user's active subscription.
 */
export const cancelSubscriptionActor = fromPromise<void>(async () => {
  const res = await post({ intent: 'cancel_subscription' })
  await readAnswer(res, 'Failed to cancel subscription')
})

/**
 * Logs a subscription event to the history via the API.
 *
 * Not usable yet: the route has no intent for it, so it answers 400.
 */
export const logEventActor = fromPromise<
  SubscriptionHistory,
  {
    userId: string
    eventType: string
    description: string
    details?: Record<string, unknown>
  }
>(async ({ input }) => {
  const res = await fetch(SUBSCRIPTION_ROUTE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...input,
      action: 'logEvent',
    }),
  })
  const result = await readAnswer(res, 'Failed to log subscription event')
  return result.historyEntry
})
