import { Prisma, type Permission, type PermissionRole } from '@/prisma/client'
import { livePermission } from '@/utils/permissions'
import { prisma } from '@/services/db'
import {
  StashlyErrorCode,
  toRouteError,
} from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { buildPermissionFilters } from '@/utils/filters/permission.filters'
import { searchFactory } from '@/utils/search'
import { createActivity } from './activity-actions'
// NOTE: workspace-actions imports from this module too, so this edge closes a
// cycle. It is safe here because every binding involved is a hoisted `function`
// declaration and the call happens at request time, long after both modules
// have finished evaluating — nothing is read at module scope.
import { requireMembership } from './workspace-actions'

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * Paginated, filterable search over Permission records.
 *
 * @example
 * const page = await searchPermissions({ itemId: 'item_123', take: 20, strategy: 'cursor' })
 */
export const searchPermissions = searchFactory({
  dbDelegate: prisma.permission,
  buildFilters: buildPermissionFilters,
  defaultOrderBy: (): Prisma.PermissionOrderByWithRelationInput => ({
    createdAt: 'desc',
  }),
})

// ---------------------------------------------------------------------------
// Core CRUD
// ---------------------------------------------------------------------------

/**
 * Create a new Permission record with the provided data.
 *
 * Use this when you need full control over the permission shape — e.g. when
 * attaching both an item and a link at creation time inside a transaction.
 * For the common cases (granting a user access to an item or a share link)
 * prefer {@link grantItemPermission} or {@link createPermissionForLink}.
 *
 * @param data - Prisma create input for the Permission model.
 * @param tx  - Optional transaction client. Pass when this call is part of a
 *              larger `prisma.$transaction(...)` block.
 * @returns The newly created Permission record.
 *
 * @example
 * // Inside a transaction that creates a ShareLink + its Permission in one shot:
 * const perm = await createPermission(
 *   {
 *     id: toObjectId(getPrefixForModel('Permission')),
 *     roles: 'read',
 *     item: { connect: { id: itemId } },
 *     link: { connect: { id: newLink.id } },
 *   },
 *   tx
 * )
 */
export async function createPermission(
  data: Prisma.PermissionUncheckedCreateInput,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const db = tx ?? prisma
  if (!data.itemId) {
    throw toRouteError(
      StashlyErrorCode.INVALID_INPUT,
      'Permission must be associated with an item'
    )
  }
  const perm = await db.permission.create({ data })
  if (perm) {
    await createActivity({
      item: { connect: { id: perm.itemId as string } },
      time: {
        create: {
          id: toObjectId(getPrefixForModel('ActivityTime')),
          observedAt: new Date(),
        },
      },
      action: {
        create: {
          id: toObjectId(getPrefixForModel('ItemAction')),
          permission: {
            create: {
              id: toObjectId(getPrefixForModel('PermissionAction')),
              type: 'grant',
              userId: String(perm.recipientId ?? ''),
              role: String(perm.roles ?? ''),
            },
          },
        },
      },
    })
  }
  return perm
}

/**
 * Update an existing Permission record.
 *
 * Accepts the full Prisma `UpdateArgs` shape so callers can connect/disconnect
 * users, change the role, or update any scalar field.
 *
 * @param args - Prisma update args (`where` + `data`).
 * @param tx  - Optional transaction client.
 * @returns The updated Permission record.
 *
 * @example
 * // Add a user to an existing permission:
 * await updatePermission({
 *   where: { id: permissionId },
 *   data: { users: { connect: { id: userId } } },
 * })
 *
 * @example
 * // Change the role on a permission:
 * await updatePermission({
 *   where: { id: permissionId },
 *   data: { roles: 'write' },
 * })
 */
export async function updatePermission(
  args: Prisma.PermissionUpdateInput,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const db = tx ?? prisma
  const perm = await db.permission.update({
    where: { id: args.id as string },
    data: args,
  })
  if (perm.itemId) {
    await createActivity({
      item: { connect: { id: perm.itemId } },
      time: {
        create: {
          id: toObjectId(getPrefixForModel('ActivityTime')),
          observedAt: new Date(),
        },
      },
      action: {
        create: {
          id: toObjectId(getPrefixForModel('ItemAction')),
          permission: {
            create: {
              id: toObjectId(getPrefixForModel('PermissionAction')),
              type: 'update',
              userId: perm.recipientId ?? '',
              role: String(perm.roles ?? ''),
            },
          },
        },
      },
    })
  }
  return perm
}

/**
 * Hard-delete a Permission record by its ID.
 *
 * This permanently removes the record. If you only want to mark a permission
 * as inactive without destroying it, use {@link revokePermission} instead.
 *
 * @param id - The ID of the permission to delete.
 * @param tx - Optional transaction client.
 * @returns The deleted Permission record.
 *
 * @example
 * await deletePermission(perm.id)
 *
 * @example
 * // Inside a transaction:
 * await deletePermission(perm.id, tx)
 */
export function deletePermission(
  id: string,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const client = tx ?? prisma
  return client.permission
    .findUniqueOrThrow({
      where: { id },
      select: { itemId: true, userId: true, roles: true },
    })
    .then((found) =>
      client.permission.delete({ where: { id } }).then((deleted) => {
        if (found.itemId) {
          createActivity({
            item: { connect: { id: found.itemId! } },
            time: {
              create: {
                id: toObjectId(getPrefixForModel('ActivityTime')),
                observedAt: new Date(),
              },
            },
            action: {
              create: {
                id: toObjectId(getPrefixForModel('ItemAction')),
                permission: {
                  create: {
                    id: toObjectId(getPrefixForModel('PermissionAction')),
                    type: 'revoke',
                    userId: found.userId ?? '',
                    role: String(found.roles ?? ''),
                  },
                },
              },
            },
          }).catch(() => {})
        }
        return deleted
      })
    )
}

/**
 * Find a Permission by its unique ID.
 *
 * Returns `null` when no record matches — never throws for a missing record.
 *
 * @param id - The ID of the permission to look up.
 * @param tx - Optional transaction client.
 * @returns The Permission, or `null` if not found.
 *
 * @example
 * const perm = await findPermissionById(permissionId)
 * if (!perm) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Permission not found')
 */
export function findPermissionById(
  id: string,
  tx?: Prisma.TransactionClient
): Promise<Permission | null> {
  const db = tx ?? prisma
  return db.permission.findUnique({ where: { id } })
}

/**
 * Fetch multiple Permission records matching the given Prisma query args.
 *
 * A low-level escape hatch for queries not covered by the higher-level helpers
 * in this module. Prefer the specific finders ({@link getItemPermissions},
 * {@link getLinkPermissions}, etc.) where possible.
 *
 * @param args - Any Prisma `findMany` args (where, include, orderBy, take…).
 * @param tx  - Optional transaction client.
 * @returns An array of matching Permission records (empty if none found).
 *
 * @example
 * // Find all write-role permissions created after a given date:
 * const perms = await findAllPermissions({
 *   where: { roles: 'write', createdAt: { gt: cutoff } },
 *   orderBy: { createdAt: 'desc' },
 * })
 */
export function findAllPermissions(
  args: Prisma.PermissionFindManyArgs,
  tx?: Prisma.TransactionClient
): Promise<Permission[]> {
  const db = tx ?? prisma
  return db.permission.findMany(args)
}

