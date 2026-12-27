import { prisma } from '@/services/db'
import { itemAccessWhere } from '@/services/permission-actions'
import { getObjectText, getPresignedUrl } from '@/services/s3'
import {
  forgetShareAttempts,
  hashSharePassword,
  isHashedSharePassword,
  isSharePassword,
  mayTrySharePassword,
  shareProof,
} from '@/services/share-password'
import { track } from '@/services/vinktar'
import { log } from '@/services/log'
import type { Prisma } from '@/prisma/client'
import { attachment } from '@/utils/content-disposition'
import { detectMediaKind, type MediaKind } from '@/utils/media-kind'
import { livePermission } from '@/utils/permissions'

/**
 * What happens when someone opens a share link. Every function here runs every
 * check itself, in `checkShareLink`'s order, so no route can skip one.
 */

/** Who is asking: the signed-in user, if any, and what their browser holds. */
export interface ShareVisitor {
  userId: string | null
  /** The cookie an earlier right password left (`shareProof`), or null. */
  proof: string | null
  /** Where the request came from, to count password tries. */
  address: string
}

export interface SharedEntry {
  id: string
  name: string
  type: 'file' | 'folder'
  kind: MediaKind | null
  size: number
  updatedAt: Date | null
}

/**
 * Every answer but `open` says nothing about the item. `unavailable` is one
 * answer for "no such link" and "not for you", so neither can be told apart.
 */
export type ShareRefusal =
  | { state: 'unavailable' }
  | { state: 'sign-in' }
  | { state: 'password' }
  | { state: 'unsupported' }

export type OpenedShare = {
  state: 'open'
  item: SharedEntry & { ownerName: string | null }
  canDownload: boolean
}

export type SharedView =
  | { kind: 'folder'; items: SharedEntry[]; nextCursor: string | null }
  | { kind: 'image' | 'video' | 'audio' | 'pdf'; src: string }
  | { kind: 'markdown' | 'text'; text: string }
  | { kind: 'none'; reason: 'type' | 'size' | 'error' }

const UNAVAILABLE = { state: 'unavailable' } as const
const LINK_ID = /^sl_[\w-]+$/

const entrySelect = {
  id: true,
  name: true,
  type: true,
  size: true,
  status: true,
  updatedAt: true,
  parentId: true,
  file: { select: { bucket: true, key: true, mimeType: true } },
  pdf: { select: { itemId: true } },
  markdown: { select: { itemId: true } },
  image: { select: { itemId: true } },
  video: { select: { itemId: true } },
  audio: { select: { itemId: true } },
} satisfies Prisma.ItemSelect

type EntryRow = Prisma.ItemGetPayload<{ select: typeof entrySelect }>

const toEntry = (row: EntryRow): SharedEntry => ({
  id: row.id,
  name: row.name,
  type: row.type === 'folder' ? 'folder' : 'file',
  kind: row.type === 'file' ? detectMediaKind(row) : null,
  size: Number(row.size),
  updatedAt: row.updatedAt,
})

const findLink = (linkId: string) =>
  prisma.shareLink.findUnique({
    where: { id: linkId },
    include: {
      permission: {
        where: { itemId: { not: null }, ...livePermission() },
        take: 1,
        select: {
          item: {
            select: {
              ...entrySelect,
              ownerId: true,
              workspaceId: true,
              owner: { select: { name: true } },
            },
          },
        },
      },
    },
  })

type LinkRow = NonNullable<Awaited<ReturnType<typeof findLink>>>
type LinkItem = NonNullable<LinkRow['permission'][number]['item']>

/**
 * Whether the link's audience includes this user.
 *
 * - `organization`: a member, now, of the item's workspace. A private item has
 *   none, so only its owner passes.
 * - `users`: whoever can read the item itself: its owner, or a live grant, and
 *   for a workspace item membership as well.
 */
async function isInAudience(
  scope: LinkRow['scope'],
  userId: string,
  item: LinkItem
): Promise<boolean> {
  if (scope === 'organization') {
    if (!item.workspaceId) return item.ownerId === userId
    return (
      (await prisma.workspaceMember.count({
        where: { workspaceId: item.workspaceId, memberId: userId },
      })) > 0
    )
  }
  return (
    (await prisma.item.count({
      where: { id: item.id, ...itemAccessWhere(userId, 'read') },
    })) > 0
  )
}

type Check =
  | { gate: ShareRefusal; reason: string; link?: LinkRow }
  | {
      gate: { state: 'open' }
      reason: 'open'
      link: LinkRow
      item: LinkItem
      canDownload: boolean
    }

/**
 * The one gate. In order: the link is real and live, its item is not in Trash,
 * the visitor is in its audience, the password was given, and this kind of
 * link can be opened. The first check that fails is the answer.
 */
