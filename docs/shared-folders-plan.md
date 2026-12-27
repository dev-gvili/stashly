# Shared folders: access to what is inside

> **Plan, 27 Dec 2026. Nothing is built.** It changes who can open people's files, so building it waits for the owner's yes.

Someone invited to a folder should be able to use what is in it, and the folder's owner should be able to use what that guest adds. Today neither works.

## The problem, tested

A real invitation, sent and accepted, on a real Postgres. The first four rows are in `app/.server/__tests__/shared-folder-access.test.ts`, which pins today's refusals until this is built; the rest were run once by hand.

| Who | Does what | Today |
|---|---|---|
| Guest, "can edit" | opens a file in the shared folder | 403 |
| Guest, "can edit" | opens a subfolder, or a file in it | 403 |
| Folder's owner | opens a file the guest uploaded | 403 |
| Folder's owner | opens a folder the guest made | 403 |
| Folder's owner | renames, moves or trashes the guest's file | 403 |
| Either of them | downloads the other's file | 404 |
| Guest | sees the names in the folder | works |
| Guest whose access was removed | opens and renames a file they had uploaded there | still works |

## Which code decides today

A `Permission` row covers one item. No check looks at the folder above it. Accepting an invitation adds the guest to one row, the folder's (`acceptInvitation`).

| Function, in `permission-actions.ts` unless named | Used for |
|---|---|
| `hasItemPermission`, and `assertItemPermission` / `assertItemAccess` on top of it | one item |
| `assertItemsAccess` | several items, all or nothing |
| `itemAccessWhere` | lists, as a Prisma filter |
| `itemAccessSql` | lists, in raw SQL |
| `assertCanManageItemShares` (`share-actions.ts`) | its own query: who may share an item |

Share links already open everything inside a folder: `findInside` (`share-visit-actions.ts`) climbs from the item to the shared folder. That code stays as it is.

## The rule

A person's right to an item is the strongest of these. Nothing on a subfolder can take away what a folder above it gives.

1. **It sits in their drive:** full rights, whoever uploaded it. That drive already pays for it.
2. **A live grant on the item or on any folder above it:** that grant's role.

A workspace item also needs membership, as now.

One exception closes the last row of the first table. An upload gives its uploader an `owner` grant on their own file (`insertUploadedItem`). In someone else's drive neither that grant nor `ownerId` counts by itself: the uploader needs a live grant on a folder above. So removing a guest removes them from everything in the folder, their own uploads included, and the files stay.

| | Can view | Can edit | Drive's owner |
|---|---|---|---|
| Open, download, favorite, pin, copy into their own drive | yes | yes | yes |
| Upload, make a folder, rename, move inside the folder, trash, restore | no | yes | yes |
| Share it further | no | yes, as today | yes |
| Delete for good | no | no | yes |

- **Nested folders:** any depth. A direct grant on a subfolder can add a right, never remove one.
- **Moved in:** the guest has access from that moment. **Moved out:** they lose it from that moment, unless the item has a grant of its own. Nothing is copied, so nothing can be left behind.
- **A guest can't move an item out.** They need edit rights on the destination too, and items never change drive (`moveItems` refuses it already).
- **Access that ends:** a removed or expired grant stops counting for everything below it at once. An address already signed for a file works until it expires.
- **Trash:** an item in Trash is reachable only by the drive's owner and by someone who may restore it.
- **Storage:** no change. An upload counts against the folder's drive, and a refund follows `Item.driveId`.

## How

**Climb when checking; store nothing new.** The check that passes today runs first, so an owner's own items cost what they cost now. Only when it refuses does one statement climb the folders.

Timed on this repository's own tree (1,631 files, 265 folders, up to 6 levels), local Postgres 16, one connection, median of two runs. The time is the database's, not a page's:

| Check | Time |
|---|---|
| Owner, today's check | 0.12 ms |
| Owner, with the drive rule | 0.12 ms |
| Guest, refused by today's check | 0.12 ms |
| Guest, file at the top, climbing | 0.15 ms |
| Guest, file 6 levels down, climbing | 0.17 ms |
| Guest, 50 files at once | 1.2 ms |
| Guest, all 1,631 files at once | 5.1 ms |

**Rejected: copying the grant onto every item inside.** Sharing this folder would write 1,896 grants per guest, and every upload, move, copy, restore and removal would have to keep them right. One missed place leaves a file open to someone who was removed.

No schema change, no migration, no new package, no env change.

## Every place that needs it

