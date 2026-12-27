import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/services/db'
import type { PermissionRole } from '@/prisma/client'
import { activityFilterFor, getRecentActivityForUser } from '@/services/activity-actions'
import { breadcrumbs } from '@/services/breadcrumbs'
import {
  addFavorite,
  copyItem,
  createFolder,
  createUploadedItem,
  deleteItems,
  getDownloadUrls,
  getFavoritedItems,
  getFileItem,
  getFolder,
  getFolderContent,
  getTrashFolderTrail,
  moveItems,
  renameItem,
  resolveUploadFolders,
  restoreItems,
  retrieveUserUsageMetrics,
  TRASH_ROOTS,
  trashItems,
  trashOf,
} from '@/services/item-actions'
import { acceptInvitation, sendItemInvitation } from '@/services/invitation-actions'
import {
  accessibleItemIds,
  hasItemPermission,
  revokeItemPermissionForUser,
} from '@/services/permission-actions'
import { getPinnedItems, pinItem } from '@/services/pin-actions'
import { searchItemsHybrid } from '@/services/search-actions'
import { emptyUserBucket, getStorageOverview } from '@/services/storage-actions'
import { getGalleryTotals, getThumbnailSource } from '@/services/thumbnail-actions'
import { deleteUser } from '@/services/user-actions'
import { toErrorInfo } from '@/utils/api.errors'
import { getPrefixForModel, toObjectId, toObjectKey } from '@/utils/converters'
import { flushItemSizes } from './helpers/flush-item-sizes'
import { wipeTestUsers } from './helpers/wipe-test-users'

// Signing a link needs a key but no network. CI's unit job has no storage keys.
vi.hoisted(() => {
  process.env.AWS_REGION ??= 'auto'
  process.env.AWS_ENDPOINT_URL ??= 'http://localhost:9000'
  process.env.AWS_ACCESS_KEY ??= 'unit-test'
  process.env.AWS_SECRET_KEY ??= 'unit-test'
})

/**
 * What people can do in a folder shared with them, and what its owner can do
 * with what they add: the rule in docs/shared-folders-plan.md. Real invitations
 * and real rows in a live database.
 *
 * A fresh tree for each test, because most of them change it:
 *
 *   root / private / secret.txt
 *        / top.txt
 *        / shared (editor: write, viewer: read)
 *             / inside.txt
 *             / sub / deep.txt, / mid / low / bottom.txt
 *             / from-editor.txt            (uploaded by the editor)
 *             / editor-folder              (made by the editor)
 */
// Moving to Trash waits for the size rollup, which other files hold still while
// they check it (`withSizeRollupPaused`): over 5 s in one full run.
vi.setConfig({ testTimeout: 20_000 })

const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const people = { owner: uid('User'), editor: uid('User'), viewer: uid('User'), stranger: uid('User') }
const { owner, editor, viewer, stranger } = people
const emailOf = (id: string) => `sharedfolder-${id}@test.local`
const drives = Object.fromEntries(Object.values(people).map((id) => [id, uid('Drive')]))
const roots: Record<string, string> = {}

type Tree = Record<
  | 'root' | 'priv' | 'secret' | 'top' | 'shared' | 'inside' | 'sub' | 'deep'
  | 'mid' | 'low' | 'bottom' | 'fromEditor' | 'editorFolder',
  string
>
let t: Tree

async function upload(name: string, parentId: string, by: string, size = 10n) {
  const id = uid('Item')
  await createUploadedItem({
    id,
    name,
    key: toObjectKey(`${parentId}/${name}`, id),
    uploadPath: `${parentId}/${name}`,
    size,
    bucket: `stashly-test-${by.slice(-6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`,
    parentId,
    ownerId: by,
    uploadId: `up-${id}`,
  })
  return id
}

const folder = async (name: string, parentId: string | null, by: string) =>
  (await createFolder(name, parentId, by, drives[by])).id

