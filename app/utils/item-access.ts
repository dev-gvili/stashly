/** What a person may do with an item in someone else's drive. */
export type ItemRole = 'read' | 'write' | 'owner'

/** What the screens offer for an item: the server refuses the rest anyway. */
export interface ItemAccess {
  /** Change or remove access, restore, delete for good, lock. */
  isOwner: boolean
  /** Rename, upload into, share further. */
  canEdit: boolean
  canMove: boolean
  canTrash: boolean
}

/**
 * What to offer someone for an item, from the role the server sent with it
 * (`withRoles`). The rule is docs/shared-folders-plan.md: an editor changes and
 * shares, trashes only what they uploaded, and everything else is the owner's.
 *
 * An item with no role is the person's own, or in a workspace, whose rules the
 * server alone applies.
 *
 * `parent` is `null` for something shared by itself: the person can't open the
 * folder it is in, so there is nowhere they could move it.
 *
 * @example
 * itemAccess({ role: 'write', ownerId: 'usr_owner', parent: { … } }, 'usr_guest')
 * // → { isOwner: false, canEdit: true, canMove: true, canTrash: false }
 */
export function itemAccess(
  item: { role?: ItemRole; ownerId?: string; parent?: unknown },
  userId: string
): ItemAccess {
  const role = item.role ?? 'owner'
  const isOwner = role === 'owner'
  const canEdit = role !== 'read'
  return {
    isOwner,
    canEdit,
    canMove: isOwner || (canEdit && item.parent !== null),
    canTrash: isOwner || (canEdit && item.ownerId === userId),
  }
}
