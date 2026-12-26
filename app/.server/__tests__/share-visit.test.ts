import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/services/db'
import {
  createEditLink,
  createEmbedLink,
  createUploadLink,
  createViewLink,
  listShareLinksForItem,
  revokeShareLink,
  updateShareLinkSettings,
} from '@/services/share-actions'
import {
  getSharedDownload,
  getSharedItem,
  openShareLink,
  unlockShareLink,
  type ShareVisitor,
} from '@/services/share-visit-actions'
import { trashItems } from '@/services/item-actions'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { wipeTestUsers } from './helpers/wipe-test-users'

// Signing an address is done here, with no call to storage, but it needs a key
// and CI's unit job has none. The client reads them when it is first imported.
vi.hoisted(() => {
  process.env.AWS_REGION ??= 'auto'
  process.env.AWS_ENDPOINT_URL ??= 'http://localhost:9000'
  process.env.AWS_ACCESS_KEY ??= 'unit-test'
  process.env.AWS_SECRET_KEY ??= 'unit-test'
})

/**
 * Who gets through a share link, one case per rule: the link itself, the item
 * behind it, the audience, the password, the kind of link, and staying inside
 * a shared folder. Real rows in a live database (CI provides one).
 */
const uid = (model: Parameters<typeof getPrefixForModel>[0]) =>
  toObjectId(getPrefixForModel(model))

const [owner, member, exMember, invited, expired, stranger] = Array.from(
  { length: 6 },
  () => uid('User')
)
const workspaceId = uid('Workspace')
const driveId = uid('Drive')
const links: string[] = []

const visitor = (
  userId: string | null = null,
  extra: Partial<ShareVisitor> = {}
): ShareVisitor => ({
  userId,
  proof: null,
  address: uid('User'),
  ...extra,
})

async function item(
  name: string,
  opts: {
    parentId?: string
    type?: 'file' | 'folder' | 'collection'
    workspace?: boolean
  } = {}
) {
  const { parentId, type = 'file', workspace = false } = opts
  const id = uid('Item')
  await prisma.item.create({
    data: {
      id,
      name,
      type,
      category: 'unknown',
      status: 'normal',
      ownerId: owner,
      driveId,
      parentId,
      workspaceId: workspace ? workspaceId : null,
      size: 0,
      ...(type === 'file' && {
        file: {
          create: {
            id: uid('File'),
            key: `users/x/${id}`,
            uploadPath: name,
            bucket: 'share-visit-test',
            mimeType: 'text/plain',
            extension: 'txt',
          },
        },
      }),
      ...(type === 'folder' && { folder: { create: { id: uid('Folder') } } }),
    },
  })
  return id
}

async function grant(itemId: string, userId: string, expiresAt?: Date) {
  await prisma.permission.create({
    data: {
      id: uid('Permission'),
      itemId,
      roles: 'read',
      expiresAt,
      users: { connect: { id: userId } },
    },
  })
}

async function link(
  itemId: string,
  scope: 'anonymous' | 'organization' | 'users' = 'anonymous',
  options = {}
) {
  const created = await createViewLink(owner, itemId, scope, options)
  links.push(created.id)
  return created.id
}

const stateOf = async (linkId: string, who: ShareVisitor) =>
  (await openShareLink(linkId, who)).state

let personal: string
let inWorkspace: string

beforeAll(async () => {
  await prisma.user.createMany({
    data: [owner, member, exMember, invited, expired, stranger].map(
      (id, i) => ({
        id,
        name: `Share visit ${i}`,
        email: `sharevisit-${id}@test.local`,
        emailVerified: true,
      })
    ),
  })
  await prisma.workspace.create({
    data: { id: workspaceId, name: 'Share visit' },
  })
  await prisma.workspaceMember.createMany({
    data: [owner, member].map((memberId) => ({
      id: uid('WorkspaceMember'),
      memberId,
      workspaceId,
    })),
  })
  await prisma.drive.create({ data: { id: driveId, ownerId: owner } })
  personal = await item('personal.txt')
  inWorkspace = await item('workspace.txt', { workspace: true })
  await grant(personal, invited)
  await grant(personal, expired, new Date(Date.now() - 60_000))
  // Still holds a grant on the file, but no longer belongs to its workspace.
  await grant(inWorkspace, exMember)
  await grant(inWorkspace, member)
})

