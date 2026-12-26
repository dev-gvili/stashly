import {
  createCookie,
  type MiddlewareFunction,
  type RouterContextProvider,
} from 'react-router'
import { cookieSecret } from '@/services/env'
import { visitorContext } from '@/services/middleware/context'
import type { ShareVisitor } from '@/services/share-visit-actions'

/**
 * Remembers that this browser gave one link's password. Signed and out of
 * scripts' reach; the value is `shareProof`, which a new password invalidates.
 *
 * The path is `/s`, not `/s/<id>`: a page change inside the app is fetched from
 * `/s/<id>.data`, which that longer path would leave out.
 */
const proofCookie = (linkId: string) =>
  createCookie(`share-${linkId}`, {
    path: '/s',
    sameSite: 'lax',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 12,
    secrets: [cookieSecret()],
  })

/** `Set-Cookie` value for a link that was just unlocked. */
export const rememberShareProof = (linkId: string, proof: string) =>
  proofCookie(linkId).serialize(proof)

/**
 * Who is asking to open `linkId`. Needs `optionalAuthMiddleware` above it.
 *
 * @example
 * const share = await openShareLink(params.linkId, await getShareVisitor(request, context, params.linkId))
 */
export async function getShareVisitor(
  request: Request,
  context: Readonly<RouterContextProvider>,
  linkId: string
): Promise<ShareVisitor> {
  // An id that isn't one can't name a cookie, and opens nothing anyway.
  const proof = /^[\w-]+$/.test(linkId)
    ? await proofCookie(linkId).parse(request.headers.get('Cookie'))
    : null
  return {
    userId: context.get(visitorContext)?.user.id ?? null,
    proof: typeof proof === 'string' ? proof : null,
    // Set by Fly's proxy, which replaces one a client sends.
    address: request.headers.get('fly-client-ip') ?? 'direct',
  }
}

/**
 * Headers for every share page, refusals and page data included: the address
 * goes to no other site, search engines leave it out, no cache keeps what one
 * visitor was allowed to see, and no other site can frame it.
 */
export const sharePageHeaders: MiddlewareFunction<Response> = async (
  _args,
  next
) => {
  const answer = await next()
  // A redirect's headers can't be changed, so they are set on a copy.
  const response = new Response(answer.body, answer)
  response.headers.set('Referrer-Policy', 'same-origin')
  response.headers.set('X-Robots-Tag', 'noindex, nofollow')
  response.headers.set('Cache-Control', 'private, no-store')
  response.headers.set('Content-Security-Policy', "frame-ancestors 'none'")
  return response
}
