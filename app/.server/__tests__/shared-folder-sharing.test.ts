import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import type { PermissionRole } from '@/prisma/client'
import {
  copyItem,
  createFolder,
  createUploadedItem,
  getCardItems,
  getFolder,
  leaveItem,
  listMoveTargets,
  moveItems,
} from '@/services/item-actions'
import {
  acceptInvitation,
  cancelInvitation,
  cancelInvitationRecipient,
  sendItemInvitation,
  undoInvitationResponse,
} from '@/services/invitation-actions'
import {
  expirePermissionForUser,
  grantItemPermissionForUser,
  hasItemPermission,
  listItemPermissionsForUser,
  revokeItemPermissionForUser,
  withRoles,
} from '@/services/permission-actions'
import { createEditLink, createViewLink, getItemsSharedWithUser, revokeShareLink } from '@/services/share-actions'
import { toErrorInfo } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId, toObjectKey } from '@/utils/converters'
import { flushItemSizes } from './helpers/flush-item-sizes'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * Who may share a personal folder, and who may change or remove access to it:
 * the rule in docs/shared-folders-plan.md. Someone who can edit adds people, to
 * view or to edit; the owner alone changes, ends or removes what is there. Real
 * invitations and real rows in a live database, a fresh tree for each test:
 *
 *   root / private.txt
 *        / shared (editor: write, viewer: read) / inside.txt, / sub / deep.txt
 *             / from-editor.txt
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const people = { owner: uid('User'), editor: uid('User'), viewer: uid('User'), friend: uid('User') }
const { owner, editor, viewer, friend } = people
const emailOf = (id: string) => `foldersharing-${id}@test.local`
const drives = Object.fromEntries(Object.values(people).map((id) => [id, uid('Drive')]))
const roots: Record<string, string> = {}
let t: Record<'secret' | 'shared' | 'inside' | 'sub' | 'deep' | 'fromEditor', string>

async function upload(name: string, parentId: string, by: string) {
  const id = uid('Item')
  await createUploadedItem({
    id,
    name,
    key: toObjectKey(`${parentId}/${name}`, id),
    uploadPath: `${parentId}/${name}`,
    size: 10n,
    bucket: `stashly-test-${by.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`,
    parentId,
    ownerId: by,
    uploadId: `up-${id}`,
  })
  return id
}

const folder = async (name: string, parentId: string | null, by: string) =>
  (await createFolder(name, parentId, by, drives[by])).id

const send = (from: string, itemId: string, to: string, role: string) =>
  sendItemInvitation(from, itemId, [{ email: emailOf(to), role: role as PermissionRole }])

async function invite(from: string, itemId: string, to: string, role: 'read' | 'write') {
  const { recipients } = await send(from, itemId, to, role)
  await acceptInvitation(recipients[0].id, to, emailOf(to))
  return recipients[0].id
}

/** `ok`, or the HTTP status the caller would get. */
async function answer(run: () => Promise<unknown>): Promise<number | 'ok'> {
  try {
    await run()
    return 'ok'
  } catch (e) {
    return toErrorInfo(e).status ?? 500
  }
}

/** The live grant `userId` holds on `itemId`, as the share dialog names it. */
const grantOf = async (userId: string, itemId: string) =>
  (await listItemPermissionsForUser(owner, itemId)).permissions.find((p) => p.users.some((u) => u.id === userId))
const roleOf = async (userId: string, itemId: string) => (await grantOf(userId, itemId))?.roles

beforeAll(async () => {
  await prisma.user.createMany({
    data: Object.entries(people).map(([name, id]) => ({ id, name, email: emailOf(id), emailVerified: true })),
  })
  for (const id of Object.values(people)) {
    await prisma.drive.create({ data: { id: drives[id], ownerId: id } })
    await prisma.quota.create({ data: { id: uid('Quota'), driveId: drives[id], total: 10n ** 9n } })
    roots[id] = await folder('root', null, id)
  }
})

