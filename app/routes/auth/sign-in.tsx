import { redirect } from 'react-router'
import { auth } from '@/services/auth'
import { getRememberedAccount } from '@/services/remembered-account'
import type { Route } from './+types/sign-in'
import { authClient } from '@/.client/auth'
import { SignInPage } from '@/components/views/sign-in'
import { toUserInitial } from '@/utils/converters'
import { safeNextPath } from '@/utils/share-paths'

export const meta: Route.MetaFunction = (props) => [
  { title: 'Stashly | sign-in' },
]

export async function loader({ request, context }: Route.LoaderArgs) {
  const session = await auth.api.getSession({
    query: {
      disableCookieCache: true,
    },
    headers: request.headers,
  })

  // Someone who came from a share link goes back to it.
  const next = safeNextPath(new URL(request.url).searchParams.get('next'))
  if (session) {
    return redirect(next ?? `/${session.user.id}/stash`)
  }
  return { next, account: await getRememberedAccount(request) }
}

export default function SignIn({ loaderData }: Route.ComponentProps) {
  const { account, next } = loaderData
  const callbackURL = next ?? undefined
  return (
    <SignInPage
        user={
          account
            ? {
                name: account.name,
                email: account.email,
                initials: toUserInitial(account.name),
                avatarSrc: account.image ?? undefined,
              }
            : undefined
        }
        termsHref="#"
        privacyHref="#"
        onQuickSignIn={
          account
            ? async () => {
                await authClient.signIn.social({
                  provider: account.provider,
                  loginHint: account.email,
                  callbackURL,
                })
              }
            : undefined
        }
        onProviderSignIn={async (provider) => {
          await authClient.signIn.social({ provider, callbackURL })
        }}
      />
  )
}
