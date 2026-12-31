---
name: stashly-activity-recording
description: 'Load when changing Stashly''s activity feed or history, what is recorded as an action, pinned items, favourites or "last opened", and lists built from them, such as Recent and suggestions.'
metadata:
  clues: >-
    createActivity searchActivities getRecentActivityForUser record*Activit* recordCollectionDelete recordBucketEmptied
    formatActivity* activityScopeFor {prisma,tx,client}.{activity,itemAction,activityTime,pinItem,favorite}. StashlyPrefixMap
    updateItemOpenedAt pinItem unpinItem reorderPin getPinnedItems {add,remove}Favorite*
    {Upload,Rename,Delete,Move,Share,Restore,Edit,Copy,Version,Permission}Action
---

# Stashly Activity Recording

**Fire-and-forget pattern**: Use `Promise.resolve().then(() => createActivity({...})).catch(() => {})` — not just `createActivity({...}).catch(() => {})`. Arguments to `createActivity` may throw synchronously (e.g. `toObjectId` when a prefix is missing), which `.catch()` on the returned promise cannot intercept.

**Per-file `record*Activity` helpers**: each `*-actions.ts` defines its own private helper at the top of the file (see `pin-actions.ts`, `collection-actions.ts`, `item-actions.ts`'s `recordFavoriteActivity`, `storage-actions.ts`'s `recordBucketEmptied`). Keeps fire-and-forget boilerplate out of business logic; mirror this pattern in new action files. For trash, restore and upload, `item-actions.ts` has `recordItemActivities(kind, items)`: one statement for the whole batch, called only after the items' transaction has committed, and it logs a failure instead of swallowing it. From 1,000 rows it runs `DISCARD PLANS` first: a connection keeps its foreign-key lookup plans, and one chosen while the activity tables were nearly empty took 40 s for 20,000 rows instead of 2 (27 Dec 2026).

**`DeleteAction.itemType`**: the `ObjectType` enum only has `file | folder` — collections map to `'folder'` (closest semantic match) in `recordCollectionDelete`. `recordItemActivities`, which `trashItems` uses, writes `'folder'` only for a folder and `'file'` for anything else, a collection included.

**Hard-delete activity is best-effort**: `Activity.itemId` has `onDelete: Cascade`. Recording an activity after a permanent delete (`deleteCollection` does) will FK-fail silently because the parent item is already gone; `deleteItem` / `deleteItems` record none. Pattern is intentional — soft-delete (trash) is the durable record.

**`searchFactory` does not auto-apply `defaultInclude`**: Pass `include` explicitly on every `searchActivities` / `searchItems` call or relations will be omitted from results.

**`StashlyPrefixMap`**: Every new Prisma model that uses `toObjectId(getPrefixForModel('ModelName'))` must have an entry in `app/utils/converters.ts`. Missing entries throw synchronously: `Invalid prefix: must be a non-empty string without an underscore`.

**`Activity.access` include level**: `access: true` belongs at the top-level `Activity` include, not inside `action: { include: { ... } }` (which maps to `ItemAction` — `ItemAction` has no `access` field).

## Pins & Favorites

**Pinned items**: `PinItem` is a per-user, per-item join row with a `position` int for manual ordering. Business logic lives in `app/.server/pin-actions.ts`; the resource route is `/api/pins` (POST `intent: pin|unpin|reorder`, GET `intent: list|check`). Pin/Unpin is surfaced in `ItemCard.Actions` via the `usePinItem` hook (`app/hooks/usePinItem.ts`) for optimistic toggling. The pinned page lives at `/:me/stash/pinned`. `StashItem` carries an optional `pins?: StashPin[]` field — populated by `getPinnedItems` and `getFavoritedItems` selects so the dropdown shows the correct initial label.

**Favorites**: mirrors the pinned-items pattern. Business logic lives in `app/.server/item-actions.ts` (`addFavorite`/`addFavorites`/`removeFavorite`); the resource route is `/api/favorites` (POST `intent: favorite|unfavorite|favorite_items`). Favorite/Unfavorite is surfaced via the `useFavorite` hook (`app/hooks/useFavorite.ts`) for optimistic toggling, used in both `ItemCard.Actions` and the standalone `Favorite` heart button. `favorite_items` bulk-favorites a comma-separated `selectedItems` list for the toolbar's multi-select action.

**Favorites require read access.** `addFavorite` calls `assertItemAccess` and `addFavorites` calls `assertItemsAccess` (all-or-nothing), so an item id the user can't read is a 403 — otherwise anyone holding an id could favorite another user's file and read it off their Favorites page. `getFavoritedItems` and the usage metric take the ids `accessibleItemIds(userId, …, 'read')` returns (`permission-actions.ts`), so a favorite whose share was later revoked drops off the list. `removeFavorite` deliberately has **no** check: the row is the user's own, and losing access to the item must not trap it.

## Activity action types

`ItemAction` has a 1:1 relation to one of: `CreateAction`, `RenameAction`, `MoveAction`, `CopyAction`, `DeleteAction { name, itemType }`, `RestoreAction`, `ShareAction`, `VersionAction`, `CommentAction`, `PermissionAction`, `UploadAction`, `EditAction`, `PinAction { kind: pinned|unpinned|reordered }`, `FavoriteAction { kind: favorited|unfavorited }`, `CollectionAction { kind: item_added|item_removed|emptied, collectionId, itemId, count }`, `BucketAction { kind: emptied }`.

When adding a new kind: add the model + enum, add a prefix to `StashlyPrefixMap`, extend `defaultInclude` and `OverviewActivityKind` in `activity-actions.ts`, extend `formatActivity` in `app/utils/activity.ts`, and add a verb to `ACTIVITY_VERB` in `app/components/views/overview-components/activity-timeline.tsx`. `getRecentActivityForUser` (same actions file) maps each `…ActionId` to its kind in a raw SQL `CASE`, so add the new column there too.

## Where activity surfaces

`ActivityFeed` (`app/components/core-components/activity-feed.tsx`, rows rendered by `activity-entry.tsx`) is the render surface for one item's activity. Two callers: `item-activity-drawer.tsx` and the item page's side panel (`app/components/views/item-page/item-panel.tsx`). The overview page has its own list, `ActivityTimeline` (`app/components/views/overview-components/activity-timeline.tsx`), fed by `getRecentActivityForUser`.

## `openedAt` tracking

Opening a file, folder or collection must stamp `openedAt`; it feeds the recency/suggested-items features. The action does it, not the route: `getFolder` and `getFileItem` (`item-actions.ts`) and `getCollectionForUser` (`collection-actions.ts`) await `updateItemOpenedAt(itemId)` after their access check, so a loader that calls one of them adds nothing. This is the one accepted write inside a loader (`CLAUDE.md` → Key Conventions). Images open through the shared item page at `stash/folders/:folderId/files/:fileId` (`file.tsx`), so `getFileItem` covers them too.