// ---------------------------------------------------------------------------
// Finders
// ---------------------------------------------------------------------------

/**
 * Return all Permission records that include a given user.
 *
 * Spans items, share links, and invitations — useful for auditing a user's
 * full access footprint across the app.
 *
 * @param userId - The ID of the user whose permissions to retrieve.
 * @returns An array of Permission records (empty if the user has none).
 *
 * @example
 * const allPerms = await findPermissionsByUserId(session.user.id)
 * console.log(`User has ${allPerms.length} permission records`)
 */
export function findPermissionsByUserId(userId: string): Promise<Permission[]> {
  return prisma.permission.findMany({
    where: { users: { some: { id: userId } } },
  })
}

/**
 * Return all Permission records attached to an item, with their associated
 * users eagerly loaded.
 *
 * The included `users` array lets callers inspect exactly who has access
 * without issuing additional queries.
 *
 * @param itemId - The ID of the item.
 * @returns An array of permissions with `users` included (empty if none exist).
 *
 * @example
 * const permissions = await getItemPermissions(itemId)
 * const editors = permissions
 *   .filter(p => p.roles === 'write')
 *   .flatMap(p => p.users)
 */
export function getItemPermissions(itemId: string) {
  return prisma.permission.findMany({
    where: { itemId },
    include: { users: true },
  })
}

/**
 * Return all Permission records tied to a share link.
 *
 * A share link typically has exactly one permission record, but the function
 * returns an array to handle edge cases where duplicates may exist.
 *
 * @param linkId - The ID of the share link.
 * @returns An array of Permission records (empty if none exist).
 *
 * @example
 * const [perm] = await getLinkPermissions(linkId)
 * if (!perm) throw new Error('Share link has no permission record')
 */
export function getLinkPermissions(linkId: string): Promise<Permission[]> {
  return prisma.permission.findMany({ where: { linkId } })
}

/**
 * Return all Permission records tied to an invitation recipient.
 *
 * Recipients have a unique constraint on `recipientId`, so this will
 * return at most one record in practice.
 *
 * @param recipientId - The ID of the invitation recipient.
 * @returns An array of Permission records (empty if none exist).
 *
 * @example
 * const [perm] = await findRecipientPermission(recipientId)
 * if (perm) console.log('Recipient has role:', perm.roles)
 */
export function findRecipientPermission(
  recipientId: string
): Promise<Permission[]> {
  return prisma.permission.findMany({ where: { recipientId } })
}

// ---------------------------------------------------------------------------
// Permission checks
// ---------------------------------------------------------------------------

/**
 * Role hierarchy: owner ≥ write ≥ read. A user with a higher role satisfies
 * checks for lower roles.
 */
function rolesSatisfying(role: PermissionRole): PermissionRole[] {
  return role === 'read'
    ? ['read', 'write', 'owner']
    : role === 'write'
      ? ['write', 'owner']
      : ['owner']
}

/**
 * A `Permission` row `p`, joined to its user as `pu`, that counts for `userId`
 * now: not revoked, not expired, one of `roles`.
 *
 * `expiresAt` is a `timestamp` column holding UTC wall time (what Prisma
 * writes), so it is compared with the UTC wall time, not the session's.
 */
function liveGrantSql(userId: string, role: PermissionRole): Prisma.Sql {
  const roles = rolesSatisfying(role).map((r) => Prisma.sql`${r}::"PermissionRole"`)
  return Prisma.sql`pu."B" = ${userId}
    AND p."roles" IN (${Prisma.join(roles)})
    AND p."deletedAt" IS NULL
    AND (p."expiresAt" IS NULL OR p."expiresAt" > (now() AT TIME ZONE 'UTC'))`
}

/**
 * Whether `item` sits in the drive of `userId`: what makes an item theirs. One
 * lookup per statement, since a user has one drive. A list of "my files" goes by
 * this and never by `ownerId`, which says who uploaded an item: by that, a guest
 * would keep finding what they uploaded to a folder they were removed from. In a
 * Prisma query it is `{ drive: { ownerId: userId } }`.
 *
 * @example
 * prisma.$queryRaw`SELECT i."id" FROM "Item" i WHERE ${inOwnDriveSql(userId)}`
 */
export function inOwnDriveSql(userId: string, item: Prisma.Sql = Prisma.raw('i')): Prisma.Sql {
  return Prisma.sql`${item}."driveId" = (SELECT d."id" FROM "Drive" d WHERE d."ownerId" = ${userId})`
}

/**
 * The rule for a workspace item, which shared folders don't change: having
 * uploaded it, or a grant on the item itself.
 */