beforeEach(async () => {
  const shared = await folder(`shared-${uid('Item')}`, roots[owner], owner)
  const sub = await folder('sub', shared, owner)
  await invite(owner, shared, editor, 'write')
  await invite(owner, shared, viewer, 'read')
  t = {
    shared,
    sub,
    secret: await upload(`private-${uid('Item')}.txt`, roots[owner], owner),
    inside: await upload('inside.txt', shared, owner),
    deep: await upload('deep.txt', sub, owner),
    fromEditor: await upload('from-editor.txt', shared, editor),
  }
})

afterAll(async () => {
  await flushItemSizes()
  const ids = Object.values(people)
  await prisma.shareLink.deleteMany({ where: { permission: { some: { item: { ownerId: { in: ids } } } } } })
  await prisma.permission.deleteMany({ where: { item: { ownerId: { in: ids } } } })
  await prisma.invitation.deleteMany({ where: { senderId: { in: ids } } })
  await wipeTestUsers(ids)
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
})

describe('someone who can edit shares the folder further', () => {
  it('to view or to edit, by invitation, directly or by link, at any depth', async () => {
    await invite(editor, t.shared, friend, 'write')
    expect(await hasItemPermission(friend, t.deep, 'write')).toBe(true)
    await revokeItemPermissionForUser(owner, friend, t.shared)

    expect(await answer(() => grantItemPermissionForUser(editor, friend, t.sub, 'read'))).toBe('ok')
    expect(await hasItemPermission(friend, t.deep, 'read')).toBe(true)
    expect(await hasItemPermission(friend, t.inside, 'read')).toBe(false)
    expect(await answer(() => createViewLink(editor, t.deep, 'anonymous'))).toBe('ok')
    expect(await answer(() => createEditLink(editor, t.shared, 'users'))).toBe('ok')
  })

  it('never makes anyone an owner', async () => {
    for (const by of [owner, editor]) {
      expect(await answer(() => send(by, t.shared, friend, 'owner'))).toBe(400)
      expect(await answer(() => grantItemPermissionForUser(by, friend, t.shared, 'owner'))).toBe(400)
    }
    expect(await hasItemPermission(friend, t.shared, 'read')).toBe(false)
  })

  it('never shares what they were not given: the folder above, or a file beside it', async () => {
    for (const id of [roots[owner], t.secret]) {
      expect(await answer(() => send(editor, id, friend, 'read'))).toBe(403)
      expect(await answer(() => grantItemPermissionForUser(editor, friend, id, 'read'))).toBe(403)
      expect(await answer(() => grantItemPermissionForUser(editor, editor, id, 'write'))).toBe(403)
      expect(await answer(() => createViewLink(editor, id, 'anonymous'))).toBe(403)
    }
  })

  it('can’t change or remove what anyone has, the owner’s and their own link included', async () => {
    const link = await createEditLink(editor, t.shared, 'users')
    const viewers = await grantOf(viewer, t.shared)
    expect(await answer(() => grantItemPermissionForUser(editor, viewer, t.shared, 'write'))).toBe(403)
    expect(await answer(() => grantItemPermissionForUser(editor, viewer, t.sub, 'write'))).toBe(403)
    expect(await answer(() => send(editor, t.shared, viewer, 'write'))).toBe(409)
    expect(await answer(() => revokeItemPermissionForUser(editor, viewer, t.shared))).toBe(403)
    expect(await answer(() => expirePermissionForUser(editor, viewers!.id, new Date()))).toBe(403)
    expect(await answer(() => revokeItemPermissionForUser(editor, owner, t.shared))).toBe(403)
    expect(await answer(() => revokeShareLink(editor, link.id))).toBe(403)
    expect(await roleOf(viewer, t.shared)).toBe('read')
    expect(await hasItemPermission(owner, t.shared, 'owner')).toBe(true)
  })

  it('can’t outlast their own end date by giving themselves access', async () => {
    const mine = await grantOf(editor, t.shared)
    await expirePermissionForUser(owner, mine!.id, new Date(Date.now() + 60_000))
    expect(await answer(() => grantItemPermissionForUser(editor, editor, t.shared, 'write'))).toBe(403)
    expect(await answer(() => grantItemPermissionForUser(editor, editor, t.sub, 'write'))).toBe(403)
    expect(await answer(() => send(editor, t.sub, editor, 'write'))).not.toBe('ok')
  })

  it('and someone who can only view shares nothing', async () => {
    expect(await answer(() => send(viewer, t.shared, friend, 'read'))).toBe(403)
    expect(await answer(() => grantItemPermissionForUser(viewer, friend, t.shared, 'read'))).toBe(403)
    expect(await answer(() => createViewLink(viewer, t.inside, 'anonymous'))).toBe(403)
  })
})

