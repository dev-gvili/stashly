import { Prisma } from '@/prisma/client'
import { prisma } from '@/services/db'
import { itemRightSql } from '@/services/permission-actions'

export interface Breadcrumb {
  id: string
  name: string
  parentId: string | null
  type: 'file' | 'folder' | 'collection'
}

/** A crumb as it comes back from the CTE, with what decides whether it is shown. */
type BreadcrumbRow = Breadcrumb & {
  ownerId: string
  workspaceId: string | null
  /** The viewer may see what is in it (`itemRightSql`). */
  open: boolean
}

/**
 * Decides how much of an ancestor chain a user may see.
 *
 * Folder names leak information — a chain like
 * `Home / Acquisitions / Project Fig / Q3 offer` tells a recipient about
 * folders they cannot open. The trail starts at the highest folder the viewer
 * can open: their drive's root, or the folder that was shared with them. A
 * workspace item keeps its own rule: the whole chain for its owner, the item
 * alone for anyone else.
 *
 * Exported for testing: this is the whole rule, and it is worth pinning without
 * standing up a database.
 *
 * @param rows - The full chain, root first, target item last.
 * @param userId - The viewing user.
 * @returns The target crumb, with the folders above it the viewer can open.
 *
 * @example
 * // Shared at 'Photos': Home / Photos / Summer → Photos / Summer
 * trimBreadcrumbs(chain, guestId)
 */
export function trimBreadcrumbs(
  rows: BreadcrumbRow[],
  userId: string
): Breadcrumb[] {
  const strip = ({ id, name, parentId, type }: BreadcrumbRow): Breadcrumb => ({
    id,
    name,
    parentId,
    type,
  })

  const target = rows.at(-1)
  if (!target) return []
  if (target.workspaceId) return (target.ownerId === userId ? rows : [target]).map(strip)
  // Access runs down the tree, so the first closed folder above ends the trail.
  const closed = rows.slice(0, -1).map((row) => row.open).lastIndexOf(false)
  return rows.slice(closed + 1).map(strip)
}

/**
 * Fetches the breadcrumb trail for an item using a Recursive CTE.
 * This is extremely efficient (O(log n)) and requires NO path column maintenance.
 *
 * The trail is trimmed to what the viewer can open before it is returned — see
 * {@link trimBreadcrumbs}. That rule used to live in the folder route, which
 * meant the two other callers (`stash/all`, `stash/file`) applied no trim at
 * all and showed non-owners the full ancestor chain. Keeping it here makes the
 * rule impossible to forget, and the check rides along in the existing
 * statement, so it costs no extra query.
 *
 * `ownerId` is dropped before returning: callers do not need it, and it should
 * not travel to the browser in a loader payload.
 *
 * @param itemId - The ID of the item to get breadcrumbs for.
 * @param userId - The viewing user, used to decide how much of the chain to show.
 * @returns Array of items starting from Root -> Target Item, without the folders
 *   the viewer can't open.
 * @example
 * ```ts
 * const trail = await breadcrumbs("folder_123", session.user.id);
 * // Owner sees the whole chain:
 * // [
 * //   { id: "root_id", name: "Home", ... },
 * //   { id: "abc_id", name: "Photos", ... },
 * //   { id: "folder_123", name: "Summer 2024", ... }
 * // ]
 * // Someone it was shared with sees only:
 * // [ { id: "folder_123", name: "Summer 2024", ... } ]
 * ```
 */
export async function breadcrumbs(
  itemId: string,
  userId: string
): Promise<Breadcrumb[]> {
  // NOTES:
  // 1. "bfs_path" is our temporary recursive table.
  // 2. The first SELECT finds the starting item (Anchor).
  // 3. The UNION ALL SELECT finds the parent of the previous result (Recursion).
  // 4. We order by depth DESC because the recursion walks UP the tree (Item -> Root),
  //    but we want to display it DOWN (Root -> Item).
  const result = await prisma.$queryRaw<BreadcrumbRow[]>`
    WITH RECURSIVE bfs_path AS (
      -- ANCHOR: Select the target item first
      SELECT id, name, "parentId", type, "ownerId", 0 as depth
      FROM "Item"
      WHERE id = ${itemId}
      UNION ALL
      -- RECURSION: Join with the parent
      SELECT p.id, p.name, p."parentId", p.type, p."ownerId", c.depth + 1
      FROM "Item" p
      INNER JOIN bfs_path c ON c."parentId" = p.id
    )
    SELECT c.id, c.name, c."parentId", c.type, c."ownerId", i."workspaceId",
      ${itemRightSql(userId, 'read', Prisma.raw('i'))} AS "open"
    FROM bfs_path c JOIN "Item" i ON i.id = c.id
    ORDER BY c.depth DESC;
  `

  return trimBreadcrumbs(result, userId)
}
