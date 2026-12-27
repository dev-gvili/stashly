import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The one stub: CI has no Stripe key. The handlers and the database are real.
vi.mock('@/services/stripe', () => ({ stripe: {} }))

import { RouterContextProvider } from 'react-router'
import { prisma } from '@/services/db'
import { wipeTestUsers } from '@/services/__tests__/helpers/wipe-test-users'
import { sessionContext } from '@/services/middleware/context'
import { toErrorInfo } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import * as activities from '../activities'
import * as comments from '../comments'
import * as locks from '../locks'
import * as members from '../members'
import * as users from '../users'
import * as versions from '../versions'
import * as workspaces from '../workspaces'

/**
 * Who each API route lets in. Every case goes through the route's own handler
 * as a signed-in person. Needs a live database (CI provides one).
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))

const owner = uid('User')
const admin = uid('User')
const member = uid('User')
const reader = uid('User')
const writer = uid('User')
const stranger = uid('User')
const everyone = [owner, admin, member, reader, writer, stranger]
const driveId = uid('Drive')
const itemId = uid('Item')
const teamItemId = uid('Item')
const versionId = uid('ItemVersion')
const workspaceId = uid('Workspace')
const madeWorkspaces = [workspaceId]

type Handler = (args: never) => unknown
// The body differs per route.
type Answer = { status: number; body: Record<string, any> }

async function call(
  handler: Handler,
  as: string,
  { params = {}, query = '', form }: { params?: Record<string, string>; query?: string; form?: Record<string, string> } = {}
): Promise<Answer> {
  const context = new RouterContextProvider()
  context.set(sessionContext, { user: { id: as, email: `${as}@test.local`, driveId } } as never)
  const body = form && Object.entries(form).reduce((f, [k, v]) => (f.append(k, v), f), new FormData())
  const request = new Request(`http://localhost/api/x${query}`, body && { method: 'POST', body })
  try {
    const result = await handler({ request, params, context } as never)
    if (result instanceof Response) return { status: result.status, body: await result.json() }
    const wrapped = result as { type?: string; data?: Answer['body']; init?: { status?: number } }
    if (wrapped.type !== 'DataWithResponseInit') return { status: 200, body: result as Answer['body'] }
    // A resource route's `data()` goes out as JSON, which throws on a BigInt.
    return { status: wrapped.init?.status ?? 200, body: await Response.json(wrapped.data ?? {}).json() }
  } catch (thrown) {
    const { status, message } = toErrorInfo(thrown)
    return { status: status ?? 500, body: { error: message } }
  }
}

const roleOf = async (memberId: string) =>
  (await prisma.workspaceMember.findFirst({ where: { workspaceId, memberId } }))?.role ?? null

beforeAll(async () => {
  for (const id of everyone) {
    await prisma.user.create({ data: { id, name: `Access ${id}`, email: `${id}@test.local`, emailVerified: true } })
  }
  await prisma.drive.create({ data: { id: driveId, ownerId: owner } })
  await prisma.workspace.create({ data: { id: workspaceId, name: 'Team', slug: workspaceId.toLowerCase() } })
  const item = { type: 'file', category: 'text', status: 'normal', size: 0, ownerId: owner, driveId } as const
  await prisma.item.create({ data: { ...item, id: itemId, name: 'private.txt' } })
  await prisma.item.create({ data: { ...item, id: teamItemId, name: 'team.txt', workspaceId } })
  for (const [userId, roles] of [[reader, 'read'], [writer, 'write']] as const) {
    await prisma.permission.create({ data: { id: uid('Permission'), itemId, roles, users: { connect: { id: userId } } } })
  }
  await prisma.itemVersion.create({ data: { id: versionId, itemId, label: 'v1' } })
  for (const id of [itemId, teamItemId]) await prisma.activity.create({ data: { id: uid('Activity'), itemId: id } })
})

beforeEach(async () => {
  await prisma.workspaceMember.deleteMany({ where: { workspaceId } })
  for (const [memberId, role] of [[owner, 'owner'], [admin, 'admin'], [member, 'member']] as const) {
    await prisma.workspaceMember.create({ data: { id: uid('WorkspaceMember'), memberId, workspaceId, role } })
  }
})

afterAll(async () => {
  await prisma.workspaceMember.deleteMany({ where: { OR: [{ workspaceId: { in: madeWorkspaces } }, { memberId: { in: everyone } }] } })
  await wipeTestUsers(everyone)
  await prisma.workspace.deleteMany({ where: { id: { in: madeWorkspaces } } })
})

describe('/api/members', () => {
  const add = (as: string, userId: string, role: string) =>
    call(members.action, as, { form: { intent: 'add_member', workspaceId, userId, role } })
  const change = (as: string, userId: string, role: string) =>
    call(members.action, as, { form: { intent: 'change_role', workspaceId, userId, role } })
  const remove = (as: string, userId: string) =>
    call(members.action, as, { form: { intent: 'remove_member', workspaceId, userId } })

  it('lists the members to members only', async () => {
    const query = `?workspaceId=${workspaceId}`
    expect((await call(members.loader, stranger, { query })).status).toBe(403)
    const seen = await call(members.loader, member, { query })
    expect(seen.body.members).toHaveLength(3)
  })

  it('refuses to add anyone for a stranger or a plain member', async () => {
    expect((await add(stranger, stranger, 'owner')).status).toBe(403)
    expect((await add(member, reader, 'viewer')).status).toBe(403)
    expect(await roleOf(stranger)).toBeNull()
    expect(await roleOf(reader)).toBeNull()
  })

  it('lets an admin add up to their own role', async () => {
    expect((await add(admin, reader, 'owner')).status).toBe(403)
    expect(await roleOf(reader)).toBeNull()
    expect((await add(admin, reader, 'admin')).status).toBe(200)
    expect(await roleOf(reader)).toBe('admin')
  })

  it('refuses a role change that raises someone above the person making it', async () => {
    expect((await change(member, member, 'owner')).status).toBe(403)
    expect((await change(admin, admin, 'owner')).status).toBe(403)
    expect((await change(stranger, member, 'viewer')).status).toBe(403)
    expect(await roleOf(member)).toBe('member')
    expect(await roleOf(admin)).toBe('admin')
  })

  it('protects an owner from an admin', async () => {
    expect((await change(admin, owner, 'viewer')).status).toBe(403)
    expect((await remove(admin, owner)).status).toBe(403)
    expect(await roleOf(owner)).toBe('owner')
  })

  it('lets an owner change and remove others, and anyone leave', async () => {
    expect((await change(owner, member, 'admin')).status).toBe(200)
    expect(await roleOf(member)).toBe('admin')
    expect((await remove(owner, admin)).status).toBe(200)
    expect(await roleOf(admin)).toBeNull()
    await change(owner, member, 'viewer')
    expect((await remove(member, member)).status).toBe(200)
    expect(await roleOf(member)).toBeNull()
  })

  it('refuses a stranger or a plain member removing someone', async () => {
    expect((await remove(stranger, member)).status).toBe(403)
    expect((await remove(member, admin)).status).toBe(403)
    expect(await roleOf(member)).toBe('member')
    expect(await roleOf(admin)).toBe('admin')
  })
})

describe('/api/workspaces', () => {
  const nameOf = async () => (await prisma.workspace.findUnique({ where: { id: workspaceId } }))?.name

  it('shows a workspace to its members only', async () => {
    const params = { workspaceId }
    expect((await call(workspaces.loader, stranger, { params })).status).toBe(403)
    expect((await call(workspaces.loader, member, { params })).body.workspaces[0].id).toBe(workspaceId)
  })

  it("lists a person's own workspaces only", async () => {
    expect((await call(workspaces.loader, stranger, { query: `?userId=${owner}` })).status).toBe(403)
    expect((await call(workspaces.loader, owner, { params: { userId: owner } })).body.workspaces).toHaveLength(1)
    expect((await call(workspaces.loader, stranger)).body.workspaces).toEqual([])
  })

  it('takes an admin to rename one', async () => {
    const rename = (as: string, name: string) =>
      call(workspaces.action, as, { form: { intent: 'update_workspace', workspaceId, name } })
    expect((await rename(stranger, 'Taken')).status).toBe(403)
    expect((await rename(member, 'Taken')).status).toBe(403)
    expect(await nameOf()).toBe('Team')
    expect((await rename(admin, 'Renamed')).status).toBe(200)
    expect(await nameOf()).toBe('Renamed')
  })

  it('takes an owner to delete one', async () => {
    const id = uid('Workspace')
    madeWorkspaces.push(id)
    await prisma.workspace.create({ data: { id, name: 'Empty', slug: id.toLowerCase() } })
    const form = { intent: 'delete_workspace', workspaceId: id }
    expect((await call(workspaces.action, stranger, { form })).status).toBe(403)
    expect(await prisma.workspace.count({ where: { id } })).toBe(1)
  })

  it('still makes the person who creates one its owner', async () => {
    const form = { intent: 'create_workspace', name: 'Mine', slug: uid('Workspace').toLowerCase() }
    const made = await call(workspaces.action, stranger, { form })
    expect(made.status).toBe(201)
    madeWorkspaces.push(made.body.workspace.id)
    const row = await prisma.workspaceMember.findFirst({ where: { workspaceId: made.body.workspace.id } })
    expect(row).toMatchObject({ memberId: stranger, role: 'owner' })
  })
})

describe('/api/users', () => {
  it("refuses to change someone else's profile", async () => {
    const form = { intent: 'update_user', name: 'Changed' }
    expect((await call(users.action, stranger, { params: { userId: owner }, form })).status).toBe(403)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: owner } })).name).toBe(`Access ${owner}`)
    expect((await call(users.action, reader, { params: { userId: reader }, form })).status).toBe(200)
  })

  it("shows only the public part of someone else's profile", async () => {
    const publicFields = ['displayName', 'id', 'image', 'name']
    const byId = await call(users.loader, stranger, { params: { userId: owner } })
    expect(Object.keys(byId.body.user).sort()).toEqual(publicFields)
    const byEmail = await call(users.loader, stranger, { query: `?email=${owner}@test.local` })
    expect(Object.keys(byEmail.body.user).sort()).toEqual(publicFields)
    const own = await call(users.loader, owner, { params: { userId: owner } })
    expect(own.body.user.email).toBe(`${owner}@test.local`)
  })

  it('finds people by name or full email, without giving out emails', async () => {
    const search = (query: string) => call(users.loader, stranger, { query: `?query=${encodeURIComponent(query)}` })
    const byName = await search(`Access ${owner}`)
    expect(byName.body.users.map((u: { id: string }) => u.id)).toEqual([owner])
    expect(byName.body.users[0]).not.toHaveProperty('email')
    expect((await search(`${owner}@test.local`)).body.users).toHaveLength(1)
    expect((await search('@test.local')).body.users).toEqual([])
    expect((await search('')).body.users).toEqual([])
  })
})

describe('/api/comments and /api/versions', () => {
  it('needs read access to read or write comments', async () => {
    const params = { itemId }
    const form = { intent: 'create_comment', content: 'hi' }
    expect((await call(comments.loader, stranger, { params })).status).toBe(403)
    expect((await call(comments.action, stranger, { params, form })).status).toBe(403)
    expect(await prisma.comment.count({ where: { itemId } })).toBe(0)
    expect((await call(comments.action, reader, { params, form })).status).toBe(201)
    expect((await call(comments.loader, reader, { params })).body.comments).toHaveLength(1)
  })

  it('needs read access to see versions', async () => {
    expect((await call(versions.loader, stranger, { params: { itemId } })).status).toBe(403)
    expect((await call(versions.loader, stranger, { params: { itemId, versionId } })).status).toBe(403)
    expect((await call(versions.loader, reader, { params: { itemId } })).body.versions).toHaveLength(1)
    expect((await call(versions.loader, reader, { params: { itemId, versionId } })).body.version.id).toBe(versionId)
  })

  it('needs write access to make or restore one', async () => {
    const params = { itemId }
    const create = { intent: 'create_version', label: 'v2' }
    const restore = { intent: 'restore_version', versionId }
    const before = await prisma.item.findUniqueOrThrow({ where: { id: itemId } })
    for (const as of [stranger, reader]) {
      expect((await call(versions.action, as, { params, form: create })).status).toBe(403)
      expect((await call(versions.action, as, { params, form: restore })).status).toBe(403)
    }
    expect((await prisma.item.findUniqueOrThrow({ where: { id: itemId } })).updatedAt).toEqual(before.updatedAt)
    expect((await call(versions.action, writer, { params, form: create })).status).toBe(201)
  })

  it('restores a version, answering with sizes as numbers', async () => {
    const form = { intent: 'restore_version', versionId }
    expect(await call(versions.action, writer, { params: { itemId }, form })).toMatchObject({
      status: 200,
      body: {
        success: true,
        result: { restored: { id: itemId, size: 0, inclusiveSize: 0 }, version: { id: versionId, size: null } },
      },
    })
  })

  it('makes, lists and reads a version, with its size as a number', async () => {
    const params = { itemId }
    const form = { intent: 'create_version', label: 'sized', size: '1500' }
    const made = await call(versions.action, writer, { params, form })
    expect(made).toMatchObject({ status: 201, body: { version: { label: 'sized', size: 1500 } } })
    const id = made.body.version.id as string

    const { versions: listed } = (await call(versions.loader, reader, { params })).body
    expect(listed.find((v: { id: string }) => v.id === id).size).toBe(1500)
    expect((await call(versions.loader, reader, { params: { itemId, versionId: id } })).body.version.size).toBe(1500)
  })
})

describe('/api/locks', () => {
  const lock = (as: string) => call(locks.action, as, { form: { intent: 'lock', itemId } })

  it('is the owner’s: a writer can’t lock', async () => {
    expect((await lock(stranger)).status).toBe(403)
    expect((await lock(reader)).status).toBe(403)
    expect((await lock(writer)).status).toBe(403)
    expect(await prisma.lockedItem.count({ where: { itemId } })).toBe(0)
    expect((await lock(owner)).body).toEqual({ locked: true })
  })

  it('drops an item from the list once its share is gone', async () => {
    // A lock an editor made before only the owner could.
    await prisma.lockedItem.update({ where: { itemId }, data: { lockedById: writer } })
    const mine = async () => (await call(locks.loader, writer, { query: '?intent=list' })).body.items
    expect(await mine()).toHaveLength(1)
    const shares = { itemId, users: { some: { id: writer } } }
    await prisma.permission.updateMany({ where: shares, data: { deletedAt: new Date() } })
    expect(await mine()).toEqual([])
    await prisma.permission.updateMany({ where: shares, data: { deletedAt: null } })
  })

  it('lets the owner take off a lock someone else left', async () => {
    const unlock = (as: string) => call(locks.action, as, { form: { intent: 'unlock', itemId } })
    await unlock(reader)
    expect(await prisma.lockedItem.count({ where: { itemId } })).toBe(1)
    await unlock(owner)
    expect(await prisma.lockedItem.count({ where: { itemId } })).toBe(0)
  })
})

describe('/api/activities', () => {
  const read = (as: string, id?: string) => call(activities.loader, as, { query: id ? `?itemId=${id}` : '' })

  it("shows an item's activity to its owner, not to people it is shared with", async () => {
    expect((await read(stranger, itemId)).status).toBe(403)
    expect((await read(reader, itemId)).status).toBe(403)
    expect((await read(owner, itemId)).body.data.length).toBeGreaterThan(0)
  })

  it('shows a workspace item to its admins, not to plain members', async () => {
    expect((await read(member, teamItemId)).status).toBe(403)
    expect((await read(admin, teamItemId)).body.data.length).toBeGreaterThan(0)
  })

  it('lists only your own items when no item is named', async () => {
    expect((await read(stranger)).body.data).toEqual([])
    const own = (await read(owner)).body.data as { item: { ownerId: string } }[]
    expect(own.length).toBeGreaterThan(0)
    expect(own.every((a) => a.item.ownerId === owner)).toBe(true)
  })
})