afterAll(async () => {
  await prisma.permission.deleteMany({ where: { linkId: { in: links } } })
  await prisma.shareLink.deleteMany({ where: { id: { in: links } } })
  await prisma.permission.deleteMany({
    where: {
      users: { some: { id: { in: [member, exMember, invited, expired] } } },
    },
  })
  await prisma.workspaceMember.deleteMany({ where: { workspaceId } })
  await wipeTestUsers([owner, member, exMember, invited, expired, stranger])
  await prisma.workspace.delete({ where: { id: workspaceId } })
})

describe('the link itself', () => {
  it('opens for anyone when it is live and public', async () => {
    const opened = await openShareLink(await link(personal), visitor())
    expect(opened).toMatchObject({
      state: 'open',
      item: { name: 'personal.txt', type: 'file' },
      canDownload: true,
    })
  })

  it('answers the same for an unknown, malformed, expired and revoked link', async () => {
    const revoked = await link(personal)
    await revokeShareLink(owner, revoked)
    const past = await link(personal, 'anonymous', {
      expiresAt: new Date(Date.now() - 1000),
    })
    for (const id of [uid('ShareLink'), "sl_' OR 1=1", '', revoked, past]) {
      expect(await openShareLink(id, visitor())).toEqual({
        state: 'unavailable',
      })
    }
  })

  it('is refused once its permission row is expired or removed', async () => {
    const id = await link(personal)
    await prisma.permission.updateMany({
      where: { linkId: id },
      data: { deletedAt: new Date() },
    })
    expect(await stateOf(id, visitor())).toBe('unavailable')
  })

  it('is refused while its item is in Trash, for the owner too', async () => {
    const trashed = await item('trashed.txt')
    const id = await link(trashed)
    await trashItems([trashed], owner)
    expect(await stateOf(id, visitor())).toBe('unavailable')
    expect(await stateOf(id, visitor(owner))).toBe('unavailable')
  })
})

describe('who it is for', () => {
  it('workspace link: members only, and a signed-out visitor is asked to sign in', async () => {
    const id = await link(inWorkspace, 'organization')
    expect(await stateOf(id, visitor())).toBe('sign-in')
    expect(await stateOf(id, visitor(member))).toBe('open')
    expect(await stateOf(id, visitor(owner))).toBe('open')
    expect(await openShareLink(id, visitor(stranger))).toEqual({
      state: 'unavailable',
    })
    expect(await stateOf(id, visitor(exMember))).toBe('unavailable')
  })

  it('workspace link on a private item: only the owner, even for people with a grant', async () => {
    const id = await link(personal, 'organization')
    expect(await stateOf(id, visitor(owner))).toBe('open')
    expect(await stateOf(id, visitor(invited))).toBe('unavailable')
    expect(await stateOf(id, visitor(member))).toBe('unavailable')
  })

  it('restricted link: the owner and people with a live grant', async () => {
    const id = await link(personal, 'users')
    expect(await stateOf(id, visitor())).toBe('sign-in')
    expect(await stateOf(id, visitor(owner))).toBe('open')
    expect(await stateOf(id, visitor(invited))).toBe('open')
    expect(await stateOf(id, visitor(expired))).toBe('unavailable')
    expect(await stateOf(id, visitor(stranger))).toBe('unavailable')
  })

  it('restricted link on a workspace item: a grant alone is not enough after leaving', async () => {
    const id = await link(inWorkspace, 'users')
    expect(await stateOf(id, visitor(member))).toBe('open')
    expect(await stateOf(id, visitor(exMember))).toBe('unavailable')
  })
})