function directAccessSql(userId: string, role: PermissionRole, item: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(${item}."ownerId" = ${userId} OR EXISTS (
    SELECT 1 FROM "Permission" p
    JOIN "_PermissionToUser" pu ON pu."A" = p."id"
    WHERE p."itemId" = ${item}."id" AND ${liveGrantSql(userId, role)}
  ))`
}

/**
 * The rule for a personal item (docs/shared-folders-plan.md): whoever's drive it
 * sits in is its owner, and a live grant on it or on any folder above it gives
 * that grant's level. **Who uploaded it gives nothing here**, or a removed guest
 * would keep what they added: `ownerId` says who that was, not whose it is.
 *
 * - `owner` is the drive's owner alone. A grant never gives more than `write`.
 * - An upload writes an `owner` grant for its uploader. It says the same as
 *   `ownerId`, so it is skipped.
 * - An item in Trash opens only for the drive's owner.
 * - The climb goes up `parentId` with UNION, not UNION ALL, so a loop in the
 *   tree ends it, and it stays among personal items.
 */
function personalAccessSql(userId: string, role: PermissionRole, item: Prisma.Sql): Prisma.Sql {
  if (role === 'owner') return inOwnDriveSql(userId, item)
  return Prisma.sql`(${inOwnDriveSql(userId, item)} OR (${item}."status" <> 'trashed' AND EXISTS (
    WITH RECURSIVE "up" AS (
      SELECT a."id", a."parentId", a."ownerId" FROM "Item" a WHERE a."id" = ${item}."id"
      UNION
      SELECT a."id", a."parentId", a."ownerId" FROM "Item" a JOIN "up" ON a."id" = "up"."parentId"
      WHERE a."workspaceId" IS NULL
    )
    SELECT 1 FROM "up"
    JOIN "Permission" p ON p."itemId" = "up"."id"
    JOIN "_PermissionToUser" pu ON pu."A" = p."id"
    WHERE ${liveGrantSql(userId, role)}
      AND NOT (p."roles" = 'owner' AND "up"."ownerId" = ${userId})
  )))`
}

/**
 * The right to an item, before workspace membership, as a SQL condition on the
 * `Item` row aliased `item`. {@link itemAccessSql} adds membership.
 */
export function itemRightSql(userId: string, role: PermissionRole, item: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`(CASE WHEN ${item}."workspaceId" IS NULL
    THEN ${personalAccessSql(userId, role, item)}
    ELSE ${directAccessSql(userId, role, item)} END)`
}

const ITEM = Prisma.raw('i')

/** Whether one item passes `condition`, a condition on the row aliased `i`. */
async function itemPasses(
  itemId: string,
  condition: Prisma.Sql,
  tx?: Prisma.TransactionClient
): Promise<boolean> {
  const rows = await (tx ?? prisma).$queryRaw<{ id: string }[]>`
    SELECT i."id" FROM "Item" i WHERE i."id" = ${itemId} AND ${condition}
  `
  return rows.length > 0
}

/**
 * Return `true` if `userId` has at least the given `role` on `itemId`: it sits
 * in their drive, or they hold a live grant on it or on a folder above it
 * (`itemAccessSql`). A missing item answers `false`.
 *
 * Does not check workspace membership; {@link assertItemAccess} does.
 *
 * @param userId - The user to check.
 * @param itemId - The item to check against.
 * @param role   - The minimum required role (default: `'read'`).
 * @param tx     - Optional transaction client.
 * @returns `true` if the user has the role, `false` otherwise.
 *
 * @example
 * const canRead = await hasItemPermission(userId, itemId)
 * if (!canRead) throw redirect('/403')
 *
 * @example
 * // Inside a transaction:
 * const canWrite = await hasItemPermission(userId, itemId, 'write', tx)
 */
export function hasItemPermission(
  userId: string,
  itemId: string,
  role: PermissionRole = 'read',
  tx?: Prisma.TransactionClient
): Promise<boolean> {
  return itemPasses(itemId, itemRightSql(userId, role, ITEM), tx)
}

/**
 * Return `true` if `userId` has at least the given `role` via a share link.
 *
 * Used to gate actions on items that were shared externally — the user may
 * not own the item but has been granted access through a link.
 *
 * @param userId - The user to check.
 * @param linkId - The share link to check against.
 * @param role   - The minimum required role (default: `'read'`).
 * @param tx     - Optional transaction client.
 * @returns `true` if the user has the role via the link, `false` otherwise.
 *
 * @example
 * const canView = await hasLinkPermission(userId, linkId)
 * if (!canView) return new Response('Forbidden', { status: 403 })
 *
 * @example
 * // Verify edit rights before updating a shared item:
 * const canEdit = await hasLinkPermission(userId, linkId, 'write')
 */
export async function hasLinkPermission(
  userId: string,
  linkId: string,
  role: PermissionRole = 'read',
  tx?: Prisma.TransactionClient
): Promise<boolean> {
  const db = tx ?? prisma
  const perm = await db.permission.findFirst({
    where: { linkId, users: { some: { id: userId } }, roles: role, ...livePermission() },
  })
  return !!perm
}

/**
 * Return `true` if `userId` has at least the given `role` on an invitation recipient.
 *
 * @param userId      - The user to check.
 * @param recipientId - The invitation recipient to check against.
 * @param role        - The minimum required role (default: `'read'`).
 * @param tx          - Optional transaction client.
 * @returns `true` if the user has the role, `false` otherwise.
 *
 * @example
 * const canAccept = await hasRecipientPermission(userId, recipientId)
 * if (!canAccept) throw toRouteError(StashlyErrorCode.FORBIDDEN)
 */
export async function hasRecipientPermission(
  userId: string,
  recipientId: string,
  role: PermissionRole = 'read',
  tx?: Prisma.TransactionClient
): Promise<boolean> {
  const db = tx ?? prisma
  const perm = await db.permission.findFirst({
    where: { recipientId, users: { some: { id: userId } }, roles: role, ...livePermission() },
  })
  return !!perm
}

// ---------------------------------------------------------------------------
// Assertion helpers
// ---------------------------------------------------------------------------

/**
 * Assert that `userId` has at least `role` on `itemId`.
 *
 * Throws a `StashlyError` with code `FORBIDDEN` (HTTP 403) if the check
 * fails. Use this at the top of loaders and actions instead of writing the
 * if/throw yourself.
 *
 * @param userId - The user performing the action.
 * @param itemId - The item being accessed.
 * @param role   - The required role (default: `'read'`).
 * @throws {StashlyError} `FORBIDDEN` when the user lacks the required role.
 *
 * @example
 * // In a route action — guard before any mutation:
 * await assertItemPermission(userId, itemId, 'write')
 * await itemRepository.update({ where: { id: itemId }, data })
 *
 * @example
 * // Default role is 'read' — safe for loader guards:
 * await assertItemPermission(userId, itemId)
 * return itemRepository.findById({ where: { id: itemId } })
 */
export async function assertItemPermission(
  userId: string,
  itemId: string,
  role: PermissionRole = 'read',
  tx?: Prisma.TransactionClient
): Promise<void> {
  const ok = await hasItemPermission(userId, itemId, role, tx)
  if (!ok) {
    // `toRouteError`, not `new StashlyError`: React Router sanitizes anything
    // `instanceof Error` into a generic 500 before rendering, so a StashlyError
    // thrown from a loader loses its status and message in production.
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      `You do not have ${role} access to this item`
    )
  }
}

/**
 * Assert that `userId` has `write` access to `itemId`.
 *
 * Convenience alias for `assertItemPermission(userId, itemId, 'write')`.
 * Throws `FORBIDDEN` if the check fails.
 *
 * @param userId - The user performing the update.
 * @param itemId - The item being updated.
 * @throws {StashlyError} `FORBIDDEN` when the user lacks write access.
 *
 * @example
 * await assertCanUpdateItem(userId, itemId)
 * await itemRepository.update({ where: { id: itemId }, data: { name: newName } })
 */
export function assertCanUpdateItem(userId: string, itemId: string) {
  return assertItemPermission(userId, itemId, 'write')
}

/**
 * The single entry point for "may this user touch this item, in this scope?".
 *
 * Item access and workspace membership are two independent axes, and checking
 * only one of them is the mistake this function exists to prevent: a caller
 * that verifies the item permission but forgets membership will happily serve
 * a workspace item to a non-member, and a caller that verifies membership but
 * forgets the item will serve any item to any member.
 *
 * Call this from **action functions**, never from a route loader — a loader
 * that forgets the call fails open, whereas an action that owns the check
 * cannot be bypassed by a new caller.
 *
 * @param userId - The user making the request.
 * @param itemId - The item being read or mutated.
 * @param opts.workspaceId - When set, the item is being reached through this
 *   workspace and membership is required in addition to the item permission.
 * @param opts.role - Required item role (default `'read'`).
 * @param opts.tx - Optional transaction client, forwarded to the item check.
 * @throws `FORBIDDEN` (403) when the item permission is missing, or when the
 *   user is not a member of `workspaceId`. Both arrive via `toRouteError`, so
 *   the status and message survive React Router's production sanitization —
 *   see the note on that helper.
 *
 * @example
 * // Personal scope — item permission only:
 * await assertItemAccess(userId, folderId)
 *
 * @example
 * // Workspace scope — membership *and* item permission:
 * await assertItemAccess(userId, folderId, { workspaceId, role: 'write' })
 */
export async function assertItemAccess(
  userId: string,
  itemId: string,
  opts: {
    workspaceId?: string
    role?: PermissionRole
    tx?: Prisma.TransactionClient
  } = {}
): Promise<void> {
  const { workspaceId, role = 'read', tx } = opts

  // Membership first: it is the cheaper check, and a non-member should not be
  // able to probe item existence through the error it gets back.
  if (workspaceId) {
    await requireMembership(userId, workspaceId)
  }

  await assertItemPermission(userId, itemId, role, tx)
}

/**
 * The access rule as a SQL condition on the `Item` row aliased `i` (pass `item`
 * for another alias): the right to the item (`itemRightSql`) and, for a
 * workspace item, membership of that workspace. The one definition every check
 * and list goes through. A Prisma filter can't climb the folders above an item,
 * so a Prisma query asks {@link accessibleItemIds} first.
 *
 * @example
 * prisma.$queryRaw`SELECT i."id" FROM "Item" i WHERE ${itemAccessSql(userId, 'read')}`
 */
export function itemAccessSql(
  userId: string,
  role: PermissionRole,
  item: Prisma.Sql = ITEM
): Prisma.Sql {
  return Prisma.sql`(${itemRightSql(userId, role, item)} AND ${memberSql(userId, item)})`
}

const memberSql = (userId: string, item: Prisma.Sql) => Prisma.sql`(
  ${item}."workspaceId" IS NULL OR EXISTS (
    SELECT 1 FROM "WorkspaceMember" m
    WHERE m."workspaceId" = ${item}."workspaceId" AND m."memberId" = ${userId}
  )
)`

/**
 * Which of `items` the user may act on with `role`, for a query that must
 * *list* only what they can still see rather than refuse a request.
 *
 * @param items - Ids, or a query that selects them.
 *
 * @example
 * // Pins the user can still read: a revoked share drops off the list.
 * const ids = await accessibleItemIds(
 *   userId,
 *   Prisma.sql`SELECT "itemId" FROM "PinItem" WHERE "pinnedById" = ${userId}`,
 *   'read'
 * )
 */
export async function accessibleItemIds(
  userId: string,
  items: string[] | Prisma.Sql,
  role: PermissionRole,
  tx?: Prisma.TransactionClient
): Promise<string[]> {
  if (Array.isArray(items) && items.length === 0) return []
  const among = Array.isArray(items)
    ? Prisma.sql`ANY(${items}::text[])`
    : Prisma.sql`ANY(${items})`
  const rows = await (tx ?? prisma).$queryRaw<{ id: string }[]>`
    SELECT i."id" FROM "Item" i
    WHERE i."id" = ${among} AND ${itemAccessSql(userId, role)}
  `
  return rows.map((row) => row.id)
}

/**
 * Whether the user may see the folder that holds `folderId`. A folder's listing
 * carries that folder's name on every row, and someone given only `folderId`
 * must not learn what it sits in. `false` when nothing is above it.
 *
 * @example
 * const showsParent = await canSeeAbove(userId, folderId)
 */
export function canSeeAbove(userId: string, folderId: string): Promise<boolean> {
  return itemPasses(
    folderId,
    Prisma.sql`EXISTS (
      SELECT 1 FROM "Item" "holder"
      WHERE "holder"."id" = i."parentId" AND ${itemRightSql(userId, 'read', Prisma.raw('"holder"'))}
    )`
  )
}

/**
 * Takes `parent` off the items whose folder the user can't open, before they
 * are sent: a file shared on its own must not tell its reader the name of the
 * folder it sits in.
 *
 * @example
 * return hideClosedFolders(userId, items)
 */
export async function hideClosedFolders<T extends { parentId: string | null; parent: unknown }>(
  userId: string,
  items: T[]
): Promise<T[]> {
  const folderIds = [...new Set(items.flatMap((item) => item.parentId ?? []))]
  const open = new Set(await accessibleItemIds(userId, folderIds, 'read'))
  return items.map((item) =>
    item.parentId && !open.has(item.parentId) ? { ...item, parent: null } : item
  )
}

/**
 * Adds the user's role to the items that sit in someone else's drive, so the
 * screens offer only what the server will allow (`itemAccess`). An item in their
 * own drive, or in a workspace, is sent without one. No query when all are
 * theirs, which is every page of their own files.
 *
 * @example
 * const items = await withRoles(session.user, folder.items)
 */
export async function withRoles<
  T extends { id: string; driveId: string; workspaceId: string | null },
>(user: { id: string; driveId: string }, items: T[]): Promise<(T & { role?: PermissionRole })[]> {
  const foreign = items.filter((item) => item.driveId !== user.driveId && !item.workspaceId)
  if (foreign.length === 0) return items
  const ids = foreign.map((item) => item.id)
  const [owned, editable] = await Promise.all([
    accessibleItemIds(user.id, ids, 'owner'),
    accessibleItemIds(user.id, ids, 'write'),
  ])
  const [own, edit] = [new Set(owned), new Set(editable)]
  const theirs = new Set(ids)
  return items.map((item) =>
    !theirs.has(item.id) || own.has(item.id)
      ? item
      : { ...item, role: edit.has(item.id) ? 'write' : 'read' }
  )
}

/**
 * Items of one workspace that the user may act on, as a Prisma filter. Only for
 * a query already narrowed to a `workspaceId`: a personal item also opens
 * through the folders above it, which no Prisma filter can climb
 * ({@link accessibleItemIds}).
 *
 * @example
 * prisma.item.findMany({ where: { workspaceId, ...workspaceItemWhere(userId, 'read') } })
 */
export function workspaceItemWhere(
  userId: string,
  role: PermissionRole
): Prisma.ItemWhereInput {
  return {
    AND: [
      { workspace: { members: { some: { memberId: userId } } } },
      {
        OR: [
          { ownerId: userId },
          {
            permissions: {
              some: {
                roles: { in: rolesSatisfying(role) },
                users: { some: { id: userId } },
                ...livePermission(),
              },
            },
          },
        ],
      },
    ],
  }
}

/**
 * `assertItemAccess` for a batch: requires `role` on every item asked for and,
 * for a workspace item, membership of that workspace.
 *
 * The workspace is read from each item, not taken from the caller: a caller
 * that left `workspaceId` out would otherwise skip the membership check.
 * All-or-nothing: the check runs before the caller changes anything, so one
 * refusal changes nothing.
 *
 * One query whatever the batch size: it selects the requested items the user
 * may act on and compares the count. A missing item is refused like a
 * forbidden one, so the answer doesn't reveal which ids exist.
 *
 * @throws `FORBIDDEN` (403) when any item fails either check.
 *
 * @example
 * await assertItemsAccess(userId, ids, 'write')
 */
export async function assertItemsAccess(
  userId: string,
  itemIds: string[],
  role: PermissionRole
): Promise<void> {
  const ids = [...new Set(itemIds)]
  const allowed = await accessibleItemIds(userId, ids, role)
  if (allowed.length !== ids.length) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      `Access denied: ${role} access is required on every item`
    )
  }
}

/** The refusal of someone who may edit an item but not delete it. */
const notTheirsToDelete = (message = 'Only the owner can delete this') =>
  toRouteError(StashlyErrorCode.FORBIDDEN, message)

/**
 * Requires the right to put every one of `itemIds` in Trash. **The one place
 * that decides who may.**
 *
 * A personal item: the owner of the drive it sits in, or whoever uploaded it
 * while they can still edit it. Another editor can't. A folder also needs
 * everything inside it to be theirs, or a guest could delete other people's
 * files by trashing the folder they sit in. It goes to the drive owner's Trash,
 * and from there only the drive's owner moves it ({@link assertCanRestoreOrDelete}).
 *
 * A workspace item keeps its own rule: `write` on it, and membership.
 *
 * @throws `FORBIDDEN` (403) when any item fails; nothing is changed.
 *
 * @example
 * await assertCanTrash(userId, ids)
 */
export async function assertCanTrash(
  userId: string,
  itemIds: string[],
  tx?: Prisma.TransactionClient
): Promise<void> {
  const ids = [...new Set(itemIds)]
  if (ids.length === 0) return
  const db = tx ?? prisma
  const editable = await db.$queryRaw<{ id: string; byPlace: boolean }[]>`
    SELECT i."id", (i."workspaceId" IS NOT NULL OR ${inOwnDriveSql(userId, ITEM)}) AS "byPlace"
    FROM "Item" i
    WHERE i."id" = ANY(${ids}::text[]) AND ${itemAccessSql(userId, 'write')}
  `
  if (editable.length !== ids.length) throw notTheirsToDelete()

  const inOthersDrive = editable.filter((row) => !row.byPlace).map((row) => row.id)
  if (inOthersDrive.length === 0) return
  const [{ others }] = await db.$queryRaw<{ others: boolean }[]>`
    WITH RECURSIVE "Inside" AS (
      SELECT "id", "ownerId" FROM "Item" WHERE "id" = ANY(${inOthersDrive}::text[])
      UNION
      SELECT i."id", i."ownerId" FROM "Item" i JOIN "Inside" n ON i."parentId" = n."id"
    )
    SELECT EXISTS (SELECT 1 FROM "Inside" WHERE "ownerId" <> ${userId}) AS "others"
  `
  if (others) throw notTheirsToDelete('Only the owner can delete files other people added')
}

/**
 * Requires the right to take every one of `itemIds` out of Trash, or to delete
 * it for good: for a personal item, only the owner of the drive it sits in, who
 * is charged for it. A guest's deleted upload is therefore still the drive
 * owner's to put back. A workspace item needs `workspaceRole`, and membership.
 *
 * @throws `FORBIDDEN` (403) when any item fails; nothing is changed.
 *
 * @example
 * await assertCanRestoreOrDelete(userId, ids, 'write') // restore
 * await assertCanRestoreOrDelete(userId, ids, 'owner') // for good
 */
export async function assertCanRestoreOrDelete(
  userId: string,
  itemIds: string[],
  workspaceRole: PermissionRole
): Promise<void> {
  const ids = [...new Set(itemIds)]
  if (ids.length === 0) return
  const allowed = await prisma.$queryRaw<{ id: string }[]>`
    SELECT i."id" FROM "Item" i
    WHERE i."id" = ANY(${ids}::text[])
      AND (CASE WHEN i."workspaceId" IS NULL
        THEN ${itemAccessSql(userId, 'owner')}
        ELSE ${itemAccessSql(userId, workspaceRole)} END)
  `
  if (allowed.length !== ids.length) {
    throw notTheirsToDelete('Only the owner can restore this or delete it for good')
  }
}

/**
 * Requires the right to move `items` into `targetId`, a folder the user may
 * already edit. Inside a folder they were given, editing is enough. Out of it,
 * the people there lose the item, so it needs the right to trash it
 * ({@link assertCanTrash}); without that, a move would be a way to remove.
 *
 * @throws `FORBIDDEN` (403) when any item fails.
 *
 * @example
 * await assertCanMove(userId, items, targetFolderId, tx)
 */
export async function assertCanMove(
  userId: string,
  items: { id: string; parentId: string | null; workspaceId: string | null }[],
  targetId: string,
  tx: Prisma.TransactionClient
): Promise<void> {
  const ids = items.map((item) => item.id)
  const editable = await tx.$queryRaw<{ id: string }[]>`
    SELECT i."id" FROM "Item" i
    WHERE i."id" = ANY(${ids}::text[]) AND ${itemRightSql(userId, 'write', ITEM)}
  `
  if (editable.length !== new Set(ids).size) {
    throw toRouteError(StashlyErrorCode.FORBIDDEN, 'You do not have write access to one or more items')
  }

  const personal = items.filter((item) => !item.workspaceId)
  const parentIds = [...new Set(personal.flatMap((item) => item.parentId ?? []))]
  // Folders the user was given that hold the target, then which of the items'
  // folders sit under one of them too.
  const staying = await tx.$queryRaw<{ id: string }[]>`
    WITH RECURSIVE "above" AS (
      SELECT "id", "parentId" FROM "Item" WHERE "id" = ${targetId}
      UNION
      SELECT a."id", a."parentId" FROM "Item" a JOIN "above" ON a."id" = "above"."parentId"
    ), "given" AS (
      SELECT DISTINCT "above"."id" FROM "above"
      JOIN "Permission" p ON p."itemId" = "above"."id"
      JOIN "_PermissionToUser" pu ON pu."A" = p."id"
      WHERE ${liveGrantSql(userId, 'write')}
    ), "from" AS (
      SELECT "id" AS "folder", "id", "parentId" FROM "Item" WHERE "id" = ANY(${parentIds}::text[])
      UNION
      SELECT "from"."folder", a."id", a."parentId" FROM "Item" a JOIN "from" ON a."id" = "from"."parentId"
    )
    SELECT DISTINCT "folder" AS "id" FROM "from" WHERE "id" IN (SELECT "id" FROM "given")
  `
  const stays = new Set(staying.map((row) => row.id))
  const leaving = personal.filter((item) => !item.parentId || !stays.has(item.parentId))
  await assertCanTrash(userId, leaving.map((item) => item.id), tx)
}

/**
 * Requires the right to change who can open `itemId`: change or remove
 * someone's access, or change or revoke a link (its password, end date, kind).
 *
 * A personal item: its owner alone. Someone who can edit may *add* people and
 * links ({@link assertItemPermission} with `write`), never change them. A
 * workspace item keeps its own rule, `write`.
 *
 * @throws `FORBIDDEN` (403), for a missing item too.
 *
 * @example
 * await assertCanChangeAccess(userId, itemId)
 */
export async function assertCanChangeAccess(
  userId: string,
  itemId: string,
  refusal = 'Only the owner can change who has access'
): Promise<void> {
  const condition = Prisma.sql`(CASE WHEN i."workspaceId" IS NULL
    THEN ${itemRightSql(userId, 'owner', ITEM)}
    ELSE ${itemRightSql(userId, 'write', ITEM)} END)`
  if (!(await itemPasses(itemId, condition))) {
    throw toRouteError(StashlyErrorCode.FORBIDDEN, refusal)
  }
}

// ---------------------------------------------------------------------------
// Item permission actions
// ---------------------------------------------------------------------------

/**
 * Grant `userId` the given `role` on `itemId` by creating a new Permission.
 *
 * Generates a prefixed object ID automatically — callers do not need to
 * supply an `id`. Safe to call inside a transaction via `tx`.
 *
 * @param userId - The user being granted access.
 * @param itemId - The item to grant access on.
 * @param role   - The role to assign (default: `'read'`).
 * @param tx     - Optional transaction client.
 * @returns The newly created Permission record.
 *
 * @example
 * // Give the uploader write access to their newly created item:
 * await grantItemPermission(userId, item.id, 'write')
 *
 * @example
 * // Share an item as read-only with another user inside a transaction:
 * await prisma.$transaction(async (tx) => {
 *   const item = await itemRepository.create({ data: { ... } }, tx)
 *   await grantItemPermission(viewerId, item.id, 'read', tx)
 * })
 */
export async function grantItemPermission(
  userId: string,
  itemId: string,
  role: PermissionRole = 'read',
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const db = tx ?? prisma
  // If the user already has a permission on this item (e.g. granted directly or
  // connected after accepting an invitation), update its role in place instead
  // of inserting a duplicate Permission row.
  const existing = await db.permission.findFirst({
    where: { itemId, users: { some: { id: userId } }, deletedAt: null },
    select: { id: true, expiresAt: true },
  })
  if (existing) {
    // Given again after it ran out: the old end date would leave it ended.
    const ended = existing.expiresAt !== null && existing.expiresAt <= new Date()
    return updatePermission(
      { id: existing.id, roles: role, ...(ended ? { expiresAt: null } : {}) },
      tx
    )
  }
  return createPermission(
    {
      id: toObjectId(getPrefixForModel('Permission')),
      itemId,
      users: { connect: { id: userId } },
      roles: role,
    },
    tx
  )
}

/**
 * Remove `userId`'s access to `itemId` and to everything inside it.
 *
 * Inside too, because a grant on a subfolder would otherwise outlive the
 * removal: a person taken off a folder has to be out of all of it. An invitation
 * they accepted is canceled with it, or they could take their answer back,
 * accept again and be in.
 *
 * What they uploaded keeps the `owner` row its upload wrote; in a personal drive
 * that row gives nothing (`itemRightSql`).
 *
 * @param userId - The user whose access to remove.
 * @param itemId - The item to revoke access on.
 * @param tx     - Optional transaction client.
 * @returns How many grants were taken away; 0 when they had none here.
 *
 * @example
 * // Revoke a collaborator's access when they leave a project:
 * await revokeItemPermission(removedUserId, itemId)
 */
export async function revokeItemPermission(
  userId: string,
  itemId: string,
  tx?: Prisma.TransactionClient
): Promise<number> {
  const db = tx ?? prisma
  // One statement: the grants, their links to the user, and the invitations.
  const [{ revoked }] = await db.$queryRaw<{ revoked: bigint }[]>`
    WITH RECURSIVE "Inside" AS (
      SELECT "id", "ownerId", "workspaceId" FROM "Item" WHERE "id" = ${itemId}
      UNION
      SELECT i."id", i."ownerId", i."workspaceId" FROM "Item" i JOIN "Inside" n ON i."parentId" = n."id"
    ), "Held" AS (
      SELECT p."id", p."recipientId" FROM "Permission" p
      JOIN "_PermissionToUser" pu ON pu."A" = p."id" AND pu."B" = ${userId}
      JOIN "Inside" n ON n."id" = p."itemId"
      WHERE n."workspaceId" IS NOT NULL OR p."roles" <> 'owner' OR n."ownerId" <> ${userId}
    ), "Canceled" AS (
      UPDATE "InvitationRecipient" r SET "status" = 'canceled'
      FROM "Held" h WHERE r."id" = h."recipientId" AND r."status" = 'accepted'
    ), "Ended" AS (
      UPDATE "Permission" p SET "deletedAt" = (now() AT TIME ZONE 'UTC'), "updatedAt" = (now() AT TIME ZONE 'UTC')
      FROM "Held" h WHERE p."id" = h."id" AND h."recipientId" IS NOT NULL
    ), "Unlinked" AS (
      DELETE FROM "_PermissionToUser" pu USING "Held" h
      WHERE pu."A" = h."id" AND pu."B" = ${userId}
      RETURNING pu."A"
    )
    SELECT COUNT(*) AS "revoked" FROM "Unlinked"
  `
  if (revoked > 0n) {
    createActivity({
      item: { connect: { id: itemId } },
      time: {
        create: { id: toObjectId(getPrefixForModel('ActivityTime')), observedAt: new Date() },
      },
      action: {
        create: {
          id: toObjectId(getPrefixForModel('ItemAction')),
          permission: {
            create: {
              id: toObjectId(getPrefixForModel('PermissionAction')),
              type: 'revoke',
              userId,
              role: '',
            },
          },
        },
      },
    }).catch(() => {})
  }
  return Number(revoked)
}

// ---------------------------------------------------------------------------
// Caller-checked item permission actions (the `/api/permissions` route)
// ---------------------------------------------------------------------------
//
// The helpers above take no caller: they serve code that has already decided
// the grant is allowed (upload, invitation accept). A route must use these
// instead: read access to see who has access, write access to add someone, and
// the owner's right to change or remove them.

/** The user fields the share dialog shows. */
const personSelect = { id: true, name: true, email: true, image: true } as const

/**
 * Who can open `itemId`, for a caller who can read it.
 *
 * - `permissions`: the live grants on the item. A link's grant is marked
 *   (`linkId: 'link'`), never named: the id opens the link, and a reader who
 *   kept it could come back after losing their own access.
 * - `inherited`: people whose access comes from a folder above, with that
 *   folder. A caller sees only the folders they can open themselves, so a guest
 *   learns nothing about what the shared folder sits in.
 * - `inside`: people given something *inside* this folder and not the folder
 *   itself, so the owner sees whom an editor invited further down. For the owner
 *   only.
 * - `owner`: whoever's drive it sits in (whoever uploaded a workspace item).
 * - `role`: what the caller may do, and `canChange`: whether they may change or
 *   remove anyone's access, for the dialog to offer only that.
 *
 * @throws `FORBIDDEN` (403) when `userId` can't read the item.
 *
 * @example
 * const { permissions, owner, role } = await listItemPermissionsForUser(session.user.id, itemId)
 */
export async function listItemPermissionsForUser(userId: string, itemId: string) {
  await assertItemPermission(userId, itemId, 'read')
  const [item, above, below, isOwner, canEdit] = await Promise.all([
    prisma.item.findUniqueOrThrow({
      where: { id: itemId },
      select: {
        ownerId: true,
        workspaceId: true,
        owner: { select: personSelect },
        drive: { select: { owner: { select: personSelect } } },
      },
    }),
    prisma.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE "above" AS (
        SELECT "id", "parentId" FROM "Item" WHERE "id" = ${itemId}
        UNION
        SELECT a."id", a."parentId" FROM "Item" a JOIN "above" ON a."id" = "above"."parentId"
        WHERE a."workspaceId" IS NULL
      )
      SELECT i."id" FROM "Item" i
      WHERE i."id" IN (SELECT "id" FROM "above") AND i."id" <> ${itemId} AND i."workspaceId" IS NULL
        AND ${itemRightSql(userId, 'read', ITEM)}
    `,
    prisma.$queryRaw<{ id: string }[]>`
      WITH RECURSIVE "below" AS (
        SELECT "id" FROM "Item" WHERE "id" = ${itemId} AND "workspaceId" IS NULL
        UNION
        SELECT b."id" FROM "Item" b JOIN "below" ON b."parentId" = "below"."id"
      )
      SELECT DISTINCT p."itemId" AS "id" FROM "below"
      JOIN "Permission" p ON p."itemId" = "below"."id"
      WHERE "below"."id" <> ${itemId} AND p."deletedAt" IS NULL AND p."linkId" IS NULL
    `,
    hasItemPermission(userId, itemId, 'owner'),
    hasItemPermission(userId, itemId, 'write'),
  ])
  const personal = item.workspaceId === null
  const owner = personal ? item.drive.owner : item.owner
  const rows = await prisma.permission.findMany({
    where: {
      itemId: {
        in: [itemId, ...(personal ? above : []).map((r) => r.id), ...(isOwner ? below : []).map((r) => r.id)],
      },
      ...livePermission(),
    },
    include: {
      users: { select: personSelect },
      item: { select: { id: true, name: true, ownerId: true } },
    },
  })
  // The `owner` row an upload writes for its uploader gives nothing in a
  // personal drive, so it is no one's access.
  const granted = rows.flatMap(({ item: on, ...row }) =>
    personal && row.roles === 'owner' && row.users.every((u) => u.id === on?.ownerId)
      ? []
      : [{ ...row, linkId: row.linkId && 'link', on }]
  )
  const isBelow = new Set(below.map((r) => r.id))
  const people = (from: typeof granted) =>
    from.flatMap(({ on, roles, users }) =>
      users
        .filter((user) => user.id !== owner?.id)
        .map((user) => ({ user, role: roles, from: { id: on!.id, name: on!.name } }))
    )
  return {
    permissions: granted.filter((row) => row.itemId === itemId).map(({ on: _on, ...row }) => row),
    inherited: people(granted.filter((row) => row.itemId !== itemId && !isBelow.has(row.itemId!))),
    inside: people(granted.filter((row) => row.itemId !== itemId && isBelow.has(row.itemId!))),
    owner,
    role: isOwner ? ('owner' as const) : canEdit ? ('write' as const) : ('read' as const),
    canChange: isOwner || (!personal && canEdit),
  }
}

