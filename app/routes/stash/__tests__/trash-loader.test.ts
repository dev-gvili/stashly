import { RouterContextProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The loader's only I/O is these two actions. Mocking them keeps the test off
// the database while still exercising the real loader's argument building —
// which is where the bug lives: the `view` filter is built in the route.
vi.mock('@/services/item-actions', () => ({
  getPaginatedItems: vi.fn(async () => ({
    items: [],
    nextCursor: null,
    hasMore: false,
  })),
  retrieveUserUsageMetrics: vi.fn(async () => ({
    folders: 0,
    files: 0,
    favorites: 0,
    trashed: 0,
    usedBytes: 0n,
    quotaBytes: 0n,
  })),
  TRASH_ROOTS: { status: 'trashed', OR: ['trash-roots-marker'] },
  trashOf: (userId: string) => ({ OR: [`trash-of-${userId}`] }),
  getTrashFolderTrail: vi.fn(async () => [{ id: 'trash', name: 'Trash', parentId: null, type: 'folder' }]),
}))

import { getPaginatedItems, getTrashFolderTrail } from '@/services/item-actions'
import { sessionContext } from '@/.server/middleware/context'
import { loader } from '../trash'

type ThumbnailWhere = { view?: unknown }
type TrashInclude = {
  thumbnails: { where: ThumbnailWhere }
  parent: { include: { thumbnails: { where: ThumbnailWhere } } }
}

async function runLoader(url: string, params: Record<string, string> = {}) {
  const context = new RouterContextProvider()
  context.set(sessionContext, { user: { id: 'usr_test' } } as never)
  await loader({
    request: new Request(url),
    context,
    params,
  } as never)
  const args = vi.mocked(getPaginatedItems).mock.calls.at(-1)![0] as {
    include: TrashInclude
  }
  return {
    itemView: args.include.thumbnails.where.view,
    parentView: args.include.parent.include.thumbnails.where.view,
  }
}

describe('trash loader thumbnail view filter', () => {
  beforeEach(() => vi.mocked(getPaginatedItems).mockClear())

  // `Thumbnail.view` is a non-nullable enum, so Prisma rejects `view: null`
  // with "Argument `view` must not be null" — a 500 on a clean /trash URL.
  it('defaults to grid when the URL carries no ?layout=', async () => {
    const views = await runLoader('http://localhost/usr_test/stash/trash')
    expect(views).toEqual({ itemView: 'grid', parentView: 'grid' })
  })

  const lastWhere = () =>
    (vi.mocked(getPaginatedItems).mock.calls.at(-1)![0] as { where: { AND: unknown[] } }).where

  // A trashed folder is one entry: the query must be limited to what was
  // trashed directly, on top of the URL's own filters.
  it('lists only what was trashed directly', async () => {
    await runLoader('http://localhost/usr_test/stash/trash')
    expect(lastWhere().AND).toContainEqual({
      AND: [expect.anything(), { status: 'trashed', OR: ['trash-roots-marker'] }],
    })
  })

  // The URL filters carry `currentUserId`, which scopes nothing; without its
  // own scope (`trashOf`) Trash listed every user's trashed items.
  it("lists only the signed-in user's Trash", async () => {
    await runLoader('http://localhost/usr_test/stash/trash')
    expect(lastWhere().AND).toContainEqual({ AND: [{ OR: ['trash-of-usr_test'] }, expect.anything()] })
  })

  // `getTrashFolderTrail` refuses a folder that isn't theirs, and everything in
  // one that is may have been added by someone else.
  it("inside a trashed folder, lists that folder's trashed contents", async () => {
    await runLoader('http://localhost/usr_test/stash/trash/folders/item_f', { folderId: 'item_f' })
    expect(getTrashFolderTrail).toHaveBeenCalledWith('usr_test', 'item_f')
    expect(lastWhere().AND).toContainEqual({ parentId: 'item_f', status: 'trashed' })
  })

  it('uses the layout from the URL when present', async () => {
    const views = await runLoader(
      'http://localhost/usr_test/stash/trash?layout=river'
    )
    expect(views).toEqual({ itemView: 'river', parentView: 'river' })
  })
})
