import { prisma } from '@/services/db'
import { track } from '@/services/vinktar'
import {
  StashlyError,
  StashlyErrorCode,
  toRouteError,
} from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import {
  grantItemPermission,
  hasItemPermission,
  getItemPermissions,
  deletePermission,
  syncWorkspaceItemPermissions,
  removeAllWorkspaceItemPermissions,
} from '@/services/permission-actions'
import {
  findItem,
  createItem,
  updateItem,
  deleteItem,
  findWorkspaceItems,
  addFavorite,
  removeFavorite,
} from '@/services/item-actions'
import {
  buildWorkspaceMemberFilters,
  workspaceMemberFilterSchema,
} from '@/utils/filters/workspaceMember.filters'
import {
  buildWorkspaceFilters,
  workspaceFilterSchema,
} from '@/utils/filters/workspace.filters'
import { searchFactory } from '@/utils/search'
import type {
  Workspace,
  WorkspaceMember,
  Permission,
  Prisma,
} from '@/prisma/client'
import type { WorkspaceMemberRole, PermissionRole } from '@/prisma/enums'
import { z } from 'zod'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PrismaTx = Omit<
  typeof prisma,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>

export type WorkspaceMemberData = Prisma.WorkspaceMemberGetPayload<{
  select: {
    id: true
    role: true
    workspaceId: true
    workspace: {
      select: {
        name: true
        slug: true
        description: true
      }
    }
  }
}> 

const defaultWorkspaceMemberSelect = {
  id: true,
  role: true,
  workspaceId: true,
  workspace: {
    select: {
      name: true,
      slug: true,
      description: true,
    },
  },
} satisfies Prisma.WorkspaceMemberSelect 

/** Roles from least to most. */
const ROLE_ORDER = ['viewer', 'member', 'admin', 'owner'] as const satisfies readonly WorkspaceMemberRole[]

const NOT_A_MEMBER = 'You are not a member of this workspace'

/**
 * Rethrows a refused workspace write as the error a person can act on.
 * P2002 = the slug is taken, P2025 = no such workspace, P2003 = its members
 * still point at it.
 */
function refuseWorkspaceWrite(e: unknown): never {
  const code = (e as { code?: string })?.code
  if (code === 'P2002') throw toRouteError(StashlyErrorCode.WORKSPACE_SLUG_TAKEN)
  if (code === 'P2025') throw toRouteError(StashlyErrorCode.WORKSPACE_NOT_FOUND)
  if (code === 'P2003') throw toRouteError(StashlyErrorCode.WORKSPACE_HAS_MEMBERS)
  throw e
}