/**
 * Give `granteeId` `role` on `itemId`, on behalf of `userId`.
 *
 * Someone who can edit may add a person, to view or to edit. Changing what a
 * person already has, and giving oneself access, is the owner's
 * ({@link assertCanChangeAccess}). Nobody is made an owner of a personal item:
 * that is whoever's drive it sits in.
 *
 * @throws `FORBIDDEN` (403) without those rights; `INVALID_INPUT` (400) for
 *   `owner` on a personal item.
 *
 * @example
 * await grantItemPermissionForUser(session.user.id, inviteeId, itemId, 'read')
 */
export async function grantItemPermissionForUser(
  userId: string,
  granteeId: string,
  itemId: string,
  role: PermissionRole
): Promise<Permission> {
  await assertItemPermission(userId, itemId, 'write')
  const item = await prisma.item.findUniqueOrThrow({
    where: { id: itemId },
    select: { workspaceId: true },
  })
  if (item.workspaceId) {
    if (role === 'owner') await assertItemPermission(userId, itemId, 'owner')
    return grantItemPermission(granteeId, itemId, role)
  }
  if (role === 'owner') {
    throw toRouteError(StashlyErrorCode.INVALID_INPUT, 'An item belongs to the drive it is in, so it can’t get another owner')
  }
  if (granteeId === userId || (await hasItemPermission(granteeId, itemId, 'read'))) {
    await assertCanChangeAccess(userId, itemId)
  }
  return grantItemPermission(granteeId, itemId, role)
}