Changing the shared functions covers most routes. Those marked **own** have a query of their own.

| Route | What changes |
|---|---|
| `stash/folders/:folderId`, `…/files/:fileId` | `getFolder`, `getFolderContent`, `getFileItem` through the shared check |
| `/api/items` | rename, move, copy, trash, restore, delete, download addresses, saved captions and search text |
| `/api/upload` | uploading into a subfolder of the shared folder |
| `/api/thumbnails`, `/api/depth-map`, `/api/source-types` | pictures, depth and code links of files inside |
| `/api/favorites`, `/api/pins`, `/api/locks`, `/api/collections` and their pages | lists that must drop an item once access ends |
| `/api/comments`, `/api/versions`, `/api/permissions` | through the shared check |
| `/api/shares`, `/api/invitations` | **own:** `assertCanManageItemShares` |
| `/api/activities` | **own:** the drive's owner sees the history of guests' files |
| `stash/trash`, `stash/storage`, `stash/duplicates` | **own:** they list by `ownerId`, but the drive pays, so they must list by drive |
| `stash/all`, `stash/images`, home | **own:** stay "my own files"; shared ones stay under Shared with me |
| `stash/search` | **own:** `ownerId` only. Searching inside a shared folder comes last |

A Prisma filter can't climb. Where the ids are known, `itemAccessWhere` is replaced by one helper that returns which of them the person may use. Favorites, pins and locks read the person's own rows first, then ask the same helper.

## The risk: opening too much

This widens access on purpose, so a mistake shows files to the wrong person. Each risk has a test that must fail before the change or stay red without its guard:

| Risk | Test |
|---|---|
| Reaching beside or above the shared folder | a guest is refused the parent, a sibling folder and a file in it, and the path shown starts at the shared folder |
| "Can view" becoming "can edit" | every write in the table above is refused for a viewer, at depth 0, 1 and 3 |
| Access that outlives its end | removed, expired and canceled grants: refused for the folder, a file 3 levels down and the guest's own upload |
| A move that leaves access behind | moved out: refused at once. Moved into another shared folder: only that folder's guests |
| A guest deleting for good | refused, for their own upload as well |
| Lists that disagree with checks | the helper, `itemAccessSql` and `hasItemPermission` give the same answer for every person and item in one fixture, as `permission-live-grants.test.ts` does today |
| Workspace items | a person who isn't a member is refused, whatever grant sits on a folder above |
| A loop in the folder tree | the climb stops |
| Slower for everyone | owner checks timed before and after |

Then Playwright with two real accounts: invite, accept, open, upload, the owner opens it, remove, refused. Light and dark, 390 and 1440 px.

## Phases, one commit each

| # | What | Size |
|---|---|---|
| 1 | The rule in `permission-actions.ts`, the helper, the tests above; the proof's refusals turned into the wanted answers | medium |
| 2 | The places marked **own** except search: sharing, history, Trash, Storage | medium |
| 3 | The screens: actions a viewer can't take are not offered, the two-account Playwright run | small |
| 4 | Search inside a shared folder | medium, after One Space (#62), which changes the same queries |

Phase 1 is useful by itself. Phases 1 and 2 ship together, or an owner can trash a guest's file and not find it in Trash.

## Workspaces, later

Not built here. The same rule answers TASKS.md's open question about who owns a file uploaded to a workspace: **the drive it sits in.** A workspace would get a drive of its own, and a member's role would be their right to everything in it: viewer views, member edits, admin and owner have full rights. No grant per item would be needed.

That takes a schema change, described only: `Drive.ownerId` is required and unique today, so a drive would need to belong to a person **or** a workspace. `DriveType.business` already exists and is unused.

## Known limits

- **A guest's upload lives in the guest's own bucket.** If the guest deletes their account, the rows go with it (`Item.owner` cascades) and the folder's owner loses the file. Uploading into the folder owner's bucket and passing `ownerId` on when an account is deleted would fix it. That is its own decision.
- Sharing a collection still shares the collection alone. Its items are linked to it, not inside it.
- A subfolder can't be hidden from someone who has the folder above it.

## For the owner to decide

Each has an assumed answer, used above.

1. Does removing a guest also close the files they uploaded to them? **Assumed yes:** the folder's owner pays for them and keeps them.
2. May someone who can edit share the folder further, as today? **Assumed yes, unchanged.** It now reaches everything inside, so "only the owner may share" is the safer choice.
3. Should the guest's bucket problem be fixed before this ships? **Assumed no:** it exists today and doesn't open anything.
