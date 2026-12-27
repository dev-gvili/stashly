import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// The one stub: CI has no Stripe key. Everything else is real: the handlers,
// the database, and the S3 client, pointed below at a port nothing listens on.
vi.mock('@/services/stripe', () => ({ stripe: {} }))

import { RouterContextProvider } from 'react-router'
import { prisma } from '@/services/db'
import { sessionContext } from '@/services/middleware/context'
import { getPrefixForModel, toObjectId } from '@/utils/converters'
import { toErrorInfo } from '@/utils/api.errors'
import { wipeTestUsers } from '@/services/__tests__/helpers/wipe-test-users'

type Handler = (args: never) => unknown

const uid = (model: Parameters<typeof getPrefixForModel>[0]) => toObjectId(getPrefixForModel(model))
const userId = uid('User')
const otherId = uid('User')
const driveId = uid('Drive')
const rootId = uid('Item')
const fileId = uid('Item')
const collectionId = uid('Item')
const workspaceIds: string[] = []
const savedEnv: Record<string, string | undefined> = {}

/** What a browser gets: the status and the text, whichever way the handler answered. */
async function answer(handler: Handler, request: Request, params: Record<string, string> = {}) {
  const context = new RouterContextProvider()
  context.set(sessionContext, {
    user: { id: userId, email: `${userId}@test.local`, driveId, rootId, bucket: 'bucket-test' },
  } as never)
  let result: unknown
  try {
    result = await handler({ request, params, context } as never)
  } catch (thrown) {
    // A thrown `Error` reaches a browser as React Router's own text.
    if (thrown instanceof Error) return { status: 500, error: 'Unexpected Server Error' }
    const { status, message } = toErrorInfo(thrown)
    return { status, error: message }
  }
  if (result instanceof Response) return { status: result.status, error: (await result.json()).error }
  const { data, init } = result as { data?: { error?: string }; init?: { status?: number } }
  return { status: init?.status ?? 200, error: data?.error }
}

function form(path: string, fields: Record<string, string>) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  return new Request(`http://localhost${path}`, { method: 'POST', body })
}

const json = (path: string, body: string) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })

async function workspace(slug: string, memberIds: string[] = []) {
  const id = uid('Workspace')
  workspaceIds.push(id)
  await prisma.workspace.create({ data: { id, name: 'Errors', slug } })
  for (const memberId of memberIds) {
    await prisma.workspaceMember.create({
      data: { id: uid('WorkspaceMember'), memberId, workspaceId: id, role: 'owner' },
    })
  }
  return id
}

beforeAll(async () => {
  for (const [key, value] of Object.entries({
    AWS_ENDPOINT_URL: 'http://127.0.0.1:1',
    AWS_REGION: 'auto',
    AWS_ACCESS_KEY: 'test',
    AWS_SECRET_KEY: 'test',
  })) {
    savedEnv[key] = process.env[key]
    process.env[key] = value
  }
  for (const id of [userId, otherId]) {
    await prisma.user.create({
      data: { id, name: 'Errors', email: `${id}@test.local`, emailVerified: true },
    })
  }
  await prisma.drive.create({ data: { id: driveId, ownerId: userId } })
  const item = { ownerId: userId, driveId, size: 0, category: 'unknown', status: 'normal' } as const
  await prisma.item.create({ data: { ...item, id: rootId, name: 'root', type: 'folder' } })
  await prisma.item.create({ data: { ...item, id: fileId, name: 'a.txt', type: 'file', parentId: rootId } })
  await prisma.item.create({ data: { ...item, id: collectionId, name: 'Trip', type: 'collection' } })
})

afterAll(async () => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  await prisma.workspaceMember.deleteMany({ where: { workspaceId: { in: workspaceIds } } })
  await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } })
  await wipeTestUsers([userId, otherId])
})

// The access check runs first and answers the same for an item that is gone and
// one that isn't theirs, so an answer never tells whether an id exists.
const refused = (level: 'read' | 'write') => ({
  status: 403,
  error: `Access denied: ${level} access is required on every item`,
})