describe('the owner sees everyone who can open it, and can remove any of them', () => {
  it('people an editor invited, to the folder or to something inside it', async () => {
    await invite(editor, t.sub, friend, 'read')
    const { permissions, inside, inherited, owner: whose, role } = await listItemPermissionsForUser(owner, t.shared)
    expect(permissions.flatMap((p) => p.users.map((u) => [u.id, p.roles])).sort()).toEqual(
      [[editor, 'write'], [viewer, 'read']].sort()
    )
    expect(inside.map((p) => [p.user.id, p.role, p.from.name])).toEqual([[friend, 'read', 'sub']])
    expect([inherited, whose?.id, role]).toEqual([[], owner, 'owner'])

    await revokeItemPermissionForUser(owner, friend, t.sub)
    expect(await hasItemPermission(friend, t.deep, 'read')).toBe(false)
  })

  it('people whose access comes from a folder above, named with it', async () => {
    const { permissions, inherited } = await listItemPermissionsForUser(owner, t.deep)
    expect(permissions).toEqual([])
    expect(inherited.map((p) => [p.user.id, p.role, p.from.id]).sort()).toEqual(
      [[editor, 'write', t.shared], [viewer, 'read', t.shared]].sort()
    )
    // It is removed where it was given, and says so.
    await expect(revokeItemPermissionForUser(owner, viewer, t.deep)).rejects.toThrow(/shared-/)
    expect(await answer(() => revokeItemPermissionForUser(owner, viewer, t.deep))).toBe(409)
  })

  it('a guest is told nothing about the folders above the shared one, or who is only inside', async () => {
    await grantItemPermissionForUser(owner, friend, roots[owner], 'read')
    await grantItemPermissionForUser(owner, friend, t.sub, 'write')
    const seen = await listItemPermissionsForUser(editor, t.shared)
    expect([seen.inherited, seen.inside, seen.role]).toEqual([[], [], 'write'])
    expect((await listItemPermissionsForUser(owner, t.shared)).inherited.map((p) => p.user.id)).toEqual([friend])
    await revokeItemPermissionForUser(owner, friend, roots[owner])
  })

  it('and the uploader of a file is no co-owner in the list', async () => {
    const { permissions, owner: whose } = await listItemPermissionsForUser(owner, t.fromEditor)
    expect([permissions, whose?.id]).toEqual([[], owner])
  })
})

