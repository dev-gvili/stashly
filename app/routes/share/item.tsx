import { data, redirect } from 'react-router'
import { ShareLinkView } from '@/components/views/share/share-link-view'
import { SharedItemView } from '@/components/views/share/shared-item-view'
import { getShareVisitor } from '@/services/share-visitor'
import { getSharedItem } from '@/services/share-visit-actions'
import type { Route } from './+types/item'

export const meta: Route.MetaFunction = ({ loaderData }) => [
  {
    title:
      loaderData?.state === 'open'
        ? `${loaderData.item.name} · Stashly`
        : 'Shared with you · Stashly',
  },
]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const { linkId, itemId } = params
  const visitor = await getShareVisitor(request, context, linkId)
  const cursor = new URL(request.url).searchParams.get('cursor') ?? undefined
  const shared = await getSharedItem(linkId, itemId, visitor, cursor)
  if (shared.state === 'open') return shared
  if (shared.state === 'unavailable') return data(shared, { status: 404 })
  // The link's own page asks for the password or the sign-in.
  throw redirect(`/s/${linkId}`)
}

export default function SharedItemPage({
  loaderData,
  params,
}: Route.ComponentProps) {
  if (loaderData.state !== 'open') {
    return (
      <ShareLinkView
        share={loaderData}
        linkId={params.linkId}
        passwordError={null}
      />
    )
  }
  return <SharedItemView shared={loaderData} linkId={params.linkId} />
}
