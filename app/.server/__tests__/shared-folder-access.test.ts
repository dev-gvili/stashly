import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/services/db'
import {
  createFolder,
  createUploadedItem,
  getFileItem,
  getFolder,
  getFolderContent,
} from '@/services/item-actions'
import { acceptInvitation, sendItemInvitation } from '@/services/invitation-actions'
import { getPrefixForModel, toObjectId, toObjectKey } from '@/utils/converters'
import { wipeTestUsers } from './helpers/wipe-test-users'

/**
 * What a person invited to a folder can open in it, and what the folder's
 * owner can open of theirs. Real invitation, real rows in a live database.
 *
 * `it.fails` marks what doesn't work yet (docs/shared-folders-plan.md): such a
 * test passes while the call is refused, and turns red when it starts to work.
 * Drop the `.fails` then.
 *
 * owner's root / shared (guest: write) / inside.txt
 *                                      / sub / deep.txt
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const owner = uid('User')
const guest = uid('User')
const drive = uid('Drive')
const guestEmail = `sharedfolder-${guest}@test.local`

let shared: string
let sub: string
let inside: string
let deep: string
let fromGuest: string
let guestFolder: string

async function upload(name: string, parentId: string, by: string) {
  const id = uid('Item')
  await createUploadedItem({
    id,
    name,
    key: toObjectKey(`${parentId}/${name}`, id),
    uploadPath: `${parentId}/${name}`,
    size: 10n,
    bucket: 'stashly-test-shared-folder',
    parentId,
    ownerId: by,
    uploadId: `up-${id}`,
  })
  return id
}

beforeAll(async () => {
  await prisma.user.createMany({
    data: [
      { id: owner, name: 'Folder owner', email: `sharedfolder-${owner}@test.local`, emailVerified: true },
      { id: guest, name: 'Folder guest', email: guestEmail, emailVerified: true },
    ],
  })
  await prisma.drive.create({ data: { id: drive, ownerId: owner } })
  await prisma.quota.create({ data: { id: uid('Quota'), driveId: drive, total: 10n ** 9n } })

  const root = (await createFolder('root', null, owner, drive)).id
  shared = (await createFolder('shared', root, owner, drive)).id
  sub = (await createFolder('sub', shared, owner, drive)).id
  inside = await upload('inside.txt', shared, owner)
  deep = await upload('deep.txt', sub, owner)

  const invitation = await sendItemInvitation(owner, shared, [{ email: guestEmail, role: 'write' }])
  await acceptInvitation(invitation.recipients[0].id, guest, guestEmail)

  fromGuest = await upload('from-guest.txt', shared, guest)
  guestFolder = (await createFolder('guest-folder', shared, guest, drive)).id
})

afterAll(async () => {
  await prisma.permission.deleteMany({ where: { users: { some: { id: { in: [owner, guest] } } } } })
  await prisma.invitation.deleteMany({ where: { senderId: owner } })
  await wipeTestUsers([owner, guest])
  await prisma.user.deleteMany({ where: { id: { in: [owner, guest] } } })
})

const list = (userId: string, parentId: string) =>
  getFolderContent({ userId, where: { parentId, status: 'normal' } })

describe('a folder shared with a person', () => {
  it('lists the names in it to the guest', async () => {
    const { items } = await list(guest, shared)
    expect(items.map((i) => i.name).sort()).toEqual(['from-guest.txt', 'guest-folder', 'inside.txt', 'sub'])
  })

  it.fails('lets the guest open a file in it', async () => {
    expect((await getFileItem(guest, inside, shared)).id).toBe(inside)
  })

  it.fails('lets the guest open a folder in it, and what that holds', async () => {
    expect((await getFolder(sub, guest))?.id).toBe(sub)
    expect((await list(guest, sub)).items.map((i) => i.id)).toEqual([deep])
    expect((await getFileItem(guest, deep, sub)).id).toBe(deep)
  })

  it.fails('lets the owner open a file the guest uploaded', async () => {
    expect((await getFileItem(owner, fromGuest, shared)).id).toBe(fromGuest)
  })

  it.fails('lets the owner open a folder the guest made', async () => {
    expect((await getFolder(guestFolder, owner))?.id).toBe(guestFolder)
  })
})