async function invite(from: string, itemId: string, to: string, role: 'read' | 'write') {
  const invitation = await sendItemInvitation(from, itemId, [{ email: emailOf(to), role }])
  await acceptInvitation(invitation.recipients[0].id, to, emailOf(to))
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

const names = async (userId: string, parentId: string) =>
  (await getFolderContent({ userId, where: { parentId, status: 'normal' } })).items.map((i) => i.name).sort()
const statusOf = async (id: string) =>
  (await prisma.item.findUnique({ where: { id }, select: { status: true } }))?.status ?? 'gone'
const inTrashOf = async (userId: string) =>
  (await prisma.item.findMany({ where: { AND: [trashOf(userId), TRASH_ROOTS] }, select: { id: true } })).map((i) => i.id)
const usedBy = async (userId: string) => {
  await flushItemSizes()
  return (await prisma.quota.findFirstOrThrow({ where: { drive: { ownerId: userId } } })).used
}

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
  const root = roots[owner]
  const priv = await folder(`private-${uid('Item')}`, root, owner)
  const shared = await folder(`shared-${uid('Item')}`, root, owner)
  const sub = await folder('sub', shared, owner)
  const mid = await folder('mid', sub, owner)
  const low = await folder('low', mid, owner)
  await invite(owner, shared, editor, 'write')
  await invite(owner, shared, viewer, 'read')
  t = {
    root, priv, shared, sub, mid, low,
    secret: await upload('secret.txt', priv, owner),
    top: await upload(`top-${uid('Item')}.txt`, root, owner),
    inside: await upload('inside.txt', shared, owner),
    deep: await upload('deep.txt', sub, owner),
    bottom: await upload('bottom.txt', low, owner),
    fromEditor: await upload('from-editor.txt', shared, editor),
    editorFolder: await folder('editor-folder', shared, editor),
  }
})

afterAll(async () => {
  const ids = Object.values(people)
  await prisma.permission.deleteMany({ where: { item: { ownerId: { in: ids } } } })
  await prisma.invitation.deleteMany({ where: { senderId: { in: ids } } })
  await wipeTestUsers(ids)
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
})