/** Rethrows a write to a membership that doesn't exist (P2025) as `MEMBER_NOT_FOUND`. */
function refuseMissingMember(e: unknown): never {
  if ((e as { code?: string })?.code === 'P2025') throw toRouteError(StashlyErrorCode.MEMBER_NOT_FOUND)
  throw e
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/**
 * Paginated, filterable search over Workspace records.
 *
 * @example
 * const page = await searchWorkspaces({ name: 'acme', take: 10 })
 */
export const searchWorkspaces = searchFactory({
  dbDelegate: prisma.workspace,
  buildFilters: buildWorkspaceFilters,
  defaultOrderBy: (_params: z.infer<typeof workspaceFilterSchema>) =>
    ({}) as Prisma.WorkspaceOrderByWithRelationInput,
})

/**
 * Paginated, filterable search over WorkspaceMember records.
 *
 * @example
 * const page = await searchWorkspaceMembers({ workspaceId: 'ws_123', roles: ['admin'] })
 */
export const searchWorkspaceMembers = searchFactory({
  dbDelegate: prisma.workspaceMember,
  buildFilters: buildWorkspaceMemberFilters,
  defaultOrderBy: (params: z.infer<typeof workspaceMemberFilterSchema>) => ({
    ...(params.workspaceId
      ? { member: { name: 'asc' as const }, role: 'asc' as const }
      : {
          workspace: { name: 'asc' as const },
          member: { name: 'asc' as const },
        }),
  }),
})

// ---------------------------------------------------------------------------
// Workspace CRUD
// ---------------------------------------------------------------------------

/**
 * Find a workspace by its unique ID, for one of its members.
 *
 * @param actorId - The person asking.
 * @param id - The workspace ID.
 * @returns The workspace or `null` if not found.
 * @throws `FORBIDDEN` (403) when they are not a member.
 *
 * @example
 * const ws = await findWorkspaceById(session.user.id, 'ws_123')
 */
export async function findWorkspaceById(actorId: string, id: string): Promise<Workspace | null> {
  await requireMembership(actorId, id, NOT_A_MEMBER)
  return prisma.workspace.findUnique({ where: { id } })
}

/**
 * The workspaces a person belongs to. Only they may ask.
 *
 * @throws `FORBIDDEN` (403) when `userId` is someone else.
 *
 * @example
 * const mine = await listWorkspacesForUser(session.user.id, session.user.id)
 */
export async function listWorkspacesForUser(actorId: string, userId: string): Promise<Workspace[]> {
  if (actorId !== userId) {
    throw toRouteError(StashlyErrorCode.FORBIDDEN, 'You can only list your own workspaces')
  }
  return findAllWorkspaces({ where: { members: { some: { memberId: userId } } } })
}

/**
 * Find a workspace by its URL slug.
 *
 * @param slug - The unique slug.
 * @returns The workspace or `null` if not found.
 *
 * @example
 * const ws = await findWorkspaceBySlug('my-team')
 */
export function findWorkspaceBySlug(slug: string): Promise<Workspace | null> {
  return prisma.workspace.findUnique({ where: { slug } })
}

/**
 * Return all workspaces matching the provided Prisma args.
 *
 * @param args - Optional `findMany` args (where, orderBy, take, skip …).
 *
 * @example
 * const all = await findAllWorkspaces()
 * const active = await findAllWorkspaces({ where: { default: false } })
 */
export function findAllWorkspaces(
  args?: Prisma.WorkspaceFindManyArgs
): Promise<Workspace[]> {
  return prisma.workspace.findMany(args)
}

/**
 * Create a new workspace. Generates a prefixed object-ID automatically.
 *
 * @param data - Prisma create input for the Workspace model.
 * @returns The created workspace.
 *
 * @example
 * const ws = await createWorkspace({ name: 'Design Team', slug: 'design-team' })
 */
export function createWorkspace(
  data: Omit<Prisma.WorkspaceCreateInput, 'id'>
): Promise<Workspace> {
  return prisma.workspace
    .create({
      data: { ...data, id: toObjectId(getPrefixForModel('Workspace')) },
    })
    .catch(refuseWorkspaceWrite)
}

/**
 * Update an existing workspace. Takes an admin or an owner.
 *
 * @param actorId - The person making the change.
 * @param id - The workspace ID.
 * @param data - The fields to change.
 * @returns The updated workspace.
 * @throws `FORBIDDEN` (403) below the admin role.
 *
 * @example
 * const ws = await updateWorkspace(session.user.id, 'ws_123', { name: 'New Name' })
 */
export async function updateWorkspace(
  actorId: string,
  id: string,
  data: Prisma.WorkspaceUpdateInput
): Promise<Workspace> {
  await requireAtLeastRole(actorId, id, 'admin', 'Only an admin or an owner can change this workspace')
  return prisma.workspace.update({ where: { id }, data }).catch(refuseWorkspaceWrite)
}

/**
 * Delete a workspace by ID. Takes an owner.
 *
 * @param actorId - The person deleting it.
 * @param id - The workspace ID.
 * @returns The deleted workspace record.
 * @throws `FORBIDDEN` (403) for anyone but an owner.
 *
 * @example
 * await deleteWorkspace(session.user.id, 'ws_123')
 */
export async function deleteWorkspace(actorId: string, id: string): Promise<Workspace> {
  await requireAtLeastRole(actorId, id, 'owner', 'Only an owner can delete this workspace')
  return prisma.workspace.delete({ where: { id } }).catch(refuseWorkspaceWrite)
}

// ---------------------------------------------------------------------------
// Member CRUD
// ---------------------------------------------------------------------------

/**
 * Find a workspace member record by its own ID.
 *
 * @param id - The WorkspaceMember record ID.
 * @param tx - Optional transaction client.
 *
 * @example
 * const mem = await findMemberById('wm_abc')
 */
export function findMemberById(
  id: string,
  tx?: PrismaTx
): Promise<WorkspaceMember | null> {
  const db = tx ?? prisma
  return db.workspaceMember.findUnique({ where: { id } })
}

/**
 * Find the membership record linking a user to a workspace.
 *
 * @param userId - The user's ID.
 * @param workspaceId - The workspace ID.
 * @param tx - Optional transaction client.
 * @returns The member record or `null` if the user is not a member.
 *
 * @example
 * const mem = await findMemberByUserAndWorkspace(userId, workspaceId)
 */
export async function findMemberByUserAndWorkspace(
  userId: string,
  workspaceId: string,
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMember | null> {
  return await client.workspaceMember.findFirst({
    where: { memberId: userId, workspaceId },
  })
}

/**
 * Return all members of a workspace, for one of them.
 *
 * @param actorId - The person asking.
 * @param workspaceId - The workspace ID.
 * @param client - Optional transaction client.
 * @throws `FORBIDDEN` (403) when they are not a member.
 *
 * @example
 * const members = await getMembersForWorkspace(session.user.id, 'ws_123')
 */
export async function getMembersForWorkspace(
  actorId: string,
  workspaceId: string,
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMember[]> {
  await requireMembership(actorId, workspaceId, NOT_A_MEMBER)
  return client.workspaceMember.findMany({ where: { workspaceId } })
}

/**
 * Retrieve a workspace member record along with the workspace's name, slug, and description.
 *
 * @param workspaceId - The workspace ID.
 * @param userId - The user ID.
 * @param client - Optional transaction client.
 * @returns The workspace member record or `null` if not found.
 */
export function getWorkspaceMemberWithWorkspace(
  workspaceId: string,
  userId: string,
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMemberData | null> {
  return client.workspaceMember.findFirst({
    where: { workspaceId, memberId: userId },
    select: defaultWorkspaceMemberSelect,
  })
}

export function findAllMemberWorkspaces(
  userId: string,
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMemberData[]> {
  return client.workspaceMember.findMany({
    where: { memberId: userId },
    select: defaultWorkspaceMemberSelect,
    // The sidebar renders this list as-is, so order it here rather than at
    // each call site.
    orderBy: { workspace: { name: 'asc' } },
  })
}

/**
 * Asserts that someone may add, change or remove a member: it takes an admin or
 * an owner, and nobody can touch, or hand out, a role above their own.
 *
 * @throws `FORBIDDEN` (403) otherwise.
 */
async function assertCanManageMember(
  actorId: string,
  workspaceId: string,
  target: { memberId: string; newRole?: WorkspaceMemberRole },
  client: Prisma.TransactionClient = prisma
): Promise<void> {
  const actor = await findMemberByUserAndWorkspace(actorId, workspaceId, client)
  const current = await findMemberByUserAndWorkspace(target.memberId, workspaceId, client)
  const rank = (role?: WorkspaceMemberRole) => (role ? ROLE_ORDER.indexOf(role) : -1)
  const own = rank(actor?.role)
  if (own < rank('admin') || own < rank(current?.role) || own < rank(target.newRole)) {
    throw toRouteError(StashlyErrorCode.FORBIDDEN, 'Your role in this workspace does not allow that')
  }
}

/**
 * Add someone to a workspace on behalf of an admin or an owner.
 *
 * @param actorId - The person adding them.
 * @throws `FORBIDDEN` (403) below the admin role, or for a role above their own.
 *
 * @example
 * await addMemberAs(session.user.id, userId, workspaceId, 'member')
 */
export async function addMemberAs(
  actorId: string,
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole = 'member'
): Promise<WorkspaceMember> {
  await assertCanManageMember(actorId, workspaceId, { memberId: userId, newRole: role })
  return addMember(userId, workspaceId, role)
}

/**
 * Add a user to a workspace with the given role (default `member`). It checks
 * nothing: a request from a person goes through `addMemberAs`.
 *
 * @param userId - The user to add.
 * @param workspaceId - The workspace to join.
 * @param role - The initial role (defaults to `member`).
 * @param tx - Optional transaction client.
 * @returns The created WorkspaceMember record.
 *
 * @example
 * const mem = await addMember(userId, workspaceId, 'admin')
 */
export async function addMember(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole = 'member',
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMember> {
  const member = await client.workspaceMember.create({
    data: {
      id: toObjectId(getPrefixForModel('WorkspaceMember')),
      member: { connect: { id: userId } },
      workspace: { connect: { id: workspaceId } },
      role,
    },
  }).catch((e: unknown) => {
    const code = (e as { code?: string })?.code
    if (code === 'P2002') throw toRouteError(StashlyErrorCode.MEMBER_ALREADY_EXISTS)
    if (code === 'P2025')
      throw toRouteError(StashlyErrorCode.NOT_FOUND, 'The person or the workspace could not be found.')
    throw e
  })
  // The member's own id: callers don't pass who added them.
  track(
    'workspace_member_added',
    { workspace_id: workspaceId, role, member_id: member.id },
    { userId }
  )
  return member
}

/**
 * Update a workspace member record.
 *
 * @param args - Prisma update args (`where` + `data`).
 * @param tx - Optional transaction client.
 * @returns The updated WorkspaceMember record.
 *
 * @example
 * await updateMember({ where: { id: 'wm_abc' }, data: { role: 'admin' } })
 */
export function updateMember(
  args: Prisma.WorkspaceMemberUpdateArgs,
  client: Prisma.TransactionClient = prisma
): Promise<WorkspaceMember> {
  return client.workspaceMember.update(args)
}

// ---------------------------------------------------------------------------
// Member Checks
// ---------------------------------------------------------------------------

/**
 * Returns `true` if the user is a member of the workspace (any role).
 *
 * @example
 * if (await isMember(userId, workspaceId)) { ... }
 */
export async function isMember(
  userId: string,
  workspaceId: string,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const count = await client.workspaceMember.count({
    where: { memberId: userId, workspaceId },
  })
  return count > 0
}

/**
 * Returns the total number of members in a workspace.
 *
 * @example
 * const n = await countMembers('ws_123')
 */
export async function countMembers(
  workspaceId: string,
  client: Prisma.TransactionClient = prisma
): Promise<number> {
  return client.workspaceMember.count({ where: { workspaceId } })
}

/**
 * Returns `true` if the user holds exactly the specified role in the workspace.
 *
 * @example
 * if (await hasRole(userId, workspaceId, 'owner')) { ... }
 */
export async function hasRole(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId, client )
  return !!member && member.role === role
}

/**
 * Returns `true` if the user's role is equal to or higher than `role`.
 * Role order (ascending): viewer → member → admin → owner.
 *
 * @example
 * if (await hasAtLeastRole(userId, workspaceId, 'admin')) { ... }
 */
export async function hasAtLeastRole(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  client: Prisma.TransactionClient = prisma
): Promise<boolean> {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId, client)
  if (!member) return false
  return ROLE_ORDER.indexOf(member.role) >= ROLE_ORDER.indexOf(role)
}

// ---------------------------------------------------------------------------
// Member Guards (throw on failure)
// ---------------------------------------------------------------------------

/**
 * Asserts the user has exactly the given role in the workspace.
 * Throws a customisable error if not.
 *
 * @throws When the user does not hold `role`.
 *
 * @example
 * await requireRole(userId, workspaceId, 'owner')
 */
export async function requireRole(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  message?: string
): Promise<void> {
  const has = await hasRole(userId, workspaceId, role)
  if (!has) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} must have role "${role}" in workspace ${workspaceId}`
    )
  }
}

/**
 * Asserts the user has at least the specified role.
 * Throws a customisable error if not.
 *
 * @throws When the user's role is below `role`.
 *
 * @example
 * await requireAtLeastRole(userId, workspaceId, 'member')
 */
export async function requireAtLeastRole(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  message?: string
): Promise<void> {
  const has = await hasAtLeastRole(userId, workspaceId, role)
  if (!has) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} must have at least role "${role}" in workspace ${workspaceId}`
    )
  }
}

/**
 * Asserts the user is a member of the workspace (any role).
 * Throws a customisable error if not.
 *
 * @throws When the user is not a member.
 *
 * @example
 * await requireMembership(userId, workspaceId)
 */
export async function requireMembership(
  userId: string,
  workspaceId: string,
  message?: string
): Promise<void> {
  const ok = await isMember(userId, workspaceId)
  if (!ok) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} is not a member of workspace ${workspaceId}`
    )
  }
}

/**
 * Asserts the user has exactly `role` and returns the member record in one query.
 *
 * @throws When the user does not hold `role`.
 * @returns The WorkspaceMember record.
 *
 * @example
 * const mem = await requireRoleAndFetch(userId, workspaceId, 'owner')
 */
export async function requireRoleAndFetch(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  message?: string
): Promise<WorkspaceMember> {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId)
  if (!member || member.role !== role) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} must have role "${role}" in workspace ${workspaceId}`
    )
  }
  return member
}

