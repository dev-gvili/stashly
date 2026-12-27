# Shared folders: access to what is inside

> **Phases 1 to 3 are built** in the pull request that carries this file (27 Dec 2026). Phase 4, search, waits for One Space (#62).

Someone invited to a folder should be able to use what is in it, and the folder's owner should be able to use what that guest adds. Neither worked.

## The problem, tested

A real invitation, sent and accepted, on a real Postgres, before any of this was built. `app/.server/__tests__/shared-folder-access.test.ts` now expects the opposite of the first six rows.

| Who | Does what | Before |
|---|---|---|
| Guest, "can edit" | opens a file in the shared folder | 403 |
| Guest, "can edit" | opens a subfolder, or a file in it | 403 |
| Folder's owner | opens a file the guest uploaded | 403 |
| Folder's owner | opens a folder the guest made | 403 |
| Folder's owner | renames, moves or trashes the guest's file | 403 |
| Either of them | downloads the other's file | 404 |
| Guest | sees the names in the folder | works |
| Guest whose access was removed | opens and renames a file they had uploaded there | still works |

## Which code decided before

A `Permission` row covers one item, and no check looked at the folder above it. Accepting an invitation adds the guest to one row, the folder's (`acceptInvitation`).

Share links already open everything inside a folder: `findInside` (`share-visit-actions.ts`) climbs from the item to the shared folder. That code stays as it is.

## The rule

Files belong to the drive they sit in. There are three levels, the same everywhere: view (`read`), edit (`write`) and owner. No finer rights per file. For an item in a personal drive:

1. **It sits in their drive:** owner, whoever uploaded it. That drive is charged for it.
2. **A live grant on the item or on any folder above it:** that grant's level, view or edit. The strongest one counts.

| | View | Edit | Owner |
|---|---|---|---|
| Open, download, favorite, pin, copy into their own drive | yes | yes | yes |
| Upload, make a folder, rename, move inside the folder, change content | no | yes | yes |
| Share it further, to view or to edit | no | yes | yes |
| Move to Trash | no | only what they uploaded | yes |
| Restore, delete for good | no | no | yes |
| Change or remove someone's access, or a link's password, end date and settings | no | no | yes |

Decided by the owner on 27 Dec 2026, with the reasons:

- **Edit equals admin.** Someone who can edit may share further. A fourth level would mean managing small rights on every file.
- **Only the owner deletes,** or changes access and security settings.
- **A removed guest loses everything in the folder, their own uploads included, and the files stay.** The example that decided it: a freelancer uploads paid work into a client's folder, and the client ends the contract. Stashly can't know who paid for what, so it only decides who holds the files: the drive they sit in. Workspaces get the same rule.
- **Someone who leaves by choice can save copies to their own drive first.** Leave, on Shares, offers it: the server copies, then leaves, so a copy that doesn't fit leaves them in.
- **While they have access, a guest who deletes their own upload sends it to the drive owner's Trash.** Only the drive's owner can restore it or delete it for good, so nobody can hand work over and then destroy it.
- **The drive pays:** 100 people who each upload 1 MB into your folder cost your drive 100 MB, so you can delete what they put there.

What follows from it:

- **`Item.ownerId` says who uploaded an item, not whose it is.** Every list of "my files" (All files, Gallery, search, home, Storage, Trash) goes by drive.
- **A folder can be trashed by a guest only while everything in it is theirs.** Otherwise they could delete other people's files with it. The drive's owner always can.
- **Nested folders:** any depth. A direct grant on a subfolder can add a right, never remove one. So removing someone from a folder also removes the grants they hold on things inside it.
- **Moving is not a way to remove.** An editor moves things only inside the folder they were given. Taking an item out of it needs the right to trash it. Items never change drive (`moveItems` refuses it already).
- **Moved in:** the folder's guests have access from that moment. **Moved out:** they lose it from that moment, unless the item has a grant of its own. Nothing is copied, so nothing can be left behind.
- **Limits on sharing:** an editor can't make anyone an owner, change what someone already has, give themselves access, or share anything above or beside the folder they were given. An invitation stops working when the person who sent it can no longer share.
- **The owner sees everyone** who can open an item, with the folder their access comes from, and who can open something inside a folder. They can remove any of them.
- **Access that ends:** a removed or expired grant stops counting for everything below it at once. An address already signed for a file works until it expires.
- **Emptying your storage, or deleting your account,** leaves what you uploaded to other people's drives where it is.
- **Storage:** an upload is charged to the folder's drive, is refused when that drive is full, and a refund follows `Item.driveId`.

**Workspaces are not covered.** An item with a `workspaceId` keeps the checks it had: its own grant, plus membership.

## How

**Climb when checking; store nothing new.** One SQL condition holds the rule (`itemAccessSql`, `permission-actions.ts`), and every check and list goes through it. The person's own drive is looked at first, so an owner's checks cost what they did; only then does it climb the folders.

Timed on this repository's own tree (1,631 files, 265 folders, up to 6 levels), local Postgres 16, one connection, 300 runs of each, median. The time is one round trip to the database, not a page's:

| Check | Time |
|---|---|
| Owner, before | 0.07 ms |
| Owner, now | 0.09 ms |
| Guest, refused, before | 0.07 ms |
| Guest, file at the top, now | 0.10 ms |
| Guest, file 6 levels down, now | 0.12 ms |
| Guest, 50 files at once, now | 0.7 ms |
| Owner, all 1,631 files at once, now | 3.8 ms |
| Guest, all 1,631 files at once, now | 21 ms |

No page checks that many for a guest today: a folder is checked once and its items listed 50 at a time. Search inside a shared folder (phase 4) should limit by the folder rather than check every file.

**Rejected: copying the grant onto every item inside.** Sharing this folder would write 1,896 grants per guest, and every upload, move, copy, restore and removal would have to keep them right. One missed place leaves a file open to someone who was removed.

No schema change, no migration, no new package, no env change.

## Every place that needs it

Changing the shared functions covers most routes. Those marked **own** had a query of their own.

| Route | What changes |
|---|---|
| `stash/folders/:folderId`, `…/files/:fileId` | `getFolder`, `getFolderContent`, `getFileItem` through the shared check; the path starts at the shared folder |
| `/api/items` | rename, move, copy, trash, restore, delete, download addresses, saved captions and search text |
| `/api/upload` | uploading into a subfolder of the shared folder |
| `/api/thumbnails`, `/api/depth-map`, `/api/source-types` | pictures, depth and code links of files inside |
| `/api/favorites`, `/api/pins`, `/api/locks`, `/api/collections` and their pages | lists that must drop an item once access ends |
| `/api/comments`, `/api/versions`, `/api/permissions` | through the shared check |
| `/api/shares`, `/api/invitations` | **own:** who may share, and who may change access |
| `/api/activities` | **own:** the drive's owner sees the history of guests' files |
| `stash/trash`, `stash/storage`, `stash/duplicates` | **own:** they listed by `ownerId`, but the drive pays, so they list by drive |
| `stash/all`, `stash/images`, home, `stash/search` | **own:** they listed by `ownerId`, so a removed guest would keep finding their uploads. They list what is in the person's own drive; shared files stay under Shared with me, and searching inside a shared folder comes last |

A Prisma filter can't climb. Where the ids are known, one helper, `accessibleItemIds`, returns which of them the person may use. Favorites, pins and locks hand it the person's own rows.

## The risk: opening too much

This widens access on purpose, so a mistake shows files to the wrong person. Each risk has a test that must fail before the change or stay red without its guard:

| Risk | Test |
|---|---|
| Reaching beside or above the shared folder | a guest is refused the parent, a sibling folder and a file in it, and the path shown starts at the shared folder |
| View becoming edit | every write in the table is refused for a viewer, at depth 0, 1 and 3 |
| Edit becoming owner | trash of someone else's file, restore, delete, changing and removing access are refused for an editor: one item, several, and a folder with someone else's file in it |
| Moving used to remove | an editor can't move an item out of the folder they were given, their own shared folders included |
| Sharing past the limits | an editor can't give owner, demote or remove anyone, or share above or beside the folder |
| Access that outlives its end | removed, expired and canceled grants: refused for the folder and a file 3 levels down; grants inside the folder go too |
| Work handed over and then taken back | a guest uploads, deletes one file, is removed: the owner has everything and restores the deleted one, and the guest is refused everywhere, in every list too |
| A move that leaves access behind | moved out: refused at once. Moved into another shared folder: only that folder's guests |
| Someone else paying | many guests upload: only the folder's drive is charged, deleting refunds that drive, and an upload is refused when it is full |
| Lists that disagree with checks | the helper, `itemAccessSql` and `hasItemPermission` give the same answer for every person and item in one fixture |
| Workspace items | a person who isn't a member is refused, whatever grant sits on a folder above |
| A loop in the folder tree | the climb stops |
| Slower for everyone | timed by hand, before and after (above) |

Then Playwright with two real accounts: invite, accept, open, upload, the owner opens it, remove, refused. Light and dark, 390 and 1440 px.

## Phases, one commit each

| # | What | State |
|---|---|---|
| 1 | The rule in `permission-actions.ts`, the helper, the tests above; the proof's refusals turned into the wanted answers | built |
| 2 | The places marked **own** except search: sharing, history, Trash, Storage | built |
| 3 | The screens: what a person can't do is not offered, the two-account Playwright run | built |
| 4 | Search inside a shared folder | after One Space (#62), which changes the same queries |

## Workspaces, later

Not built here. The same rule as for personal drives, with the workspace holding the files. Decided by the owner on 27 Dec 2026, because a team would otherwise lose its files the day someone leaves:

- **While you're a member,** you can upload, and delete what you uploaded; it goes to the workspace's Trash. Only the workspace's owner and admins can restore it or delete it for good, and they can delete anything in it.
- **When you're removed,** you lose access to everything, your own uploads included, and the files stay with the workspace.
- **When you choose to leave,** you can first save copies to your own drive.

For the code, when workspaces are built: an upload into a workspace must set the item's `workspaceId`, which it doesn't today, and removing a member must also end what being the uploader gives (`Item.ownerId`, and the `owner` grant an upload writes).

A workspace would also need a drive of its own, which takes a schema change, described only: `Drive.ownerId` is required and unique today, so a drive would need to belong to a person **or** a workspace. `DriveType.business` already exists and is unused.

## Known limits

- **A guest's upload is stored in the guest's own bucket,** though the folder's drive is charged for it. Nothing the guest can do in Stashly removes it. Moving the bytes to the folder owner's bucket would be cleaner, and is its own piece of work. When the folder's owner empties their storage, those bytes stay in the guest's bucket until the orphan sweep.
- A share link on something inside a folder is listed on that item only, not on the folder.
- A link an editor made stays open until the owner revokes it, even once that editor is out.
- Sharing a collection still shares the collection alone. Its items are linked to it, not inside it.
- A subfolder can't be hidden from someone who has the folder above it.