describe('someone who can edit', () => {
  it('opens everything in the folder, at any depth', async () => {
    expect(await names(editor, t.shared)).toEqual(['editor-folder', 'from-editor.txt', 'inside.txt', 'sub'])
    expect(await names(editor, t.sub)).toEqual(['deep.txt', 'mid'])
    expect((await getFileItem(editor, t.inside, t.shared)).id).toBe(t.inside)
    expect((await getFileItem(editor, t.bottom, t.low)).id).toBe(t.bottom)
    expect((await getFolder(t.low, editor)).id).toBe(t.low)
    expect((await getDownloadUrls(editor, [t.inside, t.bottom])).map((f) => f.name)).toEqual(['inside.txt', 'bottom.txt'])
    expect((await getThumbnailSource(editor, t.bottom)).status).toBeDefined()
  })

  it('uploads, makes folders and renames, at any depth', async () => {
    expect(await answer(() => upload('new.txt', t.low, editor))).toBe('ok')
    expect(await answer(() => folder('new', t.low, editor))).toBe('ok')
    expect(await answer(() => renameItem(t.bottom, 'renamed.txt', editor))).toBe('ok')
  })

  it('moves things inside the folder, and never out of it', async () => {
    expect(await answer(() => moveItems([t.inside], t.low, editor))).toBe('ok')
    // Their own drive, and the folder above the one they were given.
    expect(await answer(() => moveItems([t.deep], roots[editor], editor))).not.toBe('ok')
    expect(await answer(() => moveItems([t.deep], t.root, editor))).toBe(403)
    // Another folder shared with them, in the same drive: the people here would lose it.
    const other = await folder('other', t.root, owner)
    await invite(owner, other, editor, 'write')
    expect(await answer(() => moveItems([t.deep], other, editor))).toBe(403)
    expect(await answer(() => moveItems([t.sub], other, editor))).toBe(403)
    // A folder of theirs, with someone else's file in it, is no way round it.
    await moveItems([t.deep], t.editorFolder, editor)
    expect(await answer(() => moveItems([t.editorFolder], other, editor))).toBe(403)
    // What they uploaded they may delete here, so they may take it there.
    expect(await answer(() => moveItems([t.fromEditor], other, editor))).toBe('ok')
  })

  it('can’t trash, restore or delete what others added: one, several, or a folder', async () => {
    expect(await answer(() => trashItems([t.inside], editor))).toBe(403)
    expect(await answer(() => trashItems([t.sub], editor))).toBe(403)
    expect(await answer(() => trashItems([t.bottom, t.fromEditor], editor))).toBe(403)
    expect(await statusOf(t.fromEditor)).toBe('normal')

    await trashItems([t.inside, t.sub], owner)
    for (const id of [t.inside, t.sub, t.bottom]) {
      expect(await answer(() => restoreItems([id], editor))).toBe(403)
      expect(await answer(() => deleteItems([id], editor))).toBe(403)
      expect(await hasItemPermission(editor, id, 'read')).toBe(false)
    }
  })

  it('trashes what they uploaded, to the drive owner’s Trash; only the owner takes it from there', async () => {
    await trashItems([t.fromEditor], editor)
    expect(await statusOf(t.fromEditor)).toBe('trashed')
    expect(await inTrashOf(editor)).not.toContain(t.fromEditor)
    expect(await inTrashOf(owner)).toContain(t.fromEditor)
    expect(await answer(() => restoreItems([t.fromEditor], editor))).toBe(403)
    expect(await answer(() => deleteItems([t.fromEditor], editor))).toBe(403)
    await restoreItems([t.fromEditor], owner)
    expect((await getFileItem(editor, t.fromEditor, t.shared)).id).toBe(t.fromEditor)
  })

  it('trashes a folder they made only while everything in it is theirs', async () => {
    const own = await upload('own.txt', t.editorFolder, editor)
    await trashItems([t.editorFolder], editor)
    expect(await statusOf(own)).toBe('trashed')
    expect((await getTrashFolderTrail(owner, t.editorFolder)).map((c) => c.id)).toEqual(['trash', t.editorFolder])
    expect(await answer(() => getTrashFolderTrail(editor, t.editorFolder))).toBe(404)
    await restoreItems([t.editorFolder], owner)

    const ofOwner = await upload('of-owner.txt', t.editorFolder, owner)
    expect(await answer(() => trashItems([t.editorFolder], editor))).toBe(403)
    expect(await statusOf(ofOwner)).toBe('normal')
    // The drive's owner always can.
    await trashItems([t.editorFolder], owner)
    expect(await statusOf(ofOwner)).toBe('trashed')
  })
})

describe('someone who can view', () => {
  it('opens, downloads, favorites, pins and copies, at any depth', async () => {
    for (const [file, parent] of [[t.inside, t.shared], [t.deep, t.sub], [t.bottom, t.low]]) {
      expect((await getFileItem(viewer, file, parent)).id).toBe(file)
    }
    expect(await getDownloadUrls(viewer, [t.bottom])).toHaveLength(1)
    await addFavorite(t.bottom, viewer)
    await pinItem(t.bottom, viewer)
    expect((await getFavoritedItems({ userId: viewer })).items.map((i) => i.id)).toContain(t.bottom)
    expect((await getPinnedItems({ userId: viewer })).items.map((i) => i.id)).toContain(t.bottom)
    const copy = await copyItem(viewer, t.bottom, roots[viewer])
    expect(copy).toMatchObject({ ownerId: viewer, driveId: drives[viewer] })
  })

  it('changes nothing, at any depth', async () => {
    for (const [file, parent] of [[t.inside, t.shared], [t.deep, t.sub], [t.bottom, t.low]]) {
      expect(await answer(() => renameItem(file, 'x.txt', viewer))).toBe(403)
      expect(await answer(() => moveItems([file], t.editorFolder, viewer))).toBe(403)
      expect(await answer(() => trashItems([file], viewer))).toBe(403)
      expect(await answer(() => upload('x.txt', parent, viewer))).toBe(403)
      expect(await answer(() => folder('x', parent, viewer))).toBe(403)
      expect(await answer(() => resolveUploadFolders({ userId: viewer, rootId: parent, dirs: ['x'] }))).toBe(403)
      expect(await answer(() => copyItem(viewer, t.top, parent))).toBe(403)
    }
  })
})