/**
 * Asserts the user has at least `role` and returns the member record.
 *
 * @throws When the user's role is below `role`.
 * @returns The WorkspaceMember record.
 *
 * @example
 * const mem = await requireAtLeastRoleAndFetch(userId, workspaceId, 'admin')
 */
export async function requireAtLeastRoleAndFetch(
  userId: string,
  workspaceId: string,
  role: WorkspaceMemberRole,
  message?: string
) {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId)
  if (!member) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} is not a member of workspace ${workspaceId}`
    )
  }
  const order = ['viewer', 'member', 'admin', 'owner'] as const
  if (order.indexOf(member.role) < order.indexOf(role)) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} must have at least role "${role}" in workspace ${workspaceId}`
    )
  }
  return member
}

/**
 * Asserts the user is a member of the workspace and returns the record.
 *
 * @throws When the user is not a member.
 * @returns The WorkspaceMember record.
 *
 * @example
 * const mem = await requireMembershipAndFetch(userId, workspaceId)
 */
export async function requireMembershipAndFetch(
  userId: string,
  workspaceId: string,
  message?: string
): Promise<WorkspaceMember> {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId)
  if (!member) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      message ??
        `Access denied: user ${userId} is not a member of workspace ${workspaceId}`
    )
  }
  return member
}