describe('a password', () => {
  it('is stored hashed and never sent back, whichever way it is set', async () => {
    const created = await createViewLink(owner, personal, 'anonymous', {
      password: 'open sesame',
    })
    links.push(created.id)
    expect(created).not.toHaveProperty('password')
    const stored = await prisma.shareLink.findUniqueOrThrow({
      where: { id: created.id },
    })
    expect(stored.password).toMatch(/^scrypt\$/)
    expect(stored.password).not.toContain('sesame')

    const updated = await updateShareLinkSettings(owner, created.id, {
      password: 'second',
    })
    expect(updated).not.toHaveProperty('password')
    for (const listed of await listShareLinksForItem(owner, personal))
      expect(listed).not.toHaveProperty('password')
  })

  it('is only marked in the list, and can be taken off', async () => {
    const id = await link(personal, 'anonymous', { password: 'here' })
    const marked = async () =>
      (await listShareLinksForItem(owner, personal)).find((l) => l.id === id)
    expect(await marked()).toMatchObject({ hasPassword: true })
    await updateShareLinkSettings(owner, id, {
      password: null,
      expiresAt: null,
    })
    expect(await marked()).toMatchObject({ hasPassword: false })
    expect(await stateOf(id, visitor())).toBe('open')
  })

  it('refuses an empty one rather than leaving the link open', async () => {
    const id = await link(personal)
    await expect(
      updateShareLinkSettings(owner, id, { password: '' })
    ).rejects.toMatchObject({ status: 400 })
  })

  it('is asked for without naming the item, and opens with the right one only', async () => {
    const id = await link(personal, 'anonymous', { password: 'right' })
    expect(await openShareLink(id, visitor())).toEqual({ state: 'password' })
    expect(await unlockShareLink(id, 'wrong', visitor())).toEqual({
      result: 'wrong',
    })
    const unlocked = await unlockShareLink(id, 'right', visitor())
    if (unlocked.result !== 'unlocked') throw new Error('not unlocked')
    expect(await stateOf(id, visitor(null, { proof: unlocked.proof }))).toBe(
      'open'
    )
    expect(await stateOf(id, visitor(null, { proof: 'made-up' }))).toBe(
      'password'
    )

    // Changing the password shuts out everyone who used the old one.
    await updateShareLinkSettings(owner, id, { password: 'changed' })
    expect(await stateOf(id, visitor(null, { proof: unlocked.proof }))).toBe(
      'password'
    )
  })

  it('does not replace the audience check', async () => {
    const id = await link(personal, 'users', { password: 'right' })
    expect(await stateOf(id, visitor())).toBe('sign-in')
    expect(await unlockShareLink(id, 'right', visitor(stranger))).toEqual({
      result: 'unavailable',
    })
    expect(await stateOf(id, visitor(invited))).toBe('password')
  })

  it('stops after 5 wrong tries from one address, the right password included', async () => {
    const id = await link(personal, 'anonymous', { password: 'right' })
    const who = visitor()
    // Sent together, so none is counted late.
    const tries = await Promise.all(
      Array.from({ length: 8 }, () => unlockShareLink(id, 'wrong', who))
    )
    expect(tries.filter((t) => t.result === 'wrong')).toHaveLength(5)
    expect(tries.filter((t) => t.result === 'limited')).toHaveLength(3)
    expect(await unlockShareLink(id, 'right', who)).toEqual({
      result: 'limited',
    })
    expect((await unlockShareLink(id, 'right', visitor())).result).toBe(
      'unlocked'
    )
  })

  it('still opens a link whose password was saved as plain text, and hashes it', async () => {
    const id = await link(personal)
    await prisma.shareLink.update({
      where: { id },
      data: { password: 'old plain' },
    })
    expect((await unlockShareLink(id, 'nope', visitor())).result).toBe('wrong')
    const unlocked = await unlockShareLink(id, 'old plain', visitor())
    if (unlocked.result !== 'unlocked') throw new Error('not unlocked')
    expect(
      (await prisma.shareLink.findUniqueOrThrow({ where: { id } })).password
    ).toMatch(/^scrypt\$/)
    expect(await stateOf(id, visitor(null, { proof: unlocked.proof }))).toBe(
      'open'
    )
  })
})