async function checkShareLink(
  linkId: string,
  visitor: ShareVisitor
): Promise<Check> {
  const link = LINK_ID.test(linkId) ? await findLink(linkId) : null
  if (!link) return { gate: UNAVAILABLE, reason: 'not_found' }
  if (link.expiresAt && link.expiresAt <= new Date())
    return { gate: UNAVAILABLE, reason: 'expired', link }

  const item = link.permission[0]?.item
  if (!item) return { gate: UNAVAILABLE, reason: 'no_item', link }
  if (item.status === 'trashed')
    return { gate: UNAVAILABLE, reason: 'trashed', link }

  if (link.scope !== 'anonymous') {
    if (!visitor.userId)
      return { gate: { state: 'sign-in' }, reason: 'signed_out', link }
    if (!(await isInAudience(link.scope, visitor.userId, item)))
      return { gate: UNAVAILABLE, reason: 'not_in_audience', link }
  }

  if (link.password && visitor.proof !== shareProof(link.id, link.password))
    return { gate: { state: 'password' }, reason: 'locked', link }

  if (
    (link.type !== 'view' && link.type !== 'edit') ||
    item.type === 'collection'
  )
    return { gate: { state: 'unsupported' }, reason: 'unsupported', link }

  return {
    gate: { state: 'open' },
    reason: 'open',
    link,
    item,
    // Never set means on: the share dialog shows it that way.
    canDownload: link.downloadable !== false,
  }
}

/**
 * The page in front of the file: what the link opens, or why it doesn't.
 *
 * @example
 * const share = await openShareLink(params.linkId, visitor)
 * if (share.state === 'open') share.item.name
 */
export async function openShareLink(
  linkId: string,
  visitor: ShareVisitor
): Promise<OpenedShare | ShareRefusal> {
  const check = await checkShareLink(linkId, visitor)
  track(
    'share_link_visited',
    {
      result: check.reason,
      link_type: check.link?.type ?? null,
      scope: check.link?.scope ?? null,
      signed_in: visitor.userId !== null,
    },
    { userId: visitor.userId ?? undefined }
  )
  if (check.reason !== 'open') return check.gate as ShareRefusal
  const { item, canDownload } = check as Extract<Check, { reason: 'open' }>
  return {
    state: 'open',
    item: { ...toEntry(item), ownerName: item.owner.name },
    canDownload,
  }
}

/**
 * Tries a password. The other checks come first, so it can't be guessed at by
 * someone the link isn't for, and a try is counted before it is checked.
 *
 * @returns `unlocked` with the proof to keep in the visitor's cookie.
 */
export async function unlockShareLink(
  linkId: string,
  password: string,
  visitor: ShareVisitor
): Promise<
  | { result: 'unlocked'; proof: string }
  | { result: 'wrong' | 'limited' | 'unavailable' }
> {
  const { gate, link } = await checkShareLink(linkId, {
    ...visitor,
    proof: null,
  })
  if (gate.state !== 'password' || !link?.password)
    return { result: 'unavailable' }

  const report = (result: string) =>
    track(
      'share_password_tried',
      { result, scope: link.scope },
      { userId: visitor.userId ?? undefined }
    )

  if (!mayTrySharePassword(linkId, visitor.address)) {
    report('limited')
    return { result: 'limited' }
  }
  if (!(await isSharePassword(password, link.password))) {
    report('wrong')
    return { result: 'wrong' }
  }
  forgetShareAttempts(linkId, visitor.address)

  let stored = link.password
  if (!isHashedSharePassword(stored)) {
    // Only while it is still that password: the owner may be changing it.
    await prisma.shareLink.updateMany({
      where: { id: linkId, password: stored },
      data: { password: await hashSharePassword(password) },
    })
    stored =
      (
        await prisma.shareLink.findUnique({
          where: { id: linkId },
          select: { password: true },
        })
      )?.password ?? ''
    if (!(await isSharePassword(password, stored))) return { result: 'wrong' }
  }
  report('unlocked')
  return { result: 'unlocked', proof: shareProof(linkId, stored) }
}

/** Deeper than any real folder tree; ends the walk if one ever loops. */
const MAX_DEPTH = 200

/**
 * An item reached through a link: the shared item itself, or something live
 * inside the shared folder. Null for anything else. `trail` runs from the
 * shared folder down, so nothing above it is ever named.
 */