// ---------------------------------------------------------------------------
// Role Management
// ---------------------------------------------------------------------------

/**
 * Change a member's role in a workspace and sync their item-level permissions
 * to reflect the new role — all in one transaction.
 *
 * @param actorId - The person making the change.
 * @param userId - The user whose role is changing.
 * @param workspaceId - The workspace ID.
 * @param newRole - The new role to assign.
 * @returns The updated WorkspaceMember record.
 *
 * @throws `FORBIDDEN` (403) when the actor's role doesn't allow it.
 *
 * @example
 * const mem = await changeRole(session.user.id, userId, workspaceId, 'admin')
 */
export async function changeRole(
  actorId: string,
  userId: string,
  workspaceId: string,
  newRole: WorkspaceMemberRole
): Promise<WorkspaceMember> {
  const { updated, previousRole } = await prisma.$transaction(async (tc) => {
    await assertCanManageMember(actorId, workspaceId, { memberId: userId, newRole }, tc)
    const previous = await tc.workspaceMember.findUnique({
      where: { memberId_workspaceId: { memberId: userId, workspaceId } },
      select: { role: true },
    })
    const updated = await tc.workspaceMember.update({
      where: { memberId_workspaceId: { memberId: userId, workspaceId } },
      data: { role: newRole },
    }).catch(refuseMissingMember)
    await syncMemberItemPermissions(userId, workspaceId, tc)
    return { updated, previousRole: previous?.role ?? null }
  })
  track(
    'workspace_member_role_changed',
    { workspace_id: workspaceId, from_role: previousRole, to_role: newRole },
    { userId }
  )
  return updated
}