describe('the folder’s owner', () => {
  it('opens and changes what a guest added', async () => {
    expect((await getFileItem(owner, t.fromEditor, t.shared)).id).toBe(t.fromEditor)
    expect((await getFolder(t.editorFolder, owner)).id).toBe(t.editorFolder)
    expect(await getDownloadUrls(owner, [t.fromEditor])).toHaveLength(1)
    await renameItem(t.fromEditor, 'renamed.txt', owner)
    expect(await activityFilterFor(owner, t.fromEditor)).toEqual({ itemId: { equals: t.fromEditor } })
    // Out of the folder: the guest no longer has it, though they uploaded it.
    await moveItems([t.fromEditor], t.priv, owner)
    expect(await answer(() => getFileItem(editor, t.fromEditor, t.priv))).toBe(403)
  })

  it('trashes it, restores it and deletes it for good', async () => {
    await trashItems([t.fromEditor, t.editorFolder], owner)
    await restoreItems([t.fromEditor], owner)
    expect(await statusOf(t.fromEditor)).toBe('normal')
    await trashItems([t.fromEditor], owner)
    await deleteItems([t.fromEditor, t.editorFolder], owner)
    expect([await statusOf(t.fromEditor), await statusOf(t.editorFolder)]).toEqual(['gone', 'gone'])
  })
})

describe('nothing beside or above the folder opens', () => {
  it('not the folder above, a folder beside it, or a file there', async () => {
    for (const guest of [editor, viewer, stranger]) {
      expect(await answer(() => getFolder(t.root, guest))).toBe(403)
      expect(await answer(() => names(guest, t.root))).toBe(403)
      expect(await answer(() => names(guest, t.priv))).toBe(403)
      expect(await answer(() => getFileItem(guest, t.secret, t.priv))).toBe(403)
      expect(await answer(() => getFileItem(guest, t.top, t.root))).toBe(403)
      expect(await answer(() => getDownloadUrls(guest, [t.top]))).toBe(404)
      expect(await answer(() => upload('x.txt', t.root, guest))).toBe(403)
    }
  })

  it('and a stranger opens nothing in it', async () => {
    const all = Object.values(t)
    expect(await accessibleItemIds(stranger, all, 'read')).toEqual([])
  })

  it('the path a guest sees starts at the shared folder', async () => {
    const path = async (itemId: string, userId: string) => (await breadcrumbs(itemId, userId)).map((c) => c.id)
    expect(await path(t.bottom, editor)).toEqual([t.shared, t.sub, t.mid, t.low, t.bottom])
    expect(await path(t.shared, editor)).toEqual([t.shared])
    expect(await path(t.fromEditor, owner)).toEqual([t.root, t.shared, t.fromEditor])
  })

  it('and no listing names the folder above it', async () => {
    const { items } = await getFolderContent({ userId: editor, where: { parentId: t.shared, status: 'normal' } })
    expect(items).toHaveLength(4)
    expect(items.map((i) => i.parent?.parent ?? null)).toEqual([null, null, null, null])
    const above = await getFolderContent({ userId: editor, where: { parentId: t.sub, status: 'normal' } })
    expect(above.items.every((i) => i.parent?.parent?.id === t.shared)).toBe(true)
  })
})

