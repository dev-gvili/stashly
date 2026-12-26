import { describe, expect, it } from 'vitest'
import { toMovedRedirectUrl } from '@/utils/move-urls'

/**
 * A file's page is addressed by its folder, so reloading it after a move
 * answered 404. The move action redirects with this instead.
 */
const at = (path: string) => new URL(`http://localhost${path}`)
const move = { itemId: 'item_f', fromFolderId: 'item_a', toFolderId: 'item_b' }

describe('toMovedRedirectUrl', () => {
  it("follows the file from its own page, keeping the query", () => {
    expect(toMovedRedirectUrl(at('/usr_1/stash/folders/item_a/files/item_f?layout=grid'), move)).toBe(
      '/usr_1/stash/folders/item_b/files/item_f?layout=grid'
    )
  })

  it('follows it inside a workspace, and with a trailing slash', () => {
    expect(
      toMovedRedirectUrl(at('/usr_1/workspaces/wsp_1/folders/item_a/files/item_f/'), move)
    ).toBe('/usr_1/workspaces/wsp_1/folders/item_b/files/item_f')
  })

  it('follows a file opened by its name, as a Markdown link does', () => {
    expect(toMovedRedirectUrl(at('/usr_1/stash/folders/item_a/files/notes.md'), move)).toBe(
      '/usr_1/stash/folders/item_b/files/item_f'
    )
  })

  it("stays on another file's page, and on a listing", () => {
    expect(toMovedRedirectUrl(at('/usr_1/stash/folders/item_z/files/item_y'), move)).toBe(
      '/usr_1/stash/folders/item_z/files/item_y'
    )
    expect(toMovedRedirectUrl(at('/usr_1/stash/folders/item_a?layout=list'), move)).toBe(
      '/usr_1/stash/folders/item_a?layout=list'
    )
  })
})