/**
 * Remove a user from a workspace and delete all their item-level permissions
 * within that workspace — all in one transaction.
 *
 * @param actorId - The person removing them; anyone may remove themselves.
 * @param userId - The user to remove.
 * @param workspaceId - The workspace ID.
 * @returns The removed WorkspaceMember record.
 * @throws `FORBIDDEN` (403) when the actor's role doesn't allow it.
 *
 * @example
 * await removeMember(session.user.id, userId, workspaceId)
 */
export async function removeMember(
  actorId: string,
  userId: string,
  workspaceId: string
): Promise<WorkspaceMember> {
  const removed = await prisma.$transaction(async (tc) => {
    if (actorId !== userId) {
      await assertCanManageMember(actorId, workspaceId, { memberId: userId }, tc)
    }
    const removed = await tc.workspaceMember.delete({
      where: { memberId_workspaceId: { memberId: userId, workspaceId } },
    }).catch(refuseMissingMember)
    await removeAllMemberItemPermissions(userId, workspaceId, tc)
    return removed
  })
  track(
    'workspace_member_removed',
    { workspace_id: workspaceId, role: removed.role },
    { userId }
  )
  return removed
}

// ---------------------------------------------------------------------------
// Workspace Items
// ---------------------------------------------------------------------------

/**
 * Get all items in a workspace (no permission check — internal use).
 *
 * @param workspaceId - The workspace ID.
 *
 * @example
 * const items = await getWorkspaceItems('ws_123')
 */