describe('locks, pins, comments and versions', () => {
  it('refuses to lock an item someone else locked', async () => {
    const { action } = await import('../locks')
    await prisma.lockedItem.create({ data: { id: uid('LockedItem'), itemId: fileId, lockedById: otherId } })
    expect(await answer(action, form('/api/locks', { intent: 'lock', itemId: fileId }))).toEqual({
      status: 409,
      error: 'Item is already locked by another user',
    })
  })

  it('refuses to lock an item that is gone', async () => {
    const { action } = await import('../locks')
    expect(await answer(action, form('/api/locks', { intent: 'lock', itemId: 'item_gone' }))).toEqual({
      status: 403,
      error: 'Only the owner can lock this',
    })
  })

  it('answers 404 for a pin that is gone', async () => {
    const { action } = await import('../pins')
    expect(
      await answer(action, form('/api/pins', { intent: 'reorder', pinId: 'pin_gone', position: '1' }))
    ).toEqual({ status: 404, error: 'Pin not found' })
  })

  it('refuses a comment on an item that is gone, and a second one with 409', async () => {
    const { action } = await import('../comments')
    const comment = (itemId: string) =>
      answer(action, form('/api/comments', { intent: 'create_comment', content: 'hi' }), { itemId })
    expect(await comment('item_gone')).toEqual(refused('read'))
    expect((await comment(fileId)).status).toBe(201)
    expect(await comment(fileId)).toEqual({ status: 409, error: 'You already commented on this item.' })
  })

  it('refuses a version of an item that is gone', async () => {
    const { action } = await import('../versions')
    expect(
      await answer(action, form('/api/versions', { intent: 'create_version', label: 'v1' }), { itemId: 'item_gone' })
    ).toEqual(refused('write'))
  })
})

describe('workspaces and members', () => {
  const taken = `errors-${userId.toLowerCase()}`
  const slugTaken = { status: 409, error: 'This URL slug is already taken. Try another one.' }

  it('names a taken address, on create and on update', async () => {
    const { action } = await import('../workspaces')
    await workspace(taken)
    const other = await workspace(`${taken}-2`, [userId])
    expect(
      await answer(action, form('/api/workspaces', { intent: 'create_workspace', name: 'Errors', slug: taken }))
    ).toEqual(slugTaken)
    expect(
      await answer(action, form('/api/workspaces', { intent: 'update_workspace', workspaceId: other, slug: taken }))
    ).toEqual(slugTaken)
  })

  it('refuses a change to a workspace that is gone', async () => {
    const { action } = await import('../workspaces')
    const only = (error: string) => ({ status: 403, error })
    expect(
      await answer(action, form('/api/workspaces', { intent: 'update_workspace', workspaceId: 'wrk_gone', name: 'x' }))
    ).toEqual(only('Only an admin or an owner can change this workspace'))
    expect(
      await answer(action, form('/api/workspaces', { intent: 'delete_workspace', workspaceId: 'wrk_gone' }))
    ).toEqual(only('Only an owner can delete this workspace'))
  })

  it('says why a workspace with members can’t be deleted', async () => {
    const { action } = await import('../workspaces')
    const id = await workspace(`${taken}-3`, [userId])
    expect(
      await answer(action, form('/api/workspaces', { intent: 'delete_workspace', workspaceId: id }))
    ).toEqual({ status: 409, error: 'This workspace still has members, so it can’t be deleted.' })
  })

  it('names what is wrong with a member', async () => {
    const { action } = await import('../members')
    const workspaceId = await workspace(`${taken}-4`, [userId])
    const member = (fields: Record<string, string>) =>
      answer(action, form('/api/members', { workspaceId, ...fields }))
    expect(await member({ intent: 'add_member', userId, role: 'member' })).toEqual({
      status: 409,
      error: 'This person is already a member of the workspace.',
    })
    expect(await member({ intent: 'add_member', userId: 'usr_gone', role: 'member' })).toEqual({
      status: 404,
      error: 'The person or the workspace could not be found.',
    })
    const gone = { status: 404, error: 'This person is not a member of the workspace.' }
    expect(await member({ intent: 'remove_member', userId: otherId })).toEqual(gone)
    expect(await member({ intent: 'change_role', userId: otherId, role: 'admin' })).toEqual(gone)
  })
})

