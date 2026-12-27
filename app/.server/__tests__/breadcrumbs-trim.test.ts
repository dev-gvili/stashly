import { describe, it, expect } from 'vitest'
import { trimBreadcrumbs } from '../breadcrumbs'

const OWNER = 'usr_owner'
const GUEST = 'usr_guest'

/** Home -> Photos -> Summer 2024, all owned by OWNER; `open` says which the viewer can open. */
const chain = (open: boolean[], workspaceId: string | null = null) =>
  ['Home', 'Photos', 'Summer 2024'].map((name, i) => ({
    id: name,
    name,
    parentId: ['Home', 'Photos'][i - 1] ?? null,
    type: 'folder' as const,
    ownerId: OWNER,
    workspaceId,
    open: open[i],
  }))
const names = (crumbs: { name: string }[]) => crumbs.map((c) => c.name)

describe('trimBreadcrumbs', () => {
  it('gives someone who can open all of it the full chain', () => {
    expect(names(trimBreadcrumbs(chain([true, true, true]), OWNER))).toEqual(['Home', 'Photos', 'Summer 2024'])
  })

  it('starts at the folder that was shared', () => {
    // Folder names leak information: a guest of "Photos" should not learn that
    // it sits under this person's "Home".
    expect(names(trimBreadcrumbs(chain([false, true, true]), GUEST))).toEqual(['Photos', 'Summer 2024'])
  })

  it('gives only the target when nothing above it opens, even if the target itself is theirs', () => {
    expect(names(trimBreadcrumbs(chain([false, false, true]), GUEST))).toEqual(['Summer 2024'])
    expect(names(trimBreadcrumbs(chain([false, false, false]), GUEST))).toEqual(['Summer 2024'])
  })

  it('stops at the first closed folder, whatever is open above it', () => {
    expect(names(trimBreadcrumbs(chain([true, false, true]), GUEST))).toEqual(['Summer 2024'])
  })

  it('keeps a workspace item’s rule: all of it for its owner, the item alone for others', () => {
    expect(trimBreadcrumbs(chain([true, true, true], 'ws_1'), OWNER)).toHaveLength(3)
    expect(names(trimBreadcrumbs(chain([true, true, true], 'ws_1'), GUEST))).toEqual(['Summer 2024'])
  })

  it('strips what decided it, so it never reaches a loader payload', () => {
    for (const crumb of trimBreadcrumbs(chain([true, true, true]), OWNER)) {
      expect(Object.keys(crumb).sort()).toEqual(['id', 'name', 'parentId', 'type'])
    }
  })

  it('returns an empty array for an empty chain', () => {
    // A deleted or unreachable item yields no rows; must not throw.
    expect(trimBreadcrumbs([], OWNER)).toEqual([])
  })
})