describe('removing someone', () => {
  it('takes everything inside with it, their own uploads too', async () => {
    await grantItemPermissionForUser(owner, editor, t.sub, 'read')
    await grantItemPermissionForUser(owner, editor, t.fromEditor, 'write')
    await revokeItemPermissionForUser(owner, editor, t.shared)
    for (const id of [t.shared, t.sub, t.deep, t.inside, t.fromEditor]) {
      expect(await hasItemPermission(editor, id, 'read')).toBe(false)
    }
    // The owner has the file; the others keep what they had.
    expect(await hasItemPermission(owner, t.fromEditor, 'owner')).toBe(true)
    expect(await hasItemPermission(viewer, t.fromEditor, 'read')).toBe(true)
  })

  it('can’t be undone by the person removed, by taking back their answer', async () => {
    const recipient = await invite(owner, t.shared, friend, 'write')
    await revokeItemPermissionForUser(owner, friend, t.shared)
    expect(await answer(() => undoInvitationResponse(recipient, friend, emailOf(friend)))).toBe(410)
    expect(await answer(() => acceptInvitation(recipient, friend, emailOf(friend)))).not.toBe('ok')
    expect(await hasItemPermission(friend, t.shared, 'read')).toBe(false)
    // Asked back in, they are.
    await invite(owner, t.shared, friend, 'read')
    expect(await hasItemPermission(friend, t.deep, 'read')).toBe(true)
  })

  it('ends the invitations they sent, and the owner can cancel anyone’s', async () => {
    const waiting = await send(editor, t.shared, friend, 'write')
    await revokeItemPermissionForUser(owner, editor, t.shared)
    expect(await answer(() => acceptInvitation(waiting.recipients[0].id, friend, emailOf(friend)))).toBe(410)
    expect(await hasItemPermission(friend, t.shared, 'read')).toBe(false)
    expect(await answer(() => cancelInvitation(waiting.id, viewer))).toBe(403)
    expect(await answer(() => cancelInvitationRecipient(waiting.recipients[0].id, owner))).toBe('ok')
  })

  it('leaves someone given access again after an end date with no end date', async () => {
    const theirs = await grantOf(viewer, t.shared)
    await expirePermissionForUser(owner, theirs!.id, new Date(Date.now() - 1000))
    expect(await hasItemPermission(viewer, t.shared, 'read')).toBe(false)
    await grantItemPermissionForUser(owner, viewer, t.shared, 'read')
    expect(await hasItemPermission(viewer, t.shared, 'read')).toBe(true)
  })
})

describe('leaving', () => {
  it('anyone can leave what was shared with them, and take copies first', async () => {
    const copy = await copyItem(editor, t.fromEditor, roots[editor])
    await revokeItemPermissionForUser(editor, editor, t.shared)
    expect(await hasItemPermission(editor, t.shared, 'read')).toBe(false)
    expect(await hasItemPermission(editor, t.fromEditor, 'read')).toBe(false)
    expect(await hasItemPermission(editor, copy.id, 'owner')).toBe(true)
    // It says nothing about the others, and the owner keeps the file.
    expect(await roleOf(viewer, t.shared)).toBe('read')
    expect(await hasItemPermission(owner, t.fromEditor, 'owner')).toBe(true)
    expect(await answer(() => revokeItemPermissionForUser(viewer, viewer, t.shared))).toBe('ok')
  })

  it('with a copy: the copy first, and one that doesn’t fit leaves them in', async () => {
    const me = { id: editor, rootId: roots[editor] }
    const quota = { driveId: drives[editor] }
    await prisma.quota.updateMany({ where: quota, data: { total: 5n } })
    expect(await answer(() => leaveItem(me, t.shared, { keepCopy: true }))).toBe(507)
    expect(await hasItemPermission(editor, t.shared, 'write')).toBe(true)
    await prisma.quota.updateMany({ where: quota, data: { total: 10n ** 9n } })
    await leaveItem(me, t.shared, { keepCopy: true })
    expect(await hasItemPermission(editor, t.shared, 'read')).toBe(false)
    const { name } = await prisma.item.findUniqueOrThrow({ where: { id: t.shared }, select: { name: true } })
    const copy = await prisma.item.findFirstOrThrow({ where: { name, driveId: drives[editor] } })
    expect(await prisma.item.count({ where: { parentId: copy.id } })).toBe(3)
  })

  it('happens at the folder that was shared, not inside it', async () => {
    expect(await answer(() => revokeItemPermissionForUser(viewer, viewer, t.sub))).toBe(409)
    expect(await hasItemPermission(viewer, t.sub, 'read')).toBe(true)
  })
})

