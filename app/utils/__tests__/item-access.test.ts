import { describe, expect, it } from 'vitest'
import { itemAccess } from '@/utils/item-access'

const me = 'usr_me'
const parent = { name: 'Folder' }

describe('itemAccess', () => {
  it('offers everything for an item with no role: their own, or a workspace’s', () => {
    expect(itemAccess({ ownerId: 'usr_guest', parent: null }, me)).toEqual({
      isOwner: true, canEdit: true, canMove: true, canTrash: true,
    })
  })

  it('offers an editor changes, and Trash only for what they uploaded', () => {
    expect(itemAccess({ role: 'write', ownerId: 'usr_owner', parent }, me)).toEqual({
      isOwner: false, canEdit: true, canMove: true, canTrash: false,
    })
    expect(itemAccess({ role: 'write', ownerId: me, parent }, me).canTrash).toBe(true)
  })

  it('offers no move for something shared by itself', () => {
    expect(itemAccess({ role: 'write', ownerId: 'usr_owner', parent: null }, me).canMove).toBe(false)
  })

  it('offers a viewer nothing, even for a file they uploaded when they could edit', () => {
    expect(itemAccess({ role: 'read', ownerId: me, parent }, me)).toEqual({
      isOwner: false, canEdit: false, canMove: false, canTrash: false,
    })
  })
})