/**
 * Remove `granteeId`'s access to `itemId`, and to everything inside it, on
 * behalf of `userId`: its owner, or the person themselves, who may always leave.
 *
 * @throws `FORBIDDEN` (403) for anyone else; `CONFLICT` (409) when their access
 *   comes from a folder above, naming it, because it can only be removed there.
 *
 * @example
 * await revokeItemPermissionForUser(session.user.id, collaboratorId, itemId)
 */
export async function revokeItemPermissionForUser(
  userId: string,
  granteeId: string,
  itemId: string
): Promise<void> {
  if (granteeId !== userId) await assertCanChangeAccess(userId, itemId)
  // Taking an `owner` grant off a workspace item needs `owner`, like giving it.
  const ownerGrant = await prisma.permission.findFirst({
    where: {
      itemId,
      item: { workspaceId: { not: null } },
      roles: 'owner',
      deletedAt: null,
      users: { some: { id: granteeId } },
    },
    select: { id: true },
  })
  if (ownerGrant) await assertItemPermission(userId, itemId, 'owner')
  const revoked = await revokeItemPermission(granteeId, itemId)
  if (revoked > 0 || !(await hasItemPermission(granteeId, itemId, 'read'))) return

  const { inherited } = await listItemPermissionsForUser(userId, itemId)
  const from = inherited.find((person) => person.user.id === granteeId)
  if (!from) return
  throw toRouteError(
    StashlyErrorCode.CONFLICT,
    `This access comes from the folder “${from.from.name}”, so it is removed there`
  )
}