describe('what the link allows', () => {
  it('gives no download address when downloads are off', async () => {
    const id = await link(personal, 'anonymous', { downloadable: false })
    expect(await openShareLink(id, visitor())).toMatchObject({
      state: 'open',
      canDownload: false,
    })
    expect(await getSharedDownload(id, personal, visitor())).toBeNull()
  })

  it('signs a download named after the file, for a visitor who passes every check', async () => {
    const url = await getSharedDownload(
      await link(personal),
      personal,
      visitor()
    )
    expect(decodeURIComponent(url!)).toContain(
      'attachment; filename="personal.txt"'
    )
    expect(
      await getSharedDownload(
        await link(personal, 'users'),
        personal,
        visitor()
      )
    ).toBeNull()
    expect(
      await getSharedDownload(
        await link(personal, 'anonymous', { password: 'x' }),
        personal,
        visitor()
      )
    ).toBeNull()
  })

  it('an edit link opens to look; embed and upload links and collections do not open yet', async () => {
    const edit = await createEditLink(owner, personal, 'anonymous')
    const embed = await createEmbedLink(owner, personal)
    const folder = await item('drop', { type: 'folder' })
    const upload = await createUploadLink(owner, folder, 'anonymous')
    links.push(edit.id, embed.id, upload.id)
    expect(await stateOf(edit.id, visitor())).toBe('open')
    expect(await openShareLink(embed.id, visitor())).toEqual({
      state: 'unsupported',
    })
    expect(await openShareLink(upload.id, visitor())).toEqual({
      state: 'unsupported',
    })
    expect(
      await stateOf(
        await link(await item('set', { type: 'collection' })),
        visitor()
      )
    ).toBe('unsupported')
  })
})

describe('a shared folder', () => {
  it('opens what is inside it at any depth and nothing outside it', async () => {
    const outer = await item('outer', { type: 'folder' })
    const shared = await item('shared', { type: 'folder', parentId: outer })
    const sub = await item('sub', { type: 'folder', parentId: shared })
    const deep = await item('deep.txt', { parentId: sub })
    const gone = await item('gone.txt', { parentId: sub })
    const sibling = await item('sibling.txt', { parentId: outer })
    await trashItems([gone], owner)
    const id = await link(shared)

    const root = await getSharedItem(id, shared, visitor())
    if (root.state !== 'open' || root.view.kind !== 'folder')
      throw new Error('not a folder')
    expect(root.view.items.map((i) => i.name)).toEqual(['sub'])

    const inside = await getSharedItem(id, sub, visitor())
    if (inside.state !== 'open' || inside.view.kind !== 'folder')
      throw new Error('not a folder')
    expect(inside.view.items.map((i) => i.name)).toEqual(['deep.txt'])
    // The path starts at the shared folder: its parent's name stays private.
    expect(inside.trail.map((c) => c.name)).toEqual(['shared', 'sub'])

    expect((await getSharedItem(id, deep, visitor())).state).toBe('open')
    expect(await getSharedDownload(id, deep, visitor())).toContain(
      'X-Amz-Signature'
    )
    for (const other of [outer, sibling, gone, personal, uid('Item')]) {
      expect(await getSharedItem(id, other, visitor())).toEqual({
        state: 'unavailable',
      })
      expect(await getSharedDownload(id, other, visitor())).toBeNull()
    }
  })

  it('a file link does not open the files beside it', async () => {
    const folder = await item('home', { type: 'folder' })
    const a = await item('a.txt', { parentId: folder })
    const b = await item('b.txt', { parentId: folder })
    const id = await link(a)
    expect((await getSharedItem(id, b, visitor())).state).toBe('unavailable')
    expect((await getSharedItem(id, folder, visitor())).state).toBe(
      'unavailable'
    )
  })
})