describe('access that ends', () => {
  const endGrant = (userId: string, change: { expiresAt?: Date; deletedAt?: Date }) =>
    prisma.permission.updateMany({ where: { itemId: t.shared, users: { some: { id: userId } } }, data: change })

  it('ends for everything below, once the person is removed', async () => {
    await revokeItemPermissionForUser(owner, viewer, t.shared)
    expect(await accessibleItemIds(viewer, Object.values(t), 'read')).toEqual([])
    expect(await answer(() => names(viewer, t.low))).toBe(403)
  })

  it.each([
    ['expired', { expiresAt: new Date(Date.now() - 60_000) }],
    ['canceled', { deletedAt: new Date() }],
  ])('ends for everything below, once the grant is %s', async (_, change) => {
    await endGrant(viewer, change)
    expect(await accessibleItemIds(viewer, Object.values(t), 'read')).toEqual([])
  })

  it('takes favorites and pins off their lists', async () => {
    await addFavorite(t.bottom, viewer)
    await pinItem(t.bottom, viewer)
    await revokeItemPermissionForUser(owner, viewer, t.shared)
    expect((await getFavoritedItems({ userId: viewer })).items.map((i) => i.id)).not.toContain(t.bottom)
    expect((await getPinnedItems({ userId: viewer })).items.map((i) => i.id)).not.toContain(t.bottom)
  })

  it.each([
    ['removed', () => revokeItemPermissionForUser(owner, editor, t.shared)],
    ['expired', () => endGrant(editor, { expiresAt: new Date(Date.now() - 60_000) })],
    ['canceled', () => endGrant(editor, { deletedAt: new Date() })],
  ])('work handed over stays with the folder: a guest uploads, deletes one file, and is %s', async (_, end) => {
    const kept = await upload('logo.svg', t.sub, editor)
    const deleted = await upload('source.zip', t.sub, editor)
    const inTheirs = await upload('draft.txt', t.editorFolder, editor)
    await prisma.search.createMany({
      data: [kept, deleted, inTheirs].map((itemId) => ({ id: uid('Search'), itemId, content: 'handover' })),
    })
    await trashItems([deleted], editor)
    await end()

    // The guest is refused everywhere, for what they uploaded too.
    const all = [...Object.values(t), kept, deleted, inTheirs]
    expect(await accessibleItemIds(editor, all, 'read')).toEqual([])
    expect(await answer(() => getFileItem(editor, kept, t.sub))).toBe(403)
    expect(await answer(() => getDownloadUrls(editor, [kept]))).toBe(404)
    expect(await answer(() => getThumbnailSource(editor, kept))).toBe(403)
    expect(await answer(() => names(editor, t.editorFolder))).toBe(403)
    expect(await answer(() => renameItem(kept, 'mine.svg', editor))).toBe(403)
    expect(await answer(() => trashItems([kept], editor))).toBe(403)
    expect(await answer(() => copyItem(editor, kept, roots[editor]))).toBe(403)
    expect(await answer(() => restoreItems([deleted], editor))).toBe(403)
    expect(await answer(() => deleteItems([deleted], editor))).toBe(403)
    for (const parent of [t.shared, t.editorFolder]) {
      expect(await answer(() => upload('x.txt', parent, editor))).toBe(403)
      expect(await answer(() => folder('x', parent, editor))).toBe(403)
    }
    // And no list of theirs still names it.
    expect((await searchItemsHybrid({ ownerId: editor, query: 'handover' })).items).toEqual([])
    expect((await getGalleryTotals(editor, {})).count).toBe(0)
    expect((await getRecentActivityForUser({ userId: editor })).map((a) => a.item?.id)).not.toContain(kept)
    expect(await answer(() => activityFilterFor(editor, kept))).toBe(403)
    expect((await retrieveUserUsageMetrics(editor)).files).toBe(0)
    expect((await getStorageOverview(editor)).largestItems).toEqual([])
    expect(await inTrashOf(editor)).toEqual([])

    // The owner has all of it, and puts the deleted file back.
    expect((await searchItemsHybrid({ ownerId: owner, query: 'handover' })).items.map((i) => i.id)).toContain(kept)
    expect(await inTrashOf(owner)).toContain(deleted)
    await restoreItems([deleted], owner)
    for (const id of [kept, deleted]) expect((await getFileItem(owner, id, t.sub)).id).toBe(id)
  })

  it('a guest who deletes their account takes nothing out of the folder', async () => {
    const leaving = uid('User')
    await prisma.user.create({ data: { id: leaving, name: 'leaving', email: emailOf(leaving), emailVerified: true } })
    await invite(owner, t.shared, leaving, 'write')
    const file = await upload('from-leaving.txt', t.shared, leaving)
    await deleteUser(leaving)
    expect((await getFileItem(owner, file, t.shared)).ownerId).toBe(owner)
  })

  // The rows only: with no bucket on the account the S3 step is skipped.
  it('nor one who empties their storage, and the owner emptying theirs takes the guests’ files too', async () => {
    const own = await upload('own.txt', roots[editor], editor)
    await prisma.user.update({ where: { id: editor }, data: { rootId: roots[editor], bucket: '' } })
    await emptyUserBucket(editor)
    expect([await statusOf(own), await statusOf(t.fromEditor)]).toEqual(['gone', 'normal'])

    // On a drive of its own: this one is shared by every test.
    const other = uid('User')
    drives[other] = uid('Drive')
    await prisma.user.create({ data: { id: other, name: 'other', email: emailOf(other), emailVerified: true, bucket: '' } })
    await prisma.drive.create({ data: { id: drives[other], ownerId: other } })
    await prisma.quota.create({ data: { id: uid('Quota'), driveId: drives[other], total: 10n ** 9n } })
    const root = await folder('root', null, other)
    await prisma.user.update({ where: { id: other }, data: { rootId: root } })
    await invite(other, root, editor, 'write')
    const theirs = await upload('theirs.txt', root, editor)
    await emptyUserBucket(other)
    expect([await statusOf(theirs), await statusOf(root)]).toEqual(['gone', 'normal'])
    await prisma.permission.deleteMany({ where: { recipient: { invitation: { senderId: other } } } })
    await prisma.invitation.deleteMany({ where: { senderId: other } })
    await wipeTestUsers([other])
  })
})