/**
 * Set when permission `permissionId` expires, on behalf of `userId`.
 *
 * @throws `SHARE_NOT_FOUND` (404) when the permission does not exist or is not
 *   tied to an item; `FORBIDDEN` (403) unless `userId` may change who has
 *   access to it ({@link assertCanChangeAccess}).
 *
 * @example
 * await expirePermissionForUser(session.user.id, permissionId, nextWeek)
 */
export async function expirePermissionForUser(
  userId: string,
  permissionId: string,
  expiresAt: Date
): Promise<Permission> {
  const permission = await prisma.permission.findUnique({
    where: { id: permissionId },
    select: { itemId: true, roles: true },
  })
  if (!permission?.itemId) {
    throw toRouteError(StashlyErrorCode.SHARE_NOT_FOUND, 'Permission not found')
  }
  // Ending a grant is changing someone's access. An `owner` grant on a
  // workspace item takes `owner` to end, like giving it.
  await assertCanChangeAccess(userId, permission.itemId)
  if (permission.roles === 'owner') await assertItemPermission(userId, permission.itemId, 'owner')
  return expirePermission(permissionId, expiresAt)
}

// ---------------------------------------------------------------------------
// Share link permission actions
// ---------------------------------------------------------------------------

/**
 * Create a Permission that ties a share link to an item.
 *
 * Typically called inside a `prisma.$transaction` when creating a ShareLink
 * so both records are committed atomically. Generates the permission ID
 * automatically.
 *
 * @param itemId - The item being shared.
 * @param linkId - The share link granting access.
 * @param data   - Additional permission fields (e.g. `roles`, `expiresAt`).
 *                 Do not include `id`, `item`, or `link` — these are set
 *                 automatically.
 * @param tx     - Optional transaction client.
 * @returns The newly created Permission record.
 *
 * @example
 * await prisma.$transaction(async (tx) => {
 *   const link = await shareLinkRepository.create(linkData, tx)
 *   await createPermissionForLink(itemId, link.id, { roles: 'read' }, tx)
 * })
 */