describe('Shared with me', () => {
  const sharedWith = async (userId: string) => (await getItemsSharedWithUser(userId)).items

  it('lists what was shared, with the role, and not their uploads in it', async () => {
    const mine = (await sharedWith(editor)).filter((i) => Object.values(t).includes(i.id))
    expect(mine.map((i) => [i.id, i.role])).toEqual([[t.shared, 'write']])
    expect((await sharedWith(viewer)).find((i) => i.id === t.shared)?.role).toBe('read')
    // The folder it sits in is not theirs to know about.
    expect(mine[0].parent).toBeNull()
    expect((await sharedWith(owner)).map((i) => i.id)).toEqual([])
  })

  it('lists a file of theirs in someone else’s drive that was shared with them by itself', async () => {
    await revokeItemPermissionForUser(owner, editor, t.shared)
    await grantItemPermissionForUser(owner, editor, t.fromEditor, 'read')
    expect((await sharedWith(editor)).find((i) => i.id === t.fromEditor)?.role).toBe('read')
    expect(await hasItemPermission(editor, t.fromEditor, 'write')).toBe(false)
  })
})

describe('what the screens are told', () => {
  const asUser = (id: string) => ({ id, driveId: drives[id], rootId: roots[id] })

  it('a role with what is in someone else’s drive, and none with their own', async () => {
    const items = await prisma.item.findMany({
      where: { id: { in: [t.inside, roots[editor], t.deep] } },
      select: { id: true, driveId: true, workspaceId: true },
    })
    const rolesFor = async (id: string) =>
      Object.fromEntries((await withRoles(asUser(id), items)).map((i) => [i.id, i.role]))
    expect(await rolesFor(editor)).toEqual({ [t.inside]: 'write', [t.deep]: 'write', [roots[editor]]: undefined })
    expect(await rolesFor(viewer)).toMatchObject({ [t.inside]: 'read', [t.deep]: 'read' })
  })

  it('the move picker starts at the shared folder, and opens nothing outside it', async () => {
    const first = await listMoveTargets(asUser(editor), { parentId: null, itemId: t.inside })
    expect([first.rootId, first.shared, first.folders.map((f) => f.id)]).toEqual([t.shared, true, [t.sub]])
    for (const parentId of [roots[owner], roots[viewer]]) {
      expect(await answer(() => listMoveTargets(asUser(editor), { parentId, itemId: t.inside }))).toBe(403)
    }
    const own = await listMoveTargets(asUser(owner), { parentId: null, itemId: t.inside })
    expect([own.rootId, own.shared]).toEqual([roots[owner], false])
  })

  it('an uploaded file’s new card doesn’t name the folder above the shared one', async () => {
    const [theirs] = await getCardItems(editor, [t.fromEditor])
    expect([theirs.parent?.id, theirs.parent?.parent]).toEqual([t.shared, null])
    const [mine] = await getCardItems(owner, [t.inside])
    expect(mine.parent?.parent?.id).toBe(roots[owner])
  })
})

describe('a freelancer in a client’s folder', () => {
  it('works, hands over and leaves; the client keeps the work, the freelancer a copy they chose', async () => {
    const project = await folder(`project-${uid('Item')}`, roots[owner], owner)
    await invite(owner, project, friend, 'write')
    const drafts = await folder('drafts', project, friend)
    const logo = await upload('logo.txt', drafts, friend)
    const finals = await folder('finals', project, owner)
    await moveItems([logo], finals, friend)
    expect((await getFolder(drafts, owner)).id).toBe(drafts)

    const kept = await copyItem(friend, logo, roots[friend])
    await revokeItemPermissionForUser(owner, friend, project)
    for (const id of [project, drafts, finals, logo]) {
      expect(await hasItemPermission(owner, id, 'owner')).toBe(true)
      expect(await hasItemPermission(friend, id, 'read')).toBe(false)
    }
    expect(await hasItemPermission(friend, kept.id, 'owner')).toBe(true)
    expect(await hasItemPermission(owner, kept.id, 'read')).toBe(false)
  })
})