describe('moving changes who can open it, at once', () => {
  it('out of the folder: refused; into another one: only the people there', async () => {
    const other = await folder('other', t.root, owner)
    await invite(owner, other, stranger, 'read')
    await moveItems([t.sub], t.priv, owner)
    expect(await hasItemPermission(viewer, t.bottom, 'read')).toBe(false)
    await moveItems([t.sub], other, owner)
    expect(await hasItemPermission(viewer, t.bottom, 'read')).toBe(false)
    expect(await hasItemPermission(stranger, t.bottom, 'read')).toBe(true)
    expect(await hasItemPermission(stranger, t.inside, 'read')).toBe(false)
  })
})

describe('storage', () => {
  it('many guests upload: the folder’s drive is charged, and refunded on delete', async () => {
    const before = await usedBy(owner)
    const guests = [editor, stranger]
    await invite(owner, t.shared, stranger, 'write')
    const mine = await Promise.all(guests.map(usedBy))
    const files = await Promise.all(
      Array.from({ length: 20 }, (_, n) => upload(`photo-${n}.jpg`, t.shared, guests[n % 2], 1_000_000n))
    )
    expect((await usedBy(owner)) - before).toBe(20_000_000n)
    expect(await Promise.all(guests.map(usedBy))).toEqual(mine)

    await trashItems(files, owner)
    await deleteItems(files, owner)
    await expect.poll(() => usedBy(owner)).toBe(before)
    expect(await Promise.all(guests.map(usedBy))).toEqual(mine)
  })

  it('refuses a guest’s upload when that drive is full', async () => {
    const used = await usedBy(owner)
    const where = { driveId: drives[owner] }
    await prisma.quota.update({ where, data: { total: used + 100n } })
    try {
      expect(await answer(() => upload('fits.txt', t.shared, editor, 100n))).toBe('ok')
      expect(await answer(() => upload('too-big.txt', t.shared, editor, 1n))).toBe(507)
    } finally {
      await prisma.quota.update({ where, data: { total: 10n ** 9n } })
    }
  })

  it('a folder upload by two people fills one folder, not two of the same name', async () => {
    const mine = await resolveUploadFolders({ userId: owner, rootId: t.shared, dirs: ['photos/2026'] })
    const theirs = await resolveUploadFolders({ userId: editor, rootId: t.shared, dirs: ['photos/2026'] })
    expect(theirs.folders).toEqual(mine.folders)
    const both = await Promise.all(
      [owner, editor].map((userId) => resolveUploadFolders({ userId, rootId: t.shared, dirs: ['trip/day-1'] }))
    )
    expect(both[0].folders).toEqual(both[1].folders)
  })
})

