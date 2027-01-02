# Shared folders (phases 1 to 3), from the roadmap check
Updated: 2026-12-27T20:04Z · [session](https://claude.ai/code/session_014kBKiuo2d1vfAuvhhJnje6)
Status: done, on main as `ceb0c186` (#77, 27 Dec), main's checks green
Next: nothing here. Phase 4, search inside a shared folder, comes with One Space (#62)
Branch: main

## Done
- The rule is `itemAccessSql` in `permission-actions.ts`; every "my files" list goes by drive (`inOwnDriveSql`). Reasons: `docs/shared-folders-plan.md`; sharing: `docs/sharing-and-invitations.md`.
- Screens: `useItemAccess` says what a person may do with an item; the role comes from `withRoles`. Leave, with a copy, on Shares.
- Tests: `shared-folder-access`, `shared-folder-sharing`, `item-access`, and `shared-folder.spec.ts` with two real accounts.

## Left
- #80 conflicts in `item-card-actions.tsx`: keep both (its hidden rows and comments, main's gating by role).
- Proposed order next: comments, comparing any two files (`docs/redline-plan.md` on #62), then real versions. Workspaces not now.

## Decided by the owner
- Three access levels (view, edit, owner), no admin level. Anyone who can edit can share further. (27 Dec)
- Files belong to the drive they sit in: only its owner restores or deletes for good, a removed guest loses their uploads too, an uploader may trash their own file into the owner's Trash. Same rule later for workspaces. (27 Dec)

## Dead ends
- Copying a grant onto every item inside: 1,896 rows per guest for this repository's own tree, and every write path would have to keep them right.
