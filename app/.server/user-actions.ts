import { prisma } from '@/services/db'
import { track } from '@/services/vinktar'
import { StashlyError, StashlyErrorCode, toRouteError } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import type { Prisma } from '@/prisma/client'
import { buildUserFilters } from '@/utils/filters/user.filters'
import { searchFactory } from '@/utils/search'

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * Paginated, filterable search over User records.
 *
 * @example
 * const page = await searchUsers({ query: 'alice', take: 20, strategy: 'cursor' })
 */
export const searchUsers = searchFactory({
  dbDelegate: prisma.user,
  buildFilters: buildUserFilters,
  defaultOrderBy: (): Prisma.UserOrderByWithRelationInput => ({ createdAt: 'desc' }),
})

/** What anyone signed in may see of someone else. */
const publicProfileSelect = {
  id: true,
  name: true,
  displayName: true,
  image: true,
} satisfies Prisma.UserSelect

/**
 * Finds a user by their unique ID: the whole record for the person themself,
 * the public part of it for anyone else.
 * Throws USER_NOT_FOUND if no matching user exists.
 */
export async function findUserById(actorId: string, userId: string) {
  const user =
    actorId === userId
      ? await prisma.user.findUnique({ where: { id: userId } })
      : await prisma.user.findUnique({ where: { id: userId }, select: publicProfileSelect })
  if (!user) {
    throw toRouteError(StashlyErrorCode.USER_NOT_FOUND, `User not found: ${userId}`)
  }
  return user
}

/**
 * Finds the public part of a user by their email address.
 * Throws USER_NOT_FOUND if no matching user exists.
 */
export async function findUserByEmail(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: publicProfileSelect })
  if (!user) {
    throw toRouteError(StashlyErrorCode.USER_NOT_FOUND, `User not found: ${email}`)
  }
  return user
}

/**
 * Updates a person's own profile fields.
 * Throws FORBIDDEN (403) when `actorId` is someone else.
 */
export async function updateUser({
  actorId,
  userId,
  data,
}: {
  actorId: string
  userId: string
  data: Prisma.UserUpdateInput
}) {
  if (actorId !== userId) {
    throw toRouteError(StashlyErrorCode.FORBIDDEN, 'You can only change your own profile')
  }
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    throw toRouteError(StashlyErrorCode.USER_NOT_FOUND, `User not found: ${userId}`)
  }
  return prisma.user.update({
    where: { id: userId },
    data,
  })
}

/**
 * Searches users by part of a name, or by a whole email address. A blank query
 * finds nobody, and the results carry no emails.
 * Supports cursor-based pagination.
 */
export async function searchUsersByQuery({
  query,
  cursor,
  limit = 20,
}: {
  query: string
  cursor?: string | null
  limit?: number
}) {
  if (!query.trim()) return { users: [], nextCursor: null, hasMore: false }

  const where: Prisma.UserWhereInput = {
    OR: [
      { name: { contains: query, mode: 'insensitive' } },
      { displayName: { contains: query, mode: 'insensitive' } },
      { email: { equals: query.trim(), mode: 'insensitive' } },
    ],
  }

  const users = await prisma.user.findMany({
    where,
    take: limit + 1,
    cursor: cursor ? { id: cursor } : undefined,
    orderBy: { name: 'asc' },
    select: publicProfileSelect,
  })

  const hasMore = users.length > limit
  const data = users.slice(0, limit)
  const nextCursor = hasMore ? (data[data.length - 1]?.id ?? null) : null

  return { users: data, nextCursor, hasMore }
}

/**
 * Permanently deletes a user record.
 * This is a destructive operation and cannot be undone.
 *
 * What they uploaded into someone else's drive is handed to that drive's owner
 * first: it is theirs already, and deleting a user deletes the items they
 * uploaded (`Item.owner` cascades), which would take work out of other
 * people's folders.
 */
export async function deleteUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user) {
    throw toRouteError(StashlyErrorCode.USER_NOT_FOUND, `User not found: ${userId}`)
  }
  const deleted = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`
      UPDATE "Item" i SET "ownerId" = d."ownerId" FROM "Drive" d
      WHERE d."id" = i."driveId" AND i."ownerId" = ${userId} AND d."ownerId" <> ${userId}
        AND i."workspaceId" IS NULL
    `
    return tx.user.delete({ where: { id: userId } })
  })
  track(
    'account_deleted',
    {
      account_days: Math.round(
        (Date.now() - user.createdAt.getTime()) / 86_400_000
      ),
      email_verified: user.emailVerified,
    },
    { userId }
  )
  return deleted
}
