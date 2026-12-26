import { data, redirect } from 'react-router'
import { ShareLinkView } from '@/components/views/share/share-link-view'
import { sharePasswordInput } from '@/schemas/api.schemas'
import { getShareVisitor, rememberShareProof } from '@/services/share-visitor'
import { openShareLink, unlockShareLink } from '@/services/share-visit-actions'
import { rethrowAsResponse } from '@/utils/api.errors'
import { parseFormData } from '@/utils/parsers'
import type { Route } from './+types/link'

const STATUS = {
  open: 200,
  unsupported: 200,
  password: 401,
  'sign-in': 401,
  unavailable: 404,
} as const

export const meta: Route.MetaFunction = ({ loaderData }) => [
  {
    title:
      loaderData?.state === 'open'
        ? `${loaderData.item.name} · Stashly`
        : 'Shared with you · Stashly',
  },
]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const share = await openShareLink(
    params.linkId,
    await getShareVisitor(request, context, params.linkId)
  )
  return data(share, { status: STATUS[share.state] })
}

/** The password form. */
export async function action({ request, params, context }: Route.ActionArgs) {
  const { password } = await parseFormData({
    request,
    schema: sharePasswordInput,
  }).catch(rethrowAsResponse)
  const visitor = await getShareVisitor(request, context, params.linkId)
  const attempt = await unlockShareLink(params.linkId, password, visitor)
  switch (attempt.result) {
    case 'unlocked':
      return redirect(`/s/${params.linkId}`, {
        headers: {
          'Set-Cookie': await rememberShareProof(params.linkId, attempt.proof),
        },
      })
    case 'wrong':
      return data({ error: 'That password is not right.' }, { status: 401 })
    case 'limited':
      return data(
        { error: 'Too many tries. Wait 15 minutes, then try again.' },
        { status: 429 }
      )
    case 'unavailable':
      // The page reloads after this and says why.
      return data({ error: null }, { status: 404 })
  }
}

export default function ShareLinkPage({
  loaderData,
  actionData,
  params,
}: Route.ComponentProps) {
  return (
    <ShareLinkView
      share={loaderData}
      linkId={params.linkId}
      passwordError={actionData?.error ?? null}
    />
  )
}