export function getWorkspaceItems(workspaceId: string) {
  return findWorkspaceItems(workspaceId)
}

/**
 * List items in a workspace the user can access.
 * Requires workspace membership.
 *
 * @throws When the user is not a member.
 *
 * @example
 * const items = await listWorkspaceItems(userId, workspaceId)
 */
export async function listWorkspaceItems(userId: string, workspaceId: string) {
  await requireMembership(
    userId,
    workspaceId,
    'You are not a member of this workspace'
  )
  return findWorkspaceItems(workspaceId)
}

/**
 * Everything the workspace overview page shows: the workspace and its plan,
 * the caller's membership, all members, the 12 most recent items, pending
 * invitations and the summed item size. Requires at least `viewer`.
 *
 * The role check runs before the workspace lookup, so a non-member gets the
 * same 403 whether or not the id exists.
 *
 * @throws {StashlyError} 403 when the user is not a member, 404 when the
 * workspace is gone.
 *
 * @example
 * const overview = await getWorkspaceOverview(userId, workspaceId)
 */
export async function getWorkspaceOverview(userId: string, workspaceId: string) {
  await requireAtLeastRole(userId, workspaceId, 'viewer')

  const [
    workspace,
    currentMember,
    memberships,
    recentItems,
    pendingInvitations,
    storageAgg,
  ] = await Promise.all([
    prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: { storagePlan: true },
    }),
    prisma.workspaceMember.findUnique({
      where: { memberId_workspaceId: { memberId: userId, workspaceId } },
    }),
    prisma.workspaceMember.findMany({
      where: { workspaceId },
      include: {
        member: { select: { id: true, name: true, email: true, image: true } },
      },
      orderBy: [{ role: 'asc' }, { member: { name: 'asc' } }],
    }),
    prisma.item.findMany({
      where: { workspaceId, status: 'normal' },
      select: {
        id: true,
        name: true,
        category: true,
        size: true,
        updatedAt: true,
        owner: { select: { name: true } },
      },
      orderBy: { updatedAt: 'desc' },
      take: 12,
    }),
    prisma.invitation.findMany({
      where: { workspaceId },
      include: {
        sender: { select: { name: true } },
        recipients: {
          where: { status: 'pending' },
          select: { id: true, email: true, role: true, createdAt: true },
        },
      },
    }),
    prisma.item.aggregate({
      where: { workspaceId },
      _sum: { size: true },
    }),
  ])
  if (!workspace)
    throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Workspace not found')

  return {
    workspace,
    currentMember,
    memberships,
    recentItems,
    pendingInvitations,
    storageUsedBytes: storageAgg._sum.size ?? 0n,
  }
}

/**
 * Create a new item in a workspace.
 * Requires the user to be at least a `member`.
 *
 * @throws {StashlyError} When the user is not a member or parent item is missing.
 *
 * @example
 * const item = await createWorkspaceItem(userId, workspaceId, { name: 'Report.pdf', type: 'file', ... })
 */