export function createPermissionForLink(
  itemId: string,
  linkId: string,
  data: Omit<Prisma.PermissionCreateInput, 'item' | 'link' | 'id'>,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  return createPermission(
    {
      id: toObjectId(getPrefixForModel('Permission')),
      ...data,
      itemId,
      linkId,
    },
    tx
  )
}

/**
 * Add `userId` to the permission record associated with `linkId`.
 *
 * Used when a user accepts a share link invitation — they are connected to
 * the existing permission so subsequent {@link hasLinkPermission} checks pass.
 *
 * @param linkId - The share link whose permission to update.
 * @param userId - The user to grant access to.
 * @param tx     - Optional transaction client.
 * @returns The updated Permission record.
 * @throws {StashlyError} `NOT_FOUND` if no permission record exists for the link.
 *
 * @example
 * // When a user clicks "Accept" on a shared link:
 * await grantLinkPermission(linkId, session.user.id)
 */
export async function grantLinkPermission(
  linkId: string,
  userId: string,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const permissions = await getLinkPermissions(linkId)
  if (!permissions.length) {
    throw toRouteError(
      StashlyErrorCode.NOT_FOUND,
      'Permission for the given share link not found'
    )
  }
  return updatePermission(
    { id: permissions[0].id, users: { connect: { id: userId } } },
    tx
  )
}