async function findInside(root: LinkItem, itemId: string) {
  if (itemId === root.id)
    return { item: root as EntryRow, trail: [{ id: root.id, name: root.name }] }
  if (root.type !== 'folder') return null
  const item = await prisma.item.findUnique({
    where: { id: itemId },
    select: entrySelect,
  })
  if (!item || item.status === 'trashed' || item.type === 'collection')
    return null

  const trail = [{ id: item.id, name: item.name }]
  let parentId = item.parentId
  for (let depth = 0; parentId && depth < MAX_DEPTH; depth++) {
    if (parentId === root.id)
      return { item, trail: [{ id: root.id, name: root.name }, ...trail] }
    const parent = await prisma.item.findUnique({
      where: { id: parentId },
      select: { id: true, name: true, status: true, parentId: true },
    })
    if (!parent || parent.status === 'trashed') return null
    trail.unshift({ id: parent.id, name: parent.name })
    parentId = parent.parentId
  }
  return null
}

const PAGE_SIZE = 100
/** A text file is read into the server's memory, so a link can't ask for a huge one. */
const MAX_TEXT_BYTES = 1024 * 1024
/** Long enough to watch a film's worth of seeks; it outlives a revoked link by as much. */
const VIEW_TTL_SECONDS = 3600
/** Long enough for a download to start. */
const DOWNLOAD_TTL_SECONDS = 300

async function viewOf(item: EntryRow, cursor?: string): Promise<SharedView> {
  if (item.type === 'folder') {
    const rows = await prisma.item.findMany({
      where: {
        parentId: item.id,
        status: { not: 'trashed' },
        type: { in: ['folder', 'file'] },
      },
      // `folder` comes before `file` in the enum.
      orderBy: [{ type: 'asc' }, { name: 'asc' }, { id: 'asc' }],
      take: PAGE_SIZE + 1,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      select: entrySelect,
    })
    const items = rows.slice(0, PAGE_SIZE).map(toEntry)
    return {
      kind: 'folder',
      items,
      nextCursor: rows.length > PAGE_SIZE ? items[PAGE_SIZE - 1].id : null,
    }
  }

  const kind = detectMediaKind(item)
  if (!kind || !item.file) return { kind: 'none', reason: 'type' }
  if (kind === 'markdown' || kind === 'text') {
    if (Number(item.size) > MAX_TEXT_BYTES)
      return { kind: 'none', reason: 'size' }
    try {
      return {
        kind,
        text: await getObjectText(item.file.bucket, item.file.key),
      }
    } catch (error) {
      log.error('shared text could not be read', { item_id: item.id, error })
      return { kind: 'none', reason: 'error' }
    }
  }
  const src = await getPresignedUrl(
    item.file.bucket,
    'get',
    item.file.key,
    VIEW_TTL_SECONDS,
    {
      responseCacheControl: 'no-store',
    }
  )
  return { kind, src }
}

/**
 * One item behind a link, ready to show: a folder's contents, or a file's
 * viewer. An item outside the shared folder is `unavailable`, like one that
 * doesn't exist.
 *
 * @param cursor - The last item of the folder page before this one.
 */
export async function getSharedItem(
  linkId: string,
  itemId: string,
  visitor: ShareVisitor,
  cursor?: string
): Promise<
  | {
      state: 'open'
      item: SharedEntry
      trail: { id: string; name: string }[]
      canDownload: boolean
      view: SharedView
    }
  | ShareRefusal
> {
  const check = await checkShareLink(linkId, visitor)
  if (check.reason !== 'open') return check.gate as ShareRefusal
  const { item: root, canDownload } = check as Extract<
    Check,
    { reason: 'open' }
  >
  const found = await findInside(root, itemId)
  if (!found) return UNAVAILABLE
  return {
    state: 'open',
    item: toEntry(found.item),
    trail: found.trail,
    canDownload,
    view: await viewOf(found.item, cursor),
  }
}

/** A short-lived address that saves the file, or null when the link doesn't allow it. */
export async function getSharedDownload(
  linkId: string,
  itemId: string,
  visitor: ShareVisitor
): Promise<string | null> {
  const check = await checkShareLink(linkId, visitor)
  if (check.reason !== 'open') return null
  const {
    item: root,
    canDownload,
    link,
  } = check as Extract<Check, { reason: 'open' }>
  if (!canDownload) return null
  const item = (await findInside(root, itemId))?.item
  if (item?.type !== 'file' || !item.file) return null
  const url = await getPresignedUrl(
    item.file.bucket,
    'get',
    item.file.key,
    DOWNLOAD_TTL_SECONDS,
    {
      responseCacheControl: 'no-store',
      responseContentDisposition: attachment(item.name),
    }
  )
  track(
    'share_file_downloaded',
    {
      item_id: item.id,
      scope: link.scope,
      link_type: link.type,
      signed_in: visitor.userId !== null,
    },
    { userId: visitor.userId ?? undefined }
  )
  return url
}