export async function createWorkspaceItem(
  userId: string,
  workspaceId: string,
  data: Prisma.ItemUncheckedCreateInput
) {
  await requireAtLeastRole(
    userId,
    workspaceId,
    'member',
    'You must be a workspace member to create items'
  )

  if (data.parentId) {
    const parent = await findItem({ where: { id: data.parentId } })
    if (!parent) throw toRouteError(StashlyErrorCode.ITEM_NOT_FOUND, 'Parent item not found')
  }

  const { workspaceId: _wid, ownerId: _oid, ...rest } = data
  const item = await createItem({
    data: {
      ...rest,
      id: toObjectId(getPrefixForModel('Item')),
      workspaceId,
      ownerId: userId,
    },
  })

  await grantItemPermission(userId, item.id, 'write')
  return item
}

/**
 * Update an item.
 * Requires item-level write permission **or** workspace admin/owner.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 * @throws {StashlyError} FORBIDDEN if the user lacks write access.
 *
 * @example
 * const updated = await updateWorkspaceItem(userId, itemId, { name: 'New Name' })
 */
export async function updateWorkspaceItem(
  userId: string,
  itemId: string,
  updateData: Prisma.ItemUpdateInput
) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const canEdit = await hasItemPermission(userId, itemId, 'write')
  if (!canEdit && item.workspaceId) {
    await requireAtLeastRole(
      userId,
      item.workspaceId,
      'admin',
      'You do not have permission to edit this item'
    )
  }

  return updateItem({ where: { id: itemId }, data: updateData })
}

/**
 * Delete an item.
 * Requires item-level write permission **or** workspace admin/owner.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 * @throws {StashlyError} FORBIDDEN if the user lacks delete access.
 *
 * @example
 * await deleteWorkspaceItem(userId, itemId)
 */
export async function deleteWorkspaceItem(userId: string, itemId: string) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const canDelete = await hasItemPermission(userId, itemId, 'write')
  if (!canDelete && item.workspaceId) {
    await requireAtLeastRole(
      userId,
      item.workspaceId,
      'admin',
      'Only admins or owners can delete items'
    )
  }

  return deleteItem(itemId, userId)
}

/**
 * Mark an item as a favourite for the user.
 * Requires read access (item-level) or workspace membership.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 * @throws When the user has no access to the item.
 *
 * @example
 * await favoriteItem(userId, itemId)
 */
export async function favoriteItem(userId: string, itemId: string) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const canRead = await hasItemPermission(userId, itemId, 'read')
  if (!canRead && item.workspaceId) {
    await requireMembership(
      userId,
      item.workspaceId,
      'You do not have access to this item'
    )
  }

  return addFavorite(itemId, userId)
}

/**
 * Remove an item from the user's favourites.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 *
 * @example
 * await unfavoriteItem(userId, itemId)
 */
export async function unfavoriteItem(userId: string, itemId: string) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  return removeFavorite(itemId, userId)
}

// ---------------------------------------------------------------------------
// Item Permissions (workspace-scoped)
// ---------------------------------------------------------------------------

/**
 * Grant a specific role on an item to another user.
 * Only the item owner or workspace admin/owner can do this.
 *
 * @param actingUserId - The user performing the grant.
 * @param targetUserId - The user receiving the permission.
 * @param itemId - The item to grant access to.
 * @param role - The permission role to grant.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 * @throws {StashlyError} FORBIDDEN if the acting user lacks authority.
 *
 * @example
 * await grantItemPermissionToUser(adminId, memberId, itemId, 'read')
 */
export async function grantItemPermissionToUser(
  actingUserId: string,
  targetUserId: string,
  itemId: string,
  role: PermissionRole
) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const isOwner = await hasItemPermission(actingUserId, itemId, 'owner')
  const isAdmin =
    item.workspaceId != null &&
    (await hasAtLeastRole(actingUserId, item.workspaceId, 'admin'))

  if (!isOwner && !isAdmin) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You cannot grant permissions on this item'
    )
  }

  return grantItemPermission(targetUserId, itemId, role)
}