/**
 * Remove `userId`'s access via a share link.
 *
 * `actorId` must hold `write` access on the link — only the user who created
 * the link (or an admin with write rights) can revoke others' access.
 *
 * @param linkId  - The share link to revoke access on.
 * @param userId  - The user being removed.
 * @param actorId - The user performing the revocation (must have write access).
 * @param tx      - Optional transaction client.
 * @returns The updated Permission record.
 * @throws {StashlyError} `FORBIDDEN` if `actorId` lacks write access on the link.
 * @throws {StashlyError} `NOT_FOUND` if no permission record exists for the link.
 *
 * @example
 * // Owner removes a viewer from a shared link:
 * await revokeLinkPermission(linkId, viewerUserId, ownerUserId)
 *
 * @example
 * // Inline in a route action:
 * const { linkId, targetUserId } = await request.json()
 * await revokeLinkPermission(linkId, targetUserId, session.user.id)
 */
export async function revokeLinkPermission(
  linkId: string,
  userId: string,
  actorId: string,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const canWrite = await hasLinkPermission(actorId, linkId, 'write')
  if (!canWrite) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You do not have permission to revoke link access'
    )
  }

  const permissions = await getLinkPermissions(linkId)
  if (!permissions.length) {
    throw toRouteError(
      StashlyErrorCode.NOT_FOUND,
      'Permission for the given share link not found'
    )
  }
  return updatePermission(
    { id: permissions[0].id, users: { disconnect: { id: userId } } },
    tx
  )
}

// ---------------------------------------------------------------------------
// Lifecycle helpers
// ---------------------------------------------------------------------------

/**
 * Set an expiry date on a permission to make it time-limited.
 *
 * After `expiresAt` passes the permission will still exist in the database
 * but should be treated as inactive by any code that reads it. Pair with a
 * query filter (`expiresAt: null | { gt: new Date() }`) when checking access.
 *
 * @param id        - The ID of the permission to expire.
 * @param expiresAt - The date/time at which the permission should expire.
 * @param tx        - Optional transaction client.
 * @returns The updated Permission record.
 *
 * @example
 * // Grant read access that expires in 7 days:
 * const perm = await grantItemPermission(userId, itemId, 'read')
 * await expirePermission(perm.id, new Date(Date.now() + 7 * 24 * 60 * 60 * 1000))
 */
export function expirePermission(
  id: string,
  expiresAt: Date,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const db = tx ?? prisma
  return db.permission.update({ where: { id }, data: { expiresAt } })
}

/**
 * Soft-delete a permission by stamping `deletedAt` with the current time.
 *
 * The record remains in the database for audit purposes. Any active
 * permission checks should filter out records where `deletedAt` is not null.
 * For a hard delete, use {@link deletePermission} instead.
 *
 * @param id - The ID of the permission to soft-delete.
 * @param tx - Optional transaction client.
 * @returns The updated Permission record with `deletedAt` set.
 *
 * @example
 * // Soft-delete when a workspace member is removed:
 * const perms = await getItemPermissions(itemId)
 * for (const perm of perms.filter(p => p.users.some(u => u.id === removedUserId))) {
 *   await revokePermission(perm.id)
 * }
 */
export function revokePermission(
  id: string,
  tx?: Prisma.TransactionClient
): Promise<Permission> {
  const db = tx ?? prisma
  return db.permission.update({
    where: { id },
    data: { deletedAt: new Date() },
  })
}

// ---------------------------------------------------------------------------
// Workspace-scoped permission actions
// ---------------------------------------------------------------------------

/**
 * Sync a user's item-level permissions across an entire workspace to match
 * their current workspace role.
 *
 * Role → item permission mapping:
 * - `owner` / `admin` → `write`
 * - `member`          → `read`
 * - `viewer` / other  → permission removed
 *
 * Must be called inside a `prisma.$transaction` — pass the transaction client
 * as `tx`. Iterates every item in the workspace and creates, updates, or
 * deletes the user's permission record accordingly.
 *
 * @param userId      - The user whose permissions to sync.
 * @param workspaceId - The workspace to sync within.
 * @param memberRole  - The user's current workspace role.
 * @param tx          - Transaction client (required — this always runs in a tx).
 *
 * @example
 * // When promoting a viewer to member:
 * await prisma.$transaction(async (tx) => {
 *   await workspaceMemberRepository.update({ where: { id }, data: { role: 'member' } }, tx)
 *   await syncWorkspaceItemPermissions(userId, workspaceId, 'member', tx)
 * })
 */
export async function syncWorkspaceItemPermissions(
  userId: string,
  workspaceId: string,
  memberRole: 'owner' | 'admin' | 'member' | 'viewer',
  tx: Prisma.TransactionClient
): Promise<void> {
  let desiredRole: PermissionRole | null = null
  if (memberRole === 'owner' || memberRole === 'admin') desiredRole = 'write'
  else if (memberRole === 'member') desiredRole = 'read'

  const allItems = await tx.item.findMany({
    where: { workspaceId },
    select: { id: true },
  })

  for (const { id: itemId } of allItems) {
    const perms = await tx.permission.findMany({
      where: { itemId, users: { some: { id: userId } } },
      select: { id: true, roles: true },
    })
    const existing = perms[0]

    if (desiredRole) {
      if (!existing) {
        await tx.permission.create({
          data: {
            id: toObjectId(getPrefixForModel('Permission')),
            item: { connect: { id: itemId } },
            users: { connect: { id: userId } },
            roles: desiredRole,
          },
        })
      } else if (existing.roles !== desiredRole) {
        await tx.permission.update({
          where: { id: existing.id },
          data: { roles: desiredRole },
        })
      }
    } else if (existing) {
      await tx.permission.delete({ where: { id: existing.id } })
    }
  }
}

/**
 * Hard-delete all item-level permissions for a user within a workspace in a
 * single bulk query.
 *
 * Called when a member is removed from a workspace to ensure they lose access
 * to every item inside it. Must be called inside a `prisma.$transaction`.
 *
 * @param userId      - The user whose permissions to remove.
 * @param workspaceId - The workspace to scope the deletion to.
 * @param tx          - Transaction client (required — this always runs in a tx).
 *
 * @example
 * await prisma.$transaction(async (tx) => {
 *   await workspaceMemberRepository.delete({ where: { id: memberId } }, tx)
 *   await removeAllWorkspaceItemPermissions(userId, workspaceId, tx)
 * })
 */
export async function removeAllWorkspaceItemPermissions(
  userId: string,
  workspaceId: string,
  tx: Prisma.TransactionClient
): Promise<void> {
  await tx.permission.deleteMany({
    where: {
      users: { some: { id: userId } },
      item: { workspaceId },
    },
  })
}
