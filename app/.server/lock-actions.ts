import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { StashlyErrorCode, toRouteError } from '@/utils/api.errors'
import { toObjectId, getPrefixForModel } from '@/utils/converters'
import { accessibleItemIds, assertCanChangeAccess, hasItemPermission } from './permission-actions'
import { signThumbnails } from './thumbnail-actions'

const itemListSelect = {
  id: true,
  name: true,
  type: true,
  size: true,
  inclusiveSize: true,
  category: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  ownerId: true,
  parentId: true,
  workspaceId: true,
  driveId: true,
  file: true,
  folder: true,
  thumbnails: {
    take: 1,
    where: { bucket: { not: null } },
    select: { id: true, bucket: true, color: true, width: true, height: true, size: true, view: true, stage: true },
  },
  favorites: {
    select: {
      id: true,
      favoritedBy: {
        select: { id: true, name: true, displayName: true, image: true },
      },
    },
  },
  pins: { select: { id: true, pinnedById: true } },
  locked: {
    select: {
      id: true,
      lockedAt: true,
      expiresAt: true,
      lockedById: true,
      lockedBy: { select: { id: true, name: true, displayName: true, image: true, email: true } },
    },
  },
  tags: true,
} satisfies Prisma.ItemSelect

const lockedByOther = () =>
  toRouteError(StashlyErrorCode.ITEM_LOCKED, 'Item is already locked by another user')

/**
 * Locks an item for a user: the owner's, like the item's other security settings
 * (`write` on a workspace item; 403 otherwise). Locking an item they already hold
 * changes nothing.
 *
 * @throws `ITEM_LOCKED` (409) when someone else holds the lock, and
 *   `ITEM_NOT_FOUND` (404) when the item goes away after the access check.
 *
 * @example
 * await lockItemForUser(itemId, session.user.id)
 */
export async function lockItemForUser(
  itemId: string,
  lockedById: string,
  expiresAt?: Date,
  client: Prisma.TransactionClient = prisma
) {
  await assertCanChangeAccess(lockedById, itemId, 'Only the owner can lock this')
  const existing = await client.lockedItem.findUnique({ where: { itemId } })
  if (existing) {
    if (existing.lockedById === lockedById) return existing
    throw lockedByOther()
  }
  try {
    return await client.lockedItem.create({
      data: {
        id: toObjectId(getPrefixForModel('LockedItem')),
        itemId,
        lockedById,
        expiresAt: expiresAt ?? null,
      },
    })
  } catch (e) {
    const code = (e as { code?: string })?.code
    // P2003 = no such item. P2002 = someone locked it since the read above.
    if (code === 'P2003') throw toRouteError(StashlyErrorCode.ITEM_NOT_FOUND)
    if (code === 'P2002') throw lockedByOther()
    throw e
  }
}

export async function unlockItemForUser(
  itemId: string,
  lockedById: string,
  client: Prisma.TransactionClient = prisma
) {
  const row = await client.lockedItem.findUnique({ where: { itemId } })
  if (!row) return
  // The owner also takes off a lock someone else left on their item.
  if (row.lockedById !== lockedById && !(await hasItemPermission(lockedById, itemId, 'owner'))) return
  await client.lockedItem.delete({ where: { itemId } })
}

export async function isLockedByUser(
  itemId: string,
  lockedById: string,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const row = await client.lockedItem.findUnique({
    where: { itemId },
    select: { lockedById: true },
  })
  return row !== null && row.lockedById === lockedById
}

export async function getLockedItems({
  userId,
  cursor,
  limit = 50,
}: {
  userId: string
  cursor?: string
  limit?: number
}) {
  const readable = await accessibleItemIds(
    userId,
    Prisma.sql`SELECT "itemId" FROM "LockedItem" WHERE "lockedById" = ${userId}`,
    'read'
  )
  const rows = await prisma.lockedItem.findMany({
    where: { lockedById: userId, itemId: { in: readable } },
    orderBy: [{ lockedAt: 'desc' }, { id: 'asc' }],
    take: limit + 1,
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : 0,
    select: {
      id: true,
      lockedAt: true,
      expiresAt: true,
      item: { select: itemListSelect },
    },
  })

  const hasMore = rows.length > limit
  const sliced = hasMore ? rows.slice(0, limit) : rows
  const nextCursor = hasMore ? sliced[sliced.length - 1].id : null
  const items = await signThumbnails(sliced.map((r) => r.item))
  return { items, nextCursor, hasMore }
}