/**
 * Revoke a user's permission on an item.
 * Only the item owner or workspace admin/owner can do this.
 *
 * @param actingUserId - The user performing the revocation.
 * @param targetUserId - The user whose permission is being revoked.
 * @param itemId - The item ID.
 *
 * @throws {StashlyError} NOT_FOUND if the item or permission does not exist.
 * @throws {StashlyError} FORBIDDEN if the acting user lacks authority.
 *
 * @example
 * await revokeItemPermissionFromUser(adminId, memberId, itemId)
 */
export async function revokeItemPermissionFromUser(
  actingUserId: string,
  targetUserId: string,
  itemId: string
) {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const isOwner = await hasItemPermission(actingUserId, itemId, 'owner')
  const isAdmin =
    item.workspaceId != null &&
    (await hasAtLeastRole(actingUserId, item.workspaceId, 'admin'))

  if (!isOwner && !isAdmin) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You cannot revoke permissions on this item'
    )
  }

  const perms = await getItemPermissions(itemId)
  const perm = perms.find((p) => p.users.some((u) => u.id === targetUserId))

  if (!perm) {
    throw toRouteError(
      StashlyErrorCode.NOT_FOUND,
      'Permission not found for this user'
    )
  }

  return deletePermission(perm.id)
}

/**
 * List all permissions for an item.
 * Only the item owner or workspace admin/owner can view this.
 *
 * @throws {StashlyError} NOT_FOUND if the item does not exist.
 * @throws {StashlyError} FORBIDDEN if the acting user lacks authority.
 *
 * @example
 * const perms = await listItemPermissions(adminId, itemId)
 */
export async function listItemPermissions(
  actingUserId: string,
  itemId: string
): Promise<Permission[]> {
  const item = await findItem({ where: { id: itemId } })
  if (!item) throw toRouteError(StashlyErrorCode.NOT_FOUND, 'Item not found')

  const isOwner = await hasItemPermission(actingUserId, itemId, 'owner')
  const isAdmin =
    item.workspaceId != null &&
    (await hasAtLeastRole(actingUserId, item.workspaceId, 'admin'))

  if (!isOwner && !isAdmin) {
    throw toRouteError(
      StashlyErrorCode.FORBIDDEN,
      'You cannot view permissions for this item'
    )
  }

  return getItemPermissions(itemId)
}

/**
 * Sync a member's item-level permissions across the workspace to match their
 * current workspace role. Runs inside the provided transaction.
 *
 * Role → item permission mapping:
 * - `owner` / `admin` → `write`
 * - `member` / `viewer` → `read`
 *
 * @param userId - The workspace member.
 * @param workspaceId - The workspace ID.
 * @param client - An active Prisma transaction client.
 *
 * @throws {StashlyError} NOT_FOUND if the user is not a member.
 *
 * @example
 * await prisma.$transaction(async (tx) => {
 *   await syncMemberItemPermissions(userId, workspaceId, tx)
 * })
 */
export async function syncMemberItemPermissions(
  userId: string,
  workspaceId: string,
  client: Prisma.TransactionClient
): Promise<void> {
  const member = await findMemberByUserAndWorkspace(userId, workspaceId)
  if (!member) {
    throw toRouteError(
      StashlyErrorCode.NOT_FOUND,
      'User is not a member of this workspace'
    )
  }
  await syncWorkspaceItemPermissions(userId, workspaceId, member.role, client)
}

/**
 * Remove all item-level permissions a user holds within a workspace.
 * Runs inside the provided transaction.
 *
 * @param userId - The user whose permissions should be deleted.
 * @param workspaceId - The workspace to scope the deletion to.
 * @param client - An active Prisma transaction client.
 *
 * @example
 * await prisma.$transaction(async (tx) => {
 *   await removeAllMemberItemPermissions(userId, workspaceId, tx)
 * })
 */
export async function removeAllMemberItemPermissions(
  userId: string,
  workspaceId: string,
  client: Prisma.TransactionClient
): Promise<void> {
  await removeAllWorkspaceItemPermissions(userId, workspaceId, client)
}
