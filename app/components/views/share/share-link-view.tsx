import type { ReactNode } from 'react'
import { Form, Link, href, useNavigation } from 'react-router'
import { DownloadIcon, LockFillIcon, LinkIcon } from '@/components/icons'
import type { OpenedShare, ShareRefusal } from '@/services/share-visit-actions'
import { Button } from '@/ui/button'
import { Card } from '@/ui/card'
import { Input } from '@/ui/input'
import { Label } from '@/ui/label'
import { signInPathFor } from '@/utils/share-paths'
import { SharedItemIcon, sharedItemMeta } from './shared-item-icon'

interface ShareLinkViewProps {
  share: OpenedShare | ShareRefusal
  linkId: string
  /** Why the last password was refused. */
  passwordError: string | null
}

/**
 * The page in front of a shared file or folder. Before the visitor has passed
 * every check it shows only what they must do, and nothing about the item.
 */
export function ShareLinkView({
  share,
  linkId,
  passwordError,
}: ShareLinkViewProps) {
  return (
    <main className="flex flex-1 items-center justify-center p-4">
      <Card className="w-full max-w-md gap-0 overflow-hidden rounded-md border border-input bg-card p-6 surface-glass">
        <Body share={share} linkId={linkId} passwordError={passwordError} />
      </Card>
    </main>
  )
}

function Body({ share, linkId, passwordError }: ShareLinkViewProps) {
  switch (share.state) {
    case 'open':
      return <OpenShare share={share} linkId={linkId} />
    case 'password':
      return <PasswordForm error={passwordError} />
    case 'sign-in':
      return (
        <Message
          icon={<LockFillIcon />}
          title="Sign in to open this link"
          text="It was shared with certain people. You come back here after signing in."
        >
          <Button asChild size="lg" className="w-full">
            <Link to={signInPathFor(linkId)}>Sign in</Link>
          </Button>
        </Message>
      )
    case 'unsupported':
      return (
        <Message
          icon={<LinkIcon />}
          title="This kind of link can't be opened yet"
          text="Ask the person who sent it for a link to view the file."
        />
      )
    case 'unavailable':
      return (
        <Message
          icon={<LinkIcon />}
          title="This link isn't available"
          text="It may have ended, or it may be for a different account. Ask the person who sent it for a new one."
        />
      )
  }
}

function Message({
  icon,
  title,
  text,
  children,
}: {
  icon: ReactNode
  title: string
  text: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-md bg-muted [&_svg]:size-6">
        {icon}
      </div>
      <div className="flex flex-col gap-2">
        <h1 className="text-lg text-balance">{title}</h1>
        <p className="text-sm text-balance text-muted-foreground">{text}</p>
      </div>
      {children}
    </div>
  )
}

function PasswordForm({ error }: { error: string | null }) {
  const pending = useNavigation().state !== 'idle'
  return (
    <Message
      icon={<LockFillIcon />}
      title="This link has a password"
      text="Ask the person who sent the link if you don't have it."
    >
      <Form method="post" className="flex w-full flex-col gap-3 text-left">
        <Label htmlFor="share-password">Password</Label>
        <Input
          id="share-password"
          name="password"
          type="password"
          // Not a password of this site, so the browser isn't asked to save it.
          autoComplete="off"
          required
          maxLength={256}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'share-password-error' : undefined}
        />
        {error && (
          <p
            id="share-password-error"
            role="alert"
            className="text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <Button type="submit" size="lg" disabled={pending}>
          Continue
        </Button>
      </Form>
    </Message>
  )
}

function OpenShare({
  share: { item, canDownload },
  linkId,
}: {
  share: OpenedShare
  linkId: string
}) {
  const params = { linkId, itemId: item.id }
  return (
    <div className="flex flex-col items-center gap-6 text-center">
      <div className="flex size-16 items-center justify-center rounded-md bg-muted">
        <SharedItemIcon item={item} className="size-8" />
      </div>
      <div className="flex w-full flex-col gap-2">
        <h1 dir="auto" className="text-lg break-words">
          {item.name}
        </h1>
        <p className="text-sm text-muted-foreground">{sharedItemMeta(item)}</p>
        {item.ownerName && (
          <p className="text-sm text-muted-foreground">
            From <bdi>{item.ownerName}</bdi>
          </p>
        )}
      </div>
      <div className="flex w-full flex-col gap-3">
        <Button asChild size="lg">
          <Link to={href('/s/:linkId/items/:itemId', params)}>
            {item.type === 'folder' ? 'Open folder' : 'Open file'}
          </Link>
        </Button>
        {canDownload && item.type === 'file' && (
          <Button asChild size="lg" variant="outline">
            <a href={href('/s/:linkId/items/:itemId/download', params)}>
              <DownloadIcon />
              Download
            </a>
          </Button>
        )}
      </div>
    </div>
  )
}