describe('the rule itself', () => {
  it('gives a list and a single check the same answer for every person, item and role', async () => {
    const direct = await upload('direct.txt', t.priv, owner)
    await invite(owner, direct, stranger, 'read')
    await trashItems([t.mid], owner)
    const ids = [...Object.values(t), direct]
    const roles: PermissionRole[] = ['read', 'write', 'owner']
    for (const who of Object.values(people)) {
      for (const role of roles) {
        const single: string[] = []
        for (const id of ids) if (await hasItemPermission(who, id, role)) single.push(id)
        expect((await accessibleItemIds(who, ids, role)).sort()).toEqual(single.sort())
      }
    }
    expect((await accessibleItemIds(owner, ids, 'owner')).sort()).toEqual([...ids].sort())
    expect(await accessibleItemIds(stranger, ids, 'read')).toEqual([direct])
  })

  it('ends its climb on a loop in the folder tree', async () => {
    await prisma.$transaction(async (tx) => {
      // Only a bug could write this: `moveItems` refuses it, and the size
      // triggers would climb it for ever, so they skip this owner's rows for this
      // transaction, as they do in `wipeTestUsers`.
      await tx.$executeRaw`
        SELECT set_config('stashly.delete_all_data_for_user', ${owner}, true),
               set_config('stashly.delete_all_data_for_user_consent', 'yes', true)`
      await tx.item.update({ where: { id: t.sub }, data: { parentId: t.low } })
      expect(await hasItemPermission(viewer, t.bottom, 'read', tx)).toBe(false)
      throw new Error('rolled back')
    }).catch((e: Error) => expect(e.message).toBe('rolled back'))
  })
})

describe('a workspace item keeps its own rule', () => {
  it('no grant on a folder above opens it, and membership is still needed', async () => {
    const workspaceId = uid('Workspace')
    await prisma.workspace.create({
      data: { id: workspaceId, name: `ws-${workspaceId}`, slug: workspaceId },
    })
    try {
      await prisma.item.updateMany({ where: { id: { in: [t.sub, t.deep] } }, data: { workspaceId } })
      expect(await hasItemPermission(editor, t.deep, 'read')).toBe(false)
      // A grant of its own isn't enough without membership.
      await prisma.permission.create({
        data: { id: uid('Permission'), itemId: t.deep, roles: 'write', users: { connect: { id: editor } } },
      })
      expect(await accessibleItemIds(editor, [t.deep], 'read')).toEqual([])
      await prisma.workspaceMember.create({
        data: { id: uid('WorkspaceMember'), workspaceId, memberId: editor, role: 'member' },
      })
      expect(await accessibleItemIds(editor, [t.sub, t.deep], 'write')).toEqual([t.deep])
      // As before: write is enough to trash in a workspace.
      expect(await answer(() => trashItems([t.deep], editor))).toBe('ok')
    } finally {
      await prisma.item.updateMany({ where: { workspaceId }, data: { workspaceId: null } })
      await prisma.workspaceMember.deleteMany({ where: { workspaceId } })
      await prisma.workspace.delete({ where: { id: workspaceId } })
    }
  })
})
