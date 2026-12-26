import { prisma } from '@/services/db'
import { track } from '@/services/vinktar'
import { StashlyError, StashlyErrorCode, toRouteError } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import type { Prisma } from '@/prisma/client'
import { buildCommentFilters } from '@/utils/filters/comment.filters'
import { searchFactory } from '@/utils/search'
import { createActivity } from './activity-actions'
import { assertItemsAccess } from './permission-actions'

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * Paginated, filterable search over Comment records.
 *
 * @example
 * const page = await searchComments({ itemId: 'item_123', take: 20, strategy: 'cursor' })
 */
export const searchComments = searchFactory({
  dbDelegate: prisma.comment,
  buildFilters: buildCommentFilters,
  defaultOrderBy: (): Prisma.CommentOrderByWithRelationInput => ({ createdAt: 'desc' }),
})

/**
 * List all comments for a given item, ordered by creation time ascending.
 * Needs read access to the item (403 otherwise).
 */
export async function listComments(userId: string, itemId: string) {
  await assertItemsAccess(userId, [itemId], 'read')
  return prisma.comment.findMany({
    where: { itemId },
    orderBy: { createdAt: 'asc' },
  })
}

/**
 * Create a new comment on an item. Needs read access to it.
 *
 * @throws `ITEM_NOT_FOUND` (404) when the item goes away after the access check, and
 *   `COMMENT_ALREADY_EXISTS` (409) for a second comment: the table holds one
 *   per person per item.
 */
export async function createComment({
  content,
  itemId,
  ownerId,
}: {
  content: string
  itemId: string
  ownerId: string
}) {
  await assertItemsAccess(ownerId, [itemId], 'read')
  const comment = await prisma.comment.create({
    data: {
      id: toObjectId(getPrefixForModel('Comment')),
      content,
      item: { connect: { id: itemId } },
      owner: { connect: { id: ownerId } },
    },
  }).catch((e: unknown) => {
    const code = (e as { code?: string })?.code
    if (code === 'P2025') throw toRouteError(StashlyErrorCode.ITEM_NOT_FOUND)
    if (code === 'P2002') throw toRouteError(StashlyErrorCode.COMMENT_ALREADY_EXISTS)
    throw e
  })
  createActivity({
    item: { connect: { id: itemId } },
    time: { create: { id: toObjectId(getPrefixForModel('ActivityTime')), observedAt: new Date() } },
    action: {
      create: {
        id: toObjectId(getPrefixForModel('ItemAction')),
        comment: { create: { id: toObjectId(getPrefixForModel('CommentAction')), isReply: false, authorId: ownerId, participants: [ownerId] } },
      },
    },
  }).catch(() => {})
  track(
    'comment_created',
    {
      comment_id: comment.id,
      item_id: itemId,
      body_length: content.length,
      is_reply: false,
    },
    { userId: ownerId }
  )
  return comment
}

/**
 * Update the content of a comment. Only the comment owner may update it.
 */
export async function updateComment({
  commentId,
  content,
  ownerId,
}: {
  commentId: string
  content: string
  ownerId: string
}) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId } })
  if (!comment) {
    throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Comment not found')
  }
  if (comment.ownerId !== ownerId) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You do not have permission to update this comment'
    )
  }
  const updated = await prisma.comment.update({
    where: { id: commentId },
    data: { content },
  })
  track(
    'comment_edited',
    {
      comment_id: commentId,
      item_id: comment.itemId,
      body_length: content.length,
      previous_body_length: comment.content.length,
    },
    { userId: ownerId }
  )
  return updated
}

/**
 * Delete a comment. Only the comment owner may delete it.
 */
export async function deleteComment({
  commentId,
  ownerId,
}: {
  commentId: string
  ownerId: string
}) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId } })
  if (!comment) {
    throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Comment not found')
  }
  if (comment.ownerId !== ownerId) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You do not have permission to delete this comment'
    )
  }
  const deleted = await prisma.comment.delete({ where: { id: commentId } })
  track(
    'comment_deleted',
    {
      comment_id: commentId,
      item_id: comment.itemId,
      age_hours: Math.round(
        (Date.now() - comment.createdAt.getTime()) / 3_600_000
      ),
    },
    { userId: ownerId }
  )
  return deleted
}