describe('collections, items and search vectors', () => {
  it('answers 404 for an item that is not in the collection', async () => {
    const { action } = await import('../collections')
    expect(
      await answer(
        action,
        form('/api/collections', { intent: 'remove_item_from_collection', collectionId, itemId: fileId })
      )
    ).toEqual({ status: 404, error: 'This item is not in the collection.' })
  })

  it('answers a refused new folder with its real status', async () => {
    const { action } = await import('../items')
    expect(
      await answer(action, form('/api/items', { intent: 'create_folder', name: 'x', parentId: 'item_gone' }))
    ).toEqual({ status: 403, error: 'You do not have write access to this item' })
  })

  it('answers 400 for unreadable or wrong-sized vectors', async () => {
    const { action } = await import('../items')
    const save = (embeddings: string) =>
      answer(action, form('/api/items', { intent: 'save_search_chunk_embeddings', embeddings }))
    expect(await save('[{"chunkId":')).toEqual({ status: 400, error: 'Malformed search embeddings' })
    expect(await save('[{"chunkId":"chk_1","vector":[1,2]}]')).toEqual({
      status: 400,
      error: 'Expected 768-dim vector, got 2',
    })
  })

  it('answers 400 for a page size out of range, on the pages that list items', async () => {
    const { getFolderContent, paginateItems } = await import('@/services/item-actions')
    const badLimit = { errorCode: 'INVALID_INPUT', status: 400 }
    await expect(getFolderContent({ userId, limit: 5000, where: { parentId: rootId } })).rejects.toMatchObject(badLimit)
    await expect(paginateItems({ limit: 5000, where: { ownerId: userId } })).rejects.toMatchObject(badLimit)
  })
})

describe('invitations', () => {
  // Postgres refuses a NUL in text, so this is a real failure no check expects.
  it('keeps the cause of an unexpected failure out of the answer', async () => {
    const { action } = await import('../invitations')
    expect(
      await answer(
        action,
        form('/api/invitations', { intent: 'cancel_invitation', invitationId: 'inv_\0' })
      )
    ).toEqual({ status: 500, error: 'An unexpected error occurred' })
  })
})

describe('malformed JSON bodies', () => {
  it.each([
    ['upload', '/api/s3/upload'],
    ['quota', '/api/quota'],
    ['source-types', '/api/source-types'],
  ])('%s answers 400', async (route, path) => {
    const { action } = (await import(`../${route}.ts`)) as { action: Handler }
    for (const body of ['{"action":', '{"action":"nope","intent":"nope"}']) {
      const { status, error } = await answer(action, json(path, body))
      expect(status).toBe(400)
      expect(error).toMatch(/^Invalid .+ request$/)
    }
  })
})

describe('storage that does not answer', () => {
  it('names the upload step that failed', async () => {
    const { action } = await import('../upload')
    const key = `${rootId}/${uid('Item')}/a.txt`
    expect(await answer(action, json('/', JSON.stringify({ action: 'create-multipart-upload', key })))).toEqual({
      status: 500,
      error: 'Failed to create the upload session.',
    })
    const parts = [{ ETag: '"1"', PartNumber: 1 }]
    expect(
      await answer(action, json('/', JSON.stringify({ action: 'complete-multipart-upload', key, uploadId: 'u', parts })))
    ).toEqual({ status: 500, error: 'Failed to complete the upload.' })
  }, 30_000)

  it('names a link that could not be signed', async () => {
    const { getPresignedUrl } = await import('@/services/s3')
    const endpoint = process.env.AWS_ENDPOINT_URL
    delete process.env.AWS_ENDPOINT_URL
    try {
      await expect(getPresignedUrl('bucket-test', 'get', 'a/b.txt')).rejects.toMatchObject({
        errorCode: 'PRESIGNED_URL_FAILED',
      })
    } finally {
      process.env.AWS_ENDPOINT_URL = endpoint
    }
  })
})
