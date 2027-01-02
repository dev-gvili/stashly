# Stashly Tech Debt Register

*Whole-repo audit · 24 Sep 2026 · scored as Priority = (Impact + Risk) × (6 − Effort), each 1–5*

## Summary

**At the audit (24 Sep):** Stashly already had good habits: subsystem docs and skills, bugs root-caused in TASKS.md, and a type baseline. Most of the debt sat around the code rather than in it. Nothing ran automatically (no CI, lint or error tracking), the deploy path didn't build, and thumbnails of private files were publicly readable.

**Now (1 Jan):** the safety net is in place, and most of what's open waits on the owner.
- **CI:** every push to `main` applies the migrations to a real Postgres and runs the typecheck, ESLint, every unit test with none excluded (1479 in 120 files on 22 Nov, green on `6c79562`), and the build. A second job runs the Playwright specs (11 with 97 tests on 22 Nov, 25 spec files on 25 Dec) against the production build, a throwaway Postgres and real Tigris storage (item 20). A third job migrates and boots the production image against a Postgres of its own, and checks that it answers `/api/health` 200 with a database and 503 without one. The type baseline is down from 249 errors to 10, and CI won't let it loosen.
- **Linter:** ESLint with `typescript-eslint` since 12 Nov, `as any` banned everywhere (item 12, resolved). `react-hooks`, `jsx-a11y` and `prettier --check` each need the owner's OK on a package.
- **Deploy:** the image builds on Node 24 with pnpm, and `fly.toml` runs migrations before each release. The first real `fly deploy` of the main app is still unconfirmed (item 2). Pull requests deploy to a separate preview app since 25 Dec (`fly.preview.toml`).
- **Thumbnails:** reads are signed and uploads are private.
- **Errors, analytics and logs:** Vinktar on server and browser since 10 Oct; product events, route timing and a structured logger since 31 Oct (item 4, resolved).
- **Left:** the owner's first deploy (item 2); items 19, 17 and 57 deferred by the owner; item 108 waiting on a design proposal and 109, 117, 118, 120 and 123 on the owner's word; items 10, 13, 16, 113–116 and 119 open and unblocked.

**Status at 27 Dec 2026 (items 113–119):** 98 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 3 declined (15, 44, 46) · 1 closed after measuring (103) · 1 closed as split (104) · 12 new and open: 13, 113–116 and 119 unblocked, 19 and 57 deferred by the owner, 108 waiting on a design proposal, 109, 117 and 118 waiting on the owner's word. Items 113–119 aren't new findings: they were open only in TASKS.md, which now points here instead of holding the detail. Items 16 and 17 took in five more of its tasks.

**Status at 26 Dec 2026 (item 112 resolved; the others checked against the code 25 Dec, except 109):** 98 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 3 declined (15, 44, 46) · 1 closed after measuring (103) · 1 closed as split (104) · 5 new and open: 13 unblocked, 19 and 57 deferred by the owner, 108 waiting on a design proposal, 109 waiting on the owner's word. Item 112 was never scored.

**Status at 13 Dec 2026 (items 104, 110, 111):** 97 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 3 declined (15, 44, 46) · 1 closed after measuring (103) · 1 closed as split (104) · 5 new and open: 13 from the audit and unblocked, 19 and 57 deferred by the owner, 108 waiting on a design proposal, 109 waiting on the owner's word. Each of the five select-all phase 1 fixes now has its own item: 105–107 from 8 Dec, and 110 (rename checked no permission, `62e5c6a`) and 111 (a refused move or rename answered 200, `85417f5`, `60efb6f`), both resolved 23 Nov. Item 104 and items 105–109 were both added on 8 Dec and covered the same ground, so 104 is closed as split into 105–111.

**Status at 8 Dec 2026 (items 103–109):** 95 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 3 declined (15, 44, 46) · 1 closed after measuring (103) · 1 open from the audit (13) · 5 new and open: 19 and 57 deferred by the owner, 104 and 108 waiting on a design proposal, 109 waiting on the owner's word. Item 103 closed 3 Dec: no measured replacement beat PaddleOCR with the 0.89 Tesseract fallback. Items 105–109 come from select-all (TASKS.md "Select-all, phase 3 onward"): its phase 1 on 23 Nov fixed three bugs the register missed, all measured on the throwaway database `stashly_p51` with 20,000 files: a permanent delete rewrote each folder once per deleted row, 45–57 s → 10.9 s (105, `4aad7c4`); trash wrote its Trash entries through the client, a first trash 6.9–8.6 → 4.4–4.5 s (106, `1dff641`); and more than 21,845 ids overflowed Postgres's parameter limit, so a 25,000-id restore or delete failed (107, `9a0f34f`). Phase 2 was reverted (`d85856d`); what comes next is item 108, and the throwaway database is item 109.

**Status at 22 Nov 2026 (item 46):** 92 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 3 declined (15, 44, 46) · 1 open from the audit (13) · 2 new and open, both deferred by the owner (19, 57). Item 46 declined on numbers: at 100 concurrent uploads (114 real files, 733 s) each cookie expiry did 1 session lookup (8–10 ms), so a keep-alive timer would save almost nothing.

**Status at 22 Nov 2026 (items 94–102):** 92 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 1 open from the audit (13) · 3 new and open, all deferred by the owner (19, 46, 57). A check of the git history for 12–22 Nov found nine fixed bugs the register missed, all resolved: emptying a bucket deleted 10,066 rows before finding the bucket gone, and a lost bucket was never repaired (94, `b1b92f3`, `32eb7f3`); a resumed upload failed and pause kept sending (95, `0a9d9f2`), and nothing capped parts across files (96, `9643ba9`), both from the owner's report; every Images search answered 400 (97, `2128ebf`); untyped media was filed as unknown (98), trashed files sat in the viewer's arrows (99), raw SQL used local-time `NOW()` (100), NUL characters blocked indexing (101) and the embedding worker kept a failed model (102).

**Status at 19 Nov 2026 (item 59):** 83 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 1 open from the audit (13) · 3 new and open, all deferred by the owner (19, 46, 57). Item 59 resolved: the owner decided production needs no size backfill; the orphan sweep runs every 6 h.

**Status at 19 Nov 2026 (summary refresh):** 82 resolved · 1 resolved in code, rollout step unconfirmed (2) · 4 partly done (10, 16, 17, 59) · 2 declined (15, 44) · 1 open from the audit (13) · 3 new and open, all deferred by the owner (19, 46, 57). Since 12 Nov: item 84 resolved (`79f7e06`): copy with no read on the source answers 403 `FORBIDDEN`, and a failed copy or move 400, not 401 or 500. Item 59's backfill script landed (`b56d9b5`) and ran on dev with 0 rows to size; running it on production is the owner's step. This summary and the register rows for items 59 and 93 were brought up to date: the summary still listed a linter as missing, and item 93's row still read "New" after its fix.

**Update (25 Oct, later):** the Upload Call Audit (10 Oct, `docs/upload-call-audit.md`) was never folded into this register, and its source doc and the quota fix it came with sat on an unmerged branch (PR #26). Its findings were re-checked against `main` and added as **items 31–44**. Two are security-relevant. Item 31: uploads can go past the storage total; the fix is written and CI is green on the rebased PR, but it isn't merged (merged later that day as `059d0aa`). Item 32: the three search-index writes (`save_media_metadata`, `save_ocr_page`, `save_search_chunk_embeddings`) never receive the signed-in user, so anyone holding an item id can rewrite another user's search text, vectors or metadata. The rest are cleanup and load: cancelled uploads leave parts in S3 (33), 4xx responses are retried (34), and the per-file call counts behind items 35–44.

**Update (25 Oct):** the git history was re-checked against this register back to 25 Jul, commit by commit. Two items were missing. Item 29: Trash listed every user's trashed items, fixed on 3 Oct (`32d1431`) but never recorded here. Item 30, still open: two signed cookies fall back to the literal secret `'secret'` when `COOKIE_SECRET` is unset, and the local `.env` doesn't set it. Also recorded: a lock on any item made a folder's permanent delete fail (item 8, fixed 24 Oct); the Fly Postgres image gained pgvector (item 2); browser source maps reach Vinktar on deploy (item 4).

**Update (23 Oct):** an E2E pass after pulling found two more bugs, both fixed the same day. Item 27: favorites skipped the access check, so anyone with an item id could favorite another user's file and read its name and thumbnail. Item 28: the form and search decoders mangled typed text (every multi-word search became a fuzzy match, and a rename to "2024" was refused). The E2E suite runs green locally on one worker (item 20).

**Re-audit (8 Oct):** 109 commits since the audit. Item 14 is now resolved: `935a923` deleted the legacy thumbnail hooks (1,389 lines). Item 10 has its first fix: the Filter toggles are no longer nested inside the trigger (`eaf71e4`). The re-scan also found **7 new items (18–24)**. The most urgent is item 18: `/api/quota` lets any signed-in user set their own storage limit. Item 19 is next: the Stripe webhook acknowledges every event and saves nothing.

**119 items in this list** (17 from the audit, 9 added 8 Oct, 2 added 23 Oct, 2 added 25 Oct from git history, 14 added 25 Oct from the upload call audit, 7 added 30 Oct: 45–47 from item 42, 48 from clearing its test folders, 49–51 from an external critique of item 42; 6 added 31 Oct: 52 from item 45's measurements, 53 and 54 from the owner's report of missing metadata, 55 from re-running the upload call audit, 56 from full-suite runs, 57 from item 55, 58 and 59 from a review of the upload's trust in the client; 6 added 1 Nov: 60 from making each upload its own object, 61 and 62 from the handoff's next task, `/api/permissions`, 63 from checking item 62, 64 and 65 from item 45; 2 added 7 Nov: 66 from item 51's open list, 67 from item 66; 10 added 8 Nov: 68 from item 67, 69–76 from a review of `d3a241f..69f7da7`, 77 from fixing items 70 and 71; 4 added 9 Nov: 78–80 from the owner's report on the home page, 81 from a full-suite run; 11 added 12 Nov: 84 from item 13's tests, 82, 83 and 85–92 from the authz audit of the gallery, 93 from the migration review of item 51; 9 added 22 Nov: 94–102 from a check of the git history for 12–22 Nov; 1 added 2 Dec: 103 from the owner; 6 added 8 Dec: 104 from TASKS.md and the select-all phase 1 evidence, 105–109 from select-all phase 1 and TASKS.md; 2 added 13 Dec: 110 and 111, the last two select-all phase 1 fixes; 1 added 19 Dec: 112 from the AI follow-ups; 7 added 27 Dec: 113–119 from the old task list) · categories: Code 74, Architecture 29, Infrastructure 6, Test 7, Documentation 2, Dependency 1

**Status at 12 Nov 2026 (item 68):** 79 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 57, 59, 84, 93; 19, 46 and 57 deferred by the owner). Item 68 resolved (`b2d3375`): a copy runs in 26 statements whatever its size, and the destination's ancestors are written once, in id order. 1,000 files 5.09 s → 0.35 s, 5,000 files 37.5 s → 1.8 s; the largest copy inside the 5 s timeout went from about 950 files to about 10,000.

**Status at 12 Nov 2026 (items 85–92 resolved):** 78 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 7 new and open (19, 46, 57, 59, 68, 84, 93; 19, 46 and 57 deferred by the owner). The rest of the gallery authz audit is resolved, each with red-first tests: the workspace gallery dropped its URL filters and listed trashed media, and the personal one listed trash on request (85, 92, `d12f642`); a writer could revoke or expire an owner's grant (86, `9689cd1`); anyone could create a thumbnail row on any item (87, `515f8aa`), and a grantee kept signing a trashed original (88, `2501cef`); the gallery sent storage keys (89, `26d504b`); add-to-collection skipped membership and trash (90, `a2e8f29`); the collections loader scoped itself (91, `12df144`). CI 1379/0 in 108 files on `12df144`.

**Status at 12 Nov 2026 (item 93):** 70 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 15 new and open (19, 46, 57, 59, 68, 84, 85–93; 19, 46 and 57 deferred by the owner). The deadlock the 10 Nov migration review suspected in item 51's status trigger is real, two ways, reproduced with rolled-back transactions on the dev database (93): against the per-row size cascade of a copy, move, delete or idle upload when the shared ancestors' ids run top-down and a third transaction holds one of them (10 of 10, 0 of 10 with the ids the other way, 0 of 50 with no third transaction), and against the rollup applying a delta for a folder being trashed (20 of 20). Resolved the same day (`0bcc713`): ancestors lock deepest first and trash and restore keep the rollup out; see the item.

**Status at 12 Nov 2026 (items 82–92):** 70 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 14 new and open (19, 46, 57, 59, 68, 84, 85–92; 19, 46 and 57 deferred by the owner). An authz audit of the gallery and everything its UI calls found ten access-control gaps. Two were High and are resolved: any signed-in user could pin any item and read it back from `/api/pins` (82, `b3736c3`), and could list any item's invitations with every email and the personal message (83, `10a30ce`). The rest are being fixed in order: the workspace gallery drops its URL filters and lists trashed media (85), a writer can revoke an owner's grant (86), thumbnail rows and signed sources ignore access or trash (87, 88), the gallery sends storage keys (89), add-to-collection skips membership and trash (90), the collections loader scopes itself (91), and the personal gallery shows trash on request (92).

**Status at 12 Nov 2026 (items 81, 13 and 84):** 68 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 57, 59, 68, 84; 19, 46 and 57 deferred by the owner). Item 13: `item-actions` create, move and copy now have tests of their own (`cba58b3`, `4c837a1`: 14 new cases, 56 in `upload-folder-tree.test.ts`); writing them found item 84, refusals in copy and move answered as 401 or 500. Item 81 resolved (`78fd5ad`): the server-module import in the rollup start test took 363–593 ms alone, 724 ms in a full run and up to 2,490 ms beside 16 CPU-bound processes, so the test gets a 20 s timeout instead of 5 s. 1343/0 in 108 files.

**Status at 9 Nov 2026 (item 72):** 67 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 57, 59, 68, 81; 19, 46 and 57 deferred by the owner). Item 72 reproduced and resolved (`10f58f9`): a folder upload's tree held its root while a trash of that root, holding a subfolder whose id sorted first, waited for it, and the trash failed with a deadlock (`40P01`). The tree now locks the root and every folder it found in one statement, in id order, once it knows them, and re-reads them; resolve time unchanged within noise. 1338/0 in 108 files.

**Status at 9 Nov 2026 (items 73–76):** 66 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 7 new and open (19, 46, 57, 59, 68, 72, 81; 19, 46 and 57 deferred by the owner). Four review findings resolved in `1941759`. Trash's folder lock missed a folder made under one that moved into the tree during its first pass, because it compared counts; reproduced with held transactions (a create into it was accepted), and the passes now compare id lists, +2.5–3.3% on a 2,051-folder lock (73). Move and copy check `write` before saying a destination is in trash (74), a copy joins the destination folder's workspace (75), and the writer-first order is tested for create, move and copy (76). 1337/0 in 108 files.

**Status at 9 Nov 2026 (items 78–81):** 62 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 11 new and open (19, 46, 57, 59, 68, 72–76, 81; 19, 46 and 57 deferred by the owner). Three bugs from the owner's report were found and resolved the same day. A dropped folder was filed flat into the destination, because the browser leaves `webkitRelativePath` empty for dropped files (78, `063e006`). A freed upload slot went to a file that already held one, so a large drop ran far below its 100-upload limit (79, `0fb542a`). Home suggestions listed fresh uploads (80, `c311f5d`). Item 81 is open: one rollup test timed out in a full local run and passes alone.

**Status at 8 Nov 2026 (item 77):** 59 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 46, 57, 59, 68, 72–76; 19, 46 and 57 deferred by the owner). Item 77 resolved (`a917e36`): a move of a folder into its grandchild, or anywhere deeper, was accepted and closed a parent loop (reproduced at 2 and 5 levels); it is now refused, and the dev database held no such loop (0 of 720 folders). A folder move costs one more statement: +10.8% at p50 over all rounds of three alternated runs (9.56 → 10.59 ms), once per call whatever the number of files. Earlier the same day, items 70 and 71 (`f47fa34`), both in `copyItem`: a copy into its own subtree ran until the transaction expired, now 400 in under 1 s; two copies that each fit alone both passed on the same free space, now one is refused 507.

**Status at 8 Nov 2026 (item 69):** 56 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 5 new and open (19, 46, 57, 59, 68; 19, 46 and 57 deferred by the owner). Item 69, found and resolved the same day: item 67 locked a move's destination but not the folder its items leave, so a move racing a trash could put a trashed file in a live folder with no Trash entry (2 of 2 runs), or deadlock with it (1 of 1). A move now holds those folders too, in the destination's own statement, and refuses a trashed item; a move costs no more than before item 69 (p50 7.51 ms, against 7.86 ms in the same session).

**Status at 8 Nov 2026 (item 67):** 55 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 5 new and open (19, 46, 57, 59, 68; 19, 46 and 57 deferred by the owner). Item 67 resolved: `createFolder` and `moveItems` wrote into a trashed folder 4 of 4 times (already trashed, or trashed during the call), and `copyItem` failed on every call. Each now reads its destination `FOR KEY SHARE` in the transaction that writes and answers 404 for a folder in trash; copy was rewritten to work (the copier owns and pays for the copy, which shares the original's bytes). Creating a folder costs +0.25 ms and a move +0.75 ms at p50. Item 68 found on the way: copy writes row by row, about 2.7 ms per file.

**Status at 7 Nov 2026 (item 66):** 54 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 5 new and open (19, 46, 57, 59, 67; 19, 46 and 57 deferred by the owner). Item 66 resolved: an upload or a folder tree landing in a folder while it was trashed stayed live inside it (6 of 6 reproduced runs, both orders). Uploads now hold their folder `FOR KEY SHARE` and trash holds its folders `FOR UPDATE` before it walks, so the later side waits and then is refused or trashed with the rest; trash pays 3–8 ms on 20,000 files. Item 67 found on the way: `createFolder`, `moveItems` and `copyItem` never check whether the destination is trashed.

**Status at 7 Nov 2026 (item 51):** 53 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 4 new and open (19, 46, 57, 59; 19, 46 and 57 deferred by the owner). Item 51 resolved at its cause: the rollup stalled for as long as a trash or restore held its ancestors, and both were quadratic (restore of 20,000 files 122 s; a trash of 50,000 failed at its 20 s timeout). A statement-level trigger now writes each folder once, and restore can no longer take a quadratic plan: restore of 20,000 files 2.7–3.2 s, trash of 50,000 6.6–6.9 s, rollup timeouts during them 395–850 → 0.

**Status at 6 Nov 2026 (item 47):** 52 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 5 new and open (19, 46, 51, 57, 59; 19, 46 and 57 deferred by the owner). Item 47 resolved: a drive now pays for what is on it, so a collaborator's upload charges the folder's owner and refunds go to the drive that paid. Under load the charge and the folder's child count go through item 42's log: 32 uploaders on one drive 547 → about 2,150 files/s, 29 → 0.05 of them waiting on a lock, and 3,200 uploads at a drive that fits 1,600 accepted exactly 1,600.

**Status at 5 Nov 2026 (item 47 deferred):** 51 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 47, 51, 57, 59; 19, 46, 47 and 57 deferred by the owner). Item 47 measured and deferred by the owner: an upload charges the uploader's own `Quota` row, so collaborators never share one; 32 uploaders into one folder queue on its `Folder` row (3,753 → 1,416 files/s), which still leaves room for about 200 uploaders at a real upload's 7 files/s.

**Status at 5 Nov 2026 (item 46):** 51 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 47, 51, 57, 59; 19, 46 and 57 deferred by the owner). Item 46 measured and deferred by the owner: when the session cache cookie expired mid-upload, the 5 requests sent in the 140 ms before the refreshed cookie arrived each looked the session up once (3–11 ms, 31 ms in all), and the 6th carried the new cookie.

**Status at 1 Nov 2026 (item 22):** 51 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 6 new and open (19, 46, 47, 51, 57, 59; 19 and 57 deferred by the owner). Item 22 resolved: an account whose onboarding failed is finished on its next session read, every step reusing what the failed run made, where before it stayed without a bucket, root or drive and a second run could only fail. The workspace-upload question moved to item 17, deferred with workspaces.

**Status at 1 Nov 2026 (item 20):** 50 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 7 new and open (19, 22, 46, 47, 51, 57, 59). Item 20 resolved: every push runs the 8 Playwright specs in CI (65 passed, 4–6 min) against a throwaway Postgres and real Tigris storage; the teardown deletes the E2E bucket, and the sidebar-click flake is fixed (62/3 → 65/0 on a full local run). Item 19 deferred by the owner: the service isn't public yet, so the Stripe webhook waits until paid plans go live.

**Status at 1 Nov 2026 (items 64 and 65):** 49 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 8 new and open (19, 20, 22, 46, 47, 51, 57, 59). Item 64 resolved: "folders first" now lists folders before files (`type asc`), in `getFolderContent` and in the page's inserts. Item 65 resolved: the dead `forEach` guard is a working `some` in four routes, and a theme submission no longer re-runs the folder loader (1 request → 0, measured). Item 57 re-measured and deferred by the owner: the largest feed in the dev database is 1,355 activities at 13.4 ms.

**Status at 1 Nov 2026 (item 45):** 47 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 46, 47, 51, 57, 59, 64, 65). Item 45 resolved: an upload no longer reloads the folder. Each new row comes back with its create request and the page inserts it in place; on a 30-file upload whose rows landed up to 1.9 s apart, folder reloads went 14 → 0. A page that can't show a row for certain (a filter, a row past the loaded page, another route) reloads once when the batch ends. Items 64 and 65, found on the way: "folders first" puts files first, and a `shouldRevalidate` guard does nothing.

**Status at 1 Nov 2026 (item 63):** 46 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 9 new and open (19, 20, 22, 45–47, 51, 57, 59). Item 63 resolved (`bacb903`): `GET /api/collections` and `GET /api/subscription` parse their payload through an output schema before sending it, as `/api/quota` does, so bytes go out as numbers; both answered 500 and now answer 200, measured.

**Status at 1 Nov 2026 (items 62 and 63):** 45 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 45–47, 51, 57, 59, 63). Item 62 resolved (`da59fdd`): every API route reads the session through `authMiddleware`, and a guard fails any new one that doesn't, unless it is named with its reason. Anonymous requests now get one answer everywhere, a redirect to `/auth/sign-in` (collections sent them to a misspelt `/auth/signin`). Item 63, found while checking it and present before it: `GET /api/collections` and `GET /api/subscription` answer 500, because their payload holds a `BigInt` that the resource route can't serialize.

**Status at 1 Nov 2026 (items 61 and 62):** 44 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 45–47, 51, 57, 59, 62). Item 61, resolved the day it was found: `/api/permissions` called the permission helpers with no caller, so any signed-in user could list who has access to any item (full user rows) and grant themselves write or owner on it. Listing now needs read access and managing needs write (owner to hand out owner); a stranger gets 403 on both, measured against the dev server. Item 62, open: 19 more API routes still call `getSession` themselves.

**Status at 1 Nov 2026 (item 10 partly done):** counts unchanged. Keyboard users can open a card or a list row (Tab, Enter), phones have a menu button, and the audio seek bar takes the keyboard. Testing found two bugs on the way and fixed them: the sidebar trigger toggled the phone sheet from the desktop state, so it stayed shut, and every phone-width load threw a hydration error.

**Status at 1 Nov 2026 (item 48):** 43 resolved · 1 resolved in code, rollout step unconfirmed (2) · 3 partly done (10, 16, 17) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 9 new and open (19, 20, 22, 45–47, 51, 57, 59). Item 48: a malformed request to any route answers 400 instead of 500, through one helper in every handler.

**Status at 1 Nov 2026 (items 49 and 50):** 42 resolved · 1 resolved in code, rollout step unconfirmed (2) · 4 partly done (10, 16, 17, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 9 new and open (19, 20, 22, 45–47, 51, 57, 59). Item 49: the server starts the size rollup as it loads, so deltas a stopped process left pending no longer wait for the next upload. Item 50: a live-DB test fails if `Folder_itemId_fkey` stops being deferred, checked against a rolled-back `NOT DEFERRABLE`.

**Status at 1 Nov 2026 (items 23 and 37):** 40 resolved · 1 resolved in code, rollout step unconfirmed (2) · 4 partly done (10, 16, 17, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 11 new and open (19, 20, 22, 45–47, 49–51, 57, 59). Item 23: the last route that queried Prisma itself (`workspace.tsx`) goes through `getWorkspaceOverview`, which also stops a non-member telling real workspace ids from unknown ones. Item 37: the `.ts` re-sniff on complete is gone; nothing read its answer and no row existed yet to store it on.

**Status at 1 Nov 2026 (item 60):** 38 resolved · 1 resolved in code, rollout step unconfirmed (2) · 5 partly done (10, 16, 17, 23, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 12 new and open (19, 20, 22, 37, 45–47, 49–51, 57, 59). Item 58's refusal of a filed key also refused every same-name upload, which a versions feature and the duplicates comparison both need. Each upload now has its own object (`<root>/<itemId>/<name>`), and the folders it named live in `File.uploadPath`; same-name uploads are separate items again, each with its own bytes. Item 60, found on the way and resolved: a copy points at its original's object, and permanently deleting the original deleted the copy's bytes.

**Status at 31 Oct 2026 (items 58–59):** 37 resolved · 1 resolved in code, rollout step unconfirmed (2) · 5 partly done (10, 16, 17, 23, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 12 new and open (19, 20, 22, 37, 45–47, 49–51, 57, 59). An upload was charged the size the client claimed: claiming 0 stored three 10 MB files for free (measured). Item 58 resolved: the charge is the stored object's size, read from storage, and an upload onto a name already filed in its folder is refused before any bytes move, because it swapped the bytes behind the filed row while its size stayed. Item 59, open: bytes uploaded and never filed are charged to no one, and rows filed before the fix keep their claimed size.

**Status at 31 Oct 2026 (items 55–57):** 36 resolved · 1 resolved in code, rollout step unconfirmed (2) · 5 partly done (10, 16, 17, 23, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 11 new and open (19, 20, 22, 37, 45–47, 49–51, 57). Re-running the upload call audit answered its oldest open question: one `/stash` reload read 3,353,317 rows, 96% of it the activity feed building its nested select for all 8,798 of the user's activities before keeping 12. Item 55 resolved the same day: the feed and the favorites list are one statement each that picks its rows before joining, and `Item` has an `ownerId` index. One reload now reads 134,249 rows in 408 ms, against 905 ms before. Item 57, from item 55, is open: a large user's or workspace's feed still sorts its whole history, which only a schema change would remove. Separately, full-suite runs found item 56, resolved: a test-cleanup deadlock that failed 3 of 8 local runs.

**Status at 31 Oct 2026 (item 4 resolved):** 34 resolved · 1 resolved in code, rollout step unconfirmed (2) · 5 partly done (10, 16, 17, 23, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 37, 45–47, 49–51). Item 4 resolved without a new package (`92ad800`): `app/.server/log.ts` writes each line as JSON to stdout (Fly keeps the stream), adds it as a Vinktar breadcrumb so an error carries its request's trail, and raises `warn`/`error` as Vinktar issues. Every line and error carries a request id (Fly's `Fly-Request-Id`, else a fresh one). All 25 `console.error`/`console.warn` calls and the 3 real `console.log` calls in `app/.server` moved to it; one, a dump of a file's audio tags, was deleted.

**Status at 31 Oct 2026 (item 4 updated):** counts unchanged; item 4 stays partly done. Vinktar now sees what the app does, not only its errors: 61 server events, one per completed user action plus each upload and indexing phase (`9f4cf1e`), pageviews named by route, and every slow (over 1 s) or failed request by route pattern (`a836add`). Properties carry shape only, never names, keys or text. Still open in item 4: a JSON logger with a request id.

**Status at 31 Oct 2026 (item 53 resolved):** 33 resolved · 1 resolved in code, rollout step unconfirmed (2) · 6 partly done (4, 10, 16, 17, 23, 48) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 37, 45–47, 49–51). Item 53 resolved: the metadata that trailed an upload was waiting in Chrome for one of dev's six HTTP/1.1 connections, not on the server (p50 7.0 s waiting, 229 ms on the server). The upload's own calls now go at `priority: 'low'`; on a 660-file upload, metadata saves landed by the last row went from 49 to 630, and the last landed 0.3 s after it instead of 6.9 s, with no slower upload.

**Status at 31 Oct 2026 (item 54 resolved):** 32 resolved · 1 resolved in code, rollout step unconfirmed (2) · 7 partly done (4, 10, 16, 17, 23, 48, 53) · 2 declined (15, 44) · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 37, 45–47, 49–51). Item 54 resolved: scanned PDFs are read by PaddleOCR PP-OCRv6 (Baidu's official ONNX, 31 MB) in a dedicated worker, and GLM-OCR (623 MB) only re-reads a page below 0.89 confidence, for Hebrew, which PP-OCR can't read. The same real 12-page scan took about 28 minutes with GLM-OCR and takes 12.4 s, with 0 main-thread long tasks. A GPU reset no longer breaks AI work for the rest of the tab: cached models drop themselves and the OCR worker restarts. Open from it: the threshold has not met a real Hebrew scan, and a page that falls back to GLM-OCR can still hang this GPU.

**Status at 30 Oct 2026:** 29 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 3 declined · 2 open from the audit (12, 13) · 4 new and open (19, 20, 22, 37). Item 44 declined, measured: each of the three access checks per file is one statement of about 3 ms and two are deliberate, and merging complete with create would save one request and 0.16–0.39 s per file but not a batch's time, for a 1–2 day rewrite of the upload machines.

**Status at 31 Oct 2026 (item 53 partly done):** an upload's metadata no longer waits behind embeddings and OCR. Metadata, vectors and OCR are three machines, and the GPU work waits until uploads are idle. On the 655-file upload every metadata save landed by 256 s (273 by 399 s before, still running) and every markdown and image facet was saved. It still trails a large upload by about 107 s while the server is busy, so item 53 stays open.

**Status at 31 Oct 2026 (items 53–54 registered):** uploads are fast, but many lose their metadata. Facets are written only by the in-tab indexing queue, where each file waits behind every earlier file's embeddings and OCR. A full reload or a closed tab before the queue drains leaves the rest with none: 0 of 30 camera JPEGs in one batch, and 15 of 16 after a reload in another. Item 53 splits the work into metadata (right after `itemCreated`), embedding and OCR machines, the last two deferred until uploads are idle. Item 54 is a re-survey of OCR models and a speed pass.

**Status at 31 Oct 2026 (item 52 resolved):** the upload panel mounts only the rows in view and the runner has no per-file components (`999b5a1`). The same 650-file upload went 233 → 90 s after `ec4b521`'s 698 → 233 s, with main-thread blocking at 0% of it, from 70% at the start of the day; rows per minute no longer fall as the batch grows. Isolating the per-file subscriptions was measured first and changed nothing, so it was reverted. Item 45 stays open.

**Status at 31 Oct 2026 (item 52 partly done):** the upload panel's rows no longer run framer-motion's layout animation (`ec4b521`). The same 650-file upload took 243 s instead of 698 s, with main-thread blocking at 38% of it instead of 70%, and the folder reloaded 9 times instead of 139 (rows now outrun the 700 ms debounce; item 45's mechanism is unchanged). Blocking still grows as the batch does, so item 52 stays open.

**Status at 31 Oct 2026 (item 45 measured):** item 45 reranked 12 → 28 (High) on measurements. Two runs of the 650-file `app/` upload made 146 and 139 full folder reloads, one per 4.6 files, with a reload in flight 27–28% of the upload, each one sending the folder back to its first page. The 700 ms debounce can't merge rows that arrive 1.1 s apart, and the indexing revalidate adds 33–47 more. The same runs found item 52: the main thread spends 99% of the upload in long animation frames, and rows per minute fall from about 150 to about 35 as the batch grows.

**Status at 30 Oct 2026 (late night, items 49–51):** an external critique of item 42 was checked against the code. Three gaps it pointed at are registered, all open and unmeasured: nothing applies the size log when a server starts (49), no test guards the deferred `Folder_itemId_fkey` (50), and one long row lock stalls the size rollup for every user (51). Its other claims didn't hold. Its fixes for the idle/busy split (log every upload, a statement-level trigger) are the dead ends measured in items 42 and 8. Its rollup fix (merge deltas, write each ancestor once) is what `apply_item_size_deltas()` already does. The log can't drift after a crash: a delta commits in the upload's own statement.

**Status at 30 Oct 2026 (late night, item 48):** item 48 registered and partly done: a malformed `POST /api/items` answered 500, now 400 (measured 3 of 3 intents; 5 new route tests); about 25 more handlers parse before any `try`.

**Status at 30 Oct 2026 (night, after item 42):** 30 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined (44) · 2 open from the audit (12, 13) · 7 new and open (19, 20, 22, 37, 45–47). Item 42 resolved (migrations `20261030140000_upload_size_delta_log`, `20261030160000_upload_size_inline_when_idle`), measured: an upload cascades at once while the database is idle and goes through a size log applied by one rollup at a time while it is busy. 32 uploaders into one shared folder 2,017 → 8,334 files/s, p95 52 → 5.8 ms, lock waiters 20.7 → 0.06, ancestor writes 100,512 → 2,821; one uploader unchanged (0 deltas logged, size work 757 ms vs 615 ms). Items 45–47 are its follow-ups.

**Status at 30 Oct 2026 (after item 43):** 29 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 2 declined · 2 open from the audit (12, 13) · 5 new and open (19, 20, 22, 37, 44). Item 43 resolved (`5155d96`, `0828f99`, `d7592ff`), measured: a file whose row lands after the reload's debounce now shows in the grid without a manual reload (0 → 6 of 6), the layout no longer queries workspaces on every navigation (20 → 0 per 20), and a thumbnail call checks access in one statement (3 → 1).

**Status at 30 Oct 2026 (after item 42):** 28 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 2 declined · 2 open from the audit (12, 13) · 6 new and open (19, 20, 22, 37, 43, 44). Item 42 declined: since `265c9d6` an upload's ancestor and quota locks last one statement, not the whole upload, so the 3–5 day rollup redesign waits for a measured symptom. This was read from the code; lock waits were not measured.

**Status at 26 Oct 2026 (after item 41):** 28 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 7 new and open (19, 20, 22, 37, 42–44). Item 41 resolved (`12e3f74`): the upload manager no longer spawns a quota actor that nothing talked to, and three revalidation checks that could never match are gone.

**Status at 26 Oct 2026 (after item 40):** 27 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 8 new and open (19, 20, 22, 37, 41–44). Item 40 resolved (`51ca00d`): a file with nothing to save sends no metadata request, and each facet write is one statement that concurrent saves can't break.

**Status at 26 Oct 2026 (after item 39):** 26 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 9 new and open (19, 20, 22, 37, 40–44). Item 39 resolved (`3ddbf90`): part URLs are signed 100 at a time and the first 100 arrive with the create answer; a 100 MB upload makes 10 requests to our server instead of 30.

**Status at 26 Oct 2026 (later):** 25 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 10 new and open (19, 20, 22, 37, 39–44). Item 38 resolved (`78a63f3`): the upload limit is 100 in the code as well as in what runs.

**Status at 26 Oct 2026:** 24 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 11 new and open (19, 20, 22, 37–44). Item 36 resolved (`265c9d6`, the folder tree resolved once per upload). Item 30 resolved (`074c06e`): the signed cookies read `SESSION_SECRET`, and production refuses to boot without it.

**Status at 25 Oct 2026 (late night):** 21 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 14 new and open (19, 20, 22, 30, 35–44). Items 33 (`8a79e89`) and 34 (`8ac03d9`) resolved: a cancelled or failed upload aborts its multipart upload, and a 4xx other than 429 fails on the first answer. Item 35 resolved and measured (5-minute encrypted cookie cache; session reads per upload 12 → 0, and 1 when the cookie has expired); item 36 waits on a measured folder upload. Counts: 22 resolved · 1 resolved in code, rollout step unconfirmed (2) · 13 new and open (19, 20, 22, 30, 36–44).

**Status at 25 Oct 2026 (night):** 19 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 16 new and open (19, 20, 22, 30, 33–44). Item 32 resolved (`41f2efe`): the three search-index writes need `write` on the item and a refusal is a 403.

**Status at 25 Oct 2026 (end of day):** 18 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 17 new and open (19, 20, 22, 30, 32–44). Item 31 resolved: PR #26 merged as `059d0aa`, CI green. The upload audit was re-run with real 10 MB and 100 MB files as the baseline for items 32–44 (see items 35 and 39).

**Status at 25 Oct 2026 (later):** 17 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 18 new and open (19, 20, 22, 30, 31–44). Item 31's fix is on PR #26, rebased onto `main` with CI green, not merged.

**Status at 25 Oct 2026:** 17 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 4 new and open (19, 20, 22, 30). Since 23 Oct: item 29 added as resolved (fixed 3 Oct), item 30 added as open.

**Status at 23 Oct 2026:** 16 resolved · 1 resolved in code, rollout step unconfirmed · 5 partly done · 1 declined · 2 open from the audit (12, 13) · 3 new and open (19, 20, 22). Since 8 Oct: items 21 and 24 resolved (9 Oct), item 4 partly done (Vinktar, 10 Oct), items 27 and 28 found and resolved (23 Oct).

**Status at 8 Oct 2026 (end of day):** 14 resolved · 1 resolved in code, rollout step unconfirmed · 4 partly done · 1 declined · 3 open from the audit · 3 new and open. Item 18 was resolved the same day it was found (`2fc9d4d`), with e2e coverage in `9081555`. Item 23 was done for every personal route, which turned up two more: item 25 (share-link actions had no access check, fixed the same day) and item 26 (expired and revoked grants still counted, fixed the same day). (Earlier on 8 Oct: 9 resolved · 7 new and open.) (At 2 Oct: 8 resolved · 1 in code · 2 partly · 1 declined · 5 open.) Item 8 had a follow-up pass on 2 Oct; what it found is fixed, apart from delete waiting on S3. Each item's details end with a dated **Status** line naming the commits; [Changes since the audit](#changes-since-the-audit) lists them by date.

### What's left, in priority order

*Updated 27 Dec (items 31–44 added 25 Oct, 45–57 on 30–31 Oct, 58–63 on 31 Oct–1 Nov, 64–77 on 1–8 Nov, 78–81 on 9 Nov, 82–93 on 12 Nov, 94–102 on 22 Nov, 103 on 2 Dec, 104–109 on 8 Dec, 110–111 on 13 Dec, 112 on 19 Dec, 113–119 on 27 Dec). Listed in the order items were added; new items are marked **new**.*

| # | Item | Score | What remains | Blocked on |
|---|------|-------|--------------|------------|
| 18 | ~~`/api/quota` trusts the client~~ | 50 | Resolved 2026-10-08: route is read-only, upload charged in `createUploadedItem` | — |
| 25 | ~~Share-link actions had no access check~~ | 40 | Resolved 2026-10-08: every action takes the acting user and checks it | — |
| 27 | ~~Favorites skipped the access check~~ | 40 | Resolved 2026-10-23: favoriting and the Favorites list need read access; duplicates handled | — |
| 29 | ~~Trash listed every user's trashed items~~ | 40 | Resolved 2026-10-03 (recorded 25 Oct): the Trash query always filters by the signed-in owner | — |
| 26 | ~~`hasItemPermission` counts revoked and expired grants~~ | 35 | Resolved 2026-10-08: every access check counts only live grants | — |
| 31 | ~~Uploads can go past the storage total~~ | 35 | Resolved 2026-10-25: PR #26 merged as `059d0aa`; a charge past the total is a 507 and rolls back the row | — |
| 2 | Deploy path | 32 | The first real `fly deploy` and its release migration | Creating the Fly app and setting secrets |
| 32 | ~~Search-index writes skip the ownership check~~ | 32 | Resolved 2026-10-25 (`41f2efe`): all three writes check `write` on the item; a refusal is a 403 | — |
| 4 | ~~Error tracking and logging~~ | 28 | Resolved 2026-10-31: Vinktar errors, 61 server events, route timing, and `log` (JSON to stdout, breadcrumbs, issues for warn/error) with a request id | — |
| 28 | ~~Form and search decoders mangle typed text~~ | 25 | Resolved 2026-10-23: values decoded once, typed text kept as text, bad input is a 400 | — |
| 19 | **new** Stripe webhook is a stub | 24 | All four event handlers. Deferred 2026-11-01: private development, no public service yet | Deferred by the owner until paid plans go live |
| 20 | ~~Playwright specs don't run in CI~~ | 24 | Resolved 2026-11-01 (`85f85b9`, `461f7e8`): an `e2e` job runs all 8 specs on every push against a throwaway Postgres and real Tigris (65 passed, 4–6 min); teardown deletes the E2E bucket; the navigation flake fixed | — |
| 10 | Accessibility and responsive UI | 21 | Keyboard on cards and rows, phone navigation and the seek bar done 1 Nov; icon buttons named and the header made responsive 12 Nov (`3c34084`, `ee6d1d8`..`842682d`). Left: a browser check that the item panel no longer covers the file (docked from 768px in the code, 25 Dec) | — |
| 22 | ~~Open decisions in upload and onboarding~~ | 20 | Resolved 2026-11-01 (`7e2e9c1`, `36eff9f`): a failed onboarding runs again on the next session read, every step reusing what the failed run made (red 4 of 18 → green 20 of 20); workspace uploads moved to item 17 | — |
| 30 | ~~Signed cookies fall back to the secret `'secret'`~~ | 20 | Resolved 2026-10-26 (`074c06e`): production refuses to boot without `SESSION_SECRET`; set the Fly secret before the next deploy | — |
| 33 | ~~Cancelled uploads leave parts in S3~~ | 20 | Resolved 2026-10-25 (`8a79e89`, `e4aeb0e`): cancel, retry exhaustion and a failed complete all abort the multipart upload | — |
| 34 | ~~Upload requests retry 4xx answers~~ | 20 | Resolved 2026-10-25 (`8ac03d9`): a 4xx other than 429 fails on the first answer | — |
| 35 | ~~A session lookup on every request~~ | 20 | Resolved 2026-10-25: 5-minute encrypted cookie cache, refreshed by the page and upload routes; session reads per upload 12 → 0–1, measured | — |
| 21 | ~~Embedding backfill runs in every tab~~ | 18 | Resolved 2026-10-09: model in a worker (main-thread blocking 1,279 → 0 ms, measured), one tab via a Web Lock | — |
| 12 | ~~Linter~~ | 16 | Resolved 2026-11-12: ESLint + typescript-eslint, `as any` banned, `pnpm lint` in CI | — |
| 13 | **new** Tests where the risk is | 16 | The rest of `quota-actions`; routes and components (`item-actions` create, move and copy covered 12 Nov) | — |
| 23 | ~~Prisma calls in route modules~~ | 16 | Resolved 2026-11-01: `workspace.tsx` calls `getWorkspaceOverview`; the guard test has no exceptions left | — |
| 24 | ~~Slow first page load~~ | 15 | Resolved 2026-10-09: server dependencies bundled; first page 4–15 s → ~1 s here, first request 1.6 → 0.57 s on Linux (CI) | — |
| 36 | ~~Folder path resolved again for every file~~ | 15 | Resolved 2026-10-26: tree resolved once per batch, each file row one statement; 639-file upload 11,600 → 1,284 statements, 1,824 → 1 locks, measured | — |
| 37 | ~~The `.ts` sniff's result is thrown away~~ | 15 | Resolved 2026-11-01: the S3 read dropped; the client's sniff before upload stays | — |
| 38 | ~~Which upload concurrency limit applies is unknown~~ | 15 | Resolved 2026-10-26 (`78a63f3`): 100, measured; the code now says 100 too | — |
| 16 | Overlapping UI primitives | 12 | 5 `@radix-ui/*` importers; one global stylesheet left (25 Dec) | — |
| 17 | Unfinished migrations | 12 | Workspace stubs, unregistered `workspaces/create.tsx`, duplicate flat/nested API routes; an upload into a workspace folder must belong to the workspace (decided 27 Dec 2026, from item 22) | Deferred to after personal-first (TASKS.md, 4 Oct) |
| 39 | ~~One presign request per part~~ | 12 | Resolved 2026-10-26 (`3ddbf90`): part URLs signed 100 at a time, the first 100 in the create answer; 100 MB upload 30 → 10 requests to our server, measured | — |
| 40 | ~~Media-metadata writes do extra work~~ | 10 | Resolved 2026-10-26 (`51ca00d`): a file with nothing to save sends no POST; one upsert per facet; 2 → 1 statements per save, 7 of 8 racing first saves refused → 0, measured | — |
| 41 | ~~Dead upload branches~~ | 10 | Resolved 2026-10-26 (`12e3f74`): the 3 unreachable `shouldRevalidate` checks deleted, the quota machine no longer spawned (file kept); actors per upload manager 6 → 5, measured | — |
| 42 | ~~Size rollup locks every ancestor row~~ | 10 | Resolved 2026-10-30: busy uploads go through a size log applied by one rollup at a time; 32 uploaders into one shared folder 2,017 → 8,334 files/s, lock waiters 20.7 → 0.06, one uploader unchanged, measured | — |
| 43 | ~~Revalidation and thumbnail query overhead~~ | 9 | Resolved 2026-10-30 (`5155d96`, `0828f99`, `d7592ff`): late rows no longer lost from the grid (0 → 6 of 6), workspace scans per 20 navigations 20 → 0, access statements per uploaded image 9 → 3, measured | — |
| 44 | ~~Separate complete and create requests~~ | 9 | Declined 2026-10-30: each access check is 1 statement (~3 ms) and two of the three are deliberate; merging saves 1 request and 0.16–0.39 s per file, not a batch's time, for a 1–2 day rewrite (measured); reopen if per-file latency becomes a complaint | — |
| 45 | ~~An upload reloads the whole folder every ~5 files~~ | 28 | Resolved 2026-11-01: the create request answers with the listing row and the page inserts it; 30 slow rows 14 reloads → 0, measured; one reload at batch end only for a row the page can't place | — |
| 46 | ~~Session cookie expiring mid-upload~~ | 15 | Declined 2026-11-22: at 100 concurrent uploads (114 real files, 733 s) each of 2 expiries did 1 lookup (8–10 ms); worst seen stays 5 lookups / 31 ms per 5 minutes on small files, so a `get-session` timer isn't worth it (measured); reopen if session reads become a measured cost | — |
| 47 | ~~Per-file shared rows left on the upload path~~ | 12 | Resolved 2026-11-06: a drive pays for what is on it, and the charge and child count take item 42's log under load; 32 uploaders on one drive 547 → about 2,150 files/s, lock waiters 29 → 0.05, limit exact (1,600 of 3,200), measured | — |
| 48 | ~~A malformed request answers 500 instead of 400~~ | 16 | Resolved 2026-11-01: every route's parser goes through `rethrowAsResponse` / `parseOrRespond`; 33 red→green route cases | — |
| 49 | ~~Nothing applies the size log when a server starts~~ | 15 | Resolved 2026-11-01: `server/app.ts` starts the rollup loop as it loads (at boot in production) | — |
| 50 | ~~No test guards the deferred `Folder_itemId_fkey`~~ | 20 | Resolved 2026-11-01: `item-delete-objects.test.ts` fails if the constraint is no longer deferred | — |
| 51 | ~~One held row lock stalls the size rollup for every user~~ | 12 | Resolved 2026-11-07 (`d3a241f`): trash and restore write each folder once and restore can't go quadratic; restore of 20,000 files 122 → about 3 s, trash of 50,000 failed → 6.6–6.9 s, rollup timeouts 395–850 → 0, measured | — |
| 52 | ~~The main thread is saturated for the whole upload~~ | 24 | Resolved 2026-10-31 (`ec4b521`, `999b5a1`): no layout animation, only visible upload rows mounted, no per-file watchers; 650-file upload 698 → 90 s, main-thread blocking 70% → 0%, measured | — |
| 53 | ~~An upload's metadata waits behind its embeddings and is lost on reload~~ | 24 | Resolved 2026-10-31: metadata split from embeddings and OCR (all 655 saves by 256 s instead of 273 by 399 s), and the trailing lag was Chrome's six HTTP/1.1 sockets, not the server; upload calls at `priority: 'low'` took saves landed by the last row from 49 to 630 of 660 | — |
| 54 | ~~OCR is slow, and its models haven't been re-surveyed~~ | 15 | Resolved 2026-10-31: PaddleOCR PP-OCRv6 (31 MB, in a worker) by default, GLM-OCR only for pages below 0.89 confidence (Tesseract since 2 Dec, item 103); 12-page scan about 28 min → 12.4 s, measured | — |
| 55 | ~~A `/stash` reload reads millions of rows~~ | 28 | Resolved 2026-10-31 (`92e06a7`, `c3e0833`, `158b98b`): feed and favorites filter before they join, `Item(ownerId)` index; one reload 3,353,317 → 134,249 rows, 905 → 408 ms, measured | — |
| 56 | ~~Test cleanup deadlocks with a parallel size rollup~~ | 20 | Resolved 2026-10-31 (`ed9349b`): the wipe drops the user's pending size deltas first, under the rollup lock; full runs failing 3 of 8 → 0 of 12, measured | — |
| 57 | **new** A large user's activity feed sorts its whole history | 8 | 16.7 ms and 46,207 rows for 8,798 activities; owner, workspace and time copied onto `Activity`, indexed for both the personal and the workspace feed, would read only `limit` rows (schema change, owner's approval). Deferred 2026-11-01: the largest feed in the dev database now is 1,355 activities at 13.4 ms, measured | Deferred by the owner until a feed grows |
| 58 | ~~An upload is charged the size the client claims~~ | 32 | Resolved 2026-10-31 (`7383976`, `6029219`, `0564240`, `ebfd3da`): charged from a HEAD of the stored object, and every upload has its own object key, so none can be written over; a forged size 0 now charges 10,000,000 of 10,000,000 bytes, +90 ms per create, measured | — |
| 59 | ~~Bytes no row pays for~~ | 15 | Resolved 2026-11-19: no production backfill needed (owner). Sweep scheduled 2026-11-12 (`f65d82c`): production runs the orphan sweep every 6 h, so an upload never filed is deleted after 24 h. Backfill: `scripts/backfill-file-sizes.ts` (dry run by default); the dev dry run found 0 rows to size (925 match their object, 42 are test fixtures in deleted buckets) and the 3 known rows are not in the dev database. `--apply` ran on dev 12 Nov with the owner's go-ahead: 0 rows sized, 0 bytes, 0 failures. The owner ruled out a production run on 19 Nov | — |
| 60 | ~~Deleting a file deletes its copies' bytes~~ | 32 | Resolved 2026-11-01 (`ebfd3da`): an object is deleted only with the last `File` row that names it; red test first | — |
| 61 | ~~`/api/permissions` had no access check~~ | 50 | Resolved 2026-11-01: listing needs read access, granting, revoking and expiring need write (owner to grant owner); a stranger gets 403, measured; users trimmed to id, name, email, image | — |
| 62 | ~~19 API routes read the session themselves~~ | 16 | Resolved 2026-11-01 (`da59fdd`): 18 moved onto `authMiddleware`, `metrics` kept as a named exception; the guard covers every `api/*.ts`, checked red | — |
| 63 | ~~Two GET routes answer 500 on a `BigInt`~~ | 12 | Resolved 2026-11-01 (`bacb903`): both loaders parse their payload through an output schema (`collectionsLoaderOutput`, `subscriptionLoaderOutput`), as `/api/quota` does; 500 → 200, measured | — |
| 64 | ~~"Folders first" lists files first~~ | 15 | Resolved 2026-11-01: `type asc` in both `getFolderContent` queries and in the page's inserts; a folder upload's card now lists first, measured | — |
| 65 | ~~A `shouldRevalidate` guard that does nothing~~ | 10 | Resolved 2026-11-01: `some(...)` in the four routes that had the dead `forEach`; a theme submission re-ran the folder loader once, now 0 requests, measured | — |
| 66 | ~~An upload into a folder being trashed stays live inside it~~ | 24 | Resolved 2026-11-07 (`bfbaa75`): uploads hold their folder `FOR KEY SHARE` and trash locks its folders `FOR UPDATE` before it walks; a live file in a trashed folder 6 of 6 runs → 0 of 6, trash +3–8 ms on 20,000 files (0.2–0.3%), measured | — |
| 67 | ~~Creating, moving or copying into a trashed folder is accepted~~ | 16 | Resolved 2026-11-08 (`43a5dd5`): each writer reads its destination `FOR KEY SHARE` in its transaction and answers 404 for a folder in trash; accepted 4 of 4 → refused 6 of 6 (copy included); `copyItem`, which failed on every call, rewritten; create +0.25 ms, move +0.75 ms at p50, measured | — |
| 68 | ~~A folder copy writes row by row~~ | 12 | Resolved 2026-11-12 (`b2d3375`): 26 statements for any size; 1,000 files 5.09 s → 0.35 s, 5,000 files 37.5 s → 1.8 s; the largest copy inside the 5 s timeout ~950 → ~10,000 files. Thumbnails for a copy still undecided | — |
| 69 | ~~A move out of a folder being trashed hides the item~~ | 16 | Resolved 2026-11-08 (`220203b`): a move holds the folders its items leave `FOR KEY SHARE` and refuses a trashed item; trashed item moved into a live folder 2 of 2 → refused, move-first deadlock 1 of 1 → item live in its new folder, measured | — |
| 70 | ~~A copy into its own subtree never finishes~~ | 20 | Resolved 2026-11-08 (`f47fa34`): `copyItem` walks up from the destination and answers 400 when it meets the source; timed out at 5 s → 400 in under 1 s for the folder, a child and a grandchild, nothing written, measured | — |
| 71 | ~~Two copies can both pass on the same free space~~ | 20 | Resolved 2026-11-08 (`f47fa34`): the copy's charge checks the free space in its own UPDATE (`withinTotal`); two 40-byte copies against 60 bytes both charged → one refused 507, measured | — |
| 72 | ~~Trash and a folder upload may lock folders in opposite orders~~ | 12 | Resolved 2026-11-09 (`10f58f9`): reproduced (a subfolder sorting before its root: trash failed `40P01`); the tree now locks root and found folders in one statement in id order and re-reads them; resolve time within noise | — |
| 73 | ~~Trash's folder lock stops on an equal count, not an equal set~~ | 15 | Resolved 2026-11-09 (`1941759`): the passes compare sorted id lists; a create into a folder made under one that moved in during pass 1 was accepted → 404, reproduced with held transactions; lock +2.5–3.3% at p50 on 2,051 folders | — |
| 74 | ~~Move and copy say a destination is in trash before checking access~~ | 15 | Resolved 2026-11-09 (`1941759`): `write` is checked first; a caller with no access got 404 for a folder in trash → 403, as for a live one; move/copy p50 unchanged within noise | — |
| 75 | ~~A copy joins the source's workspace, not the destination's~~ | 10 | Resolved 2026-11-09 (`1941759`): the copy takes the destination folder's `workspaceId`; a workspace file copied into a personal folder kept the workspace → none | — |
| 76 | ~~The trashed-destination tests cover only trash first~~ | 15 | Resolved 2026-11-09 (`1941759`): writer-first tests for `createFolder`, `moveItems` and `copyItem`; the trash waits for the writer and trashes what it wrote | — |
| 77 | ~~A move may accept a folder's grandchild as its target~~ | 30 | Resolved 2026-11-08 (`a917e36`): `moveItems` walks up from the target once per call and refuses any moved folder on that path; a move into a grandchild or 5 levels down accepted (loop made) → refused, nothing written, measured | — |
| 78 | ~~A dropped folder is filed flat into the destination~~ | 35 | Resolved 2026-11-09 (`063e006`): `withEntryPath` gives a dropped file its `entry.fullPath` as `webkitRelativePath`, so `addBatch` builds its folders; 3 unit tests; a real drop not checked in the browser | — |
| 79 | ~~A freed upload slot goes to a file that already holds one~~ | 25 | Resolved 2026-11-09 (`0fb542a`): the refill skips files already in `queues.active`; the new test fails on the old filter; files in flight during a real drop not measured | — |
| 80 | ~~Home suggestions list files that were only just uploaded~~ | 16 | Resolved 2026-11-09 (`c311f5d`): an owned item needs an open or a later edit, a shared one a live grant from another user; 0 fresh uploads in 2 users' results on the dev DB. Owner, 10 Nov: edits count | — |
| 81 | ~~The rollup start test can time out in a full parallel run~~ | 12 | Resolved 2026-11-12 (`78fd5ad`): import measured 363–593 ms alone, 724 ms in a full run, 1,735–2,490 ms beside 16 CPU-bound processes; the test's timeout is 20 s with that reason; the 9 Nov timeout didn't recur | — |
| 82 | ~~Anyone could pin any item and read it back~~ | 40 | Resolved 2026-11-12 (`b3736c3`): a pin needs read access; the list shows only items still readable and not in trash; 3 tests, red first | — |
| 83 | ~~Anyone could list any item's invitations~~ | 40 | Resolved 2026-11-12 (`10a30ce`): listing needs share-manage access (owner or live write); stranger, reader and expired writer get 403, red first | — |
| 84 | ~~Copy and move answer 401 or 500 when they refuse~~ | 15 | Resolved 2026-11-15 (`79f7e06`): no read on the copy source → 403 `FORBIDDEN`; `COPY_ITEM_FAILED` and `MOVE_ITEM_FAILED` → 400; 6 status assertions, red first | — |
| 85 | ~~The workspace gallery ignores its URL filters and lists trashed media~~ | 20 | Resolved 2026-11-12 (`d12f642`): one `AND` of media, URL filters and scope; trash kept out; a member's trashed workspace image listed → not, a name filter ignored → applied, red first | — |
| 86 | ~~A writer can revoke or expire an owner-role grant~~ | 20 | Resolved 2026-11-12 (`9689cd1`): revoking or expiring an `owner` grant needs `owner`; a writer's revoke and expire of a co-owner 'ok' → 403, red first | — |
| 87 | ~~Anyone can create a thumbnail row on any item~~ | 15 | Resolved 2026-11-12 (`515f8aa`): `createThumbnail` takes the user and checks read; no access or no item → 403, no row, red first | — |
| 88 | ~~The thumbnail routes sign URLs for items in trash~~ | 15 | Resolved 2026-11-12 (`2501cef`): the thumbnail reads reach a trashed item only for its owner; a grantee's source, presign, PATCH and create → 403, red first | — |
| 89 | ~~The gallery loader sends storage keys to the browser~~ | 10 | Resolved 2026-11-12 (`26d504b`): `file.key` and `fileKey` dropped; test red first | — |
| 90 | ~~Add-to-collection skips membership, trash and type checks~~ | 15 | Resolved 2026-11-12 (`a2e8f29`): items through `itemAccessSql` and not in trash; the target a live collection (404 otherwise); 4 tests red first | — |
| 91 | ~~The collections page loader scopes collections itself~~ | 10 | Resolved 2026-11-12 (`12df144`): `listCollectionsForUser` owns the scope; behaviour unchanged | — |
| 92 | ~~The personal gallery lists the user's trash on request~~ | 10 | Resolved 2026-11-12 (`d12f642`): trash kept out whatever `?status=` says (with item 85); red first | — |
| 93 | ~~A trash or restore can deadlock with the size cascade and with the rollup~~ | 12 | Resolved 2026-11-12 (`0bcc713`): the folder walk locks ancestors by absolute depth, deepest first (migration `20261112140000`), and trash and restore hold the rollup's advisory lock shared first (`holdRollupOff`); QA's test flipped, 4 of 4 pass | — |
| 94 | ~~Emptying a bucket deletes its rows before checking the bucket, and a lost bucket is never repaired~~ | 32 | Resolved 2026-11-18 (`b1b92f3`, `32eb7f3`): `HeadBucket` before any row is deleted; a missing bucket is recreated at sign-in and its rows repointed in one statement | — |
| 95 | ~~A resumed upload fails, and pause keeps sending~~ | 24 | Resolved 2026-11-22 (`0a9d9f2`): no part handed out past the end after a pause; pause cancels the parts in flight and resume re-sends them; real upload 57/57, 0 PUTs while paused | — |
| 96 | ~~Nothing caps the parts sending at once across files~~ | 20 | Resolved 2026-11-22 (`9643ba9`): 12 part slots shared by all files, first file first; part median 157 → 5.8 s on the same files | — |
| 97 | ~~Every search on the Images page failed~~ | 30 | Resolved 2026-11-21 (`2128ebf`): asks for `RANK_DEPTH` (100), within the route's cap; unit test | — |
| 98 | ~~Untyped audio, video and image files are filed as unknown~~ | 20 | Resolved 2026-11-22 (`e45dd99`): `normalizeFile` types them from the extension; 3 tests, real `.m4a` upload | — |
| 99 | ~~The file viewer's previous/next arrows step onto trashed files~~ | 15 | Resolved 2026-11-13 (`8ec6e63`): siblings filtered to `normal`; DB test | — |
| 100 | ~~Raw SQL compares and stamps `timestamp` columns in local time~~ | 20 | Resolved 2026-11-16 (`773b3d6`, `9ac4296`): share expiry and chunk stamps use UTC now; tests. No sweep of the other `NOW()` sites | — |
| 101 | ~~A NUL character in extracted text stops a file being indexed~~ | 20 | Resolved 2026-11-12 (`11a8aeb`): NULs stripped at the three entry points; tests | — |
| 102 | ~~The embedding worker keeps a failed model load and a lost device~~ | 20 | Resolved 2026-11-15 (`fa2e0e2`): model in `createModelCache`; 3 of 6 new cases red first | — |
| 103 | ~~OCR picks its fallback engine by recognizer confidence, not by language~~ | 16 | Closed 2026-12-03 after measuring: no replacement beat PaddleOCR with the 0.89 fallback; a Hebrew line on an otherwise English page is still missed | — |
| 104 | ~~Select-all can't reach rows that aren't loaded yet~~ | 15 | Closed 2026-12-13 as split: the five phase 1 fixes are items 105–107, 110 and 111; the design is item 108; the throwaway database is item 109 | — |
| 105 | ~~A permanent delete rewrites each folder once per deleted row~~ | 20 | Resolved 2026-11-23 (`4aad7c4`): a statement-level delete rollup writes each folder once; 20,000 files 45–57 → 10.9 s | — |
| 106 | ~~Trash writes its Trash entries through the client~~ | 15 | Resolved 2026-11-23 (`1dff641`): two `INSERT … SELECT`; a first trash of 20,000 items 6.9–8.6 → 4.4–4.5 s | — |
| 107 | ~~A list of more than 21,845 ids overflows Postgres's parameter limit~~ | 25 | Resolved 2026-11-23 (`9a0f34f`): id lists are one `text[]` parameter; a 25,000-id restore and delete finish | — |
| 108 | **new** Select-all has no design past phase 1 | 9 | A simple design, no scope layer, proposed before any code; caps, add-to-collection and the chevron icon to settle | Owner: the proposal |
| 109 | **new** The throwaway database `stashly_p51` is still on the dev server | 10 | Drop it | The owner's word (a DB mutation) |
| 110 | ~~Rename checked no permission~~ | 30 | Resolved 2026-11-23 (`62e5c6a`): rename asserts write on the item first; no access or read only answers 403 | — |
| 111 | ~~A refused move or rename answered 200~~ | 15 | Resolved 2026-11-23 (`85417f5`, `60efb6f`): refusals answer their real 4xx status | — |
| 112 | ~~A move from several folders records one origin for every item~~ | — | Resolved 2026-12-26: `moveItems` records each item's own folder | — |
| 113 | **new** An unknown `?layout=` in Trash answers 500 | 15 | Accept only the four real layouts in `trash.tsx` | — |
| 114 | **new** Some quotas may still count uploads that never got a row | 20 | Count the affected users, then decide whether to recompute their quota from `Item` rows | — |
| 115 | **new** Deleting a folder waits on storage | 20 | Time the storage removal on its own first; a 640-item folder took 20.8 s to delete | — |
| 116 | **new** A real new-account sign-up was never tried with the session cache | 20 | Sign up with a fresh OAuth account and check the bucket and a first upload | — |
| 117 | **new** Old test users and uploads are still in the dev data | 10 | Two PinTest users, five audit uploads, five test folders in Trash, one worktree, two branches | The owner's word |
| 118 | **new** The old home overview is unused code | 10 | Delete `overview-components/` (17 files) | The owner's word |
| 119 | **new** Page loaders repeat their cursor and filter code | 8 | One way to read the cursor, one `parseItemFilters` | Low priority since 9 Oct |
| 120 | **new** SQL that hides itself can still empty a database | 20 | A login that can't drop or empty tables, daily copies of the dev database, no migration on the preview before a yes | The owner's word |
| 121 | ~~A server that just started can lose its first database connection~~ | 15 | Resolved 2026-12-28 (`1553122`): only a second loss in a row is reported; 11 preview deploys with the fix, 0 reports (30 of 86 before) | — |
| 122 | ~~Dropping thousands of files froze the page~~ | 40 | Resolved 2026-12-31 (`54a46b2`): 10,000 picked files held Chrome for 41 s, 171 s at a quarter speed → only Chrome's own listing of them, 0.6–1.2 s and 2.4–3.3 s; first byte 44 → 1.7–2.9 s | — |
| 123 | An upload draws a card for every file in the open folder | 24 | Rows past the first 200 stay behind Load More; built and measured, not on `main` | The owner's yes: it changes what a person sees |
| 124 | **new** A change made while the share window saves may be undone | 16 | Reproduce it with the save's answer held back; then don't let the reload write over switches changed since | — |
| 125 | **new** Word search reads every file's whole text | 18 | Score around the first hit instead of the whole text; measured, not built | The owner's yes: it can change the order of results |
| 126 | ~~An uploaded file's text stayed in memory until the tab closed~~ | 30 | Resolved 2027-01-01 (#95): 10,000 small files, the page's peak 940–1,045 → 504–625 MB; each further 1,000 files left 12 MB behind, now 2 | — |

This register decides. [`TASKS.md`](../TASKS.md) has one line for each open item here and links to it. Older entries that cite TASKS.md mean the task list as it was until 27 Dec 2026; its finished tasks are in [tasks-done.md](tasks-done.md).

## Prioritized register

| # | Item | Type | I | R | E | Priority | Effort | Status |
|---|------|------|---|---|---|----------|--------|--------|
| 1 | ~~No CI: nothing runs typecheck, tests or build automatically~~ | Infrastructure | 4 | 4 | 2 | **32** (High) | 0.5–1 day | Resolved 30 Sep |
| 2 | Deploy path is broken and runs an end-of-life Node | Infrastructure | 3 | 5 | 2 | **32** (High) | 1–2 days | Resolved in code; first `fly deploy` unconfirmed |
| 3 | ~~Two known 500s on ordinary requests~~ | Code | 3 | 3 | 1 | **30** (High) | 0.5 day | Resolved 24 Sep |
| 4 | ~~No error tracking or structured logging~~ | Infrastructure | 3 | 4 | 2 | **28** (High) | 1 day | Resolved 31 Oct |
| 5 | ~~Thumbnails of private files are publicly readable~~ | Architecture | 4 | 5 | 3 | **27** (High) | 3–5 days | Resolved 1 Oct |
| 6 | ~~Unused, unpinned and unmaintained dependencies~~ | Dependency | 2 | 3 | 1 | **25** (High) | 0.5 day | Resolved 1 Oct |
| 7 | ~~The type baseline is stale, and escape hatches are growing~~ | Code | 3 | 3 | 2 | **24** (Medium) | 1–2 days | Resolved 1 Oct |
| 8 | ~~Data-integrity gaps in loaders and deletes~~ | Code | 2 | 4 | 2 | **24** (Medium) | 1–2 days | Resolved 1 Oct |
| 9 | ~~Failed uploads leave S3 bytes and charged quota with no Item~~ | Architecture | 3 | 4 | 3 | **21** (Medium) | 2–3 days | Resolved 2 Oct |
| 10 | UI accessibility and responsive debt | Code | 4 | 3 | 3 | **21** (Medium) | 5–8 days | Partly done (12 Nov) |
| 11 | ~~Generated and personal files in git~~ | Documentation | 2 | 2 | 1 | **20** (Medium) | 0.5 day | Resolved 26 Sep |
| 12 | ~~No linter~~ | Code | 2 | 2 | 2 | **16** (Medium) | 1 day + fixes | Resolved 12 Nov |
| 13 | Tests are missing where the risk is | Test | 4 | 4 | 4 | **16** (Medium) | ongoing, ~2 weeks | New 24 Sep |
| 14 | ~~Two thumbnail orchestrators~~ | Architecture | 3 | 2 | 3 | **15** (Low) | 2–3 days | Resolved 3 Oct |
| 15 | ~~`item-actions.ts` god module~~ | Code | 3 | 2 | 3 | **15** (Low) | 3–5 days, incremental | Declined |
| 16 | Overlapping UI primitives | Code | 2 | 1 | 2 | **12** (Low) | 2–3 days | Partly done |
| 17 | Unfinished migrations left in place | Architecture | 2 | 2 | 3 | **12** (Low) | 2–4 days | Partly done |
| 18 | ~~`/api/quota` lets a signed-in user change their own quota~~ | Code | 5 | 5 | 1 | **50** (High) | 0.5–1.5 days | Resolved 8 Oct |
| 19 | The Stripe webhook acknowledges events and saves nothing | Code | 3 | 5 | 3 | **24** (Medium) | 1–2 days | New 8 Oct |
| 20 | ~~The Playwright specs don't run in CI~~ | Test | 3 | 3 | 2 | **24** (Medium) | 0.5–1 day | Resolved 1 Nov |
| 21 | ~~Embedding backfill loads a WebGPU model on the main thread of every tab~~ | Architecture | 3 | 3 | 3 | **18** (Medium) | 1–2 days | Resolved 9 Oct |
| 22 | ~~Open decisions in the upload and onboarding paths~~ | Architecture | 2 | 3 | 2 | **20** (Medium) | 1 day once decided | Resolved 1 Nov |
| 23 | ~~Prisma calls made directly from route modules~~ | Code | 2 | 2 | 2 | **16** (Medium) | 0.5–1 day | Resolved 1 Nov |
| 24 | ~~Slow first page load (cold document TTFB)~~ | Architecture | 3 | 2 | 3 | **15** (Low) | 1–3 days | Resolved 9 Oct |
| 25 | ~~Share-link actions had no access check~~ | Code | 4 | 4 | 1 | **40** (High) | 0.5 day | Resolved 8 Oct |
| 26 | ~~`hasItemPermission` counts soft-deleted and expired permissions~~ | Code | 4 | 3 | 1 | **35** (High) | 0.5 day | Resolved 8 Oct |
| 27 | ~~Favorites skipped the access check and stacked duplicate rows~~ | Code | 4 | 4 | 1 | **40** (High) | 0.5 day | Resolved 23 Oct |
| 28 | ~~Form and search decoders mangle typed text~~ | Code | 3 | 2 | 1 | **25** (High) | 0.5 day | Resolved 23 Oct |
| 29 | ~~Trash listed every user's trashed items~~ | Code | 4 | 4 | 1 | **40** (High) | 0.5 day | Resolved 3 Oct (recorded 25 Oct) |
| 30 | ~~Signed cookies fall back to the literal secret `'secret'`~~ | Code | 2 | 2 | 1 | **20** (Medium) | 0.5 day | Resolved 26 Oct |
| 31 | ~~Uploads can go past the storage total~~ | Code | 3 | 4 | 1 | **35** (High) | merge | Resolved 25 Oct |
| 32 | ~~Search-index writes skip the ownership check~~ | Code | 3 | 5 | 2 | **32** (High) | 0.5–1 day | Resolved 25 Oct |
| 33 | ~~Cancelled and failed uploads never abort the multipart upload~~ | Infrastructure | 2 | 3 | 2 | **20** (Medium) | 0.5 day | Resolved 25 Oct |
| 34 | ~~Upload requests retry 4xx answers five times~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1–2 h | Resolved 25 Oct |
| 35 | ~~A database session lookup on every request~~ | Architecture | 3 | 2 | 2 | **20** (Medium) | 0.5 day | Resolved 25 Oct |
| 36 | ~~The folder path is resolved again for every file of a folder upload~~ | Architecture | 3 | 2 | 3 | **15** (Low) | 1–2 days | Resolved 26 Oct |
| 37 | ~~The `.ts` sniff reads from S3 and nothing uses the result~~ | Code | 1 | 2 | 1 | **15** (Low) | 1–2 h | Resolved 1 Nov |
| 38 | ~~Which upload concurrency limit applies (10 or 100) is unknown~~ | Documentation | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 26 Oct |
| 39 | ~~One presign request per 5 MiB part~~ | Architecture | 2 | 1 | 2 | **12** (Low) | 0.5–1 day | Resolved 26 Oct |
| 40 | ~~Media-metadata writes do extra work~~ | Code | 1 | 1 | 1 | **10** (Low) | 2 h | Resolved 26 Oct |
| 41 | ~~Dead upload branches~~ | Code | 1 | 1 | 1 | **10** (Low) | 2 h | Resolved 26 Oct |
| 42 | ~~The size rollup locks every ancestor row~~ | Architecture | 2 | 3 | 4 | **10** (Low) | 3–5 days | Resolved 30 Oct |
| 43 | ~~Revalidation and thumbnail query overhead~~ | Architecture | 2 | 1 | 3 | **9** (Low) | 1–2 days | Resolved 30 Oct |
| 44 | ~~Upload complete and item creation are separate requests~~ | Architecture | 2 | 1 | 3 | **9** (Low) | 1–2 days | Declined 30 Oct |
| 45 | ~~An upload reloads the whole folder about once every 5 files~~ | Architecture | 4 | 3 | 2 | **28** (High) | 0.5–1 day | Resolved 1 Nov |
| 46 | ~~A session cookie can expire in the middle of an upload~~ | Architecture | 2 | 1 | 1 | **15** (Low) | 0.5 day | Declined 22 Nov |
| 47 | ~~Per-file shared rows left on the upload path~~ | Architecture | 2 | 2 | 3 | **12** (Low) | 1–2 days | Resolved 6 Nov |
| 48 | ~~A malformed request answers 500 instead of 400 where the parser runs outside `try`~~ | Code | 2 | 2 | 2 | **16** (Medium) | 0.5–1 day | Resolved 1 Nov |
| 49 | ~~Nothing applies the size log when a server starts~~ | Code | 2 | 1 | 1 | **15** (Low) | 0.5 day | Resolved 1 Nov |
| 50 | ~~No test guards the deferred `Folder_itemId_fkey`~~ | Test | 2 | 2 | 1 | **20** (Medium) | 0.5 day | Resolved 1 Nov |
| 51 | ~~One held row lock stalls the size rollup for every user~~ | Architecture | 2 | 2 | 3 | **12** (Low) | 1–2 days | Resolved 7 Nov |
| 52 | ~~The main thread is saturated for the whole upload~~ | Architecture | 4 | 4 | 3 | **24** (Medium) | 2–3 days | Resolved 31 Oct |
| 53 | ~~An upload's metadata waits behind its embeddings and is lost on reload~~ | Architecture | 4 | 4 | 3 | **24** (Medium) | 1–2 days | Resolved 31 Oct |
| 54 | ~~OCR is slow, and its models haven't been re-surveyed~~ | Architecture | 3 | 2 | 3 | **15** (Low) | 2–3 days | Resolved 31 Oct |
| 55 | ~~A `/stash` reload reads millions of rows~~ | Architecture | 4 | 3 | 2 | **28** (High) | 1 day | Resolved 31 Oct |
| 56 | ~~Test cleanup deadlocks with a parallel size rollup~~ | Test | 2 | 2 | 1 | **20** (Medium) | 2 h | Resolved 31 Oct |
| 57 | A large user's activity feed sorts its whole history | Architecture | 2 | 2 | 4 | **8** (Low) | 3–5 days | New 31 Oct |
| 58 | ~~An upload is charged the size the client claims~~ | Code | 4 | 4 | 2 | **32** (High) | 1.5 days | Resolved 31 Oct |
| 59 | ~~Bytes no row pays for~~ | Code | 2 | 3 | 3 | **15** (Low) | 1–2 days | Resolved 19 Nov |
| 60 | ~~Deleting a file deletes its copies' bytes~~ | Code | 4 | 4 | 2 | **32** (High) | 2 h | Resolved 1 Nov |
| 61 | ~~`/api/permissions` had no access check~~ | Code | 5 | 5 | 1 | **50** (High) | 2 h | Resolved 1 Nov |
| 62 | ~~19 API routes read the session themselves~~ | Code | 2 | 2 | 2 | **16** (Medium) | 0.5–1 day | Resolved 1 Nov |
| 63 | ~~Two GET routes answer 500 on a `BigInt`~~ | Code | 2 | 2 | 3 | **12** (Low) | 2 h | Resolved 1 Nov |
| 64 | ~~"Folders first" lists files first~~ | Code | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 1 Nov |
| 65 | ~~A `shouldRevalidate` guard that does nothing~~ | Code | 1 | 1 | 1 | **10** (Low) | 1 h | Resolved 1 Nov |
| 66 | ~~An upload into a folder being trashed stays live inside it~~ | Code | 3 | 3 | 2 | **24** (Medium) | 1 day | Resolved 7 Nov |
| 67 | ~~Creating, moving or copying into a trashed folder is accepted~~ | Code | 2 | 2 | 2 | **16** (Medium) | 1 day | Resolved 8 Nov |
| 68 | ~~A folder copy writes row by row~~ | Code | 2 | 2 | 3 | **12** (Low) | 1–2 days | Resolved 12 Nov |
| 69 | ~~A move out of a folder being trashed hides the item~~ | Code | 2 | 2 | 2 | **16** (Medium) | 2 h | Resolved 8 Nov |
| 70 | ~~A copy into its own subtree never finishes~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 8 Nov |
| 71 | ~~Two copies can both pass on the same free space~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 8 Nov |
| 72 | ~~Trash and a folder upload may lock folders in opposite orders~~ | Code | 2 | 2 | 3 | **12** (Low) | 0.5 day | Resolved 9 Nov |
| 73 | ~~Trash's folder lock stops on an equal count, not an equal set~~ | Code | 1 | 2 | 1 | **15** (Low) | 1 h | Resolved 9 Nov |
| 74 | ~~Move and copy say a destination is in trash before checking access~~ | Code | 1 | 2 | 1 | **15** (Low) | 1 h | Resolved 9 Nov |
| 75 | ~~A copy joins the source's workspace, not the destination's~~ | Code | 1 | 1 | 1 | **10** (Low) | 1 h | Resolved 9 Nov |
| 76 | ~~The trashed-destination tests cover only trash first~~ | Test | 1 | 2 | 1 | **15** (Low) | 2 h | Resolved 9 Nov |
| 77 | ~~A move may accept a folder's grandchild as its target~~ | Code | 3 | 3 | 1 | **30** (High) | 1 h | Resolved 8 Nov |
| 78 | ~~A dropped folder is filed flat into the destination~~ | Code | 4 | 3 | 1 | **35** (High) | 1 h | Resolved 9 Nov |
| 79 | ~~A freed upload slot goes to a file that already holds one~~ | Code | 3 | 2 | 1 | **25** (High) | 1 h | Resolved 9 Nov |
| 80 | ~~Home suggestions list files that were only just uploaded~~ | Code | 2 | 2 | 2 | **16** (Medium) | 2 h | Resolved 9 Nov |
| 81 | ~~The rollup start test can time out in a full parallel run~~ | Test | 1 | 2 | 2 | **12** (Low) | 2 h | Resolved 12 Nov |
| 82 | ~~Anyone could pin any item and read it back~~ | Code | 4 | 4 | 1 | **40** (High) | 1 h | Resolved 12 Nov |
| 83 | ~~Anyone could list any item's invitations~~ | Code | 4 | 4 | 1 | **40** (High) | 1 h | Resolved 12 Nov |
| 84 | ~~Copy and move answer 401 or 500 when they refuse~~ | Code | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 15 Nov |
| 85 | ~~The workspace gallery ignores its URL filters and lists trashed media~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 12 Nov |
| 86 | ~~A writer can revoke or expire an owner-role grant~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 12 Nov |
| 87 | ~~Anyone can create a thumbnail row on any item~~ | Code | 1 | 2 | 1 | **15** (Low) | 1 h | Resolved 12 Nov |
| 88 | ~~The thumbnail routes sign URLs for items in trash~~ | Code | 1 | 2 | 1 | **15** (Low) | 1 h | Resolved 12 Nov |
| 89 | ~~The gallery loader sends storage keys to the browser~~ | Code | 1 | 1 | 1 | **10** (Low) | 0.5 h | Resolved 12 Nov |
| 90 | ~~Add-to-collection skips membership, trash and type checks~~ | Code | 1 | 2 | 1 | **15** (Low) | 1 h | Resolved 12 Nov |
| 91 | ~~The collections page loader scopes collections itself~~ | Architecture | 1 | 1 | 1 | **10** (Low) | 0.5 h | Resolved 12 Nov |
| 92 | ~~The personal gallery lists the user's trash on request~~ | Code | 1 | 1 | 1 | **10** (Low) | 0.5 h | Resolved 12 Nov |
| 93 | ~~A trash or restore can deadlock with the size cascade and with the rollup~~ | Code | 2 | 2 | 3 | **12** (Low) | 0.5–1 day | Resolved 12 Nov |
| 94 | ~~Emptying a bucket deletes its rows before checking the bucket, and a lost bucket is never repaired~~ | Code | 5 | 3 | 2 | **32** (High) | 0.5 day | Resolved 18 Nov |
| 95 | ~~A resumed upload fails, and pause keeps sending~~ | Code | 3 | 3 | 2 | **24** (Medium) | 0.5 day | Resolved 22 Nov |
| 96 | ~~Nothing caps the parts sending at once across files~~ | Architecture | 3 | 2 | 2 | **20** (Medium) | 0.5 day | Resolved 22 Nov |
| 97 | ~~Every search on the Images page failed~~ | Code | 4 | 2 | 1 | **30** (High) | 1 h | Resolved 21 Nov |
| 98 | ~~Untyped audio, video and image files are filed as unknown~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 22 Nov |
| 99 | ~~The file viewer's previous/next arrows step onto trashed files~~ | Code | 2 | 1 | 1 | **15** (Low) | 0.5 h | Resolved 13 Nov |
| 100 | ~~Raw SQL compares and stamps `timestamp` columns in local time~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 16 Nov |
| 101 | ~~A NUL character in extracted text stops a file being indexed~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 12 Nov |
| 102 | ~~The embedding worker keeps a failed model load and a lost device~~ | Code | 2 | 2 | 1 | **20** (Medium) | 1 h | Resolved 15 Nov |
| 103 | ~~OCR picks its fallback engine by recognizer confidence, not by language~~ | Architecture | 2 | 2 | 2 | **16** (Medium) | 1–2 days | Closed 3 Dec |
| 104 | ~~Select-all can't reach rows that aren't loaded yet~~ | Architecture | 3 | 2 | 3 | **15** (Low) | 2–3 days | Closed 13 Dec, split into 105–111 |
| 105 | ~~A permanent delete rewrites each folder once per deleted row~~ | Architecture | 3 | 2 | 2 | **20** (Medium) | 0.5 day | Resolved 23 Nov |
| 106 | ~~Trash writes its Trash entries through the client~~ | Code | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 23 Nov |
| 107 | ~~A list of more than 21,845 ids overflows Postgres's parameter limit~~ | Code | 3 | 2 | 1 | **25** (High) | 1 h | Resolved 23 Nov |
| 108 | Select-all has no design past phase 1 | Architecture | 2 | 1 | 3 | **9** (Low) | not estimated | New 24 Nov |
| 109 | The throwaway database `stashly_p51` is still on the dev server | Infrastructure | 1 | 1 | 1 | **10** (Low) | 5 min | New 24 Nov |
| 110 | ~~Rename checked no permission~~ | Code | 3 | 3 | 1 | **30** (High) | 1 h | Resolved 23 Nov |
| 111 | ~~A refused move or rename answered 200~~ | Code | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 23 Nov |
| 112 | ~~A move from several folders records one origin for every item~~ | Code | — | — | — | Not scored | — | Resolved 26 Dec |
| 113 | An unknown `?layout=` in Trash answers 500 | Code | 1 | 2 | 1 | **15** (Low) | 0.5 h | New 27 Dec |
| 114 | Some quotas may still count uploads that never got a row | Code | 2 | 3 | 2 | **20** (Medium) | 0.5 day | New 27 Dec |
| 115 | Deleting a folder waits on storage | Architecture | 3 | 2 | 2 | **20** (Medium) | 0.5–1 day | New 27 Dec |
| 116 | A real new-account sign-up was never tried with the session cache | Test | 2 | 2 | 1 | **20** (Medium) | 0.5 h | New 27 Dec |
| 117 | Old test users and uploads are still in the dev data | Infrastructure | 1 | 1 | 1 | **10** (Low) | 0.5 h | New 27 Dec |
| 118 | The old home overview is unused code | Code | 1 | 1 | 1 | **10** (Low) | 0.5 h | New 27 Dec |
| 119 | Page loaders repeat their cursor and filter code | Code | 1 | 1 | 2 | **8** (Low) | 0.5 day | New 27 Dec |
| 120 | SQL that hides itself can still empty a database | Infrastructure | 1 | 4 | 2 | **20** (Medium) | 1 day | New 27 Dec |
| 121 | ~~A server that just started can lose its first database connection~~ | Infrastructure | 2 | 1 | 1 | **15** (Low) | 1 h | Resolved 28 Dec |
| 122 | ~~Dropping thousands of files froze the page~~ | Performance | 5 | 3 | 1 | **40** (High) | 1 day | Resolved 31 Dec |
| 123 | An upload draws a card for every file in the open folder | Performance | 3 | 3 | 2 | **24** (Medium) | half a day | New 31 Dec |
| 124 | A change made while the share window saves may be undone | Code | 2 | 2 | 2 | **16** (Medium) | 2 h | New 31 Dec |
| 125 | Word search reads every file's whole text | Performance | 3 | 3 | 3 | **18** (Medium) | 1 day | New 31 Dec |
| 126 | ~~An uploaded file's text stayed in memory until the tab closed~~ | Performance | 4 | 2 | 1 | **30** (High) | half a day | Resolved 1 Jan |

## Details

### 1. No CI: nothing runs typecheck, tests or build automatically

*Infrastructure debt · Impact 4 · Risk 4 · Effort 2 → **32** · est. 0.5–1 day · source: new*

- **Evidence:** `.github/` holds only Copilot instructions and prompts, with no `workflows/`. The only guard is `.claude/hooks/check-staged-types.mjs`, which fires on `git commit` only when the commit goes through Claude Code. A commit from a terminal or the IDE skips it. 2 of 305 commits since June are `test:` commits.
- **Fix:** Add one GitHub Actions workflow on push/PR: `pnpm install --frozen-lockfile`, `pnpm typecheck` (against the tsc baseline), `pnpm test`, `pnpm build`. Add Playwright e2e later as a separate job.
- **Why it matters:** Every other fix on this list is only as durable as the check that stops it regressing. This one is cheap and protects all the others.
- **Resolved 2026-09-30** (`b95cdd5`). `.github/workflows/ci.yml` runs on every push to `main` and every PR. It installs with `--frozen-lockfile`, then runs the typecheck, the unit tests and `pnpm build`. The first run passed on GitHub in 1m53s.
  - **Typecheck:** reuses `check-staged-types.mjs` with a new `--all` flag, which checks every file against `.claude/tsc-baseline.json` rather than only the staged ones. It also fails if tsc dies without reporting any errors, so an empty result can't pass as clean.
  - **The first version was dishonest, reworked 2026-10-01** (`e6ac762`..`e506455`). The owner pointed out that its green results proved less than claimed:
    - The docker job passed on an `/api/health` that was a `// TODO` stub returning 200, against a `DATABASE_URL` that didn't exist.
    - The check job excluded three test files. Their failures were real: two wording strings a refactor had changed silently (one reversing a deliberate fix), and three stale collection tests.
    - `filters.test.ts` passed by asserting a bug: invalid filter values were dropped, which widened queries.
    - Vitest's agent-mode `minimal` reporter hid console output and errors from passing tests in Claude Code sessions.
  - **Now:**
    - Both jobs use a `pgvector/pgvector:pg17` service.
    - `/api/health` runs `SELECT 1`.
    - The release command migrates from the image.
    - A container with no database must answer 503.
    - Every test runs, and all server logs print, pass or fail.
    - The reporter is pinned to `default`.
    - Invalid filter values throw a 400.
  - **What turning it on found:** before the first push, it caught two regressions already on `main`. One was a type error from the dead `/recent` link, fixed in `1f030cf`; the commit hook missed it because the file wasn't staged. The other was a page-size test left at 25 after `3798c2c` raised the default to 50, fixed in `14f2ca9`.
  - **Actions:** bumped to `checkout@v7`, `setup-node@v7` and `cache@v6` to clear GitHub's warning that Node 20 is deprecated.

### 2. Deploy path is broken and runs an end-of-life Node

*Infrastructure debt · Impact 3 · Risk 5 · Effort 2 → **32** · est. 1–2 days · source: new*

- **Evidence:** `Dockerfile` runs `npm ci` and copies `package-lock.json`, but the repo uses pnpm and has no `package-lock.json`, so the image can't build. The base image is `node:20-alpine`, and Node 20 reached end of life on 30 Apr 2026. `.dockerignore` excludes only `.react-router`, `build`, `node_modules` and `README.md`, so `COPY . /app` sends `.env`, `.git` and `.chat-history` into the build context. There's no `fly.toml` for the app, even though `deploy/README.md` says step 3 is "repo root", and no step runs `prisma migrate deploy`.
- **Fix:** Rewrite the Dockerfile for pnpm (`corepack enable`, `pnpm fetch` / `install --frozen-lockfile --prod`) on Node 22 or 24 LTS. Add `.env*`, `.git`, `.chat-history`, `copilot_exports`, `tests`, `playwright-report` and `models` to `.dockerignore`. Commit a `fly.toml` with `release_command = "pnpm prisma migrate deploy"`. Pin Node via `engines` and `packageManager`.
- **Why it matters:** Today a deploy would fail, or would run on a runtime that gets no security patches. Secrets in a build context get uploaded to remote builders.
- **Status 2026-09-30: resolved in code** (`e8a61eb`, `326c317`, `eda8fc7`).
  - **`Dockerfile`:** builds with pnpm 12.4.1 on `node:24-bookworm-slim`. It uses Debian because `onnxruntime-node` ships one Linux build per architecture linked against glibc, needing GLIBC_2.28 with no musl variant, so it can't load on Alpine. This was checked in the shipped binaries on 2026-10-01. The earlier reason also named `webgpu`, which item 6 has since removed. It runs as the non-root `node` user on port 8080.
  - **`fly.toml`:** app `stashly` in `iad`, with `release_command = prisma migrate deploy`, a health check on `/api/health`, one machine always running for the notification streams, a higher request limit, and a shared-CPU 1 GB VM. The VM size is a guess.
  - **`.dockerignore`:** now excludes `.env*`, `.git`, chat history and tooling.
  - **Dependencies:** `prisma` moved to dependencies, because the release command runs it and `postinstall` needs it.
  - **CI `docker` job:** builds the image, runs `prisma validate` in it, and boots it until `/api/health` answers 200. The first run found two bugs that would have broken the deployed app:
    - `clsx` and `tailwind-merge` were devDependencies the server loads at runtime, so every request returned 500. They're now dependencies (`326c317`).
    - `app/.server/stripe.ts` throws when the module loads if `STRIPE_SECRET_KEY` is unset, which also broke every request. CI now sets a placeholder, and the deploy README flags the secret as required.
  - **`deploy/README.md` step 3:** lists the 22 secrets (20 required, plus 2 optional pool settings). `BETTER_AUTH_URL` isn't in our code's `process.env` reads; it was found through Better Auth's boot warning.
  - **Not verified:** a real `fly deploy`, and whether the release command works against prod.
  - **Not done:** pinning Node with `engines` and pnpm with `packageManager` in `package.json`.
- **Status 2026-10-10: database side prepared** (`1419e08`, `b237941`). The stock `flyio/postgres-flex` image has no pgvector, so the migrations' `CREATE EXTENSION vector` would fail on a fresh cluster. `deploy/postgres/Dockerfile` installs `postgresql-<major>-pgvector`, taking the major from `PG_FLEX_TAG`, and `deploy/postgres/README.md` swaps the image in with `fly machine update`. The second commit fixed steps that failed when run against the real cluster, so a Fly Postgres cluster exists. **Still unconfirmed (25 Oct):** git records no app `fly deploy` and no run of the release migration against it. `engines` and `packageManager` are still not set.
- **Re-checked 2026-12-25:** `fly.toml` still runs the migrations as its release command and now deploys blue-green (`96d8046`). `engines` and `packageManager` are still not set. A preview app for pull requests has its own config and workflow (`fly.preview.toml`, `.github/workflows/preview.yml`); an app `fly deploy` of `fly.toml` is still not recorded in git.

### 3. Two known 500s on ordinary requests

*Code debt · Impact 3 · Risk 3 · Effort 1 → **30** · est. 0.5 day · source: TASKS.md*

- **Evidence:** Both are already root-caused in TASKS.md. A denied item returns 500 instead of 403, because `StashlyError` isn't a `Response` and React Router's `sanitizeError` rewrites it. `/:me/stash/trash` without `?layout=` returns 500 because `null` goes into a non-nullable `Thumbnail.view` filter (`trash.tsx:93,142,175`).
- **Fix:** Throw `data(…, { status: 403 })` from `assertItemAccess`. Default `layout` to `'grid'` in `trash.tsx`, and use the same parser every route uses.
- **Why it matters:** A clean trash link is the kind of URL people bookmark and share, and it fails today. Returning 500 for a permission denial pollutes error metrics once they exist (see Observability).
- **Resolved.**
  - **403 half:** fixed in `8ab1249` on 2026-09-12, which was *before* this audit, so the TASKS.md entry it was taken from was already stale. `toRouteError` throws `data(…, { status })`, which React Router's `sanitizeError` leaves alone, and `assertItemPermission` throws it with `FORBIDDEN`.
  - **Trash half:** fixed in `3e681bc` on 2026-09-24. The loader defaults `layout` to `'grid'`, the same `?? 'grid'` fallback the gallery uses; the commit notes there's no shared server-side layout parser to reuse. `af779ee` pins it with a test. That fix made the page load, but `GridLayout` still rendered nothing without `?layout=grid`, so `8cb73a7` (2026-09-25) writes the parameter into the URL.
  - **Still open:** an unknown value such as `?layout=bogus` reaches Prisma unvalidated, a separate 400-vs-500 gap noted in `3e681bc`. Now item 113.

### 4. No error tracking or structured logging

*Infrastructure debt · Impact 3 · Risk 4 · Effort 2 → **28** · est. 1 day · source: new*

- **Evidence:** `server.js` has `morgan` access logs only. There's no Sentry, OpenTelemetry, pino or equivalent anywhere in `app/.server` or `server.js`, and there are 40 `console.log` calls in app code. The thumbnail-signing revert (`4d84ea9`) found silent upload loss (16 of 16 files missing an `Item` row) only because someone reported it.
- **Fix:** Add an error tracker to the server entry and the root `ErrorBoundary`, and a JSON logger with a request id. Replace `console.log` in `.server` code with the logger.
- **Why it matters:** Upload loss, quota drift and 500s are all currently invisible until a user complains.
- **Status 2026-10-01: open** (re-checked: no Sentry, pino, OpenTelemetry or winston in `package.json`). No error tracker or logger is installed. One partial improvement: the upload panel now reports failed item creation as an `itemFailed` status with the reason (`0235f0e`), so that failure is at least visible to the user.
- **Status 2026-10-10: partly done** (`65f3891`). Error tracking is Vinktar: `@vinktarhq/node` in `app/.server/vinktar.ts` with uncaught-error capture, and `vinktarRequest()`/`vinktarErrors()` around the React Router handler in `server/app.ts`; `@vinktarhq/browser` in the client, keyed at runtime by the root loader. It is off under Vitest (`vinktar.test.ts`). It also sends three product events (`signed_up`, `file_uploaded`, `subscription_started`). **Still open:** a JSON logger with a request id, and the `console.log` calls in `.server` code.
- **Status 2026-10-25: partly done, unchanged in scope.** `d78b724` (10 Oct) makes browser stack traces readable: the production client build writes `hidden` source maps, the Dockerfile's build stage uploads them with the `VINKTAR_CLI_KEY` build secret, then deletes every `.map`, so the image never serves source. Without the secret the upload is skipped. `app/.server` (tests excluded) has 18 `console.log` calls. Not counted at the audit: `/api/metrics` (`app/.server/metrics.ts`, Prometheus text, from `8df7efb`, 24 Jul) exposes pool, SSE and notify gauges. It is metrics only, not error tracking or logs.
- **Status 2026-10-31: partly done; the visibility half is much wider.** Measured from the code, not the dashboard: nothing has arrived yet, since no deployed build sends these.
  - **What the app does** (`9f4cf1e`): 61 `track()` calls across 19 files. Every user-facing mutation in the `*-actions.ts` files sends one event after its write commits (a refused or rolled-back action is never counted), and so does each upload phase (`upload_folders_resolved` → `upload_started` → `upload_transfer_completed` → `file_uploaded`, with `upload_refused`, `upload_aborted` and `upload_item_refused` carrying the status) and each indexing write (`media_metadata_saved`, `ocr_page_saved`, `search_chunks_embedded`, `thumbnail_stage_saved`). Upload loss like `4d84ea9`'s now shows as a sequence that stops, per user, instead of waiting for a report.
  - **Where it happens** (`a836add`): pageviews are named by route id and pattern (`routes/stash/folder`, `/:me/stash/folders/:folderId`) rather than a URL full of ids, once per pathname change, with the navigation's duration. A root middleware sends `route_request_slow` (over 1 s to headers) and `route_request_failed` (5xx or a throw) for every document, `.data` and resource request; only those outliers, since each fetcher submission re-runs every loader on the page. Unit-tested (`request-timing.test.ts`); the pageview checked in the browser on `/auth/sign-in`.
  - **Privacy rule** (CLAUDE.md → Integrations): properties are shape only (counts, bytes, ids, kinds, roles, extensions, durations), never file names, S3 keys, search text, emails, comment bodies or extracted metadata. All 64 events are registered in Vinktar's tracking plan.
  - **Still open:** a JSON logger with a request id. `app/.server` (tests excluded) has 19 `console.log` calls.
- **Resolved 2026-10-31: the logger, with no new package.** The owner chose Vinktar over pino: `app/.server/log.ts` (`log.debug/info/warn/error(message, fields)`).
  - **Where a line goes:** stdout as one JSON object per line in production (readable text in dev); a breadcrumb on the request's Vinktar scope, so a captured error arrives with the lines before it; and for `warn`/`error`, a Vinktar issue (an `error` field that is an `Error` is captured as that exception, with its own stack).
  - **Request id:** `requestIdMiddleware` on the root tags each request's Vinktar scope with `request_id` (Fly's `Fly-Request-Id`, otherwise a fresh id). Log lines and Vinktar errors both carry it, so an issue leads to its lines in the Fly logs.
  - **Privacy:** messages are fixed text; `key`, `keys`, `bucket`, `name`, `path`, `email`, `query` and `where` fields reach stdout only, never Vinktar.
  - **Replaced:** every `console.error` (22) and `console.warn` (3) in `app/.server`, plus the 3 real `console.log` calls (the other 16 were JSDoc examples). One, `saveMediaMetadata` printing a file's parsed audio tags, was deleted rather than moved. 9 unit tests (`log.test.ts`); `item-delete-objects.test.ts` reads the new message. Vinktar has no log search, so stdout stays the complete stream.
- **Status 2026-10-31 (later): resolved** (`92ad800`), without a new package. `app/.server/log.ts` writes each server log line as JSON to stdout (Fly keeps the stream), adds it as a Vinktar breadcrumb on the request's scope, and raises `warn`/`error` as Vinktar issues; `requestIdMiddleware` tags every line and error with a request id. All 25 `console.error`/`console.warn` calls and the 3 real `console.log` calls in `app/.server` moved to it. The tables and the 31 Oct summary already said resolved; this section was not updated at the time (fixed 1 Nov).

### 5. Thumbnails of private files are publicly readable

*Architecture debt · Impact 4 · Risk 5 · Effort 3 → **27** · est. 3–5 days · source: new + git log*

- **Evidence:** `4d84ea9` reverted signed thumbnail URLs "until signing can be made cheap". `docs/thumbnail-pipeline.md` documents `x-amz-acl: public-read` on every thumbnail PUT. Loaders return the raw public Tigris URL. Anyone who has a URL can see a preview of a private image, PDF page or video frame, and the URL doesn't expire.
- **Fix:** Keep signing off the loader hot path. Options: (a) an authenticated `/api/thumbnails/:id` redirect/stream route behind a CDN cache key; (b) sign once per key and cache the URL server-side until shortly before it expires; (c) sign in batches that yield with `setImmediate` between chunks. Then turn `public-read` off and backfill the ACLs.
- **Why it matters:** A privacy gap in a product whose pitch is "your files". It's also the item most likely to become urgent overnight.
- **Resolved in code 2026-09-25** (`68e5cc9`). Thumbnails now upload with no ACL. `Thumbnail.url` stores an `s3://` locator, and every read site signs it. Signatures are cached per signing window, so re-renders produce identical URLs the browser can cache. On 2026-09-26, `87bf54d` and `a0f658a` added `bucket` and `color` columns so reads no longer parse the URL.
- **Resolved 2026-10-01.** Both open points were settled without a deploy.
  - **ACL sweep:** `scripts/sweep-thumbnail-acls.ts --apply` ran against all four buckets the DB references.
    - `stashly-alonposhil`: 7 thumbnails had public grants and were made private.
    - `stashly-alongvili` (465 thumbnails, 0 public): the bucket's object-ACL flag was on, and the sweep turned it off.
    - `stashly-devgvili` (88 thumbnails): already clean.
    - `default-bucket`: answered `AccessDenied`. It belongs to two leftover "PinTest" users with 0 items, from the 2026-09-18 pin tests.
    - A second dry run afterwards showed 0 public grants and the flag off on every bucket.
  - **Were the 7 grants live?** No. Before the sweep, an anonymous GET of one returned 403 on both Tigris hosts, because the bucket's flag was off. Tigris ignores object ACLs when that flag is off.
  - **Effect of turning the flag off on `alongvili`:** the flag covers every object in the bucket, not just thumbnails. No app code builds an unsigned URL, since every match is a comment or a test fixture. After the change, signed GETs returned 206 for both a thumbnail and a regular file, and anonymous GETs returned 403 for both.
  - **Signing cost re-measured** on all 267 thumbnail rows, three runs:
    - A cold pass signed them in 10.2–16.1 ms, about 0.04–0.06 ms per URL. A warm pass, using the per-window cache, took 0.5–1.1 ms.
    - A concurrent `SELECT 1` peaked at 1.7–15.2 ms during cold signing, against 1.6–1.8 ms idle. The revert was forced by the same probe climbing to 697 ms.
    - This ran without uploads in flight, unlike the 2026-09-19 measurement. The event-loop delay histogram read 14–18 ms on warm passes too, where signing takes about 1 ms, so it doesn't isolate signing and isn't used here.

### 6. Unused, unpinned and unmaintained dependencies

*Dependency debt · Impact 2 · Risk 3 · Effort 1 → **25** · est. 0.5 day · source: new*

- **Evidence:** No import found in `app/`, `server*`, `scripts/` or `vite.config.ts` for: `node-llama-cpp`, `node-av`, `webgpu`, `tesseract.js`, `@statelyai/inspect`, `@prisma/studio-core`, `@aws-sdk/client-sts`, `@aws-sdk/s3-presigned-post`, `@huggingface/inference`, `@huggingface/tokenizers`, `@alexanderolsen/libsamplerate-js`, `@hookform/resolvers`, `@stripe/stripe-js`, `@radix-ui/react-tooltip`, `@better-auth/infra`, `@fontsource-variable/geist(-mono)`. `radix-ui` is pinned to `latest`. `crypto-js`, which is no longer maintained, is used in two files for MD5 and random bytes.
- **Fix:** Remove them one at a time and check that `pnpm build` and `pnpm test` still pass after each (some load through a string or `vite` config). Pin `radix-ui` to an exact range. Replace `crypto-js` with Web Crypto (`crypto.getRandomValues`, `crypto.subtle.digest`). Also rename `toBase64`, which actually returns an MD5 hash.
- **Why it matters:** Native packages like `node-llama-cpp` and `node-av` make installs and images heavier and slower. `latest` can ship a breaking change on any install.
- **Resolved 2026-10-01.**
  - **First pass** (`d8bf186`, 2026-09-25): the native packages are gone and `radix-ui` is pinned to `^1.6.7`. `crypto-js` is replaced by Web Crypto, and `toBase64` became `toSHA256`, since Web Crypto has no MD5.
  - **Last four removed 2026-10-01** (`ba437d3`): `webgpu`, `@statelyai/inspect`, `@huggingface/tokenizers` and `@stripe/stripe-js`, plus `webgpu`'s two build-permission entries in `pnpm-workspace.yaml`.
    - A whole-repo search found no imports. `'webgpu'` only appears as a device-name string, and `tsconfig`'s `@webgpu/types` is a different package.
    - `app/types/tokenizers-augment.d.ts` declares its module on its own, and `@huggingface/transformers` still installs `@huggingface/tokenizers` transitively.
    - Verified in a fresh clone: frozen install, the typecheck gate, 525/525 tests and the build all passed, and none of the four was installed.
  - **Gap `d8bf186` introduced, since fixed:** `overview-view.tsx` linked "All files" to the deleted `/:me/stash/recent` route. It now points to `/:me/stash/all` (`1f030cf`, 2026-09-30).

### 7. The type baseline is stale, and escape hatches are growing

*Code debt · Impact 3 · Risk 3 · Effort 2 → **24** · est. 1–2 days · source: new*

- **Evidence:** `.claude/tsc-baseline.json` accepts 249 errors across 30 files. 15 of those entries (46 errors) point at files that no longer exist, such as `Gemini3DashboardFiles.tsx`, `queue.machine.1.ts` and `dropbox ui/file-list-item.tsx`. 184 of the live errors are in two test files. App code has 72 `as any`, 34 `: any`, 39 `as unknown as` and 7 `@ts-ignore`/`@ts-expect-error`.
- **Fix:** Prune the stale entries and make the hook fail when a count *drops* without the baseline being rewritten, so it only ratchets down. Fix the two test files (they share helpers), which takes the live errors from 203 to 19. Ban new `as any` in the ESLint config.
- **Why it matters:** A baseline that never shrinks turns into permission to add more errors. Most of the remaining debt is concentrated in two files.
- **Resolved 2026-10-01** (`76c69a5`, `b955723`). tsc errors fell from **195 to 11**, and the baseline from 30 files and 249 errors to **9 files and 11 errors**.
  - **The two test files:** all 184 of their errors had one cause. They used Vitest's `describe`, `it` and `expect` without importing them, as the other 34 test files do, and the tsconfig doesn't declare those names globally. Adding the import fixed 182. The other 2 were real bugs: the test called `removeItemFromCollection` with three arguments, but it takes one object. Fixing them also fixed 2 runtime failures, so `collection-actions` went from 7 failing tests to 5.
  - **Stale entries:** the baseline was regenerated, which removed the 16 entries for deleted files (51 errors) and lowered 3 live files that had improved.
  - **Ratchet:** in `--all` mode, which is what CI runs, the gate now also fails when the baseline allows more errors than tsc reports, including entries for deleted files. The commit that fixes an error therefore has to lower the baseline too. On the old baseline it blocked 21 entries.
  - **Not done:** banning new `as any` needs a linter, so it moves to item 12.  Done 12 Nov: `pnpm lint` bans `as any`.

### 8. Data-integrity gaps in loaders and deletes

*Code debt · Impact 2 · Risk 4 · Effort 2 → **24** · est. 1–2 days · source: TASKS.md*

- **Evidence:** All from TASKS.md. `openedAt` is written inside three loaders, two of them awaited on the response path, which breaks the rule in CLAUDE.md. `retrieveUserUsageMetrics` reads quota outside its transaction client. Permanent delete leaves orphan `Permission` rows (`ON DELETE SET NULL`); 19 appeared in one minute on 2026-09-14. Two filter files have unreachable keys.
- **Fix:** Move `openedAt` to a fire-and-forget action or `clientLoader` ping. Thread `client` through `findQuotaByUserId`. Change the FK to `ON DELETE CASCADE`, or delete permissions explicitly, and add a cleanup migration. Fix the two filter maps.
- **Why it matters:** Wrong quota numbers and stale permission rows are the kind of bug that surfaces as a billing or access dispute.
- **Resolved 2026-10-01.**
  - **Permission rows: done** (`b7ec938`). `Permission_itemId_fkey` is now `ON DELETE CASCADE`. The first migration also deletes the rows already orphaned: those with no item, no share link and no invitation recipient. The 2026-09-27 diagnosis counted 956 of them on the dev DB. Prod runs that `DELETE` on its next migration.
  - **`openedAt`: resolved** (`62ddd1c`). The three loaders no longer write it themselves. `getFolder`, `getFileItem` and `getCollectionForUser` record it inside the action, next to the access check; the collection's check and write share one transaction. `62ddd1c` first put the permission check *before* the existence check, so a missing collection answered 403; `0c1db6d` (2026-09-30) restored 404. Accepted as the fix: the write still runs during the `GET`, but it's owned by the action rather than the loader, and no fire-and-forget or `clientLoader` ping is planned. The same commit added an access check to the folder loader, which had read the folder straight from `prisma` without one.
  - **Quota client: fixed 2026-10-01** (`fc655be`). `retrieveUserUsageMetrics` now passes its transaction client to `findQuotaByUserId` (`item-actions.ts:3367`). The function already accepted it; the caller just didn't pass it.
  - **Filter maps: fixed 2026-10-01** (`736d6ca`).
    - **Notifications:** the `user` filter never matched its `userId` schema key, and `id` and `type` had no filter. `searchNotifications`' own JSDoc example passes `{ userId }`, so it would have returned every user's notifications. Now `userId`, `id` and `type` all have filters.
    - **Drives:** the `createdAt`/`updatedAt` filters could never run and are deleted, since `date` already covers `createdAt` ranges. The `workspaceId` schema key is removed: `Drive` has no workspace column or relation, so no filter for it could exist.
    - **Test:** `filter-key-coverage.test.ts` runs the item-filters coverage checks over both files. It failed in all five reported ways before the fix.
    - **Impact:** no route calls either search yet, so nothing visible changed.
- **Follow-up 2026-10-02: trash, restore and delete.** A second pass over the delete path found gaps the audit missed.
  - **Permission checks.**
    - **Permanent delete** (`c554b8c`) now needs `owner` on every item. The workspace is read from each item, so a caller can't skip the membership check by leaving it out. It answers 403 instead of a 200 carrying `{ success: false }`.
    - **Trash and restore** (`e04d07d`) had no check at all, so any signed-in user could trash or restore another user's items by id. They now need `write`, and `/api/items` answers with the real status.
    - **One query per batch:** both go through `assertItemsAccess` in `permission-actions.ts`, which checks the whole batch at once.
  - **Quota over-count on trash** (`e04d07d`).
    - **Cause:** `trashItems` summed `size` over a folder and its contents. A folder's `size` is a trigger rollup of its active contents, so nested bytes counted once per folder level, and files already in trash counted again. Restore summed only the files.
    - **Measured** on a 640-item upload of `app/`: trash moved 31,195,710 bytes for 8,195,840 bytes of files, and restore left the quota 22,999,870 bytes off.
    - **Now:** both sum the files whose status actually changed, and moved exactly 8,195,840 bytes each way.
  - **Delete only from trash** (`e04d07d`). Permanent delete refused nothing before; it now answers 400 for any item that isn't in trash, and deletes nothing.
  - **Round-trips** (`e04d07d`, `8e41013`).
    - Trash, restore and delete are each one statement, a data-modifying CTE. Their activities go in as one batched insert, and the quota update finds its own row.
    - On the dev DB, at 50 items: 406 / 405 / 60 round-trips on `main` (trash / restore / delete) became 4 / 4 / 3, the same at any batch size.
    - On the 640-item folder, the median of 5 alternating runs was trash 632 ms (main 703) and restore 1,140 ms (main 1,158). The time is dominated by the size trigger firing on every row (`EXPLAIN ANALYZE`, rolled back).
  - **Lost upload activity** (`e04d07d`).
    - **Measured:** 376 of 575 files in one directory upload had no activity.
    - **Cause:** the activity was started inside the item's transaction on the global client. Prisma's nested `connect` looked the item up on another connection before the commit and failed with P2025, swallowed by `.catch(() => {})`.
    - **Fix:** it now runs after the commit, and failures are logged. A re-upload had 576 of 576 files and 64 of 64 folders with exactly one activity.
  - **`inclusiveSize` lost nested bytes: fixed** (`20261002090000_fix_inclusive_size_rollup`).
    - **Measured:** trashing one file two levels below a folder took its bytes off that folder's `inclusiveSize`, although trashed bytes count until permanent delete. A moved folder's trashed contents were never counted under its new parent. Over 15 trash, restore, move, upload and delete steps the old trigger left 13 wrong folder values (rolled-back transactions).
    - **Cause, read from the function:** `update_size()` passed a folder's `size` change, which counts only active bytes, up as an `inclusiveSize` change. It also never reacted to an `inclusiveSize` change. At trash time the bytes left the grandparent; at permanent delete they left nowhere. The two cancelled, so the figure was wrong only while the file sat in trash. An earlier note here blamed parent and child changing in one statement; trashing a single row on its own shows the bug, so that was wrong.
    - **Fix:** a folder now contributes its own `inclusiveSize` to its parent's `inclusiveSize`, and a file its `size`. The update branch also reacts to `inclusiveSize` changes. The migration recounted every folder deepest level first; on the dev DB that corrected the 5 folders that were off, by 3,542,674 bytes in total.
    - **Test:** `item-size-trigger.test.ts` runs the 15 steps on real rows and compares every folder with a recount: 9 steps failed before the migration, 15 of 15 pass after.
    - **Not done: a statement-level trigger.** It rewrote 704 rows to restore the 639-item copy, where the row-level trigger rewrites 2,832. But a one-row insert went from 3.0 to 10.0 ms (medians, rolled-back runs), so it wasn't shipped. A version with a fast path for one-row statements is the open option.
  - **Open: delete waits on S3.** Deleting the 640-item folder took 20.8 s; its database statement takes about 0.65 s (`EXPLAIN ANALYZE` on the other, identically shaped copy). So about 20 s is the S3 removal, which `/api/items` awaits before responding. That split is inferred from those two measurements, not timed directly. Now item 115.
- **Follow-up 2026-10-02 and 2026-10-03: uploads and timestamps around trash.** Not recorded at the time.
  - **Uploads into a trashed folder** (`1eac608`). `findOrCreateFolderPath` reused a folder with the right name and parent even if it was in trash. Re-uploading `app/prisma` filed all 64 files inside the trashed `prisma/`: nothing appeared where the user uploaded, and Trash showed the folder at double its size (4.4 → 8.8 MB). The lookup now skips trashed folders. Live-DB test `upload-into-trashed-folder-name`.
  - **Local time stored as UTC** (`32d1431`, `23eb94a`). The raw statements in `trashItems`/`restoreItems` and the batched activity insert wrote a bare `now()`. The DB session time zone is Asia/Jerusalem and the columns have none, so they stored local time that Prisma reads as UTC: `updatedAt` and activity times showed 3 hours ahead, some in the future. All three now write `now() AT TIME ZONE 'UTC'`; tests check the stamp against the clock.
  - The same commit, `32d1431`, fixed item 29.
- **Follow-up 2026-10-24: a lock blocked permanent delete** (`839f933`). `LockedItem.itemId` referenced `Item` with the default `RESTRICT`, so one lock anywhere in a trashed subtree failed the whole delete with `LockedItem_itemId_fkey`, and the rest of the batch with it. The constraint is now `ON DELETE CASCADE`, like the other rows that describe an item (migration and `item.prisma`). `item-delete-objects.test.ts` adds a folder holding a locked file (12 tests).

### 9. Failed uploads leave S3 bytes and charged quota with no Item

*Architecture debt · Impact 3 · Risk 4 · Effort 3 → **21** · est. 2–3 days · source: new + git log*

- **Evidence:** The `4d84ea9` commit message records 16 of 16 uploads with bytes in S3 and quota charged, but no `Item` row. `storage-actions.ts:471` notes that leftover S3 objects "are orphans that no metadata" references. There's no reconciliation job or bucket lifecycle rule for abandoned multipart uploads.
- **Fix:** Add a scheduled job that lists S3 keys with no matching `Item`/`Thumbnail` older than N hours and deletes them, then recomputes quota per user. Add an `AbortIncompleteMultipartUpload` lifecycle rule on the bucket.
- **Why it matters:** Users pay quota for files they can't see, and you pay storage for the same bytes.
- **Resolved 2026-10-02.**
  - **Quota:** `c6751b2` (2026-09-27) found that every upload was charged *twice*, once by the file machine as soon as S3 finished and again inside the Item transaction. The first charge also landed before the row existed. Quota is now charged once, in `dbMachine`, and only after `@db.item.created`. A failed charge retries five times with backoff. What happens after the fifth failure is undecided and tracked in TASKS.md; for now the file is logged as unbilled.
  - **Item creation:** before that, `0235f0e` (2026-09-25) moved item creation into a db machine that never throws. A single failed POST used to stop the whole upload manager.
  - **Root cause found 2026-10-01:** permanent delete never touched S3. `deleteItems`/`deleteItem` removed the rows and returned the quota, but `deleteFile` had no callers, so every permanently deleted file and thumbnail stayed in its bucket.
    - A read-only audit found 652 unreferenced objects (~943 MB) across two buckets, including the files of a folder that no longer exists, plus 85 multipart uploads started more than 24 h earlier and never finished.
    - Matching was checked: 584 objects in the biggest bucket matched a `File` key exactly, and none of the orphans did.
  - **Fixed** (`6218641`): permanent delete collects the subtree's file and thumbnail keys, deletes the rows, then deletes the objects through `deleteObjects`.
    - That helper batches 1,000 keys per call, reads per-key failures from `DeleteObjects`' `Errors`, and logs any keys left behind.
    - 4 tests fail without the fix and pass with it.
    - Verified on real Tigris with two throwaway keys: both deleted, none failed.
  - **Cleanup** (`3d5e1d7`): `scripts/sweep-s3-orphans.ts` deletes unreferenced objects older than 24 h and aborts stale multipart uploads.
    - Dry run by default; `--apply` acts.
    - **Applied 2026-10-02** with the owner's go-ahead: 652 objects deleted (624 + 28) and 85 stale multipart uploads aborted (78 + 1 + 6), with 0 delete or abort failures.
    - A dry run straight afterwards found every object in all three buckets referenced (584, 170 and 27), with 0 orphans and 0 stale uploads.
    - All 534 `File` rows still have their object in S3, with 0 missing.
    - `default-bucket` answers `AccessDenied` and fails each run; it belongs to the leftover PinTest users, now item 117.
  - **No lifecycle rule:** Tigris rejects `AbortIncompleteMultipartUpload` with 400 "Lifecycle only supports expiration rule" (tested on the dev bucket, config restored). The sweep aborts stale uploads instead.

### 10. UI accessibility and responsive debt

*Code debt · Impact 4 · Risk 3 · Effort 3 → **21** · est. 5–8 days · source: design critiques*

- **Evidence:** From the two design critiques in `docs/design-critique/`. Cards and rows are `div`/`tr onClick` and can't be reached by keyboard. About 20 icon buttons have no name. The Filter trigger nests buttons inside a button, which causes a hydration error on every load. The toolbar overflows below 840px and there's no navigation on phones. The item panel covers the file and the audio seek bar is mouse-only.
- **Fix:** Use real `<a href>` links on cards and rows, `aria-label` on every icon button, and un-nest the Filter toggles. Make the toolbar and grid responsive and add a mobile nav sheet. Dock the item panel on wide screens.
- **Why it matters:** Keyboard users can't open a file at all, and phone users can't reach most sections. Both limit who can use the product.
- **Status 2026-10-01: open.** No commit since the audit targets these findings: searching the log for a11y, aria, accessibility, keyboard and responsive finds none. The UI hasn't been re-audited.
- **Status 2026-10-08: partly done.**
  - **Fixed:** the Filter trigger no longer nests the flag toggles inside its button (`eaf71e4`, 3 Oct), which removes the invalid HTML behind the hydration error.
  - **A cheap path for the biggest finding:** `item-card.tsx` already defines `ItemCard.Link`, a real React Router `<Link>` (it renders a `<span>` for trashed items). No component renders it: a search for `<X.Link` outside `components/ui/` finds nothing. Rendering it as a stretched link over the card would make cards keyboard- and middle-click-reachable without rewriting them. List rows (`data-table.tsx`) still navigate from a `tr onClick`.
  - **Unchanged:** unnamed icon buttons, the toolbar overflow below ~840px, phone navigation, the item panel covering the file, and the audio seek bar. Not re-measured in a browser.
- **Status 2026-11-01: partly done; four findings fixed, three left.** Checked in the browser on the signed-in dev app unless noted.
  - **Cards:** `ItemCardRoot` renders a link stretched over every card (`data-slot="item-card-link"`, named by the item), `pointer-events-none` so the mouse still lands on the card. A real Tab focused a folder card with a visible ring and Enter opened it; all 25 file cards in the folder had the link; the image stayed topmost under the pointer, a click opened the file, and the checkbox selected without navigating. Trashed items follow the click rule: a trashed folder opens inside Trash, a trashed file gets no link.
  - **List rows:** the name cell is a link (`list-view.tsx`); Tab focused it with a ring and Enter opened the folder. The row click stays for the mouse. The folder page has no list layout at all (`ListLayout` is used only by All, collections and search), unchanged.
  - **Phone navigation:** a `SidebarTrigger` in `app-header.tsx`, `md:hidden` (the sheet's breakpoint is 768px). A real tap opened the sheet and Escape closed it. Two bugs found doing this: the trigger toggled the sheet with `setOpenMobile(!open)`, the desktop state, so with the desktop sidebar expanded a tap kept it shut (now `!openMobile`); and `useIsMobile` read `window.innerWidth` in its initial state, so every load at phone width threw "Hydration failed" and re-rendered the layout (measured in fresh tabs: thrown with the old line, none with the fix; it now starts from the SSR value and the existing `matchMedia` effect corrects it after mount).
  - **Audio seek bar:** `tabIndex`, `aria-valuemin/max/now/valuetext`, arrows ±5 s, Page Up/Down ±30 s, Home/End. **Not checked in a browser:** the test account had no audio file.
  - **Left:** about 50 icon buttons without a name (the card checkboxes are among them), the toolbar below ~840px, and the item panel covering the file (not re-measured). Middle-click on a card still doesn't open a new tab (the link takes no pointer events); list rows do.
- **Status 2026-11-12: icon buttons named** (`3c34084`). About 40 icon-only controls under `app/components` had no accessible name; each now has one. `SidebarTrigger` names itself from its tooltip (custom `asChild` icons had none) and `LayoutMenuItem` from its `tooltip`, covering every caller; item-card and list-row checkboxes read "Select {item}", the pattern gallery and collection checkboxes already used (`DataTable` takes an optional `getRowLabel`).
  - **Checked:** a TypeScript-AST scan of `app/components` finds no icon-only button left unnamed except pass-through primitives in `components/ui/` that are named by their callers (Radix triggers, `InputGroupButton`, calendar days) and Radix Select scroll arrows (aria-hidden). In the browser on the signed-in dev app, light and dark: 0 unnamed controls of 318 across the stash grid, All (list), Images, Trash and an image file page, and no console errors.
  - **Not seen in a browser:** the upload panel's Pause/Resume/Cancel/Dismiss (hover-only during an upload), the error-boundary actions, and the markdown, PDF, text and audio stage toolbars.
  - **Left:** the toolbar below ~840px and the item panel covering the file.
- **Status 2026-11-12: the header fits every width** (the owner approved a four-phase plan; one commit per phase).
  - **Before**, measured on the signed-in dev app: the header's left group (upload, search, Filter, Sort) stayed 770px wide at every width. The layout switch slid over the Sort pill below ~1010px with the sidebar collapsed (106px over at 900px) and below ~1200px with it expanded. Below 838px the page scrolled sideways, and at 375px it was 815px wide with 11 of 15 header controls off screen.
  - `ee6d1d8`: the header is a size container on every page, and its left group shrinks (search first) and clips on x instead of drawing over the right group.
  - `e5ecc6b`: two named container sizes in `globals.css`. Under 60rem the filter chips and the sort label step aside. Under 48rem the search becomes a button to the search page, and Locked/Favorited move from the trigger into a "Flags" row in the Filter panel.
  - `6ee4aa3`: below md, or with a header under 36rem, Filter, Sort and Layout fold into one "View options" popover (the owner's choice over a two-row header). On a phone the sidebar trigger is named after the sheet's state.
  - `842682d`: `tests/e2e/header-responsive.spec.ts`. It covers stash home and All at 375, 768, 1024 and 1280px, plus 1024/1280 with the sidebar toggled, and checks for no sideways scroll, no header control off screen or overlapping another, and the phone popover. Locally: 11 passed; against the header as it was before `ee6d1d8`, 6 failed.
  - **After**, measured: 0px overlap and nothing off screen at header widths 1212, 1024, 932, 832, 744, 644 and 375px. `scrollWidth` equals the viewport at 375 (7 controls, all visible), 700, 768, 900, 1000 and 1280px. Checked by eye in Chrome in light and dark: compact, narrow and phone layouts, the Flags row, and the nested Filter panel inside "View options".
  - **Not the header:** stash home's search hero (`home-search-hero.tsx`, a `nowrap` truncate span inside Radix ScrollArea's `display: table`) gives that page a ~643px minimum width. With the sidebar expanded and a content area narrower than that (a viewport under ~900px), the page grows past the window by up to 11px and pushes the header's last control off screen. Not fixed here.
  - **Left:** the item panel covering the file.
- **Re-checked 2026-12-25, from the code, not in a browser:**
  - **The search hero is fixed:** its text span is `w-0 min-w-0 flex-1`, so the line no longer sets the page's minimum width.
  - **Item panel:** from 768px it is docked: `file.tsx` lays the page out as `minmax(0,1fr) auto`, and the sidebar's gap takes the panel's width in the second column. Below that it is a sheet, which since 24 Dec (`ba36639`) starts closed and opens only when asked.
  - **Left:** see both in a browser, then close the item.

### 11. Generated and personal files in git

*Documentation debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 0.5 day · source: new*

- **Evidence:** The generated Prisma client is committed (64 files, ~104k lines under `app/prisma/`). `.chat-history/` (15 files) and `copilot_exports/` are in `.gitignore` but were committed earlier, so they're still tracked. There's no `.gitattributes`, and a Linux view of this Windows checkout shows 579 files modified by line endings alone. Stray files: `app/styles/globals.css.backup`, `app/components/icons-full.pdf`, root `dashboard.html` and `wipe-test-data.ts`.
- **Fix:** `git rm --cached` the chat history and exports. Generate the Prisma client in `postinstall`/build and stop tracking it. Add `.gitattributes` with `* text=auto eol=lf`. Move or delete the stray files.
- **Why it matters:** Tracked chat logs can leak context if the repo is ever shared. Generated code and EOL churn bury real diffs in review.
- **Resolved 2026-09-26** (`d66205a`..`7e2f5a0`): chat history and exports untracked (16 files); `.gitattributes` added — the index was already all LF (808 text files, 0 CRLF), so renormalizing changed nothing and the "579 modified" was `core.autocrlf=true` writing CRLF to the working tree; `globals.css.backup` and `icons-full.pdf` deleted; `wipe-test-data.ts` moved to `scripts/` (a live script, not a stray); `dashboard.html` kept (the `start`/`task-management` skills read it). The Prisma client is generated by `postinstall` and `build` — which needed `prisma.config.ts` to stop using `env()`, or `pnpm install` failed without a `.env`. **Still in history:** the chat logs and the 14.3 MB PDF; removing them would need a history rewrite and force-push.

### 12. No linter

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 1 day + fixes · source: new*

- **Evidence:** No ESLint or Biome config and no `lint` script. The 12 `eslint-disable` comments in app code don't do anything. Prettier is configured but not enforced.
- **Fix:** Add ESLint (flat config) with `typescript-eslint`, `react-hooks`, `jsx-a11y` and `no-explicit-any` set to warn. Run it in CI. Enforce Prettier with `--check`.
- **Why it matters:** `jsx-a11y` alone would have flagged most of the UI debt above. `react-hooks` catches stale-closure bugs across the 41 files in `app/hooks`.
- **Status 2026-10-01: open.** There's still no ESLint or Biome config and no `lint` script. Item 7's ban on new `as any` now waits on this.
- **Status 2026-11-12: resolved** (owner approved the packages). `eslint` 10.14.0 and `typescript-eslint` 8.72.2, pinned exactly; flat config in `eslint.config.js`; `pnpm lint` runs `eslint .` and CI runs it after the typecheck (about 15 s, no type-aware rules, no generated files needed).
  - **Rules:** one, `no-restricted-syntax` on `TSAsExpression > TSAnyKeyword`, so `as any` is an error everywhere (app, server, scripts, tests). The parser is `typescript-eslint`'s; `app/prisma/**` (generated) is ignored. `: any` annotations are not banned.
  - **Findings:** 130 on the first run. Fixed with real types in app code: thumbnail `view`/`size` (now `ViewType`/`ThumbnailSize`; the PATCH route read them from the query string unchecked and passed them to Prisma, so a bad value was a 500, now a 400), `ItemRow.category`/`status`, sidebar CSS variables, `use-mobile`, `useConfirm`, `confirm.ts`, the pipeline machine's `sendParent`, WebGPU adapter info, `FaceDetector`, `session.user.driveId`, `params.workspaceId`. **52 remain, each allowed on its own line with a reason** (`eslint-disable-next-line no-restricted-syntax -- why`): about 40 are test stubs and deliberately invalid inputs, the rest are `pagination.ts` generic plumbing (item 7), `scripts/dev.ts` fixtures and `getSuggestedItems`, whose raw rows carry `parent` as `{ id, name }` while `StashItem` claims `StashAncestor` (the type is wrong, not the cast; follow-up).
  - **Old disable comments:** 9 `eslint-disable` comments naming `react-hooks`, `jsx-a11y`, `github` and `no-explicit-any` rules did nothing and made ESLint report missing rules, so they were removed (`image-stage.tsx:86`, `video-stage.tsx:169`, `use-slots.ts:3,48`, `useItemSearch.ts` ×3, `useSelection.ts:260`, `root.tsx:170`). Bring them back with the plugins.
  - **Not done (needs the owner's OK on each package):** `react-hooks`, `jsx-a11y` and `no-restricted-imports` for `@/services/db` under `app/routes/` (item 23's idea; a guard test already covers it), plus `prettier --check`.

### 13. Tests are missing where the risk is

*Test debt · Impact 4 · Risk 4 · Effort 4 → **16** · est. ongoing, ~2 weeks · source: new*

- **Evidence:** 39 unit test files, 25 of them in `app/utils`. There are 0 tests for 74 route modules and 184 components. `app/.server` has 5 test files for 38 modules, and `item-actions.ts` (3,544 lines, 52 exported functions) has none. There are 8 Playwright specs.
- **Fix:** Don't aim for coverage numbers. Add an integration test per loader/action as you touch it, against the dev DB helpers that already exist in `.server/__tests__/helpers`. Start with create/move/delete/restore in `item-actions`, quota, and permission checks.
- **Why it matters:** The costly regressions in the git log (upload loss, access 500s, trash 500) are all in untested server paths.
- **Status 2026-10-01: open.**
  - **New tests since the audit:** the trash loader's thumbnail filter (`af779ee`) and the upload db machine (29 tests in `app/machines/db`, 7 of them added in `c6751b2`).
  - **Now run automatically:** since 2026-10-01, CI runs every test file against a real Postgres, with nothing excluded: 607 tests in 42 files.
  - **Fixed in passing:** two `removeItemFromCollection` tests had failed since the function switched to an object argument, and now pass (`76c69a5`). `pnpm test` is 583 passing / 9 failing (2026-10-01).
  - **Unchanged:** `app/.server/__tests__` still has 5 test files, there are still 8 Playwright specs, and `item-actions.ts` still has no tests of its own. `trash-loader.test.ts` only mocks it.
- **Status 2026-10-02: open, with `item-actions` coverage started.**
  - **`item-actions.ts` now has tests of its own**, run against a live database:
    - `item-delete-objects` (11): S3 removal, owner access, and only from trash.
    - `item-trash-access` (17): write access, quota amounts on nested and overlapping selections, and batched activities.
    - `upload-activity` (1): no activity write while a transaction is open. It fails on the old code every time.
  - **Counts:** `app/.server/__tests__` has 9 test files. `pnpm test` is 649 passing in 46 files, and CI runs all of them.
  - **Still missing:** create, move and copy in `item-actions`; quota on its own; routes and components. There are still 8 Playwright specs.
- **Status 2026-10-25: open, improving.** CI ran 909 tests in 73 files, all passing, on `bfefbbf` (24 Oct). New since 23 Oct: `remembered-account.test.ts` (3) for the sign-in "Continue as" cookie, and a locked-file case in `item-delete-objects` (item 8). Still missing: create, move and copy in `item-actions`, and components.
- **Status 2026-10-23: open, improving.** `pnpm test` is 905 passing in 72 files (CI green on `82a878e`). New since 8 Oct: `favorite-actions` (16, live DB: access checks, duplicate rows, the usage count) and 26 more `parsers` tests (39 in all: decoding, numeric round-trip, `toUserText`, 400 on bad input), both from items 27 and 28. The favorites e2e spec went from 3 tests to 13, and the search, pinned, navigation and thumbnail specs were brought back in line with the UI (item 20). Still missing: create, move and copy in `item-actions`, and components.
- **Status 2026-10-08 (end of day): open, improving.** Unit test files are at 68 (818 tests, all passing; CI green on `30eeeb4`). `app/.server/__tests__` has 18, adding `upload-quota-charge` (live DB: exact charge, no row without a quota, 10 parallel uploads summed exactly), `share-access` (37), `route-query-actions` (5) and `permission-live-grants` (14). Route tests went from 1 to 3: `app/routes/api/__tests__/quota.test.ts` covers the quota route item 18 named as untested, and `app/routes/__tests__/no-direct-prisma.test.ts` guards item 23. The upload e2e spec went from 1 test to 11 (`9081555`); CI still doesn't run it (item 20). Still missing: create, move and copy in `item-actions`, and components.
- **Status 2026-10-08: open, improving.** Unit test files went from 39 at the audit to 62. `app/.server/__tests__` has 14, including upload safety, trash roots and the size trigger, and `app/machines` has 10. Still 0 component tests, 1 route test, and no test for the quota route (see item 18). The 8 Playwright specs exist but CI doesn't run them (item 20). `bcb227d` fixed the thumbnail spec's setup.
- **Status 2026-11-12: open, `item-actions` create, move and copy covered** (`cba58b3`, `4c837a1`). 14 new cases in `upload-folder-tree.test.ts` (56 there in all), beside the guards earlier items added (subtree, trash, race, workspace, cross-drive):
  - **Copy (6):** fields and facets come over as new rows sharing the File key, a copied folder gets its own Folder row and default view; after `flushItemSizes()` the copy has the source's size, inclusive size and child counts, nested folders too, and the destination gains exactly its bytes and one child; a collaborator with write on the owner's folder can't copy into it (a copy is paid by the copier's drive), nothing written or charged; no access to the source is refused; a source in trash is 404; a folder copy that doesn't fit is 507 with every row rolled back. These pin copy's behaviour for item 68's set-based rewrite.
  - **Move (5):** the old folder loses and the new one gains exactly the moved bytes and children, the moved folder keeps its totals; a collaborator with write on item and destination moves within the owner's drive; read-only on the destination or on any one item refuses the whole batch; an item in trash, a missing id, one already there, a folder into itself, an empty target and a root folder are refused, moving nothing.
  - **Create (3):** Folder row and default view, counted once in the parent; no parent uses the given drive; read-only on the parent is 403.
  - **Mutation check:** dropping the Image facet copy and copying a folder's size instead of starting at 0 failed 4 copy tests; dropping move's per-item write check and its "already there" check failed 2 move tests.
  - **Found:** item 84. Also noted, not a defect claim: a grant covers its own item only (`hasItemPermission`), so write on a folder doesn't let a collaborator read or copy a file inside it.
  - **Still missing:** the rest of `quota-actions`, routes and components.
- **Re-checked 2026-12-25: open.** 189 unit test files, 8 of them for API routes. `quota-actions` still has no test file of its own, and components can't be rendered in a test (Vitest runs in `node` and collects `.test.ts` only).

### 14. Two thumbnail orchestrators

*Architecture debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 2–3 days · source: new*

- **Evidence:** The XState scheduler in `app/machines/thumbnail/` is the documented path, but `components/upload/upload-thumbnail-runner.tsx` still drives the legacy `hooks/useThumbnail.ts` orchestrator. Both have to stay correct through changes like the signing work.
- **Fix:** Move the upload runner onto the scheduler and delete `useThumbnail`. Do this before the signing work so the change happens in one place.
- **Why it matters:** Every thumbnail change costs twice as much, and the two paths can drift apart.
- **Status 2026-10-01: open.**
  - `upload-thumbnail-runner.tsx` still imports `useThumbnail`, and the signing work (`68e5cc9`) landed with both paths still in place.
  - `1a778fd` (2026-09-26) fixed two bugs in the path: an upload job now replaces a queued backfill job for the same item, and the backfill lane no longer stays paused after an upload.
  - The XState pipeline is on trial behind a flag. The legacy hooks stay until the owner signs it off visually.
- **Resolved 2026-10-03** (`935a923`). `useThumbnail.ts`, `useThumbnailBackfill.ts` and `hooks/thumbnail-signal/` are deleted (1,389 lines), and nothing in `app/` imports `useThumbnail` any more. The XState scheduler is the only path. `d11ffae` also makes thumbnails only for cards on screen. `d41dd8e` splits the pipeline by file type.
- **Status 2026-10-03: resolved** (`935a923`). The legacy thumbnail hook pipeline was deleted (1,389 lines), leaving the XState scheduler in `app/machines/thumbnail/` as the only orchestrator. The 8 Oct re-audit and both tables recorded this; this section was not updated at the time (fixed 1 Nov).

### 15. `item-actions.ts` god module

*Code debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 3–5 days, incremental · source: new*

- **Evidence:** `app/.server/item-actions.ts` is 3,544 lines with 58 exports. Next largest: `search-actions.ts` (1,551), `invitation-actions.ts` (1,154), `s3.ts` (1,151).
- **Fix:** Split it by lifecycle (create/upload, move/copy, trash/restore/delete, metadata/metrics) behind the same exports, one slice per PR, with tests added per slice.
- **Why it matters:** Merge conflicts and review effort concentrate in one file, and it has no tests.
- **Status 2026-09-29: declined.** A per-slice plan was drafted, and the owner decided not to split the file. It has grown to 3,668 lines and 59 exports, mostly from `getFolder` in `62ddd1c`. Its tests remain part of item 13. (2026-10-02: 3,665 lines and 59 exports after the trash/restore/delete rewrite.) **8 Oct:** 3,962 lines. TASKS.md now lists "Split `app/.server/item-actions.ts`" under *Someday* with candidate seams (4 Oct), so the decision may be worth revisiting.

### 16. Overlapping UI primitives

*Code debt · Impact 2 · Risk 1 · Effort 2 → **12** · est. 2–3 days · source: new*

- **Evidence:** Radix is imported two ways: the `radix-ui` umbrella (24 imports) and individual `@radix-ui/*` packages (13 imports). Icons come from three sources: `lucide-react` (18 imports), `@remixicon/react` (6) and a 4,309-line `icons.tsx`. There are three global stylesheets (`global.css`, `globals.css`, `theme.css`) plus a `.backup`. Animation uses both `framer-motion` (15 imports) and `@formkit/auto-animate` (1).
- **Fix:** Standardize on the `radix-ui` umbrella, one icon source plus the custom set, and one global stylesheet with a theme layer. Drop `auto-animate`.
- **Why it matters:** Bundle weight and "which one do I use?" friction for every new component.
- **Status 2026-10-01: partly done** (`d8bf186`, 2026-09-25; counts re-checked 2026-10-01).
  - **Done:** `lucide-react`, `@remixicon/react` and `@formkit/auto-animate` are removed, with their icons moved to `icons.tsx` and 0 imports left. 31 files import the `radix-ui` umbrella.
  - **Left:** 5 files still import `@radix-ui/*`: `item-card.tsx` and four under `components/ui/`. There are still three global stylesheets (`global.css`, `globals.css` and `theme.css`), and `framer-motion` is imported in 15 files.
  - **Re-checked 2026-10-25:** still 5 `@radix-ui/*` importers and the same three stylesheets.
  - **Re-checked 2026-12-25:** one global stylesheet is left, `app/styles/globals.css`. The same 5 files import `@radix-ui/*` (all `react-slot`), and `framer-motion` is imported in 11.
  - **Unused shadcn components, kept on purpose** (from the old task list, checked 27 Dec): `calendar`, `carousel`, `chart`, `context-menu`, `drawer`, `form`, `input-otp`, `menubar` and `navigation-menu` have no importer outside `components/ui/`. They were kept in the purge of 14 Aug: what is never imported is never bundled, and `pnpm dlx shadcn@latest add <component>` brings one back. Delete them only if the folder becomes a maintenance problem.

### 17. Unfinished migrations left in place

*Architecture debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 2–4 days · source: TASKS.md*

- **Evidence:** From TASKS.md. Seven workspace routes still point at stubs whose loaders return `null`. `workspaces/create.tsx` isn't registered. The flat and nested item API routes are both registered for five resources. The favorites revalidation work is half-done on `main` (`api/favorites.ts:39` has a commented-out return).
- **Fix:** Finish or revert each one. Start with the favorites work-in-progress, which is small and already live.
- **Why it matters:** Half-migrations double the surface area to reason about, and stubs look like features that work.
- **Status 2026-10-01: partly done.**
  - **Favorites work in progress: finished** (`ea4c2a1`). `unfavorite` now returns `data({ favorited: false })` like `favorite` does. `useFavorite` settles on `fetcher.data`, which the redirect left empty.
  - **Bulk favorite:** `favorite_items` now strips `selectedItems` from its redirect, as its own comment said it should and as `/api/items` does. That gives the previously unused `removeQueryParam` import its use.
  - **Checks:** the typecheck gate passes, and the browser test on 2026-10-01 confirmed it. `unfavorite` answers 200 with `{"favorited":false}` and no redirect. The item-page toggle settled correctly through favorite, unfavorite and favorite (123–327 ms) without navigating. Bulk favorite redirected to `?layout=grid` with `selectedItems` stripped.
  - **Still open:** the seven workspace stubs, the unregistered `workspaces/create.tsx` (also one of the 11 baseline type errors), and five resources registered under both the flat and the nested item API routes.
- **Status 2026-10-08: unchanged, now deferred.** The 4 Oct TASKS.md triage moved the workspace repointing to *Someday* ("workspace-only, so it waits per personal-first"). The stubs and `create.tsx` are still there, and `create.tsx` is still unregistered.
- **Status 2026-11-01: one more decision moved here from item 22.** `createUploadedItem` never sets `workspaceId`, so a file uploaded into a workspace folder is the uploader's personal item (checked on `main`: its `INSERT` has no `workspaceId` column). The owner deferred deciding what it should be (inherit the folder's workspace, its owner, or both) until workspaces are built.
- **2026-12-27: the four tasks of the old task list that belong here.** All deferred until after the personal stash; read again in the code today, all still open.
  - **Point the workspace pages at their stash counterparts.** `folder` is done (`a33a241`), `gallery` too. `file`, `shares`, `favorites`, `collections`, `collection`, `trash` and `recent` are placeholders in `app/routes/workspaces/` whose loaders return `null`. Each needs an explicit `id` in `routes.ts` (a second `route()` on the same file derives the same id and fails the build), `params.workspaceId` passed into the action, and the placeholder deleted. `favorites`, `collections`, `collection`, `trash` and `recent` have no `id` at all, so they collide as soon as they are pointed elsewhere. Keep `workspace.tsx`, `settings.tsx`, `members.tsx` and `index.tsx`: the personal stash has no counterpart for them. Delete or register `create.tsx` (17 lines, unreachable).
  - **Decide `workspaceMiddleware`.** Unregistered since `0828f99` (item 43): the layout loader reads the sidebar's workspaces itself, because the middleware ran its query on every `.data` request for a loader that never revalidates. `app/.server/middleware/workspace.ts` and `workspaceContext` stay for a workspace loader that wants the list without a second query. Register it on the workspace route once such a loader exists, or delete both.
  - **Move the flat item API routes to the nested ones.** `shares`, `favorites`, `versions`, `invitations` and `comments/*` answer on a flat address and on `items/:itemId/…`. Move the remaining flat callers, then remove the flat registrations. `pins` and `locks` have only a flat address and aren't part of this.
  - **Who owns a file uploaded into a workspace** (raised 3 Oct). Today the uploader becomes the item's owner and `workspaceId` is never set, so someone whose access to the folder is revoked keeps every file they put there. Decided by the owner on 27 Dec: it belongs to the workspace. The full rule is written out in [#77](https://github.com/dev-gvili/stashly/pull/77). Build it with workspace uploads.
- **Re-checked 2026-12-25: unchanged.** The workspace stubs, the unregistered `create.tsx`, the five resources registered twice and the missing `workspaceId` in `insertUploadedItem` are all still there.
- **Decided 2026-12-27 by the owner: the files belong to the workspace.** Not built; it comes with workspace uploads.
  - **The rule:** a member can upload, and delete what they uploaded, which goes to the workspace's Trash. Only the workspace's owner and admins can restore it or delete it for good, and they can delete anything. A member who is removed loses access to everything, their own uploads included, and the files stay. A member who chooses to leave can first save copies to their own drive.
  - **Why:** the first thought was that files go back to whoever uploaded them. A team would then lose its contracts or designs the day someone leaves. Shared folders in a personal drive got the same rule (`docs/shared-folders-plan.md`), so there is one to learn.
  - **What the code needs:** an upload into a workspace must set the item's `workspaceId`, and being the uploader must stop giving access: today `directAccessSql` (`permission-actions.ts`) lets a workspace item's `ownerId` open and delete it, and the upload writes an `owner` grant.

### 18. `/api/quota` lets a signed-in user change their own quota

*Code debt (security) · Impact 5 · Risk 5 · Effort 1 → **50** · est. 0.5–1.5 days · source: new (8 Oct); flagged as unverified in `docs/project-analysis-2026-10-04.md`*

- **Evidence:** `app/routes/api/quota.ts` takes `action` and `dataSize` from the request body (`quotaApiRouteInput`, where `dataSize` is `z.coerce.bigint()` with no sign or range check). It applies them to the caller's own quota:
  - `update-total-quota` calls `updateTotalQuota`, and `applyQuotaDelta` documents `total` as an *absolute replacement*. Any signed-in user can set their own storage limit to any number.
  - `items-trashed`, `items-deleted`, `items-restored` and `items-copied` shift `used` and `deleted` by whatever amount the client sends.
  - `items-uploaded` charges a client-supplied size.
- **Who calls what:** a search of `app/` finds no client caller for `update-total-quota`, `items-trashed`, `items-deleted`, `items-restored` or `items-copied`. Since 2 Oct the server charges trash, restore and delete itself (item 8). Only `find-quota`, `verify-free-quota`, `check-free-quota` (the quota machine) and `items-uploaded` (`db.machine.ts`) are still in use.
- **Fix:**
  1. Delete the five unused intents today, and reject non-positive `dataSize` on the rest.
  2. Move the upload charge to the server: charge `item.size` from the `Item` row in an action keyed by `itemId`, and stop taking a size from the client. This also settles part of item 22.
  3. Add a route test that a forged body can't change `total`.
- **Why it matters:** quota is what paid plans sell, and today it can be changed with one `fetch`. Of everything in this register, this is the cheapest fix for the largest risk.
- **Verified by reading the code only.** The endpoint wasn't called, so no data changed.
- **Status 2026-10-08: resolved in code.**
  - `/api/quota` is read-only: `find-quota`, `verify-free-quota` and `check-free-quota`. Every write action, `items-uploaded` included, answers 400, as does a negative or oversized `dataSize`. The schema is a discriminated union on `action`.
  - The upload charge is back in `createUploadedItem`, as the last statement of the row's transaction. `dbMachine`'s `chargingQuota`/`retryingQuota`, the client `updateQuota` helper and the quota machine's `update` path are deleted.
  - Tests: `app/routes/api/__tests__/quota.test.ts` (13; 9 fail against the old route) and `app/.server/__tests__/upload-quota-charge.test.ts` (4, live DB; 3 fail with the charge removed). 10 parallel uploads by one user charged in 297 ms, sum exact. E2E (`9081555`): from the browser, quota grows by exactly the uploaded size, the page sends only reads, and each former write answers 400 (11/11 locally).
  - **Still open:** the size is the client's. `createUploadedItem` charges `data.size`, which `api/items.ts` takes from the form, so a client can still report a smaller file than it stored. Closing it means reading the object's size from S3 (`HeadObject`) before the row is written.

### 19. The Stripe webhook acknowledges events and saves nothing

*Code debt · Impact 3 · Risk 5 · Effort 3 → **24** · est. 1–2 days · source: `docs/project-analysis-2026-10-04.md`*

- **Evidence:** `app/routes/api/stripe.ts` verifies the signature and then, for `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted` and `invoice.paid`, runs only `// TODO` comments and commented-out `prisma` calls. It returns 200, so Stripe marks every event delivered and never retries. `docs/project-overview.md:472` says the handler "syncs subscription state to database", which isn't true today.
- **Fix:** implement the four handlers against the `Subscription` model, keyed by `stripeSubscriptionId` and safe to run twice (Stripe redelivers). Call `updateTotalQuota` from here on a plan change, server-side, which is the legitimate caller item 18 should keep. Test with the Stripe CLI (`stripe trigger`). Correct `project-overview.md`.
- **Why it matters:** a renewal, cancellation or failed payment in Stripe never reaches the database. Users keep paid storage after cancelling, or never get it after paying.
- **Status 2026-11-01: open, deferred by the owner.** Stashly is in private development and the service isn't public, so no real payment reaches the webhook yet. Do it before paid plans go live.
- **Re-checked 2026-12-25: open.** The webhook now sends a `subscription_started` event, and still saves nothing.

### 20. The Playwright specs don't run in CI

*Test debt · Impact 3 · Risk 3 · Effort 2 → **24** · est. 0.5–1 day · source: new (8 Oct)*

- **Evidence:** `.github/workflows/ci.yml` runs the typecheck, `pnpm test` (Vitest), the build and a Docker smoke test. None of its steps runs `test:e2e`, so the 8 specs in `tests/e2e/` run only when someone runs them by hand. `bcb227d` (3 Oct) had to fix the thumbnail spec's setup because it had drifted.
- **Fix:** add a job that reuses the CI Postgres service, builds and starts the app, seeds the auth session (`tests/e2e` global setup), and runs Playwright on Chromium only. If the full suite is too slow for every push, run it nightly. Upload the report as an artifact.
- **Why it matters:** the e2e specs cover upload and thumbnails, the flows with the most costly regressions, and they rot when they don't run.
- **Status 2026-10-08: open, and more is now at stake.** `9081555` rewrote `upload.spec.ts` from 1 test to 11: filing, the exact server-side quota charge, a page that sends only quota reads, and a 400 for every former write on `/api/quota`. 11/11 pass locally (1 worker, 37.2 s); CI still runs none of it. Two things the CI job must handle:
  - **One shared user.** Every spec signs in as the same seeded user, and Playwright runs spec *files* in parallel workers. An upload in `thumbnail-machine.spec.ts` can land inside `upload.spec.ts`'s quota window and break its exact delta. Run with `--workers=1`, or seed a user per worker.
  - **The bucket.** On the 8 Oct run, global setup reported the E2E user back on `default-bucket` and created a new one (`e2e-bucket.ts`). Why it had been reset was not investigated.
- **Status 2026-10-23: open; the suite is green locally.** After the pull the specs had drifted from the UI, and one parallel-worker race was the cause of most failures.
  - **One worker** (`a581626`): `playwright.config.ts` sets `workers: 1`, which settles the shared-user point above. Measured: 8 workers → 37 passed, 9 failed; 1 worker → 51 passed, 1 skipped, 0 failed in 1.9 min. Traces are kept on failure (`'on-first-retry'` never recorded one, because `retries` is 0).
  - **Specs fixed** (`0a1134b`..`b83faa1`): navigation covers the sidebar links that replaced Recent Files; search types into the header `Filters` box after hydration and reads `?query=`; pin and favorite toggles wait for the POST and use exact menu labels; the thumbnail spec asserts stage 3's 512×512 crop, which needs no WebGPU.
  - **The bucket, answered:** `global-teardown.ts` deletes the E2E user, so every run starts with no bucket and `e2e-bucket.ts` creates a new one. Each run leaves one Tigris bucket behind. A stage-2 thumbnail PUT to a just-created bucket failed intermittently on a blocked request, suspected to be its CORS settings not yet applied. Not proven, and not fixed.
  - **Still to do:** the CI job itself.
- **Status 2026-10-30: open; two red tests found running the full suite for item 43, one fixed:**
  - `thumbnail-machine.spec.ts` "a type with no producer publishes nothing rather than inventing a thumbnail" had failed since `51ca00d` (item 40, 26 Oct). It required a metadata save for a `.bin`, and item 40 deliberately stopped sending one for a file with nothing to save. The spec was last changed in `b83faa1` (23 Oct). This is what not running in CI costs: the change shipped green in Vitest and broke a spec nobody ran. **Fixed the same day** (`19f3330`): the probe follows each indexing run to its final state, and the test asserts the `.bin`'s run ends in `indexed` with nothing posted. 3/3 alone, 14/14 for the spec.
  - `navigation.spec.ts`'s sidebar clicks are flaky inside the full suite: 1 to 3 of its 12 tests fail per run, a different link each time, with the page left on the `?layout=grid` URL it rewrites itself to. The spec passes 36 of 36 run alone. It is not from item 43's layout change: a control run with `main`'s `layout.tsx` failed 2 of 36 the same way. Not fixed.
- **Status 2026-11-01: resolved** (`85f85b9`, `461f7e8`). CI has an `e2e` job: the dev server on port 80 (`ip_unprivileged_port_start=80`, so `playwright.config.ts` and the auth origins stay as they are), a throwaway pgvector Postgres with the migrations and the `free` plan row, Chromium, one worker, and real Tigris storage with the keys in the repository secrets `AWS_ACCESS_KEY` / `AWS_SECRET_KEY`. An S3 stand-in can't replace it, because `createUserBucket` calls Tigris's own bucket-settings API. The report and traces are uploaded pass or fail. It runs on every push: 65 passed in 4.1 min (`85f85b9`) and 6.3 min (`461f7e8`), job 5.6–7.5 min.
  - **The bucket leak:** `global-teardown.ts` empties and deletes the E2E user's bucket, never the placeholder `default-bucket`. On CI Tigris answered `BucketNotEmpty` right after emptying it (the bucket listed 0 objects, 0 multipart uploads and 0 versions minutes later), so the delete retries up to 5 times, 3 s apart: `461f7e8` deleted it on attempt 2, both local runs on the first. The one bucket `85f85b9` left was deleted by hand.
  - **The navigation flake:** the trace of a failure shows the click at 55.6 s, while the page was still hydrating, and `LayoutMenu`'s `?layout=grid` rewrite request at 56.3 s, with no `/images` request at all: the rewrite's navigation replaced the click's. Each sidebar test now waits for that rewrite before clicking. Full local run 62 passed / 3 failed before, 65 / 0 after (10.2 min).

### 21. Embedding backfill loads a WebGPU model on the main thread of every tab

*Architecture debt · Impact 3 · Risk 3 · Effort 3 → **18** · est. 1–2 days · source: TASKS.md (Active)*

- **Evidence:** from TASKS.md. `useEmbeddingBackfill` arms on every new tab and lazy-loads `@/workers/embedding.ai` on the page rather than in a worker. It runs a WebGPU model on the main thread, and it fails on the owner's machine. `c8f3fd1` (2 Oct) embeds in batches of 16 and releases the model when idle, which reduces the cost but doesn't move it off the main thread.
- **Fix:** run the model in a dedicated worker (the repo already has `app/workers/`). Elect one tab with the Web Locks API (`navigator.locks.request('embedding-backfill', …)`) so N open tabs don't each load the model.
- **Why it matters:** jank and GPU memory multiply with every open tab, and a failure here is silent until search quality drops.
- **Status 2026-10-09: resolved, and measured in a browser** (`df68279`).
  - **Worker:** `app/workers/embedding.worker.ts` loads and runs the model. `embedding.ai.ts` keeps its API and became the page-side client, so the search query, re-ranking, indexing and the backfill are unchanged. Each batch is still one `ai-queue` job that awaits the worker's reply, which keeps one GPU job at a time across the page and the worker. Release terminates the worker, freeing its whole GPU device.
  - **One tab:** `runInOneTab` takes the `stashly:embedding-backfill` Web Lock with `ifAvailable`. A tab that finds it held reports `skipped`, "Running in another tab", instead of loading the model and embedding the same chunks.
  - **Build:** `embedding.worker-*.js` is emitted on its own (541.87 kB, with the model library); the page's `embedding.ai-*.js` is 1.37 kB.
  - **Tests:** `runInOneTab` (4, fake lock manager). The batching and idle-release tests now run against a fake worker that speaks the real protocol, with two new failure cases (an error reply keeps the worker; a crash fails the waiting request and the next call starts a new worker). `pnpm test` 824/824 (68 files), type gate clean, `pnpm build` passes.
  - **Measured 2026-10-09** in the owner's Chrome 154 (Intel gen-12lp, WebGPU), dev server, embedding the same two texts with the model already cached:
    - Old code (model on the page): main-thread long tasks of 122, 57, 65 and 1,035 ms, **1,279 ms blocked**; 2,787 ms end to end; no worker.
    - New code (model in the worker): **no long tasks, 0 ms blocked**; 3,261 ms end to end; one `embedding.worker.ts` started. One run each, so the ~0.5 s difference in wall time is indicative only.
    - Vectors: 2 × 768 dimensions, each of norm 1. A first, uncached run took 11,081 ms, also with no long tasks.
    - **Idle release:** one `terminate()` about a minute after the last embedding.
    - **One tab:** with the lock held in another tab, a fresh tab's automatic backfill made 0 `pending_search_embeddings` requests; with it free, 1. (The page loads ~290 resources, past the 250-entry default timeline buffer, so the requests were counted by wrapping `fetch` in an init script.)
    - The D3D failure in TASKS.md did not occur in these runs.
  - **Not verified:** GPU memory while the worker and a page model are both loaded (the worker has its own WebGPU device, so that memory is held twice), and a production build: these runs were against the dev server.

### 22. Open decisions in the upload and onboarding paths

*Architecture debt · Impact 2 · Risk 3 · Effort 2 → **20** · est. 1 day once decided · source: TASKS.md*

- **Evidence:** three questions are written up in TASKS.md and not yet decided:
  1. ~~**Quota when every retry fails:** `dbMachine` charges after the `Item` row exists (`chargingQuota` ⇄ `retryingQuota`). If every retry fails, the item exists uncharged.~~ **Settled 2026-10-08** by item 18: the charge is in the row's transaction, so there is no retry and no unbilled row.
  2. **Failed onboarding:** `onboardNewUser` runs in better-auth's `user.create.after` hook. If bucket, drive or root creation fails, can the user still sign in later with no bucket?
  3. **Workspace uploads:** `createUploadedItem` never sets `workspaceId`, so a file uploaded into a workspace folder is the uploader's personal item.
- **Fix:** decide each one, then write a test that pins the decision. Moving the upload charge to the server (item 18) settles question 1.
- **Why it matters:** each one is a quiet way for quota, ownership or account state to drift from what the UI shows.
- **Status 2026-11-01: resolved** (`7e2e9c1`, `36eff9f`). The owner decided the two left:
  - **Failed onboarding: run it again.** Read from the code first: onboarding ran only in the create hook, so a failed run left the row without a bucket, root or drive for good. It couldn't have been re-run either: `Drive.ownerId`, `Subscription.ownerId` and `Quota.driveId` are unique, so a second run failed at the first row the first had made, and the machine's "already onboarded" guard read a context field that was never set. Now every step finds before it creates (subscription and drive by owner, quota by drive, root by drive), a new bucket is written to the row at once and reused while it exists, and a complete row ends the run in `alreadyOnboarded`. `withOnboardingFields` re-runs onboarding when the stored row is still incomplete, waiting 60 s after a failed re-run, and one run per user is shared in the process. Red first: 4 of 18 failed (a unique-constraint error, `failure` instead of `alreadyOnboarded`, no re-run); now 20 of 20 (`onboard.machine.test.ts`, live DB with storage faked, and `session-user.test.ts`). Not exercised against the dev server: it needs a broken account in the database.
  - **Workspace uploads:** deferred with workspaces, recorded under item 17.

### 23. Prisma calls made directly from route modules

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 0.5–1 day · source: TASKS.md (Active), confirmed 8 Oct*

- **Evidence:** four route modules import `prisma` from `@/services/db` and query it directly: `routes/api/shares.ts` (`item.findUnique`, `permission.findFirst`, `shareLink.findMany`), `routes/stash/gallery.tsx`, `routes/stash/shares.tsx` and `routes/workspaces/workspace.tsx`. Every other route goes through `app/.server/*-actions.ts`, where access checks live.
- **Fix:** move each query into the matching `*-actions.ts` next to its access check. Then add the `no-restricted-imports` rule for `@/services/db` under `app/routes/` that TASKS.md proposes as the linter's first rule (item 12).
- **Why it matters:** access checks are enforced in the actions layer. A route that queries Prisma directly is a place where one can be forgotten. `api/shares.ts` reads permissions itself.
- **Status 2026-10-08: done for every personal route; `workspace.tsx` deferred** (`bb321a3`, `e9f163b`).
  - `api/shares.ts` lists links through `listShareLinksForItem` (share-actions), with the same rule the route ran inline: owner, or a live `write`/`owner` permission; 404 for a missing item, 403 otherwise.
  - `stash/shares.tsx` calls `getItemsSharedWithUser`, and `stash/gallery.tsx` calls `getGalleryMedia` (thumbnail-actions), which writes `ownerId` after the URL filters.
  - None of the three failed open before the move. Each was already scoped to the session user, and the gallery's URL filters build `{ AND: [...] }`, so `?owner=` could only narrow it.
  - **Guard:** `app/routes/__tests__/no-direct-prisma.test.ts` fails on any `@/services/db` import under `app/routes/`. It stands in for the `no-restricted-imports` rule until item 12. Its one exception is `workspaces/workspace.tsx`, and it also fails if that entry outlives the import.
  - **Deferred:** `workspace.tsx` (six queries) is workspace-only, so it moved to TASKS.md *Someday* per personal-first.
  - Moving `api/shares.ts` turned up items 25 and 26.
  - Tests: `route-query-actions.test.ts` (5, live DB). `pnpm test` 804/804 (67 files), the type gate is clean and `pnpm build` passes.
- **Status 2026-11-01: resolved.** `workspace.tsx`'s six queries moved to `getWorkspaceOverview` (workspace-actions), which checks `viewer` **before** looking the workspace up. Before, the route looked it up first, so a non-member got 404 for an unknown id and 403 for a real one, which told them which ids exist; now both answer 403. The queries run in parallel. `no-direct-prisma.test.ts` has no exceptions left. `pnpm test` 1151/0 in 96 files (one fewer: the guard's two tests became one), type gate exit 0.
  - **Noticed, not fixed:** the loader still sends `storageBytes: 0n` and `status: 'offline'` for every member, placeholder values the page displays.

### 24. Slow first page load (cold document TTFB)

*Architecture debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 1–3 days · source: TASKS.md (Active)*

- **Evidence:** from TASKS.md, measured 2026-09-25 against the production build. The stash document's first load had a **1,752 ms** TTFB, against 354 ms warm, with 254 KB of HTML and 44 signed thumbnail URLs. The server log showed the same document at 2,997 ms. The `.data` request for the same route is fast.
- **Fix:** profile one cold request before changing anything: route module loading, the signing cache's first window, and the session lookup. Signing is already cached per window (item 5), so 44 cold signatures is the first suspect. Since `d11ffae`, only on-screen cards get thumbnails, so check whether the loader can sign only the first page of thumbnails.
- **Why it matters:** the first load is the first impression, and it's 5× slower than the same page warm.
- **Status 2026-10-09: resolved** (`57f499c`). The suspects above were wrong: neither signing nor the loader was slow.
  - **Cause, measured:** the server build left every dependency external, so its first import (on the first request) loaded **1,697 separate files** from `node_modules`. A module-hook count showed **81% of that import (4,594 of 5,675 ms) was resolving and reading files**, ~2.7 ms each on this Windows machine. A CPU profile of a cold `/api/health` agreed (5.3 s under the deferred build import, mostly file-system calls). Every first request paid it: a page, a redirect, `/api/health`. A static file did not (12 ms).
  - **Fix:** `vite.config.ts` bundles every dependency into the server build (`environments.ssr.resolve.noExternal`, build only; dev unchanged). Only Node built-ins stay external; the import loads **38 files**. Separately, dotenvx was replaced by `process.loadEnvFile` (`app/.server/env.ts`): importing dotenvx ran hardware probes including a shell command, 597–709 ms per process against 0.6–1.1 ms.
  - **Rejected:** loading the build at boot instead. It only moved the same seconds into startup.
  - **Measured (fresh production server, same harness):** first page **4,055–15,119 ms → 761–1,724 ms** in 9 of 10 runs (one run at 5,709 ms, with its warm requests also 2–4× slower); startup 629–2,322 → 522–968 ms; server-build import 4,828–18,440 → 432–659 ms.
  - **Same output:** status codes match on 30 routes; captured back to back, the bodies differ only in request timestamps.
  - **Linux:** CI's production image answered its first `/api/health` in **1,610 ms before and 566 ms after** (server logs of the `docker` job, runs on `9c2e75a` and `f731933`; one run each). The bundled image also passed CI's boot checks: 200 with a database, 503 without.
  - **Left:** the first page is still ~1 s against ~0.1 s warm, roughly half the (now small) build import and half first database/session setup.

### 25. Share-link actions had no access check

*Code debt (security) · Impact 4 · Risk 4 · Effort 1 → **40** · est. 0.5 day · source: found 8 Oct while moving `api/shares.ts` (item 23)*

- **Evidence:** `app/.server/share-actions.ts` had no access check: no `assertItem*` call, and no user passed to any mutation. The `/api/shares` action called `createViewLink`, `createEditLink`, `createEmbedLink`, `createUploadLink`, `updateShareLinkScope`, `updateShareLinkType`, `expireShareLink`, `updateShareLink`, `revokeShareLink` and `revokeAllShareLinksForItem` with only the id from the form. Only the route's *loader* checked access.
- **Impact today:** any signed-in user could create links on any item, and re-scope, retype, re-password, expire or revoke any link whose id they knew. No route resolves a share link yet, and a link's permission row lists no users, so a forged link granted no read access. It would have become a read hole the day a link resolver shipped. Read from the code; the endpoint was not called.
- **Fix:** every action takes the acting user as its first argument and checks it itself, so a new caller cannot skip it. `assertCanManageItemShares` keeps the loader's rule: owner, or a live `write`/`owner` permission (not soft-deleted, not expired). `assertCanManageShareLink` finds the link's item from its permission row first. The three generic `updateShareLink` calls in the route became `updateShareLinkSettings`.
- **Status 2026-10-08: resolved** (`bb321a3`). `share-access.test.ts` (37, live DB): a stranger, a read-only grantee and a grantee whose write permission expired each get 403 on all 11 operations, with the item's links unchanged. The owner and a live writer can manage links. Missing items and links answer 404.

### 26. `hasItemPermission` counts soft-deleted and expired permissions

*Code debt (security) · Impact 4 · Risk 3 · Effort 1 → **35** · est. 0.5 day · source: found 8 Oct while fixing item 25*

- **Evidence:** `hasItemPermission` (`permission-actions.ts:387`) matches any `Permission` that lists the user with a satisfying role. It has no `deletedAt: null` and no `expiresAt` check. `assertItemPermission` and `assertItemAccess` build on it. Canceling an invitation revokes by stamping `deletedAt` (`invitation-actions.ts:1087`, `:1142`), and permissions can carry `expiresAt`.
- **Not verified end to end:** whether a canceled invitee still passes `assertItemAccess`, which depends on whether a pending invitation's permission already lists them.
- **Fix:** confirm in a rolled-back transaction, then add both filters to `hasItemPermission` and run the full suite, since every access check goes through it. Item 25's `assertCanManageItemShares` filters both itself for this reason.
- **Why it matters:** a revoked or expired share that still opens the file is a privacy failure the owner cannot see.
- **Status 2026-10-08: resolved** (`1a8102a`). **Confirmed 2026-10-08** in a rolled-back transaction: an expired grant and a soft-deleted grant both passed `hasItemPermission` and were both listed by the `accessibleBy` filter. **Canceling does not leak**: a pending invitation's permission has no users (`invitation-actions.ts:621`); the invitee is attached only on accept (`:903`), and only pending recipients can be canceled. **Expiry does**: an accepted share with an end date kept working after `expiresAt`.
  - **Fix:** `livePermission()` in `app/utils/permissions.ts` (`deletedAt: null`, and `expiresAt` null or in the future) is ANDed into every access decision: `hasItemPermission` (so `assertItemPermission` and `assertItemAccess`), `hasLinkPermission`, `hasRecipientPermission`, the batch `assertItemsAccess`, and the `accessibleBy` item filter that decides what a user's listings show. Workspace sync and removal queries maintain rows rather than decide access, and are unchanged.
  - **Tests:** `permission-live-grants.test.ts` (14, live DB) fails 8 on the old code: every expired and deleted case. The live-grant and owner cases pass on both. `item-filters-coverage.test.ts` pinned the old `accessibleBy` shape, and now requires the live-grant conditions. `pnpm test` 818/818 (68 files), the type gate is clean and `pnpm build` passes.

### 27. Favorites skipped the access check and stacked duplicate rows

*Code debt (security) · Impact 4 · Risk 4 · Effort 1 → **40** · est. 0.5 day · source: found 23 Oct during the post-pull E2E pass*

- **Evidence:** `addFavorite` and `addFavorites` (`item-actions.ts`) took any item id with no access check, and `getFavoritedItems` listed every favorited row. Anyone holding an item id could favorite another user's file and read its name, size and thumbnail from their own Favorites page. A favorite made while a share was live stayed listed after the owner revoked it. `Favorite` has no unique constraint (by design, see `stashly-prisma-data`), so a double submit stored two rows and `removeFavorite` deleted one: Unfavorite answered 200 and the item stayed. `/api/favorites` parsed its body outside the `try`, so a malformed request was a 500.
- **Fix:** read access through the existing checks, applied in the action so no caller can skip it.
- **Status 2026-10-23: resolved** (`6522ba0`).
  - `addFavorite` runs `assertItemAccess`; `addFavorites` runs `assertItemsAccess` for `read`, all-or-nothing for the batch. An unshared or unknown id is a 403.
  - `getFavoritedItems` and the favorites usage metric filter with `itemAccessWhere(userId, 'read')`, a new export of `permission-actions.ts` (owner, or a live grant, and workspace membership) that `assertItemsAccess` now uses too. A revoked share drops off the list.
  - `addFavorite` checks before inserting; `removeFavorite` deletes every row for the user; the usage metric counts items, not rows.
  - The route parses inside the `try`: bad input is a 400.
  - **Tests:** `favorite-actions.test.ts` (16, live DB); `favorites.spec.ts` (13), with a second seeded user who owns an unshared, a shared and a revoked item.

### 28. Form and search decoders mangle typed text

*Code debt · Impact 3 · Risk 2 · Effort 1 → **25** · est. 0.5 day · source: found 23 Oct during the post-pull E2E pass*

- **Evidence:** `parseSearchParams` and `parseFormData` (`app/utils/parsers.ts`) decoded the whole string with `decodeURIComponent` before `qs` split it. A space (`+`) arrived as a literal `+`, so every multi-word search matched only as a "Similar name", and an encoded `&` or `=` split a value. The form decoder also turned any numeric-looking text into a number (`"007"`, `"1e3"`, `"2024"`) and `"true"`/`"null"` into values, so renaming a file to "2024" or searching for "true" failed `z.string()`. Both parsers threw a plain error on a schema mismatch, which routes answered as 500.
- **Status 2026-10-23: resolved** (`65fe46b`).
  - Both decoders hand decoding to `qs` (its `defaultDecoder`, once per key and value). A value becomes a number only when it writes back as the same text, so `"007"` and `"1.50"` stay strings.
  - `toUserText(...)` (`app/utils/converters.ts`) wraps 20 free-text fields in `api.schemas.ts`, turning a decoded number or boolean back into the text the user typed.
  - Schema and parse failures throw `INVALID_INPUT`, which `toErrorInfo` maps to 400. The rule (parse inside the handler's `try`; wrap free text in `toUserText`) is in CLAUDE.md.
  - **Tests:** `parsers.test.ts`, 13 → 39.

### 29. Trash listed every user's trashed items

*Code debt (security) · Impact 4 · Risk 4 · Effort 1 → **40** · est. 0.5 day · source: found and fixed 3 Oct while building the trashed-folder view; missed by the 8 Oct re-audit, recorded 25 Oct from git history*

- **Evidence, from the commit:** the Trash loader seeded `currentUserId`, which `item.filters.ts` documents as *not* a scoping filter, so its `where` was status and type only. Every signed-in user's Trash page listed every user's trashed items.
- **Status 2026-10-03: resolved** (`32d1431`). The Trash query always includes `ownerId` = the signed-in user, and a loader test pins it. The new trashed-folder route (`/:me/stash/trash/folders/:id`) answers 404 for a folder that isn't the user's, isn't a folder or isn't in trash, so a live folder can't be browsed through it. `pnpm test` 737/737 at the time.
- **Not re-verified on 25 Oct:** read from the commit message and its test, not reproduced.

### 30. Signed cookies fall back to the literal secret `'secret'`

*Code debt (security) · Impact 2 · Risk 2 · Effort 1 → **20** · est. 0.5 day · source: found 24 Oct during the sign-in redesign*

- **Evidence:** `app/.server/theme.ts:10` (`color-scheme`) and `app/.server/remembered-account.ts:16` (`last-account`, added in `e286ffd`) both sign with `process.env.COOKIE_SECRET ?? 'secret'`. The local `.env` has no `COOKIE_SECRET`, so both run on the fallback today. `deploy/README.md` lists `COOKIE_SECRET` as a required Fly secret, but nothing enforces it: a deploy that misses it starts normally.
- **Impact:** small today. Both cookies are display-only. `last-account` picks the name and avatar on the "Continue as" card, and the card re-runs that provider's full OAuth flow, with only github, google and microsoft accepted. Anyone who knows the secret could forge either cookie, but neither grants access. It matters the day a signed cookie carries something the server trusts.
- **Fix:** one helper that reads `COOKIE_SECRET` and throws at module load in production when it is unset. Both cookies use it. Set the variable in the local `.env`. (This line used to say "as `stripe.ts` does for its key", but `stripe.ts` passes the key to `new Stripe` and checks nothing.)
- **Status 2026-10-26: resolved** (`074c06e`). Both cookies call `cookieSecret()` in `app/.server/env.ts`. It reads **`SESSION_SECRET`**, not `COOKIE_SECRET`, because the local `.env` and `app/stashly.d.ts` already declare that name (owner's call). It throws when the module loads under `NODE_ENV=production` if the variable is unset or empty, and falls back to `stashly-dev-only-cookie-secret` elsewhere. Importing it from `env.ts` also loads `.env` first, which neither cookie module did. CI's two `docker run` steps and `deploy/README.md` use the new name. Measured with a probe that loads the module and parses a serialized `color-scheme` cookie (`.claude/evidence/cookie-secret-{before,after}.json`): before the fix, production loaded with no secret and the cookie verified against `'secret'` even with a secret set. After it, production without a secret throws, and with one the cookie verifies against that secret only. 3 new tests in `env.test.ts`; `pnpm test` 972/0 in 81 files, type gate exit 0, build clean. **Before the next `fly deploy`, set the Fly secret `SESSION_SECRET`.** The server no longer boots without it, and a `COOKIE_SECRET` already on Fly is now unused.

Items 31–44 come from the Upload Call Audit (10 Oct, `docs/upload-call-audit.md`): every call one uploaded file causes, traced through the code and checked against one measured 8.46 MB upload. Its per-file counts and "× 100,000 files" totals are traced, not measured. On 25 Oct each finding was re-checked against `main`; where a line below says *per the audit*, it wasn't re-read in code that day.

### 31. Uploads can go past the storage total

*Code debt · Impact 3 · Risk 4 · Effort 1 → **35** · est. merge · source: fixed 10 Oct on a branch that was never merged; recorded 25 Oct*

- **Evidence, from the fix's commit:** the file machine's quota guard was commented out, and its result was stored by a plain action whose return value XState discards, so a "denied" answer still created the multipart upload. The server charge in `createUploadedItem` never compared against the total, so a direct API call was always accepted. Measured on the dev DB at the time: a denied UI upload and a direct-API upload both landed and left the quota at −151,000. `main` still has no `withinTotal` in `quota-actions.ts`.
- **Fix (written):** `onItemsUploaded` puts `used + size <= total` in the row-locked UPDATE's own `WHERE`; a charge that doesn't fit throws 507 and rolls back the whole transaction, Item row included. The client guard reads the done event and a denied file fails before any bytes move.
- **Status 2026-10-25: resolved** (`059d0aa`, PR #26 squash-merged). Before merging, the branch was rebased onto `main`: its code patches were identical to the originals, `pnpm test` 914/0 in 74 files, the type gate exit 0, and CI green on the rebased head. CI is green on `059d0aa` too. Still open from item 18: the charged size comes from the client form, not from S3.

### 32. Search-index writes skip the ownership check

*Code debt (security) · Impact 3 · Risk 5 · Effort 2 → **32** · est. 0.5–1 day · source: Upload Call Audit (flagged "not tested yet"), confirmed in code 25 Oct*

- **Evidence:** in `app/routes/api/items.ts`, `save_media_metadata` (`:338`) calls `upsertImageFacet(itemId, …)` and the other facet writers, `save_ocr_page` (`:505`) calls `appendSearchPage({ itemId, pageNum, text })` and `save_search_chunk_embeddings` (`:518`) calls `setSearchChunkVectors(entries)`. None of the three actions takes a user (`search-actions.ts:119`, `:704`; `item-actions.ts:1489`), so none can check one. Any signed-in user holding an item id can rewrite another user's EXIF and media facets, append search text to their file, or overwrite chunk vectors by chunk id.
- **Impact:** search poisoning and metadata tampering across accounts; no read of the victim's data. The same class as items 25 and 27.
- **Fix:** pass the session user and run `assertItemAccess(userId, itemId, { role: 'write' })` in each action, as CLAUDE.md requires. For vectors, read the distinct `itemId`s behind the chunk ids in one query and check those. A scanned PDF sends up to 30 of these per file, so keep it to one check per request.
- **Status 2026-10-25: resolved** (`41f2efe`). `saveMediaMetadata` (moved out of the route into `search-actions.ts`), `appendSearchPage` and `setSearchChunkVectors` take the session user and assert `write`. The facet and chunk writers they call stay unchecked because `reindexTextItems` shares them and its candidates are already the user's own. Vectors: one `findMany` maps the chunk ids to their distinct items, then one `assertItemsAccess`; a refused chunk refuses the batch. The route answers a refusal with its real status, 403, where it used to send a 200 with `success: false` and an undefined message. Tested with a second user on the dev DB (`search-index-access.test.ts`, 12 tests): no access and `read` are refused with nothing written, owner and `write` grantee succeed, a mixed vector batch is refused whole. `pnpm test` 926/0 in 75 files, type gate exit 0, build clean.

### 33. Cancelled and failed uploads never abort the multipart upload

*Infrastructure debt · Impact 2 · Risk 3 · Effort 2 → **20** · est. 0.5 day · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `abortUpload` (`app/machines/multipart/s3.mulipart.utils.ts:240`) has no importers. On a user abort the file machine forwards `@multipart.upload.abort`, which only trips the `AbortController` in `s3.multipart.stream.ts`; when part retries run out, the file is "treated as aborted" (`reviset/file.machine.ts:379`). Neither path calls `abort-multipart-upload`, so the uploaded parts stay billed in S3. The 2 Oct orphan sweep (item 9) aborted 85 stale uploads, which is what this leaves behind.
- **No backstop:** Tigris rejects an `AbortIncompleteMultipartUpload` lifecycle rule (item 9, tested 2 Oct), so the only cleanup is running `scripts/sweep-s3-orphans.ts` by hand.
- **Fix:** invoke `abortUpload` on both paths. Without a lifecycle rule, the client call is the only thing that cleans up on time.
- **Status 2026-10-25: resolved** (`8a79e89`). Both paths now go through an `abortingUpload` state in `reviset/file.machine.ts` that runs the existing `abortUpload` actor with the file's key and upload id, then reaches `aborted` whether or not the call succeeds, so the manager always gets its slot back and a failed abort is left to the sweep. The server side already existed and only aborts in the session user's own bucket. `file-abort-multipart.test.ts` (3): retries exhausted, user cancel, and a failing abort call. Not measured in a browser.
- **Follow-up 2026-10-25** (`e4aeb0e`): a failed `complete-multipart-upload` also aborts now, through `abortingFailedUpload`, and still ends in `error` with the original reason. A refused complete has already been aborted on the server, so the route's `abort-multipart-upload` answers `NoSuchUpload` as done instead of a 500 (Tigris returns `NoSuchUpload`, 404, checked against the dev bucket with a made-up upload id). Tests: 2 more in `file-abort-multipart.test.ts` (5 in all), and `upload-abort.test.ts` (3): aborts in the session's bucket, gone counts as done, any other S3 error still throws. `pnpm test` 953/0 in 79 files.

### 34. Upload requests retry 4xx answers five times

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1–2 h · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `retryFetch` (`s3.multipart.stream.ts:10`) handles 429 on its own; any other non-OK answer throws inside its `try`, the `catch` logs it and retries with growing backoff. A 403 (access revoked mid-upload) or a 400 is retried five times; per the audit, the presign backoff adds up to about 5 minutes before the upload fails.
- **Fix:** retry 429, 5xx and network errors; fail at once on any other 4xx.
- **Status 2026-10-25: resolved** (`8ac03d9`). `retryFetch` throws a 4xx other than 429 on the first answer with its status attached; 429, 5xx and network errors still retry. With item 33, a part request refused mid-upload now fails the file at once and aborts its parts. `retry-fetch.test.ts` (8): 400/403/404/413 make one attempt, 503→500→200 and 429→200 retry, five 500s give up, a network error retries.

### 35. A database session lookup on every request

*Architecture debt · Impact 3 · Risk 2 · Effort 2 → **20** · est. 0.5 day · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** the `session` block in `app/.server/auth.ts:64` has no `cookieCache`, so every request to the server reads the session from the database. Per the audit that is 5–6 lookups per file, and about 205 for a 1 GiB file just to presign its parts.
- **Measured 2026-10-25** (upload audit re-run, `.claude/evidence/upload-audit-before.json`): `session` was scanned exactly once per request to our server, 12 times for a 10 MB upload and 30 times for a 100 MB one. `user` took about one more index lookup per request on top, so a lookup looks like 2 SQL statements (inferred from the counters, not from a query log). A fix should show `session` scans falling toward 0 with the same request counts.
- **Fix:** better-auth `session.cookieCache` with a short `maxAge`. The trade-off is the owner's call: a revoked session stays valid until the cache expires.
- **Status 2026-10-25: open, decided.** The owner chose a 5-minute `maxAge`. Not turned on yet: on sign-up, better-auth caches the session from the user row it just created (`api/routes/callback.mjs`, `setSessionCookie(c, { session, user })`), while `onboardNewUser` writes `bucket`, `rootId` and `driveId` to the database only, and the `user.create.after` hook runs through `queueAfterTransactionHook`. A new user's cached session could therefore carry no bucket for up to 5 minutes. Needs the cache cookie rewritten from the database after a sign-up callback, then a test.
- **Status 2026-10-25 (later): resolved in code** (`c1dc745`), not yet measured.
  - **Cache:** `session.cookieCache` with `maxAge` 5 minutes in `auth.ts`.
  - **Refresh:** nothing in the browser calls `get-session`; every lookup is a server-side `auth.api.getSession`, which puts the refreshed cache cookie in its own returned headers and drops it. `authMiddleware` now asks for those headers and forwards the cookie onto the page or `.data` response (`forwardSetCookies` in `session-user.ts`). Without it the cache would have been written once at sign-in and lapsed for good 5 minutes later. API routes outside the layout (`/api/s3/upload`, `/api/items`) read the cookie but don't refresh it.
  - **Sign-up:** `customSession` runs on every lookup, cache hits included (`custom-session/index.mjs`); it now fills `bucket`, `rootId` and `driveId` from the database when the session lacks them or holds the `default-bucket` placeholder (`withOnboardingFields`). Only a session cached before onboarding finished takes that query.
  - **Tests:** `session-user.test.ts` (11, no DB): the fallback reads nothing for an onboarded user and fills each missing field; the forwarder copies the cookie, keeps a route's own cookies, and leaves an immutable redirect alone. `pnpm test` 948/0 in 78 files, type gate exit 0, build clean.
  - **Encrypted, 25 Oct** (`better-auth-security-best-practices`): `strategy: 'jwe'`. The payload holds the session (token, IP, user agent) and the user (email, bucket, plan ids); the default `compact` is base64 with an HMAC, readable by anyone who sees the cookie. The cookie measured 1,529 characters with no readable id, email or bucket, `HttpOnly; SameSite=Lax; Max-Age=300`, plus `Secure` once served over HTTPS. The secret is 32 characters.
  - **Measured server-side 25 Oct** (a deleted script against the dev DB with a real dev session, calling `getSession` the way `authMiddleware` does): the first lookup returned `session_data` in its headers; with it, 5 lookups did **0** `session` table scans and returned the user with `bucket` and `rootId` 5/5, against **5** scans for 5 lookups with `disableCookieCache`.
  - **Re-measured in the browser 25 Oct** (`.claude/evidence/upload-audit-after.json`, same method as the baseline): request counts unchanged (18 and 54), rows written unchanged; `session` scans **12 → 0** for 10 MB, but **30 → 14** for 100 MB. The cookie had expired about 4.8 s into that upload, and the upload routes, outside the layout, dropped the refreshed cookie just as the middleware had before `c1dc745`, so every API call read the database until the next `.data` load. Inferred from timing; `pg_stat` gives totals only.
  - **API routes, 25 Oct:** `/api/s3/upload`, `/api/items`, `/api/quota` and `/api/thumbnails` now export `middleware = [authMiddleware]` and read the session from context instead of calling `getSession` themselves (owner's OK; CLAUDE.md's rule for `api/` routes updated). `auth-middleware.test.ts` (7): the refreshed cookie is forwarded, none is added while fresh, no session redirects before the route runs, and each of the four routes keeps the middleware. **Measured with an expired cookie** (tab idle 396 s against a 300 s cookie): a 10 MB upload did **1** `session` scan for 12 server requests (the first, `check-free-quota`, refreshed it).
  - **Status 2026-10-25: resolved.** A real new-account sign-up (the `withOnboardingFields` path) was not tried; it has unit tests only. Now item 116.

### 36. The folder path is resolved again for every file of a folder upload

*Architecture debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 1–2 days · source: Upload Call Audit (per the audit)*

- **Evidence:** `createUploadedItem` resolves each file's folder path in its own transaction: an advisory lock and an `item.findMany` per level, even once the folders exist. Traced: 6 DB calls and 1 transaction per file at 3 levels, about 600,000 calls for a 100,000-file folder.
- **Fix:** resolve the folder tree once per batch and file each upload by the leaf's id. Measure a folder upload before and after.
- **Status 2026-10-25: open.** The owner chose to measure a real folder upload first (calls, transactions and lock waits per file), then decide on a design with the numbers.
- **Measured 2026-10-25** (200 × 1 KB files, 4 levels, `.claude/evidence/folder-upload-before-*`): 20 statements and 2 transactions per file, 10 of them for the folder path (BEGIN, a lock and a lookup per level, COMMIT), 48% of the server time. Lock waits were round trips, not contention: an advisory lock took 6.2 ms at p50, like every other statement.
- **Status 2026-10-26: resolved in code.** `addBatch` sends one `resolve_upload_folders` request before its files start; `resolveFolderTree` finds or creates the whole tree with one query per depth level and one INSERT for every missing folder, under one advisory lock per uploader. Each file posts its leaf folder as `parentId`, which `createUploadedItem` checks for write access, then writes `Item`, `File`, `Permission`, the user link and the quota charge as one statement (no transaction; a refusal writes and charges nothing). Files without a resolved folder resolve their key path the same way, as a batch of one. Proved first in rolled-back transactions against the dev DB (`.claude/evidence/folder-upload-proof.json`: identical rows, sizes, counts and quota to the old path, and the same refusals). Measured with a real browser upload of `app/` (639 files, 71 folders; `app/assets` is empty and a folder input cannot carry it), each run into a fresh empty folder, every file checked in the DB and in S3 (`.claude/evidence/folder-upload-app-*`):

  |  | before | after |
  |---|---|---|
  | DB statements | 11,600 | 1,284 |
  | transactions | 1,278 | 1 |
  | advisory locks | 1,824 | 1 |
  | statements per file | 14–24 (p50 18) | 2 |
  | `createUploadedItem` server time, p50 | 136 ms | 18 ms |
  | upload wall clock | 707 s | 554 s |

  Part of the wall-clock gain is S3 latency: `create-multipart-upload`, which this change does not touch, was also faster (p50 996 → 704 ms). A first version queued all 639 files in one synchronous burst after the resolve; it started 100 uploads at once and took 872 s, so `addBatch` keeps handing files over one at a time. Tests: `upload-folder-tree.test.ts` (9, live DB) plus the existing upload, quota and never-guess tests; `pnpm test` 969/0 in 81 files, type gate exit 0, build clean.

### 37. The `.ts` sniff reads from S3 and nothing uses the result

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1–2 h · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `complete-multipart-upload` (`app/routes/api/upload.ts:122`) does a 1 KB ranged `GetObject` for `.ts`/`.tsx` files. Its comment calls this "the trust boundary" and says the verified type is persisted on the Item, but that step is still a `TODO`, and nothing in `app/` reads the returned `verifiedKind`/`verifiedContentType`.
- **Fix:** persist the verified type on the Item, or delete the read and the comment. Today it costs an S3 call whose answer is dropped, under a comment promising it is stored.
- **Status 2026-10-25: open.**
- **Status 2026-11-01: resolved, by deleting the read.** Persisting was never possible there: `complete-multipart-upload` runs before the `File` row exists, so the `TODO`'s `item.update({ where: { key } })` had nothing to match. The client already sniffs the same 1 KB before upload (`normalizeFile`, `app/utils/sniff.ts`). Removed the ranged `GetObject`, the response's `verifiedKind`/`verifiedContentType` and `upload_transfer_completed`'s `ts_kind` property; `getObjectHead` stays for search indexing.

### 38. Which upload concurrency limit applies (10 or 100) is unknown

*Documentation debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `upload.machine.ts:31` sets `maxConcurrentUploads: 10`; the schema default is 100 (`machine.schemas.ts:298`), and the `stashly-upload-xstate` skill says 100. Every throughput and lock-contention estimate depends on which one runs.
- **Fix:** measure files in flight during a large batch, then make the code and the skill agree.
- **Measured 2026-10-26** (item 36's `app/` uploads): when 639 files were queued in one synchronous burst, exactly **100** `/api/s3/upload` requests were in flight at the peak. A file has at most one such request at a time, so 100 files were active: the schema default applies, as the skill says, and `upload.machine.ts:31`'s 10 is overridden. When files are handed over one at a time (`addBatch` as shipped), the peak was 24–25.
- **Status 2026-10-26: resolved** (`78a63f3`). The initial context now says 100, the same as the schema default. `useUpload` sends `upload.config` with no limit, and `updateConfig` parses the default in and writes it over the context, which is why the 10 never ran past configuration. The `stashly-upload-xstate` skill already said 100. `upload-concurrency-limit.test.ts` (3): 100 before configuration, 100 after a config that names no limit, and a named limit is kept. `pnpm test` 975/0 in 82 files, type gate exit 0.

### 39. One presign request per 5 MiB part

*Architecture debt · Impact 2 · Risk 1 · Effort 2 → **12** · est. 0.5–1 day · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** each part sends its own `get-presigned-url` (`s3.multipart.stream.ts:173`, handled at `upload.ts:90`). Signing is a local HMAC, so each request buys only a session lookup. Measured 2026-10-25: 2 of 18 requests for a 10 MB upload and 20 of 54 for a 100 MB one. The 20 presigns spanned +262 to +6,649 ms, interleaved with the part PUTs.
- **Fix:** return every part URL from `create-multipart-upload`.
- **Status 2026-10-25: open.**
- **Status 2026-10-26: resolved** (`3ddbf90`). Owner's choice: windows of 100, not every URL at once, which for a 10 GB file would be about 1,900 URLs signed long before use. `create-multipart-upload` takes the part count and returns the first 100 URLs (500 MiB); `get-presigned-urls` signs a range. `createPartUrls` in `s3.multipart.stream.ts` asks for the next window 20 parts ahead, and workers waiting on one window share its request. A URL signed ahead can expire (3,600 s) on a long pause or slow link. A throwaway probe against the dev bucket showed Tigris answering an expired part PUT with 403 `AccessDenied` "Request has expired" and a fresh URL with 200, so a part that gets a 403 is signed again once; a second 403 fails the file as before. The per-part `get-presigned-url` action stays for its other callers. Measured with `/verify` (`.claude/evidence/presign-p39-{before,after}.json`: same page, `upload-audit-init.js`, byte-identical files):

  |  | 10 MB before | after | 100 MB before | after |
  |---|---|---|---|---|
  | requests to our server | 12 | 10 | 30 | 10 |
  | presign requests | 2 | 0 | 20 | 0 |
  | all browser requests | 18 | 16 | 54 | 34 |
  | create answer on the wire | 351 B | 1.4 KB | 351 B | 10.8 KB |
  | item row created at | +2,885 ms | +2,669 ms | +11,803 ms | +11,524 ms |

  The times are one run each. A 4–7% change is within S3's run-to-run variance, so no speed-up is claimed. Signing 100 URLs took 58.6 ms on the server. Tests: `part-urls.test.ts` (9), `upload-presign.test.ts` (6), `file-part-urls.test.ts` (1); the shared `streamParts` contract test now counts PUTs instead of presigns. `pnpm test` 991/0 in 85 files, type gate exit 0, build clean.

### 40. Media-metadata writes do extra work

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 2 h · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `save_media_metadata` is posted for every file type, including a zip with nothing to save. `upsertImageFacet` (`item-actions.ts:1489`) is a `findFirst` then an `update` or `create` (two round-trips, and two concurrent saves can both create).
- **Fix:** skip the POST when there is nothing to save; one Prisma `upsert` on the unique `itemId`.
- **Status 2026-10-25: open.**
- **Status 2026-10-26: resolved** (`51ca00d`). A file with nothing to save no longer sends `save_media_metadata`: the indexing machine's `nothingToSave` guard (`hasMetadataToSave`, which applies the form builder's own rule) takes a zip or an unknown binary straight to `indexed`. The five facet writers (`upsertImageFacet` and the others) are each one `upsert` on the unique `itemId`, in place of `findFirst` and then `update` or `create`. Tests: `facet-upsert.test.ts` (16, against a live database) counts the statements pg sends per save, one each, and races eight first saves on one item; `media-metadata-save.test.ts` (9) holds `hasMetadataToSave` to the form builder; `indexing-item.machine.test.ts` gains 3. `pnpm test` 1019/0 in 87 files; type gate exit 0. Measured with `/verify` (`.claude/evidence/facet-upsert-p40-{before,after}.json`): the same three test files, 5 runs each, with `main`'s `item-actions.ts` and `indexing-item.machine.ts` swapped back in for "before". Statements are counted by patching `pg.Client.prototype.query`, which every pool connection goes through. For the race, 8 pool connections are opened first and each INSERT is held 50 ms, so all the reads answer before any write. Without that, the old code passed in some runs: on a cold pool the saves queued behind connects and never overlapped.

  |  | before | after |
  |---|---|---|
  | statements per facet save, row missing | 2 | 1 |
  | statements per facet save, row present | 2 | 1 |
  | 8 first saves racing on one item: refused | 7 of 8, every run, all 5 facets (P2002 on `itemId`) | 0 |
  | `save_media_metadata` requests for a zip | 1 | 0 |

  No timing was measured, so no speed-up is claimed.

### 41. Dead upload branches

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 2 h · source: Upload Call Audit, confirmed in code 25 Oct*

- **Evidence:** `stash/all.tsx:83`, `stash/folder.tsx:123` and `stash/home.tsx:64` check for `create_upload_item` in `shouldRevalidate`. The check can't match, because the upload POST is a plain `fetch`, which React Router never sees. The quota machine is spawned into `quotaActor` (`upload.machine.ts:123`) and nothing sends it an event, although the `stashly-upload-xstate` skill describes it as tracking and enforcing quota.
- **Fix:** delete the branches and the idle actor, or wire them up; correct the skill either way. Confirm with the owner first: no current callers doesn't always mean dead.
- **Status 2026-10-25: open.**
- **Status 2026-10-26: resolved** (`12e3f74`). The owner chose to stop spawning the quota machine and keep its file. The three `create_upload_item` checks are deleted: the only sender is `postItem` (`db.actors.ts`), which uses `fetch`. The upload manager no longer registers or spawns `quotaMachine`, and `quotaActor` is gone from its context and schema. `quota/quota.machine.ts` stays on disk, unimported, in case quota reads move into one shared actor. `reviset/file.machine.ts` keeps invoking `checkQuota` from `quota.actors.ts` as its pre-check. The `stashly-upload-xstate` skill and `app/machines/README.md` no longer say the machine tracks or enforces quota. `pnpm test` 1019/0 in 87 files (two test stubs for the quota actor removed, no tests lost); type gate exit 0. Measured with `/verify` (`.claude/evidence/p41-dead-upload-{before,after}.json`) by a temporary probe that drove `HEAD`'s and the new upload manager through the same sequence (config with a limit of 1, one file whose create is refused, one that waits), using XState's `inspect` to record every actor created and every event delivered:

  |  | before | after |
  |---|---|---|
  | actors created | 6 | 5 |
  | quota actor in the system | yes | no |
  | events the quota actor received | 0 | — |
  | events the manager received | 6 | 6 |
  | refused file / next file | `failed` / `pending` | `failed` / `pending` |

  No timing was measured, so no speed-up is claimed. Five more docs described the quota machine as spawned; they were corrected on 30 Oct: `docs/upload-multipart.md`, `docs/quota-and-machines.md`, `docs/project-overview.md`, `docs/roadmap.md`, `.github/copilot-instructions.md`.

### 42. The size rollup locks every ancestor row

*Architecture debt · Impact 2 · Risk 3 · Effort 4 → **10** · est. 3–5 days · source: Upload Call Audit (per the audit)*

- **Evidence:** `update_size()` runs one `UPDATE "Item"` per ancestor, and each row stays locked until the upload's transaction commits. With several files in flight, all of them queue on the same root and parent rows, and on the user's `Quota` row. Lock waits were not measured.
- **Fix:** only if contention is measured. Options include batching the rollup per transaction or deferring it.
- **Status 2026-10-25: open.**
- **Status 2026-10-30: declined.** The evidence describes the code before `265c9d6`. The mechanism still holds: `update_size()` is a per-row trigger, each parent's update fires it again, and so a file insert locks every ancestor up to the root. What changed is how long the locks last. `insertUploadedItem` (`item-actions.ts`) writes the row, the `File` facet, the permission and the quota charge as one statement with no transaction around it, so the ancestor rows and the `Quota` row are released when that statement commits, not when the upload ends. The folder tree is resolved in its own transaction, committed before any file row is written, and `update_size()` skips a change of zero (migration `20261002090000_fix_inclusive_size_rollup`), so creating empty folders locks no ancestors. Every file insert takes its locks in the same order, `Quota` first and then the parent up to the root, so concurrent uploads should queue briefly rather than deadlock. All of this is read from the code; lock waits were still not measured. Reopen the redesign (a statement-level trigger, or a deferred rollup) only on a symptom: lock timeouts, or slow item creation in a large upload. The statement-level trigger has already been tried once (item 8, follow-up 2026-10-02): it rewrote 704 rows instead of 2,832 to restore a 639-item copy, but a one-row insert, which is what every upload does, went from 3.0 to 10.0 ms (medians, rolled-back runs). Bulk trash, restore and move still run the trigger inside multi-statement transactions, so a symptom there would also reopen it.
- **Status 2026-10-30 (later): measured; a batched rollup works in a prototype and awaits the owner's decision.** Evidence in `.claude/evidence/p42/` (local).
  - **Cost today**, measured on a 646-file `app/` upload into an empty folder under the stash root (`track_functions = pl`, `pg_waldump`): 3,994 `update_size()` calls and 3,141 ancestor rewrites, 646 of them the stash root. The size cascade took 0.48 s of database time: 0.75 ms per file, 7.4% of the upload's database time and 0.07% of its 700 s. 95% of the updates were HOT, `Item` was never autovacuumed, and the cascade wrote about 1.2% of the WAL. The external critique's "WAL bloat and autovacuum overdrive" did not happen; its call count is real, about 6.2 per file at this depth.
  - **Tried and undone: `WHEN` clauses** on the four `Item` triggers, so they skip calls their function ignores. Calls fell exactly as predicted, 11,129 → 4,504 per upload, with the same state after 14 rolled-back steps. But trigger time rose 462 → 506 ms (+9.5%, in every one of 5 alternated rolled-back runs). The skipped calls were early-return no-ops costing 1.6–4 µs each, and `update_size()` itself got slower with the `WHEN`s on its triggers. Never committed; the dev database was restored. Don't retry it: the cost is the ancestor `UPDATE`s, about 0.13 ms each, not the number of calls.
  - **Prototype that works: a batched rollup.** Inserts append their size to a delta table instead of cascading. Every N files one statement applies the logged deltas with one `UPDATE` per distinct ancestor; the active part stops at a trashed folder, as in `update_size()`. Replaying the same 71 folders and 646 files in their real arrival order, medians of 5 rolled-back runs, identical sizes in all 20 runs:

    |  | today | every file | every 25 files | every 100 files |
    |---|---|---|---|---|
    | ancestor `UPDATE`s | 3,141 | 3,141 | 192 | 102 |
    | database time for sizes (triggers + rollup) | 434 ms | 2,059 ms | 129 ms | 67 ms |
    | 646 inserts, wall clock | 746 ms | 2,287 ms | 396 ms | 328 ms |
    | WAL during the run | 3.5 MB | 3.7 MB | 1.8 MB | 2.1 MB |

    Without batching the mechanism is three times slower; the gain comes entirely from merging deltas.
  - **Measured under concurrency, the case that matters.** Any shared folder has many writers, including a shared folder in a personal stash: every collaborator's file rewrites the owner's ancestors up to the owner's root. Benchmark: W uploaders, one connection each, inserting `Item` rows (no `File`, `Permission` or quota) back to back, each into its own copy of the 71-folder tree under one shared folder of a throwaway user. Today's triggers were measured before and after the prototype. All 27 runs ended with exact sizes in the shared folder, the root and each copy. Evidence: `.claude/evidence/p42/concurrency.json`, `concurrency-2.json`.

    | 32 uploaders, one shared folder | today (4 runs) | rollup every 25 files, by that uploader | same, single-flight (skips if one is running) | single-flight timer, 200 ms | timer, 1 s |
    |---|---|---|---|---|---|
    | files/s | 1,837–2,047 | 2,478–2,599 | 9,603 | 8,981 | 9,321 |
    | insert p95 / p99 | 51–57 / 84–100 ms | 1.5–2.0 / 3.6–4.3 ms | 4.9 / 6.7 ms | 5.5 / 13.7 ms | 4.8 / 19.2 ms |
    | uploaders waiting on a lock (mean of 32) | 20.5–21.4 | 23.7–23.9 (the rollups) | 0 | 0 | 0 |
    | ancestor updates | 100,512 (32 × 3,141) | 12,871 | 5,659 | 3,644 | 2,471 |
    | oldest unapplied size change, max | none | 618 ms | 150 ms | 342 ms | 1.2 s |

    Today, adding uploaders lowers throughput (8 uploaders: 2,548–2,807 files/s; 32: about 2,000) and p95 rises tenfold, because every insert passes the same ancestor rows one at a time. A delta log alone only moved that queue into the rollups, each started by an uploader and queueing on the same rows (826 rollups, median 258 ms). One rollup at a time removes it: uploaders never wait on a lock, and at 32 uploaders the database takes about 4.5× the files per second, limited by CPU rather than locks.
  - **Design the numbers point to:** inserts append to a delta log, and a single-flight rollup (`pg_try_advisory_xact_lock`, skip if busy) applies it on a short timer. A timer bounds how stale folder sizes get at any arrival rate; a rollup every N files would leave a slow upload (about 1 file/s, as measured) up to N seconds stale. Bulk trash, restore, move and delete keep today's per-row cascade.
  - **Open decisions before building it:** the interval, and whether the timer polls or is woken by `NOTIFY` (the notification feed already runs `LISTEN`); whether every insert is deferred (then tests and code that read a folder size right after an insert need a flush); keying the single-flight lock per owner tree or globally. It is a schema change (the delta table), a trigger change and a new rollup path, so it starts with a plan for the owner's approval.
- **Status 2026-10-30 (night): resolved.** Plan `docs/superpowers/plans/2026-10-30-size-rollup-delta-log.md`; migrations `20261030140000_upload_size_delta_log` (the `ItemSizeDelta` table, `apply_item_size_deltas()`, `recount_folder_sizes()`) and `20261030160000_upload_size_inline_when_idle` (the decision in `update_size()`); `app/.server/size-rollup.ts` (a 250 ms loop per server process, started by the first `createUploadedItem`, with `stashly_size_rollup_*` metrics); `recursiveCopy` clears `uploadId`. Evidence `.claude/evidence/p42/` (local).
  - **Design:** on INSERT of a row with an `uploadId`, `update_size()` logs it when deltas are pending or the rollup's advisory lock is taken (busy), and otherwise takes the lock and cascades at once (idle). One rollup at a time, database-wide, writes each affected folder once and gives way after 100 ms to a row lock held by a user's trash, move or delete. Every other path keeps the per-row cascade; deltas are additive, so the two compose. Proved in rolled-back transactions (23/23 and 12/12 checks, rollbacks rehearsed) and by 16 new cases in `item-size-trigger.test.ts` and `size-rollup.test.ts`.
  - **Measured**, same harnesses as the baseline (live: the 646/650-file `app/` upload with `track_functions = pl`; concurrency: W uploaders, one connection each, `Item` rows only, one shared folder; exact sizes in every run):

    |  | before | logging every upload | **shipped (log only while busy)** |
    |---|---|---|---|
    | one uploader: size work (sum of trigger and rollup self time) | 615 ms | 2,125 ms (580 rollups, 1.1 deltas each) | **757 ms** (0 logged) |
    | one uploader: `Item` updates | 3,277 | 2,868 | 3,290 |
    | 8 uploaders, one shared folder | 2,682 files/s, 4.5 waiting | 5,638 | **5,942**, 0 waiting |
    | 32 uploaders | 2,017 files/s, p95 52 ms, p99 86 ms, 20.7 waiting | 8,419, p95 6.3 ms | **8,334, p95 5.8 ms, p99 7.2 ms, 0.06 waiting** |
    | 32 uploaders: ancestor writes | 100,512 | 3,630 | **2,821** |
    | 32 uploaders: oldest unapplied size change | none | 401 ms | **410 ms** |

  - **Two dead ends on the way, kept so they aren't retried:** logging every upload made one uploader 3.5× costlier, because each 250 ms rollup found about one delta and its fixed cost (~3 ms) replaced a 0.75 ms cascade. The first version of the idle/busy decision tried the lock before checking for pending deltas, so busy uploads held it until they committed and the rollup never got it (32 uploaders: 0 of 10 rollups ran, 15,670 deltas left for the end); checking pending deltas first fixed it (8 of 9 ran).
  - **Known limits:** sizes trail uploads by up to ~0.4 s under load, and an upload deleted, moved or trashed before its delta is applied briefly leaves its old folders short, even negative. The benchmark didn't include the `File`, `Permission` and quota writes. Follow-ups are items 45–47.

### 43. Revalidation and thumbnail query overhead

*Architecture debt · Impact 2 · Risk 1 · Effort 3 → **9** · est. 1–2 days · source: Upload Call Audit (per the audit)*

- **Evidence:** each batch triggers two full page revalidations (700 ms after the finished count settles, and after the indexing queue drains); the first can land before the row exists. Each `.data` request runs the workspace middleware's `workspaceMember.findMany`, whose only consumer doesn't re-run. A visible image's thumbnail costs 9 permission and bucket queries, and stage 3 re-uploads and re-patches the same key. Measured once: 61,568 rows returned around one upload, most likely the two revalidations, not isolated.
- **Fix:** one revalidation per batch after rows exist; skip the middleware query on `.data` requests; one permission check per thumbnail request.
- **Status 2026-10-25: open.**
- **Status 2026-10-30: resolved** (`5155d96`, `0828f99`, `d7592ff`). Re-read on `main` at `1f38ad2`: all three findings were still in the code. Measured with `/rootcause` and `/verify` before any edit and again after (`.claude/evidence/p43/{before,after}-summary.json`), against the dev server, uploading six 470-byte PNGs into a fresh empty folder per run, with a 30 s idle baseline that showed no background table activity:

  |  | before | after |
  |---|---|---|
  | `WorkspaceMember` scans for 20 client navigations (20 `.data` requests) | 20, each 0 rows | 0 |
  | statements per thumbnail presign / source call (5 runs each, same item) | 3 / 3 | 1 / 1 |
  | access and bucket statements per uploaded image (1 presign + 2 PATCH) | 9 | 3 |
  | rows in the post-upload reload, item creation held 1.5 s | 0 of 6 | 6 of 6 |
  | file cards on screen after that upload, no manual reload | 0 (header said "6 files") | 6 |

  - **Reload** (`d7592ff`): the runner's count included `done`, which a file reaches before its row exists, and the later `itemCreated` left the count unchanged. When a row took longer than the 700 ms debounce, the only reset reload missed it; indexing's `revalidate()` then updated the folder header but not the paginated grid, which stayed empty until a manual reload. The count is now `itemCreated` only, the rule `HoldFileWatcher` in the same file already follows. The 1.5 s hold was injected in the browser to stand in for slow item creation; it wasn't seen happening on its own (without it, both reloads held 6 of 6). New E2E test in `upload.spec.ts` ("files whose rows arrive after the debounce still appear without a reload") holds the same requests with `page.route`: it fails on the old count (no card in 15 s) and passes 3 of 3 on the new one.
  - **Workspace query** (`0828f99`): the layout loader, its only reader, calls `findAllMemberWorkspaces` itself and runs once per document load. `workspaceMiddleware` stays on disk, unregistered, documented as such.
  - **Thumbnail checks** (`5155d96`): `resolveThumbnailBucket` and `getThumbnailSource` read the item through `itemAccessWhere`, the filter `assertItemsAccess` and favorites already use, in place of `hasItemPermission` plus a second read. That filter also requires workspace membership for a workspace item, which `hasItemPermission` didn't check. A missing item answers 403 as before. `permission-live-grants.test.ts` gains 3 cases: a live grant passes, an expired or revoked grant gets 403, the owner is unaffected.
  - **Not done:** a batch still starts two reloads, rows and then facets once indexing drains (for small files the second replaced the first in both after-runs). Stage 3 still re-uploads the same key, which is the design, since the crop is a different image. The 61,568 rows were not re-measured.
  - `pnpm test` 1022/0 in 87 files, type gate exit 0, build clean. Full E2E run: 61 passed, 4 failed. None is from this change: see item 20 for the `.bin` thumbnail test and the navigation clicks.

### 44. Upload complete and item creation are separate requests

*Architecture debt · Impact 2 · Risk 1 · Effort 3 → **9** · est. 1–2 days · source: Upload Call Audit (per the audit)*

- **Evidence:** `complete-multipart-upload` and `create_upload_item` are two requests, and the same `assertCanUploadTo` check runs three times per file (create, complete, item).
- **Fix:** weigh merging them against the db machine's design (it exists so a failed row never stops the batch). The repeated check is partly defence in depth: the one at complete lets a revoke abort the upload. Low value until measured.
- **Status 2026-10-25: open.**
- **Status 2026-10-30: declined, measured** (`.claude/evidence/p44/before-summary.json`: `main` at `aa91fb4`, six 470-byte PNGs into an empty folder on the dev server). Both claims still hold in the code, but they cost less than the item assumed:
  - **The check:** `assertCanUploadTo` has been `assertItemsAccess` since 2 Oct, a single `item.count`: 1 statement per call in 5 of 5 runs, about 3 ms warm, so about 9 ms per file for all three. Two of the three are deliberate. The one at `complete` lets a revoke abort the multipart upload before S3 assembles it (item 33), and the one when the row is written is the authorization CLAUDE.md requires in the action layer. Removing either would save about 3 ms and lose that.
  - **The two requests:** per file, `complete-multipart-upload` took 249–537 ms (S3), then 44–113 ms passed in the browser before `create_upload_item`, which took 120–288 ms. Together they are 12 of the batch's 46 requests to our server. Merging would save one request and 0.16–0.39 s per file between the bytes being stored and the row existing, plus a network round trip in production. Files upload in parallel, though, so a batch's wall time barely moves. The merge would rewrite the boundary between the file machine and the db machine (which keeps a failed row from stopping the batch), the `done` → `itemCreated` flow, the db machine's 29 tests and the upload E2E tests: the estimated 1–2 days.
  - **Reopen** if the time for a new file to appear becomes a real complaint, for example over production round trips.

### 45. An upload reloads the whole folder about once every 5 files

*Architecture debt · Impact 4 · Risk 3 · Effort 2 → **28** · est. 0.5–1 day · source: item 42 measurements, 30 Oct; measured and reranked 31 Oct (was 12)*

- **Evidence:** the post-upload reload (`navigate` to the same URL, 700 ms after the count of created files settles) and the indexing reload together made 148 (25 Oct) and 136 (30 Oct) full folder `.data` loads during a 646-file `app/` upload, and 16 in a 650-file run later the same evening. Each runs 11–14 queries and returns ~34 KB. The 700 ms debounce re-arms whenever files finish about once a second, which explains a high count but not the spread.
- **Fix:** first find why the count varies; then cap reloads during an active upload (at most one every few seconds, plus one at the end) and measure. Patching single rows needs a client data layer the app doesn't have.
- **Status 2026-10-30: open.**
- **Status 2026-10-31: measured; reranked 12 → 28.** Two runs of item 42's harness: the 650-file `app/` upload into a new empty folder, on the dev server, with the tab visible throughout. The browser recorded every request, history write, 700 ms timer and long animation frame (`.claude/evidence/p45/`, local):

  |  | run 1 | run 2 |
  |---|---|---|
  | full folder `.data` loads | 146 | 139 |
  | from the post-upload `navigate` (`state.reset`) | 99 | 106 |
  | from the indexing `revalidate()` | 47 | 33 |
  | share of the upload with a reload navigation in flight | 27% | 28% |
  | reload, request to commit, p50 | 1.86 s | 1.91 s |
  | folder loader response headers, p50 | 1.01 s | 0.97 s |

  - **Why there are so many:** the post-upload reload is a 700 ms trailing debounce on the number of created rows (`upload-thumbnail-runner.tsx`), and a debounce only merges a burst. Here rows arrive one at a time, p50 1.1 s apart, and 70% of the gaps exceed 700 ms (run 1), so it fires after most rows. What caps it is the guard that skips a reload while one is in flight: in run 2, 67 of 173 firings were skipped that way. The indexing hook adds a `revalidate()` each time its queue catches up with the uploads (33 and 47 times). The count therefore follows the rows' rhythm and the loader's latency, not the batch: one full reload per 4.6 files.
  - **Main-thread lag adds to it:** in run 2 the 700 ms timers fired p50 494 ms late (p90 1,078 ms), and a created row reached the debounce p50 407 ms after its response was handled (up to 2.5 s), because the main thread spent 99% of the upload in long animation frames (item 52). A late re-arm leaves a gap that the next row can't close.
  - **What each reload costs:** a full folder loader run (11–14 queries, per the 30 Oct evidence above) and a `navigate` with `state.reset`, which `usePagination` treats as a return to the first page. A user browsing the folder during an upload is therefore sent back to the first page every few seconds (read from the code, not measured). At one reload per 4.6 files, a 10,000-file upload would reload about 2,000 times (extrapolated).
  - **Not explained:** the 16 reloads of the 650-file run on 30 Oct. Both runs here made about 140, and that run recorded neither a timeline nor the tab's visibility.
  - **Fix:** one reload schedule for an upload instead of two debounces: during a batch, at most one reload every few seconds (a throttle, not a debounce); one when the batch's last row is created; one when indexing drains. Measure with this harness before and after.
- **Status 2026-10-31 (later): still open; time-based reloads ruled out.** After item 52's change (`ec4b521`) the same upload made 9 folder loads instead of 139, but only because rows now arrive faster than the 700 ms debounce. The mechanism is unchanged: an upload whose rows arrive more than 700 ms apart (larger files, a slower link) still reloads the whole folder after almost every row. The owner wants a real fix, not a time-based reload: new rows should reach the page without refetching the folder.
- **Status 2026-11-01: resolved.** New rows reach the page without refetching the folder.
  - **Server:** `create_upload_item` answers with the new item's folder-listing row (`getCardItems`, the same `folderCardSelect` as `getFolderContent`, through `cardItemOutput` for JSON), and `resolve_upload_folders` with the rows of the folders it created. A failed read answers with no row rather than a partial one. One extra query per file: `create_upload_item` p50 229 → 222 ms, p90 361 → 415 ms (30 files each).
  - **Client:** the row travels `@db.item.created` → `upload.createItem.success` → the upload manager's `items.created` emit (not kept in context). `useCreatedItems` (folder and stash-root pages) revives it and `usePagination.insertItems` places it with `showCreatedRows` (`app/utils/pagination.ts`): rows in the folder at the loader's place (folders-first, the URL sort, `id`), files into the listed folder card they landed in, and the counts in the toolbar.
  - **Fallback, one reload at batch end:** a page reports which rows it showed for certain; the runner reloads once when the batch ends if any row was not shown (a filter or the Count sort, a row past the loaded page, a folder the page doesn't list, a navigation in flight, a grown card under a size sort, another route). The indexing `revalidate()` now runs only on the routes that show facets (item page, galleries).
  - **Measured** (`.claude/evidence/p45/slow30-before.json`, `slow30-after.json`, recorder in the page before the app loads): 30 random files of 0.5–15 MB into an empty folder, rows up to 1.9 s apart (13–14 of 29 gaps over 700 ms): folder reloads during the upload 14 → 0, all 30 cards on the page, the same order and toolbar after a reload, and the inserted card's HTML identical to the server-rendered one but for a Radix id. A size-sorted page placed a new file between its neighbours; a folder upload's card ended at "500 KB, 2 items", what the server shows; a filtered page and a mid-upload navigation each reloaded once, after the last row.
  - **Not measured:** the 650-file harness, and a one-file folder pick (the harness could not pick a second folder; unit-tested).
  - **Review:** a three-reviewer pass found seven ways a guessed placement could lose a row, all closed by the shown-rows rule. Found on the way: items 64 and 65.

### 46. A session cookie can expire in the middle of an upload

*Architecture debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 0.5 day · source: external critique, 30 Oct*

- **Evidence:** the 5-minute session cache cookie expires mid-upload; every server request already in flight then does one session lookup before the refreshed cookie lands. Part uploads never reach our server (presigned PUTs to Tigris), so the burst is bounded by our own requests in flight (32 at peak in the 25 Oct audit). Not measured at 100 concurrent uploads.
- **Fix:** measure the burst; if it matters, the client calls `get-session` about every 4 minutes while uploads are active. S3 signatures can't replace the session: our create, complete and item calls check access and charge quota.
- **Status 2026-10-30: open.**
- **Status 2026-11-05: open, deferred by the owner.** Measured on the dev server (`.claude/evidence/p46-burst.json`, local). A temporary line in `authMiddleware`, reverted afterwards, logged for every authenticated request whether it carried the cache cookie, whether `getSession` set a new one (a cache miss, so a database lookup) and how long it took. Two uploads of repo source files from Chrome: 141 files, timed so the cookie expired mid-upload: the 5 requests sent in the 140 ms before the first refreshed response arrived each did one lookup (8.4, 4.3, 3.0, 4.2 and 11.0 ms; 31 ms in all), and the 6th carried the new cookie. 213 files, 681 authenticated requests in 96 s: 1 lookup, because a notifications poll caught the expiry 50 ms before the upload started. A page navigation after expiry did 3 (`.data`, document, `.data`). So the burst is the requests sent within one lookup's round trip, not every request in flight, and it comes once per 5 minutes. The keep-alive would save those few lookups at the cost of a timer. Not measured at 100 concurrent uploads; revisit there.
- **Status 2026-11-22: declined, measured at 100 concurrent uploads** (`.claude/evidence/p46-burst-100.json`, local; `main` at `728793f`). Same temporary `authMiddleware` line, reverted afterwards. 114 real files (`X:\audios`, 57 `.m4a` files dropped twice, 7.77 GB) from the signed-in DevTools Chrome, with `maxConcurrentUploads` 100 and the 12 shared part slots (item 96). 733 s, 419 authenticated requests (0.6 per second), 114 rows, all live, bytes matching the disk. The cookie expired twice mid-upload: each expiry did **1 lookup** (10.3 ms and 8.2 ms), on an `/api/s3/upload` call, and the next request carried the new cookie. The burst counts only the requests sent within one lookup's round trip. 100 large files at once send fewer of those than the 5 Nov run of small files, because the part cap finishes files one after another. That run stays the worst case seen: 5 lookups, 31 ms, once per 5 minutes. A `get-session` timer would save at most that. Not worth a timer on the upload path. Reopen if a database session read becomes a measured cost.

### 47. Per-file shared rows left on the upload path

*Architecture debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 1–2 days · source: item 42, 30 Oct*

- **Evidence:** after item 42 an upload still writes, in its own statement, the direct parent's `Folder` row (`childCount`, via `update_child_count()`) and the uploader's `Quota` row. Many uploaders dropping files into the same folder would queue on that `Folder` row; if a collaborator's upload into a shared folder charges the owner's quota, the owner's `Quota` row is shared too. Item 42's benchmark had each uploader in its own subfolder and wrote no quota, so neither was exercised.
- **Fix:** read whose quota a collaborator's upload charges; measure with all uploaders in one folder; if either queues, the same idle/busy log applies.
- **Status 2026-10-30: open.**
- **Status 2026-11-05: open, deferred by the owner.** Quota, read from the code: `uploadChargeSql` charges the drive of `data.ownerId`, the session uploader (`quota-actions.ts:557`, `item-actions.ts:2084`), so a collaborator's upload into a shared folder charges the collaborator, and two uploaders never share a `Quota` row. One user's own concurrent uploads do share theirs, and that charge can't move to the delayed log: its `used + size <= total` is the quota enforcement, which has to commit with the row. Folder, measured on the dev database (`.claude/evidence/p47/bench.json`, local): W uploaders, one connection each, ran a copy of `insertUploadedItem` (Item, File, Permission and link, with or without the charge) back to back, 300 files each, a fresh throwaway user per run, wiped after; all 12 runs ended with exact child counts and quota. Files/s at 1 / 8 / 32 uploaders: own subfolders 609 / 3,774 / 3,753; one folder 670 / 1,213 / 1,416 (p95 at 32: 68 ms against 12 ms; 24 of 32 waiting on a lock against 0.06); own subfolders with the charge, one user 510 / 850 / 532 (29 of 32 waiting). Both rows queue, but a real upload arrives at about 7 files/s per uploader (650 files in 90 s, item 52), so one folder still serves about 200 simultaneous uploaders before its row is the limit, and a user's own uploads use about 1/70 of what their `Quota` row allows. Extending the delta log to `childCount` would mean a schema and trigger change for headroom no workload is near. Revisit if many people upload into one folder at once.
- **Status 2026-11-06: resolved.** Undeferred by the owner, who set the design. `/rootcause` (`.claude/evidence/p47/rootcause-before.json`): a row lock is held until commit and the charge ran first in the statement, so the whole statement queued on the `Quota` row; one variable at a time at 32 uploaders, charge moved last 547 → 1,036 files/s, no WAL flush wait ×1.07, `updatedAt` left unchanged ×1.19 (only 5–15 of 9,600 charges were HOT, because `Quota_updatedAt_idx` is on a column every charge writes). Moving the charge is still one write per file, so it was rejected as a workaround; so was deleting `childCount` and counting at read (`derive-scale.json`, 257,244 items): it removes the `Folder` write but makes listings about 6× slower (1 → 6 ms), the wrong side to pay on.
  - **Shipped** (migration `20261106120000_upload_quota_log`): `Quota_updatedAt_idx` dropped, `updatedAt` still written. **A drive pays for what is on it**: an upload charges the parent's drive and takes its `driveId`, folders made by `createFolder` and `resolveFolderTree` take it too, the pre-check answers for it (yes or no only) and a collaborator's refusal hides the owner's free space. Refunds go per `Item.driveId`: trashing a folder used to refund whoever clicked for everything inside it, whoever had been charged (red test, then green). `moveItems` refuses a move between drives, a rule that lived only in the folder picker. `update_child_count()` logs while busy (`ItemSizeDelta.children`). `stashly_charge_upload()` logs while busy and far from the limit (`QuotaDelta`, `used + pending + size × 100 <= total`, under a shared advisory lock per drive), and near it takes that lock exclusively and charges strictly, so `pending` keeps the limit exact.
  - **Measured** (`.claude/evidence/p47/after.json`, a copy of the new statement on a throwaway database on the same Postgres, 2 runs, against `bench.json` and `rootcause-before.json`): 32 uploaders, own subfolders, one drive 523–571 → 1,849–2,466 files/s, lock waiters 29 → 0.05–0.10; 32 into one folder on one drive 606 → 2,088–2,247, 28.8 → 0.01–0.06; 8 uploaders, own subfolders 850 → 1,736–1,793. Near the limit, 3,200 uploads at a drive fitting 1,600: exactly 1,600 accepted, 0 bytes over, both runs. Oldest unapplied delta 631–759 ms at 32 uploaders, 274–478 ms below that. One uploader: the function costs about 0.1 ms per file (p50 1.39–1.49 against 1.30–1.38 ms for an inline `UPDATE`, 3 runs each). The bench predates the rollup writing `Folder` before `Item`.
  - **Found on the way:** the rollup's first order, `Item` then `Folder`, is the reverse of the triggers', and full runs failed intermittently with database errors and a lost refund (a failed settle skipped it inside an empty `catch`) until it was reversed; the deadlock itself was inferred, not captured. A refund failure is now logged, and a settle failure no longer costs the refund. The involved files then ran 12 times with 0 failures.
  - **Tests:** 6 red then green in `upload-item-safety.test.ts`, 5 in `upload-quota-charge.test.ts` (logged charge, pending counts against the limit, 60 parallel uploads at a limit of 40, logged child count, refund after a logged charge). `pnpm test` 1277/0 in 105 files, also with `STRIPE_SECRET_KEY=` blank, on a throwaway database with every migration applied from empty and no schema drift; type gate exit 0; `pnpm build` passes. **Limits:** PgBouncer's pool (25 + 5) is under the margin's 100; a higher `max_connections` needs a higher margin. Bytes stay in the uploader's bucket, so deleting that account takes files the folder's owner paid for. A folder owner has no access to a collaborator's file on its own, only by trashing the folder.

### 48. A malformed request answers 500 instead of 400 where the parser runs outside `try`

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 0.5–1 day · source: found while trashing the item 42 test folders, 30 Oct*

- **Evidence:** `parseFormData` and `parseSearchParams` throw a typed `INVALID_INPUT` error (status 400), and CLAUDE.md says to call them inside the handler's `try`. `app/routes/api/items.ts:108` called `parseFormData` before any `try`, so the error escaped the action and React Router answered **500 "Unexpected Server Error"**, its body carrying the raw Zod issue list. Reproduced from the browser (`.claude/evidence/p48-invalid-input-before.json`): `trash_items`, `restore_items` and `delete_items` with `selectedItems` sent as repeated fields (the schema wants one comma-separated string) all answered 500. Every `/api/items` intent shared the path. A pattern search found about 25 more handlers that call a parser before any `try`; each needs checking, since a page loader failing the same way shows the error page: `api/activities.ts:20`, `api/collections.ts:40, :104`, `api/comments.ts:23`, `api/invitations.ts:33, :66`, `api/members.ts:20`, `api/permissions.ts:30, :41`, `api/search.ts:89, :111`, `api/shares.ts:34, :64`, `api/thumbnails.ts:59`, `api/versions.ts:24`, `api/workspaces.ts:25, :49`, `stash/all.tsx:103`, `stash/collection.tsx:34`, `stash/collections.tsx:19`, `stash/duplicates.tsx:54`, `stash/folder.tsx:44`, `stash/gallery.tsx:29`, `stash/search.tsx:52`, `stash/trash.tsx:104`.
- **Fix:** per handler, catch the parser's error and answer with its status, as `/api/items` now does and as `/api/quota` already did (`throw data(..., { status: 400 })`). Or once, centrally: make the parsers throw a `data()` response with the status. That reaches every call site at once, but the `catch` blocks that run `toErrorInfo` on a thrown value would then see a `data()` object, so weigh it with them.
- **Status 2026-10-30: partly done.** `/api/items` catches the parser's error and rethrows it as `data({ success: false, error }, { status })`. Measured the same way before and after (`.claude/evidence/p48-invalid-input-{before,after}.json`): the three intents 500 → 400, and a well-formed request with made-up ids still reaches the access check (403). `app/routes/api/__tests__/items-invalid-input.test.ts`: 5 cases (the three intents, an unknown intent, `rename_item` without its name), 5 failing with 500 before the fix and passing after. The other sites are open.
- **Status 2026-11-01: resolved.** Every parser call in `app/routes` (44 calls in 29 files) now turns a schema mismatch into a 400 the same way. `rethrowAsResponse` (async `parseFormData`, chained with `.catch`) and `parseOrRespond` (sync `parseSearchParams`) live in `api.errors.ts`; API routes answer `{ success: false, error }`, page loaders pass `'text'` so the error boundary shows the message. `toErrorInfo` now reads a `data()` payload's `error` field, so the helper behaves the same whether or not a call sits inside a `try` (red without that change). One deliberate exception: `api/metrics.ts` is a beacon whose `try` answers 204 to everything. Fixed this round: 30 calls that escaped as 500, in 22 files; another 12 already answered 400 from their `try` and were moved onto the helper for one pattern (`members` and `subscription` now answer `{ success: false, error }` instead of `{ error }`). Tests, red (500) before and green (400) after: `api/__tests__/invalid-input-{a,b,c}.test.ts` (9, 11, 5) and `stash/__tests__/invalid-input.test.ts` (8), plus 3 helper cases in `utils/__tests__/api-errors.test.ts`. `pnpm test` 1186/0 in 100 files, type gate exit 0, `pnpm build` passes. Done in four parallel agents on disjoint files.

### 49. Nothing applies the size log when a server starts

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 0.5 day · source: external critique of item 42, 30 Oct*

- **Evidence:** the rollup loop is started by the first `createUploadedItem()` in each process (`item-actions.ts:1830`, `size-rollup.ts:17`). Nothing starts it when the server boots. A delta itself survives a crash: `update_size()` writes it in the upload's own statement, and a run claims and applies its rows in one function call, so a run that dies rolls back and leaves them in place. But a process that stops (a crash or a deploy) while deltas are pending leaves them unapplied until the next upload on any instance starts a loop. Until then the folders above those files read short, and go negative if one of the files was trashed, moved or deleted in the meantime. That is the transient item 42 lists, except it lasts until the next upload. While deltas are pending, every new upload is logged rather than cascaded, so the first upload after the restart applies all of them. Read from the code; not reproduced.
- **Fix:** reproduce first: leave deltas pending, start a fresh process, upload nothing, read the folder. Then start the loop at server start, either always or only when `ItemSizeDelta` has rows. Once started, the loop already polls (one `EXISTS` every 250 ms) for the life of the process, so starting it at boot only adds the polling before the first upload.
- **Status 2026-10-30: open.**
- **Status 2026-11-01: resolved.** `server/app.ts` calls `ensureSizeRollup()` as it loads. In production `server.js` imports that module before `listen`, so a restarted server applies deltas a stopped one left pending without waiting for an upload; in dev it loads on the first request. Started always, not only when `ItemSizeDelta` has rows: the loop's idle cost is one `EXISTS` every 250 ms, which every server already paid after its first upload. Not reproduced against a real restart: the gap was read from the code (`createUploadedItem` was the only caller). Test: `size-rollup.test.ts` "loading the server module starts the rollup loop", red without the line (`called 0 times`), green with it; `pnpm build` puts the call in `build/server/index.js`. The rollup module, and with it the Prisma client, now loads at boot instead of on the first request.

### 50. No test guards the deferred `Folder_itemId_fkey`

*Test debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 0.5 day · source: external critique of item 42, 30 Oct*

- **Evidence:** `Folder_itemId_fkey` is `DEFERRABLE INITIALLY DEFERRED` only because migration `20260826000000_defer_folder_item_fk` made it so. Prisma can't express that, so `prisma db push`, or a migration Prisma generates after the `Folder.item` relation is renamed or its `onDelete` changes, drops the constraint and re-adds it as an immediate check (`docs/data_profile_stashly _prisma_schema.md`, the ⚠️ note under `update_child_count()`; `facet.prisma:21`). That note is the only guard: no file under `app/` mentions the constraint. Losing the flag brings back an intermittent P2003 when one permanent delete holds both a folder and something inside it. Whether it fails depends on the order Postgres visits the rows, so a single test run may not show it.
- **Fix:** a live-DB check, in an existing delete test, that `pg_constraint` still reports `Folder_itemId_fkey` as deferrable and initially deferred. CI applies every migration before the tests, so a migration that drops the flag fails CI, and a local `db push` fails the next local run.
- **Status 2026-10-30: open.**
- **Status 2026-11-01: resolved.** `item-delete-objects.test.ts` reads `condeferrable`/`condeferred` for `Folder_itemId_fkey` from `pg_constraint` and expects both true. Checked against the failure it guards: in a rolled-back transaction, `ALTER CONSTRAINT … NOT DEFERRABLE` (what a `db push` leaves) turns the query's answer to false/false, so the test would fail; after the rollback it read true/true again.

### 51. One held row lock stalls the size rollup for every user

*Architecture debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 1–2 days · source: external critique of item 42, 30 Oct*

- **Evidence:** each run of `apply_item_size_deltas()` takes the oldest 5,000 deltas in the whole database (`ORDER BY "id" LIMIT`) and applies them in one `UPDATE`, all or nothing. It gives up after waiting 100 ms for any row lock (`20261030140000_upload_size_delta_log`). Any trash, restore, move or delete in an owner's tree locks every ancestor up to that owner's root until its statement commits. So one such statement that holds an ancestor of any delta in the batch for more than 100 ms rolls the run back for every user, and the retry 250 ms later takes the same oldest rows. While deltas are pending, every new upload is logged rather than cascaded, so the backlog grows. Item 42's concurrency benchmark ran no trash, move or delete alongside the uploads, and how long those statements hold ancestor locks was not measured. The critique's "minutes" is a guess. `size_rollup_lock_timeouts_total` (`metrics.ts`) counts the give-ups.
- **Fix:** measure first. Run item 42's 32-uploader benchmark with a large trash or move in the same owner's tree, and record lock timeouts and the oldest unapplied delta. If the rollup stalls, revisit item 42's open question of keying the rollup per owner tree rather than database-wide: one tree's lock would then hold back only that tree's deltas. The delta table would need the owner, a schema change.
- **Status 2026-10-30: open.**
- **Status 2026-11-07: resolved** (`d3a241f`). Measured first, on a throwaway database with the real `trashItems` / `restoreItems` / `moveItems` while 32 paced uploaders worked in another user's tree (`.claude/evidence/p51/`, local). The stall was real and it reached other users: their oldest unapplied delta went to 150–158 s during a 20,000-file restore, with 395–850 rollup timeouts per run, though their uploads never failed. But the rollup was not the cause. It gives way after 100 ms, so a stall lasts as long as the trash or restore holding the ancestors, and those were quadratic: restore 5,000 / 20,000 files 8.3 / 122 s with nothing else running, and a 50,000-file trash ran 98–115 s, then failed at its 20 s transaction timeout. Moves stayed at 10–77 ms.
  - **Cause 1, the row triggers:** a status change rewrote every ancestor once per changed row inside one transaction, and each rewrite of one row costs more than the last (one row updated in one transaction: 0.46 ms per update at 1,250 updates, 3.34 ms at 20,000; committed each time, a flat 0.56–0.65 ms).
  - **Cause 2, restore's `Orphaned` step:** once autovacuum had analysed the table with nothing in trash, the planner chose a nested loop against `"Changed"`: 12,501,236 comparisons for 5,000 files. That is why restore swung between 2.6 and 24 s at 20,000 files.
  - **Fix:** migration `20261106210000_status_change_rollup`. A statement-level `item_status_change` trigger sums what the statement changed per parent and writes each folder once through `stashly_apply_folder_deltas()`, the rollup's walk, now shared. The row triggers leave a pure status change alone. Its query pairs the transition tables with `GROUP BY`: a first version joined them, and plpgsql's cached plan then ran a second 20,000-file trash for 140 s. It leaves at once when another trigger fires it, so an upload's ancestor writes skip its query. `Orphaned` uses `GROUP BY` and an array. No change to the rollup's behaviour, the routes or the app code beyond that one statement.
  - **Measured after,** with the statistics that gave the bad plan forced, 3 rounds each: restore 5,000 / 20,000 / 50,000 files 0.56 / 2.7–3.2 / 7.1–8.6 s, trash 0.55–0.68 / 2.3–3.2 / 6.6–6.9 s; with 32 uploaders, restore of 20,000 2.6–3.3 s (flat and nested), other users' oldest delta 267–340 ms (quiet: 319–370), 0 rollup timeouts, every total exact. Upload statement, alternating the trigger off and on: idle +3.5% (depth 3) and +4.2% (depth 8); busy throughput within noise (identical rounds ranged 865–2,983 files/s), not proven either way. Real `app/` uploads (697 files) on the dev server before and after: totals exact; trash 574–643 → 132–140 ms, restore 868–891 → 119–140 ms, but upload time also fell 183–201 → 51–53 s, which the fix doesn't touch, so those runs show the environment changed and only bound the regression.
  - **Still open:** permanent delete is close to linear but long (20,000 files 13.0 s) and still holds ancestors (item 105, resolved 23 Nov); any long lock still stalls the database-wide rollup; an upload committing while its folder is being trashed stays live inside the trashed folder (seen in an after run, present before this change under Read Committed; item 66, resolved 7 Nov); `recursiveCopy` not measured.
  - **2026-11-12:** the status trigger's lock order deadlocks against the size cascade and against the rollup, both reproduced: item 93.

### 52. The main thread is saturated for the whole upload

*Architecture debt · Impact 4 · Risk 4 · Effort 3 → **24** · est. 2–3 days · source: item 45 measurements, 31 Oct*

- **Evidence:** item 45's run 2 (`.claude/evidence/p45/run2-summary.json`, local): during the 650-file `app/` upload (698 s), the page spent 691 s in long animation frames (2,436 frames; p50 237 ms, p90 574 ms, max 1.07 s), 489 s of it blocking input. Blocking was 41% of the first minute and 73–77% of each minute from the fifth on. Rows created per minute fell from 152 in the first minute to 28–42 later (run 1: 147 to 33–45). Summed over the frames' script attribution: promise continuations in `machines/multipart/s3.mulipart.utils.ts` (after `Response.json`) 287 s, `utils/sniff.ts` 157 s, `machines/db/db.actors.ts` (after `Response.text`) 147 s; React's scheduler 31 s; `machines/indexing/indexing.actors.ts` 10 s. A continuation's time includes everything that runs synchronously after its `await`, so these are the upload machines handling their events, not the parsing. What inside that handling costs the time was not isolated.
- **Why it matters:** the page barely responds while a large upload runs. The falling row rate fits per-event work that grows with the number of files in the batch, which would also make larger uploads slower per file. Not proven.
- **Fix:** profile one upload (a DevTools performance trace) and find the per-event cost before changing anything. Leads from the code, unverified: in `upload-thumbnail-runner.tsx`, the `createdCount`, `uploading` and `fileIds` selectors each scan every file on every upload event, and each file mounts its own `HoldFileWatcher` subscription.
- **Status 2026-10-31: open.**
- **Status 2026-10-31 (later): partly done** (`ec4b521`). The upload panel's rows were `motion.li` with `layout="position"` inside `AnimatePresence mode="popLayout"` (`components/upload/index.tsx`). framer-motion re-measures every layout element when any of them changes, and the panel holds one row per file: 588 were mounted during a traced upload, in a list four rows tall. A DevTools trace taken mid-upload showed framer-motion's animation and measuring code and forced reflows, with most app time under the upload components. The rows are now plain `li`. Measured with item 45's run-2 harness (`.claude/evidence/p52-before.json`, `p52-after.json`, local):

  |  | before | after |
  |---|---|---|
  | upload duration | 698 s | 243 s |
  | rows created per minute (mean) | 56 | 161 |
  | main-thread blocking | 489 s (70% of the upload) | 93 s (38%) |
  | long animation frame p50 / p90 | 237 / 574 ms | 132 / 223 ms |
  | folder `.data` loads | 139 | 9 |

  - **Not done:** blocking still rises as the batch grows (17%, 35%, 48%, 52% of successive minutes), and rows per minute still fall (261, 163, 119, 101), so some per-event cost that grows with the number of files remains. The long frames still sit in the upload actors' promise continuations: `s3.mulipart.utils.ts` 83 s, `sniff.ts` 72 s, `db.actors.ts` 45 s. Next suspects, from the code and not yet measured: one machine subscription per file (each panel row, and a `HoldFileWatcher` per file in `upload-thumbnail-runner.tsx`), plus selectors that scan every file, all re-run on every upload event.
  - The rows lost their 0.2 s enter and exit animation.
- **Status 2026-10-31 (night): resolved** (`999b5a1`). Measured with the same harness throughout (`.claude/evidence/p52b-before.json`, `p52c-after.json`, local):
  - **Dead end, kept so it isn't retried: isolating the subscriptions.** A temporary `inspect` probe counted 3,911 manager snapshots per upload, about six per file and only 651 of them progress ticks. The three per-file hooks were moved onto one subscription that notified only the file that changed. Blocking went 88 → 86 s and the per-minute rise was unchanged, so it was reverted. A selector that returns the same value never reaches React; the cost was the renders that did happen.
  - **The cause: React work per file, redone on almost every status change.** `UploadPanel` re-renders whenever the upload counts change, and the unmemoized `FileList` rebuilt one `<Item>` per file each time, although the list is `h-40` and shows about three rows. With 651 rows in the panel, mounting them took one 1,422 ms frame, and one panel state change with them mounted took 526 ms. `UploadThumbnailRunner` likewise rendered one `HoldFileWatcher` per file and re-rendered on every created row.
  - **Fix:** `FileList` is memoized and mounts only the rows in view plus four either side (fixed 56 px pitch, spacers for the rest; scrolling to row 300 and to the end checked in the browser). The runner hands each created file to indexing and the held-file store from one subscription to the upload actor, with no per-file components. Keyboard focus now reaches only the mounted rows.

  |  | before `ec4b521` | after `ec4b521` | after `999b5a1` |
  |---|---|---|---|
  | upload duration | 698 s | 233 s | 90 s |
  | rows created per minute | 56 | 168 | 434 |
  | main-thread blocking | 489 s (70%) | 88 s (38%) | 0 s (0%) |
  | long animation frames | 2,436 | 1,539 | 23 |
  | long frame p50 / p90 | 237 / 574 ms | 132 / 224 ms | 64 / 71 ms |

  - Rows per minute no longer fall as the batch grows (366 in the first minute, 285 in the remaining 30 s). `pnpm test` 1043/0 in 89 files; `upload.spec.ts` and `thumbnail-machine.spec.ts` 26/26; type gate exit 0. All measured on the dev server; production wasn't measured.

### 53. An upload's metadata waits behind its embeddings and is lost on reload

*Architecture debt · Impact 4 · Risk 4 · Effort 3 → **24** · est. 1–2 days · source: owner report after item 52, 31 Oct*

- **Evidence:** facets (image dimensions and EXIF, markdown facets, page counts) are written only by the in-tab indexing queue (`app/machines/indexing/`). Each file is one `indexing-item` machine that holds one of the queue's two slots (`INDEXING_CONCURRENCY = 2`) through every step: reading metadata, saving it, embedding the chunks on the GPU, saving vectors, and OCR for a scanned PDF. So a file's facets wait behind every earlier file's embeddings and OCR. Nothing in the queue is persisted, and facets have no backfill (embeddings do: `pending_search_embeddings`), so a file still queued when the tab does a full load or closes never gets its facets.
  - **How far behind:** in item 52's last run, all 651 rows existed after 90 s, while metadata saves stood at 40 after 129 s and 271 after 387 s, about 0.75 a second (`.claude/evidence/p52c-after.json`).
  - **Missing facets, counted in the dev DB per 10 minutes** (markdown and image uploads since 30 Oct 18:00 UTC): every harness run that ended with a full navigation got 0 facets on its markdown and image files, including runs before any of that night's commits (21:30–22:40 UTC). The owner's own batch got 33 of 58 markdown files, then 0 of 30 camera JPEGs. 15 of 16 JPEGs uploaded in the MCP tab lost their facets when that tab was reloaded about 5 minutes later. Files that went up alone, or in a batch the tab stayed open for, all got theirs: 1 of 1 PNG, then 30 of 30 PNGs uploaded as one 10 s burst.
  - The same JPEG uploaded on 26 Oct has its full EXIF facet (2736×3648, HUAWEI CLT-L09, f/1.8, ISO 50). Uploaded on 31 Oct it has none.
  - Item 52 made this more likely: an upload now finishes in a fraction of the time, while indexing still takes many minutes after it.
- **Fix (decided 31 Oct):** split the per-file work into three machines.
  - `indexing-item.machine.ts`: metadata only (read, save, retry), run right after `itemCreated`.
  - `embed.machine.ts`: vector embedding only (embed chunks, save vectors, retry).
  - `ocr.machine.ts`: the old `transcribingScannedPdf`, page by page; each page's chunks go to `embed.machine`.
  - `indexing-queue.machine.ts` gets two lanes: metadata, always open; and embed plus OCR, paused while any upload is in flight and resumed after 2 s with none.
  - **Rejected:** a facet backfill that downloads the originals from S3. It costs bandwidth and S3 calls, and it would slow the app with client-side extraction the user can't see a reason for.
  - **Trade-off:** a scanned PDF still waiting for OCR when the tab reloads gets no OCR text. Vectors left unwritten are already healed by the embedding backfill.
- **Status 2026-10-31: open.** Measure with item 52's harness, before and after: how many metadata saves have landed when the last row is created, and when the last one lands.
- **Status 2026-10-31 (night): partly done, measured.** The split is in as decided: the metadata machine, `embed.machine.ts`, `ocr.machine.ts`, the queue's metadata and deferred lanes, and the runner pausing the deferred lane while files are in flight (2 s idle to resume). Same harness, the 655-file `app/` upload (`.claude/evidence/p53-before.json`, `p53-after.json`, local):

  |  | before (`999b5a1`) | after |
  |---|---|---|
  | metadata saves when the last row was created | 2 | 37 |
  | metadata saves within 10 s of the last row | 8 | 90 |
  | last metadata save | still running at 399 s (273 of 651 done) | 256 s: 655 of 655, 0 errors |
  | markdown / PNG facets in the DB | 0 / 0 (every earlier harness run) | 7 of 7 / 1 of 1 |
  | vector saves during the upload | 0 | 0; the deferred lane started about 5 s after the last row |

  - **Not done: metadata still trails a large upload.** While files upload, the server answers `save_media_metadata` slowly (p50 432 ms, p90 7.7 s; 327 / 375 ms once uploads end), so most facets land in the 107 s after the last row, and a reload in that window still loses the rest. What makes the request slow under load wasn't isolated. Options: more metadata concurrency, or saving the facets before the file's text.
  - OCR now embeds nothing itself: each saved page's chunks become an `embed.machine` job. A scanned PDF still waiting for OCR when the tab reloads gets no OCR text, since OCR has no backfill.
  - `pnpm test` 1054/0 in 91 files (18 new cases across the queue, embed and OCR machines); `upload.spec.ts` and `thumbnail-machine.spec.ts` 26/26; type gate exit 0.
- **Status 2026-10-31 (morning): resolved.** The trailing metadata wasn't the server. Resource Timing from the 655-file run (`.claude/evidence/p53-sock-timing.json`) splits each same-origin request into its wait for a socket and its time on the server: `/api/items` waited p50 7.0 s in the browser and spent 229 ms on the server, 95% of all same-origin time was spent waiting, and never more than 6 requests were on the wire. Dev is HTTP/1.1, where Chrome opens six connections per origin, and the upload's own calls filled them. Production serves HTTP/2, which multiplexes, so the wait is mostly a dev effect there.
  - **Fix:** the upload's same-origin calls send `priority: 'low'` (the four `/api/s3/upload` actions, the part-URL windows, `create_upload_item`). `save_media_metadata` keeps `fetch`'s default `high`, so Chrome hands it the next free socket. More metadata concurrency, one of the options above, would only have added requests to the same queue.
  - **Measured** with `upload-audit-init.js` (now records queue, server time, protocol and priority) and `p53-priority-metric.mjs`, two 660-file `app/` uploads minutes apart in one tab; the control strips `priority` in the harness (`.claude/evidence/p53-priority-control.json`, `p53-priority-after.json`, local):

    |  | control | `low` |
    |---|---|---|
    | metadata saves landed by the last row | 49 | 630 |
    | last metadata save after the last row | +6.9 s | +0.3 s |
    | metadata socket wait during the upload, p50 | 2,373 ms | 17 ms |
    | last row created | 56.4 s | 51.9 s |

    One run each. Server time was far lower in both runs than on 31 Oct (`create_upload_item` 11–13 ms), so the 107 s tail measured then also had a server-load part that these runs didn't reproduce.
  - Still open by decision: OCR has no backfill (see the trade-off above).

### 54. OCR is slow, and its models haven't been re-surveyed

*Architecture debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 2–3 days · source: owner, 31 Oct*

- **Evidence:** scanned PDFs are transcribed in the browser by GLM-OCR 0.9B (about 623 MB, the default) or Florence-2 base-ft (about 340 MB, English only), up to `OCR_MAX_PAGES = 15` pages. The `stashly-ai-inference` skill records about 28 s a page, about 70% of it before the first token (CPU preprocessing and the vision encoder), both scaling with `OCR_MAX_PIXELS`. Not re-measured; the engines were last compared months ago.
- **Fix:** measure seconds per page and the time before the first token, with both engines, on one fixed scanned PDF. Then survey current browser-capable OCR models (WebGPU or ONNX), benchmark the best candidates on the same PDF, and switch only on numbers.
- **Status 2026-10-31: resolved** (`91e530f`, `71be088`, `0f63f4b`, `8aaa67e`; with `6651a44`). Measured on one real 12-page scan with no text layer ("Stashly upload load audit.pdf", 443 lines): GLM-OCR took about 28 minutes (03:05–03:33 by its page saves); **PaddleOCR PP-OCRv6 takes 12.3–12.5 s warm, 17.5 s cold**, with 15,399 characters against GLM's about 14,000.
  - **Survey.** PaddleOCR-VL can't run here: transformers.js 4.3 has no `paddleocr_vl` architecture, and its ONNX exports on the Hub are CPU/OpenVINO builds with no KV cache. Chosen instead: Baidu's official ONNX `PaddlePaddle/PP-OCRv6_small_det_onnx` and `_rec_onnx` (31 MB against 623 MB), pinned to commits, run on `onnxruntime-web` in a dedicated worker (`paddle-ocr.worker.ts`). They are what `paddlex --paddle2onnx` produces (PaddleOCR docs). The pre/post-processing is a port of the `runemic-ai/ocr-arena` Space, with v6's thresholds; LightOnOCR, EasyOCR and Tesseract from that Space were not benchmarked.
  - **Speed.** Recognition is batched 8 lines a run, sorted by aspect ratio: 12.9 → 7.0 s of recognition on the file, total 23.5 → 17.6 s, 420 of 443 lines identical. Moving it into a worker took the warm total to 12.4 s, with 0 main-thread long tasks. A synthetic benchmark page had hidden the batching gain, so every number here comes from the real file.
  - **Hebrew.** PP-OCR has no Hebrew recognizer. A page whose `pageConfidence` is below 0.89 is re-read by GLM-OCR: 27 real English pages scored 0.92–0.997; synthetic Hebrew 0.649 and 0, Hebrew mixed with Latin 0.868. Empty, picture-shaped regions are left out: counting them sent an English cover (0.848) to GLM.
  - **GPU resets.** GLM-OCR hung this NVIDIA Turing twice (`DXGI_ERROR_DEVICE_HUNG`). Every cached model now drops itself on a lost device (`isDeviceLostError`), and the PaddleOCR worker restarts after any error. Before that, one reset failed every later OCR page and embedding in the tab.
  - **Left open (answered 2 Dec, item 103: a real 2-page Hebrew scan reads 0.71 and 0.69, well below it):** the 0.89 threshold has not met a real Hebrew scan; a page that does fall back can still reset the GPU; the recognizer copies 120–370 MB a page back from the GPU, which an argmax inside the model would remove (needs our own converted model); the server build carries two unused 26 MB copies of the ONNX Runtime WASM.
- **Changed 2026-12-02:** Tesseract (Hebrew and English, on the CPU) replaced GLM-OCR as the engine for pages below 0.89, so a page that falls back can no longer reset the GPU (`app/workers/tesseract-ocr.ai.ts`; item 103).

### 55. A `/stash` reload reads millions of rows

*Architecture debt · Impact 4 · Risk 3 · Effort 2 → **28** · est. 1 day · source: upload call audit re-run, 31 Oct*

- **Evidence:** re-running the upload call audit (`docs/upload-call-audit.md`, Re-run 31 Oct), a 10 MB upload's window read 6.7 M rows against 23,903 on 25 Oct (`tup_returned` in `.claude/evidence/upload-audit-after-10MB-pg-diff.json`, the 25 Oct re-run; the audit doc's tables don't carry rows read). One `/stash` reload measured on its own read **3,353,317** (`pg_stat_database.tup_returned`) in 905 ms, and an upload causes two. The upload path itself was unchanged; the stash had grown from empty to 3,361 files. Each home-loader function was run alone with a `pg_stat_user_tables` diff:
  - `getRecentActivityForUser` read 3,223,731 rows in 696 ms. Its Prisma `findMany` sorted on a related table (`time.observedAt`), so Postgres ran all 16 action-kind lookups for each of the user's 8,798 activities before keeping 12 (`EXPLAIN ANALYZE`: 694 ms, 8,798 loops, 8,798 `RestoreAction` scans).
  - `getFavoritedItems` took 165–200 ms for 1 favorite. Postgres ran every card join for all 4,463 items the user could read, then merge-joined `Favorite` last. A fresh `ANALYZE` gave the same plan.
  - Six statements read the whole `Item` table, because `ownerId` had no index.
- **Fix:** each query picks its rows first and joins only those, in one statement.
- **Status 2026-10-31: resolved** (`92e06a7`, `c3e0833`, `158b98b`; the two-query split in `e3c5c25` was replaced the same day).
  - **Feed:** one raw statement, newest rows chosen with inner joins, each kind read from `ItemAction`'s `…ActionId` columns, ties broken by `t.id COLLATE "C"`. 1 round trip instead of 2; medians by user size 21.8 → 16.7, 12.3 → 10.1, 12.5 → 2.5 and 6.6 → 2.0 ms; a small user's statement reads 5 rows in 0.16 ms. 6 tests, including every kind and the workspace roles.
  - **Owner index:** migration `20261031100000_item_owner_index`. Small owners now use it; an owner of most of the table still reads it in full, which is the cheaper plan for them.
  - **Favorites:** one raw statement: a page CTE (favorited, readable, cursor, `LIMIT`) then the card JSON for those rows. `EXPLAIN` 172 → 0.79 ms, wall 165–200 → 5–8 ms, 4,463 → 1 loops. `itemAccessSql` mirrors `itemAccessWhere` for raw queries and is tested against it for every role on live, expired and deleted grants. The new query is checked page by page against the old Prisma query on favorites that carry every card relation.
  - **One `/stash` reload:** 3,353,317 → **134,249** rows (122,012 from table counters), 905 → 408 ms.
  - **Rejected:** an `ActivityTime("observedAt")` index, measured in a rolled-back transaction: 3.5× faster for an 8,798-activity user, 2× slower for a 1,748-activity one (8.7 → 17.1 ms). Raw SQL for the feed was also measured against the split before it was adopted (17.2 → 14.0 ms).

### 56. Test cleanup deadlocks with a parallel size rollup

*Test debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 2 h · source: full-suite runs, 31 Oct*

- **Evidence:** `upload-quota-charge.test.ts` failed in its `afterAll` in 3 of 8 local full runs. The Postgres log named both sides five times that day: `wipeTestUsers`' `DELETE FROM "Item" WHERE "ownerId" = $1` against `apply_item_size_deltas(NULL, true)`. Only `flushItemSizes()` and `recount_folder_sizes()` pass `true`, and both run from parallel test files: either applies every pending delta in the database, which updated the wiped user's folders while they were being deleted. The fix covers both, because it removes the user's deltas.
- **Fix:** `wipeTestUsers` first deletes the user's pending `ItemSizeDelta` rows, under the rollup's advisory lock, in a short transaction of its own.
- **Status 2026-10-31: resolved** (`ed9349b`). Holding the lock for the whole wipe was tried first: no deadlocks, but `item-size-trigger.test.ts` then hit 5 s timeouts waiting behind long wipes (2 of 12 runs). With the short lock: 12 of 12 full runs green, no new deadlocks in the Postgres log.

### 57. A large user's activity feed sorts its whole history

*Architecture debt · Impact 2 · Risk 2 · Effort 4 → **8** · est. 3–5 days (migration, backfill, keeping the copies in step) · source: item 55, 31 Oct*

- **Evidence:** after item 55 the feed for a user with 8,798 activities still reads `ActivityTime`, `Activity` and `Item` in full to sort them (46,207 rows, 16.7 ms median). The time is on `ActivityTime` and the owner on `Item`, so no index can give "this owner's newest". An `ActivityTime("observedAt")` index was measured and rejected (item 55).
- **Fix:** copy `ownerId`, `workspaceId`, `observedAt` and the time id (the feed's tiebreak) onto `Activity`, and keep them in step on every activity write and on an item's change of owner or workspace. One index per feed scope: `(ownerId, workspaceId, observedAt DESC)` for the personal feed (`workspaceId IS NULL`) and a workspace member's own items, and `(workspaceId, observedAt DESC)` for a workspace admin or owner, whose scope (`activityScopeFor`) has no owner. With both, every feed reads only `limit` rows; with an owner-only index the workspace admin's feed would still sort the whole workspace's history.
- **Status 2026-10-31: open.** Needs the owner's approval for the schema change; small users already read 5–29 rows.
- **Status 2026-11-01: open, deferred by the owner.** Re-measured on the dev database (the feed's `newest` query, 7 runs, median): 1,548 activities in all, none on a workspace item; the largest feed is 1,355 activities at 13.4 ms and 1,189 buffers, the next (155) at 1.5 ms. The 8,798-activity user behind the evidence is no longer in this database, and the workspace-admin index has nothing to measure. The payoff doesn't cover a schema change, a backfill and copies kept in step; revisit when a real feed grows past this.
- **Re-checked 2026-12-25: open.** `observedAt` is still only on `ActivityTime`.

### 58. An upload is charged the size the client claims

*Code debt · Impact 4 · Risk 4 · Effort 2 → **32** · est. 1.5 days · source: review of the upload's trust in the client, 31 Oct*

- **Evidence:** `create_upload_item` passed the form's `size` to `createUploadedItem`, which charges it to the quota and stores it as `Item.size`. With the page forcing `size=0`, three 10 MB uploads were filed at size 0 and the quota did not move (`.claude/evidence/real-upload-size-before.json`). A second hole made the fix necessary on both ends: keys come from the path, and neither `create-multipart-upload` nor `complete-multipart-upload` checked whether a `File` row already served the key, so a 1-byte filed file could be grown to any size by uploading over it, with its size and the quota unchanged. 31 keys in the dev database are already served by more than one row (64 rows).
- **Fix:** `headUploadedObject` (`s3.ts`) reads the stored size and ETag; the route charges those, compares the claim and logs a difference, and refuses a missing or unreadable object without deleting it. `assertKeyUnfiled` (`item-actions.ts`) refuses a key a `File` row serves, trashed included, with 409 at create (before any bytes move) and at complete (which aborts). `File(bucket, key)` gained an index for it (migration `20261031120000_file_bucket_key_index`): 1.34 ms and 387 buffers → 0.10 ms and 4 buffers.
- **Measured:** a Tigris probe of 223 complete-then-HEAD cycles found no object missing and no size or ETag mismatch; HEAD p95 225 ms at 100 in parallel, 89 ms alone; Tigris does not enforce `MpuObjectSize`. With the same forced 0, three 10 MB uploads were charged 10,000,000 each (quota +30,000,000); `create_upload_item` 186–230 → 294–323 ms. A re-upload of a filed name answered 409 in 256 ms with no part sent (`real-upload-size-after.json`).
- **Status 2026-10-31: resolved.** The first fix (`6029219`) refused any upload onto a filed key, which also refused every same-name upload into a folder.
- **Status 2026-11-01: revised.** Same-name uploads are what a versions feature and the duplicates comparison need, and Tigris has no bucket versioning to fall back on (`PutBucketVersioning` unsupported). `toMediaFile` now gives each upload its own key, `toObjectKey(uploadPath, id)` = `<root>/<itemId>/<name>`, and the folders it named move to `File.uploadPath` (migration `20261101090000_file_upload_path`, which copied every old key into it). `createUploadedItem` files by `uploadPath` and refuses (400) a key that is not the row's own; `assertKeyUnfiled` only stops a client reusing a filed key. Measured: re-uploading a filed name went from 409 to a second item with its own object, charged 10,000,000 bytes (`.claude/evidence/upload-unique-key-after.json`). The 31 keys shared before this stay shared; that is safe once delete is reference-counted (item 60).

### 59. Bytes no row pays for

*Code debt · Impact 2 · Risk 3 · Effort 3 → **15** · est. 1–2 days · source: item 58, 31 Oct*

- **Evidence:** the charge happens only when the row is filed. An upload that completes and is never filed (a scripted client, or a refused row whose bytes were kept on purpose) stays in the bucket uncharged until `scripts/sweep-s3-orphans.ts --apply` is run by hand. Rows filed before item 58 keep the size their client claimed: `size-b1/b2/b3-1031.bin` (the measurement's own files) are 10 MB objects at size 0.
- **Fix:** run the orphan sweep on a schedule in report mode, with an alert on uncharged bytes per user, or reserve the size at complete (a new table, owner's approval). Backfill: HEAD each `File`, update `Item.size` where it differs (the size trigger cascades to folders) and correct `Quota.used`, a database change that needs the owner's approval.
- **Status 2026-10-31: open.**
- **Status 2026-11-12: sweep scheduled, backfill open** (`f65d82c`). The owner chose the schedule. `ensureOrphanSweep()` (`app/.server/s3-orphan-sweep.ts`, started in `server/app.ts` beside the size rollup) runs the sweep with `--apply` rules every 6 h, first 10–20 min after boot, production only (the dev database names real buckets and tests delete rows in it). An unfiled upload is deleted once older than 24 h; it was never charged, so no refund. A pass that removes anything logs a warn, which reaches Vinktar as an issue: that is the alert. Two machines may sweep together; deletes and aborts are idempotent. `default-bucket` is skipped. The script is a CLI over the same module. Test: `s3-orphan-sweep.test.ts` (3): an unfiled upload is deleted, a filed one and a young one are kept, a dry run changes nothing. Dev dry run 12 Nov: 14 buckets, 0 orphan objects, 7 stale multipart uploads in one bucket, 9 test buckets that no longer exist (dev only). **Backfill (owner approved 12 Nov):** `scripts/backfill-file-sizes.ts` HEADs every `File`'s object and, where `Item.size` differs, writes the real size and moves the drive's `used` (or `deleted` for a file in trash) by the difference, one transaction per row, only if the size is still the one read; the size triggers update the folders. Missing or unreadable objects are reported and left alone. Dev dry run 12 Nov: 967 file rows, 925 match, 0 to size, 0 bytes, 42 unreadable (all in `stashly-test-*` fixture buckets that no longer exist). The 3 known rows (`size-b1/b2/b3-1031.bin`) are not in the dev database. `--apply` on dev, 12 Nov (owner's go-ahead, after the agent's permission check first blocked it): 967 checked, 0 sized, 0 bytes added, 0 failures, the same 42 unreadable.
- **Status 2026-11-19: resolved.** The owner decided production needs no backfill, so the script stays unrun there. The scheduled sweep covers new unfiled uploads.

### 60. Deleting a file deletes its copies' bytes

*Code debt · Impact 4 · Risk 4 · Effort 2 → **32** · est. 2 h · source: item 58, 1 Nov*

- **Evidence:** `copyItem` copies the `File` row, key included, so a copy points at its original's object and is charged its size, without the bytes being duplicated. Permanent delete (`deleteFromTrash`) sent every key in the deleted subtree to S3, so deleting an original from Trash deleted the object its copies still name. A live-DB test reproduced it: the copy's key was in the `DeleteObjects` call.
- **Fix:** the delete's `Objects` CTE leaves out any key a `File` row outside the deleted subtree still names, so an object goes with the last row that uses it (an index probe on `file_bucket_key`). Three tests: a copy outside the delete keeps the object, deleting the last row deletes it, and an original and its copy deleted together delete it once.
- **Status 2026-11-01: resolved** (`ebfd3da`).

### 61. `/api/permissions` had no access check

*Code debt (security) · Impact 5 · Risk 5 · Effort 1 → **50** · est. 2 h · source: the handoff's next task, 1 Nov*

- **Evidence:** the loader called `getItemPermissions(itemId)` and the action called `grantItemPermission`, `revokeItemPermission` and `expirePermission`, none of which take the caller. Any signed-in user could list who has access to any item, with every column of their `User` rows, and grant themselves `write` or `owner` on it, revoke anyone, or expire any permission by id. Read from the code; the open route was not exercised before the fix.
- **Fix:** caller-checked actions in `permission-actions.ts`, which the route now calls: `listItemPermissionsForUser` needs read access and selects only `id`, `name`, `email` and `image` (what the share dialog shows); `grantItemPermissionForUser` and `revokeItemPermissionForUser` need write, and owner to hand out `owner`; `expirePermissionForUser` finds the permission's item and needs write on it (404 for an unknown permission). The route reads the session through `authMiddleware`. The bare helpers stay for code that has already decided the grant (upload, invitation accept).
- **Measured:** 5 live-DB tests in `permission-live-grants.test.ts`, red (5 failing) then green. Against the dev server, an item the signed-in user neither owns nor holds a grant on: list 403, grant self `write` 403; the owner's own folder 200. 1194/0 in 100 files.
- **Status 2026-11-01: resolved.** A write holder can still revoke the owner's explicit grant rows; the owner keeps access through `Item.ownerId`.

### 62. 19 API routes read the session themselves

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 0.5–1 day · source: item 61, 1 Nov*

- **Evidence:** activities, collections, comments, favorites, invitations, locks, members, metrics, notifications-stream, notifications, pins, search, settings, shares, source-types, subscription, users, versions and workspaces (`app/routes/api/*.ts`) call `auth.api.getSession` themselves. A bare `getSession` drops the session-cache cookie it refreshed, so once the cookie expires each call falls back to a database lookup (item 35).
- **Fix:** `export const middleware = [authMiddleware]` and `context.get(sessionContext)` in each, as `items.ts` and now `permissions.ts` do; extend the guard in `auth-middleware.test.ts` from the upload routes to all of them. `metrics.ts` (a beacon answering 204) and `notifications-stream.ts` (SSE) need a look before they move.
- **Status 2026-11-01: resolved** (`da59fdd`). 18 routes moved; `metrics.ts` stays on `getSession` because the middleware would redirect anonymous beacons. `notifications-stream.ts` moved: `forwardSetCookies` only appends headers, and the stream still answers 200 `text/event-stream`. The guard reads every `app/routes/api/*.ts` and fails one that calls `getSession` or lacks the middleware unless `WITHOUT_AUTH_MIDDLEWARE` names it with a reason (9: `ai`, `auth`, `health`, `images`, `metrics`, `sidebar`, `stripe`, `theme`, `view`); putting the old `pins.ts` back failed it. Anonymous `activities`, `collections`, `notifications`, `notifications/stream`, `pins`, `settings` and `search` all answer 302 to `/auth/sign-in`, signed-in calls to 9 of them 200 (measured against the dev server). 1214/0 in 100 files.

### 63. Two GET routes answer 500 on a `BigInt`

*Code debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 2 h · source: checking item 62, 1 Nov*

- **Evidence:** signed in, `GET /api/collections` and `GET /api/subscription` answer 500 `TypeError: Do not know how to serialize a BigInt`. The same request to the route as it was before item 62 (HEAD `421c5ee`'s `collections.ts`) answered the same, so it predates the move. No component calls either GET; the collection picker loads `/api/collections/:collectionId`.
- **Fix:** each loader parses its payload through an output schema in `api.schemas.ts` before `data()`, as `/api/quota` does with `quotaApiRouteOutput`: `collectionsLoaderOutput` (the picker's items, `size` coerced to a number) and `subscriptionLoaderOutput` (the subscription and its plan, `storageLimit` coerced).
- **Measured:** `bigint-output.test.ts` sends each loader's payload through JSON, red (2 failing with the same `TypeError`) then green. Against the dev server, both GETs 500 → 200, `size` a number. 1216/0 in 101 files.
- **Status 2026-11-01: resolved** (`bacb903`).

### 64. "Folders first" lists files first

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: item 45, 1 Nov*

- **Evidence:** `getFolderContent` sorts `{ type: 'desc' }` when `foldersFirst`, commented "'folder' comes after 'file' alphabetically". Postgres orders an enum by its declared order, and `ItemType` is declared folder, file, collection (`pg_enum.enumsortorder` 1, 2, 3, probed 1 Nov), so `desc` puts files before folders. Seen live: a folder upload's card lands after the files.
- **Fix:** the owner chose folders first. `getFolderContent` and the cursor-paged query beside it sort `type: 'asc'`, and `cardOrderFor` in `app/utils/pagination.ts` sorts the same way over `TYPE_RANK` (folder 0, file 1, collection 2, already ascending).
- **Measured:** `pagination-insert.test.ts` red (the corrected order test failed with files first), then green; the fixtures that listed the folder last were reordered and a case for a new folder was added. Live, `p45-after2` (a folder and 40 files) renders `p45-dir4` first.
- **Status 2026-11-01: resolved.**

### 65. A `shouldRevalidate` guard that does nothing

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 1 h · source: item 45's review, 1 Nov*

- **Evidence:** `folder.tsx` and `all.tsx` run `['favorites', 'sidebar', 'theme'].forEach((action) => { if (formAction?.includes(action)) return false })`. The `return` leaves the callback, not `shouldRevalidate`, so those submissions still re-run the folder loader. Read from the code, not measured.
- **Also in:** `home.tsx` and `collection.tsx` had the same dead guard (for `sidebar` and `theme`), so four routes, not two.
- **Fix:** `if (['sidebar', 'theme'].some((a) => formAction?.includes(a))) return false` in all four. `favorites` stays out of it: the toolbar's bulk "Favorite items" posts to `/api/favorites` with no per-card fetcher, so a card learns its new state only from the loader.
- **Measured:** in the in-app browser on `p45-after2`, submitting the current theme made 2 requests with the old guard (`/api/theme.data` and the folder's `.data`) and 1 with the fix (`/api/theme.data`). Sidebar was not measured; its submission goes through the same guard.
- **Status 2026-11-01: resolved.**

### 66. An upload into a folder being trashed stays live inside it

*Code debt · Impact 3 · Risk 3 · Effort 2 → **24** · est. 1 day · source: item 51's open list, 7 Nov*

- **Evidence:** reproduced on `main` with the real `trashItems` and `createUploadedItem`, each side held at a fixed point by a third connection: 6 of 6 runs ended with the folder `trashed` and the file `normal`, in both orders (`.claude/evidence/upload-trash-race/before.jsonl`). A statement sees the database as it was when it started. `insertUploadedItem` checked `status <> 'trashed'` on its parent with no lock a trash waits for: the `parentId` foreign key takes `FOR KEY SHARE`, which doesn't conflict with trash's `UPDATE`. And trash's subtree walk can't see a row committed after it started. Neither side saw the other. With trash first, the upload waited on the folder's size row and then filed. With the upload first, trash finished in 11–18 ms without waiting. `resolveFolderTree` had the same gap and never checked the root's status at all.
- **Fix** (owner chose uploads and the folder tree): the upload's `parent` read takes `FOR KEY SHARE` itself. That is the lock the foreign key already takes, so there is no new statement and no new contention with size updates. `resolveFolderTree` holds the root (404 when trashed) and every folder it finds the same way until it commits. Trash first takes `FOR UPDATE` on every folder of the subtree (`lockSubtreeFolders`), the one row lock that conflicts with `KEY SHARE`, repeating until no new folder appears (2 passes in every run). Its walk then runs as a separate statement, so it sees everything that finished while it waited. An insert that arrives later waits for the trash, re-reads its parent as trashed, and is refused. No schema change or migration.
- **Measured:** 4 new live-DB tests in `upload-folder-tree.test.ts`, red before (the file or the tree's folders live inside a trashed folder) and green after. Trash's SQL on 20,000 files, rolled back, alternating: the lock step cost 3.0–6.3 ms (flat) and 7.1–7.9 ms (nested, 200 folders) against walks of 1,983–2,629 ms, 0.2–0.3%; totals before 1,983–2,628 ms, after 2,061–2,596 ms. The real upload statement with its parent read plain or `FOR KEY SHARE`, 10 alternating rounds each: idle p50 median 3.25 → 3.24 ms (paired median +3.0%, range −26% to +64%), 32 uploaders into one folder median 2,725 → 2,792 files/s (paired median +4.3%). No difference shows above the noise (`.claude/evidence/upload-trash-race/`).
- **Status 2026-11-07: resolved.** The same race in `createFolder`, `moveItems` and copy is item 67.

### 67. Creating, moving or copying into a trashed folder is accepted

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 1 day · source: item 66, 7 Nov*

- **Evidence:** reproduced on `main` with six live-DB tests, one per writer for a destination already in trash and one being trashed during the call (held by item 66's `pausedTrash`): `createFolder` and `moveItems` were accepted 4 of 4 times, leaving a live item inside a trashed folder. None of the three read the destination's `status`; since item 66 they waited at their foreign key check for the trash, then wrote anyway. `copyItem` failed every call before writing: `recursiveCopy` spread the loaded relations and each facet's `itemId` into `item.create` (`Unknown argument 'ownerId'`). Nothing calls it, which is why it went unnoticed; it also never checked `write` on the destination.
- **Fix:** `lockDestinationFolder(tx, id)` reads a live folder `FOR KEY SHARE` in the writer's transaction and throws `ITEM_NOT_FOUND` (404) when it is gone, not a folder, or in trash: the other half of trash's `FOR UPDATE`, as the upload insert is since item 66. `createFolder` now creates inside a transaction with it, and `moveItems` uses it in place of its target lookup. `copyItem` was rewritten (owner: "Fix copy too"): a copy shares its original's bytes (the `File` row keeps the key) but is the copier's, who owns each copied item with an owner grant, on their own drive, with their quota checked and charged in the same transaction; it needs `write` on the destination, leaves out contents in trash (owner's choice), starts a copied folder empty for the triggers to fill, copies the audio and markdown facets, and records its activity after commit. The charge is the bytes actually copied: the source folder's `size` is a trigger rollup and undercharged a copy while uploads into it were still logged (150 of 175 bytes in a test; 143 of 150 in a full run).
- **Measured:** the six tests red before and green after, plus three new copy tests (ownership, shared bytes, quota, live contents only, the trailing-size charge, a reader copying a shared file into their own drive, 403 without `write`). Cost on the idle dev DB, 5 rounds × 100 calls, `HEAD` and the fix alternated three times: `createFolder` p50 3.86 → 4.11 ms, `moveItems` p50 5.82 → 6.57 ms (paired run medians −1.0% to +12.4% and +7.2% to +18.9%), at the same round trips; the difference is likely the row lock's write, not proven. Per operation, not per file (`.claude/evidence/trashed-destination/`, local).
- **Status 2026-11-08: resolved** (`43a5dd5`). Copying into a folder on another drive is refused, because the copier pays and refunds follow `Item.driveId`. Copy's speed is item 68.

### 68. A folder copy writes row by row

*Code debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 1–2 days · source: item 67, 8 Nov*

- **Evidence:** `recursiveCopy` creates each item (with its facets and owner grant) through Prisma, one item at a time, inside one interactive transaction. Measured on the dev DB, twice each: 100 files 308–396 ms, 500 files 1,243–1,414 ms, 1,000 files 2,635–2,735 ms, about 2.7 ms per file. By extrapolation a folder of roughly 1,800 files outlasts the transaction's 5 s timeout, and 100,000 files would need about 270 s. Nothing calls `copyItem` yet. A copy also gets no thumbnails: copying the `Thumbnail` rows would share objects a permanent delete removes with the original.
- **Fix:** copy the subtree in set-based statements, as `trashItems` walks it: map old ids to new in one recursive CTE and insert each table once. Decide how a copy gets thumbnails (regenerate, or refcount thumbnail objects as `File` keys are).
- **Status 2026-11-12: resolved** (`b2d3375`). `copySubtree` walks the live subtree once into a temporary map (old id, new id, new parent), computes each copied folder's totals in SQL, and inserts `Item`, `Folder` with its view, each facet table and the owner grants once each, with `stashly.rollup` on so no row cascades. The destination and its ancestors take the bytes in one `stashly_apply_folder_deltas()` call, locked in id order like the status trigger, not bottom-up once per row (the order item 93 shows deadlocking). Ids are minted in SQL in `toObjectId`'s shape; facet columns come from the generated `ScalarFieldEnum`s.
  - **Measured** on the dev DB, every copy inside a rolled-back transaction (`copyItemInTransaction`), 2 warm runs each, statements counted at the `pg` driver:

    | Source | Before | After |
    |---|---|---|
    | Real folder, 30 files with facets (31.6 MB) | 188 / 193 ms, 227 statements | 86 / 97 ms, 26 |
    | Real folder, 25 files (41.9 MB) | 194 / 211 ms, 192 statements | 78 / 80 ms, 26 |
    | Real 509-level folder chain (test leftover) | 3,210 / 3,088 ms, 4,089 statements | 257 / 254 ms, 26 |
    | 100 generated files (folders of 100, File + Image facets) | 645 / 545 ms, 725 statements | 88 / 96 ms, 26 |
    | 1,000 files | 5,091 / 5,094 ms, 7,097 statements | 342 / 348 ms, 26 |
    | 5,000 files | 37,474 / 37,581 ms, 35,417 statements | 1,893 / 1,742 ms, 26 |
    | 10,000 / 20,000 / 100,000 files | — | 4.1–4.2 s / 7.6–7.9 s / 40.0–41.4 s |

    The largest copy that fits the 5 s transaction timeout went from about 950 files to about 10,000 (12,000 took 5.0–5.5 s). The dev DB holds no real folder over 81 items, so the large sizes are generated rows. A row copy doesn't read file contents, so its cost depends on rows and facets, not bytes. What remains is the inserts themselves (`Item` 3.6 s of a 20,000-file copy: indexes, foreign keys, the per-row child-count trigger).
  - **Tests:** QA's 15 copy tests pass unchanged. A new 4-level test (trash inside, nested destination) checks every folder's totals, grants, views and id shape, and the ancestors' bytes. It passes on the old code too, so the two build the same tree.
  - **Not done:** a copy still gets no thumbnails (copying `Thumbnail` rows would share objects a permanent delete removes); regenerate or refcount is the owner's call. A copy over ~10,000 files still needs a longer transaction timeout.

### 69. A move out of a folder being trashed hides the item

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 2 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** item 67 locked a move's destination, not the folder its items leave, and `moveItems` never read the items' `status`. Three live-DB tests on `69f7da7`: moving a file out of a folder already in trash, and out of one being trashed (trash first, `pausedTrash`), both succeeded, leaving a `trashed` file inside a live folder with no `TrashItem` row, so Trash never lists it and it can't be restored, while its bytes sit in `deleted`. With the move first (held in its child-count trigger), the two deadlocked (`40P01`): the move's size trigger updates the old folder's row, which the trash holds `FOR UPDATE`, while the trash's walk waits on the moved row.
- **Fix:** `moveItems` takes the target and every folder its items leave `FOR KEY SHARE` in one statement, in id order, before it reads the items, and refuses an item in trash (404). `lockSubtreeFolders` takes its rows in id order too, so the two can't deadlock. A move arriving during a trash waits, then reads its item as trashed; one that gets there first makes the trash wait, and the walk finds the item in its new folder.
- **Measured:** the three tests red before, green after; `upload-folder-tree.test.ts` 29/29, full run 1303/0 in 105 files. Cost on the idle dev DB, item 67's bench (one file moved between two folders, 5 rounds × 100 moves), `69f7da7` and the fix alternated three times: `moveItems` p50 7.77 → 8.72 ms, p90 10.80 → 12.22 ms (medians of 15 rounds; paired run medians +9.4%, +9.7%, +13.7%), from one more statement per move. The source folders were then locked in the destination's own statement (`lockDestinationFolder(tx, id, leaving)`, the items read after it): three versions alternated three times, p50 7.86 (`69f7da7`) / 8.60 (`220203b`) / 7.51 ms merged, p90 11.26 / 12.42 / 10.87 ms; merged was below `69f7da7` in all three pairs (−7.8%, −4.1%, −4.5%), at the same two statements, cause of that gap not established. Per move, not per item (`.claude/evidence/move-source-lock/`, local).
- **Status 2026-11-08: resolved** (`220203b`). The rest of the same review is items 70–76.

### 70. A copy into its own subtree never finishes

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** `recursiveCopy` creates a folder's copy, then lists the folder's contents. Copying a folder into itself or anywhere under it, the list holds the new copy, which is copied again, and so on until the interactive transaction expires. Live-DB test on `7211c05`: copying a folder into itself timed out at 5,000 ms.
- **Fix:** before it writes anything, `copyItem` walks up from the destination (one statement, as many rows as the destination is deep) and answers 400 `INVALID_INPUT` when it meets the source.
- **Measured:** into the folder itself, a child and a grandchild: each refused 400 in under 1 s, no copy and no charge. Cost on the idle dev DB, copying a one-file folder into a destination 10 levels deep, 5 rounds × 100 copies, `7211c05` and the fix alternated three times: median round p50 14.28 / 13.00 / 13.28 ms before, 14.16 / 13.55 / 13.81 ms after (−0.8%, +4.2%, +4.0%). One walk per copy, whatever the number of files copied (`.claude/evidence/copy-item-guards/`, local; this bench also covers item 71).
- **Status 2026-11-08: resolved** (`f47fa34`).

### 71. Two copies can both pass on the same free space

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** `copyItem` read the quota, copied, compared the bytes with the free space it had read, and charged without a check (`onItemsCopied`). Live-DB test on `7211c05`: two copies of a 40-byte file into a drive with 60 bytes free, both held after their quota read (`LOCK TABLE "Item" IN SHARE MODE`), both succeeded, and `used` became 80.
- **Fix:** `onItemsCopied` charges with `withinTotal`, the check in the UPDATE's own `WHERE` that uploads use, so the second charge waits for the first and is refused 507 with the copy rolled back. The JavaScript comparison is gone.
- **Measured:** the same test: one copy succeeds, the other is refused 507, `used` 40. Cost: item 70's bench.
- **Status 2026-11-08: resolved** (`f47fa34`). Not covered: like an upload's guard, this check doesn't count upload charges still waiting in `QuotaDelta`.

### 72. Trash and a folder upload may lock folders in opposite orders

*Code debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 0.5 day · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence (read from the code, not reproduced):** `lockSubtreeFolders` takes a subtree's folders `FOR UPDATE` in id order, in one statement per pass; `resolveFolderTree` takes the root `FOR KEY SHARE`, then each level, across statements, top-down. A trash of a subtree and a folder upload into it could each hold a folder the other is waiting for, depending on the ids and the plan.
- **Fix:** reproduce first with two held transactions. If it deadlocks, have the upload take its whole path in one statement in id order.
- **Reproduced 2026-11-09:** a folder under the root with an id that sorts before the root's. Another transaction holds the root `FOR KEY SHARE`, so trash's pass takes the subfolder (first in id order) and waits for the root; a folder tree into that root then takes the root (compatible with the holder) and waits for the subfolder. When the holder commits, the two wait on each other and Postgres aborts the trash with `40P01 deadlock detected` (about 1.2 s). Test: `upload-folder-tree.test.ts` "a folder tree and a trash of its root take their folders in one order (item 72)".
- **Fix made:** the root check and the per-level lookups take no lock. Once the tree is known, and before anything is inserted, one statement takes the root and every folder found `FOR KEY SHARE`, ordered by id, and reads them again: a folder trashed since the lookups, or being trashed (which it waits for), refuses the tree with 404. `KEY SHARE` never blocked a move, so a move during the resolve behaves as before.
- **Measured:** the test fails on the old code (deadlock) and passes now (the trash completes, the tree is refused 404, nothing created). `resolveUploadFolders` on the real `app/` tree (76 folders), 10 alternated rounds, twice: creating every folder p50 23.81 → 22.37 and 23.33 → 25.19 ms, finding every folder 12.41 → 12.20 and 12.98 → 11.99 ms, inside the A/A noise (22.06 / 23.19 and 12.78 / 13.65 ms). Once per folder upload, not per file (`.claude/evidence/folder-tree-order/`, local).
- **Status 2026-11-09: resolved** (`10f58f9`).

### 73. Trash's folder lock stops on an equal count, not an equal set

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence (read from the code, not reproduced):** `lockSubtreeFolders` repeats until a pass finds as many folders as the one before. If one folder left the subtree and another arrived between passes, the counts would match while one folder stays unlocked. A writer into a locked folder waits, which may make this impossible; that hasn't been shown.
- **Fix:** show whether it can happen; if it can, compare the id sets.
- **Shown:** it can. A move takes one folder out of the tree and puts another in, uncommitted, while a third transaction holds an uncommitted folder under the arriving one. Pass 1 waits for the move and counts the folder leaving (2). Pass 2 sees the arriving folder but not the uncommitted one under it, waits for that insert, and counts 2 again, so the lock stopped with the new folder unheld. A `createFolder` into it during the paused trash was accepted and stayed live inside the trashed tree. Test: `upload-folder-tree.test.ts` "holds a folder made under one that moved in while the lock looked (item 73)", red on the old code (`'written'`).
- **Fix made:** each pass returns its folders' ids, sorted, joined into one string, and the lock stops only when a pass returns the same list. Cost on a 2,051-folder / 20,000-file tree in a rolled-back transaction, 15 alternated runs, twice: p50 79.03 → 80.98 ms and 78.18 → 80.78 ms (+2.5%, +3.3%), 2 passes both ways. An `md5` of the list measured +1.8% / +0.8%; the plain list was kept because it can't stop early on a collision (`.claude/evidence/lock-set/`, local).
- **Status 2026-11-09: resolved** (`1941759`).

### 74. Move and copy say a destination is in trash before checking access

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** `moveItems` and `copyItem` call `lockDestinationFolder`, which answers 404 for a folder in trash, before `hasItemPermission(..., 'write')`. A caller without access to a folder can tell whether it is in trash. `createFolder` checks access first.
- **Fix:** check `write` on the destination before `lockDestinationFolder` refuses it, as `createFolder` does.
- **Status 2026-11-09: resolved** (`1941759`). A user with read on a file and no access to the destination got 404 for a folder in trash on the old code; now 403 for a trashed and a live folder alike, for move and copy. Same statements, reordered: move p50 6.03 → 6.07 and 6.19 → 6.13 ms, copy 8.11 → 7.93 and 8.10 → 8.07 ms, two alternated runs, inside the ±0.3 ms A/A noise.

### 75. A copy joins the source's workspace, not the destination's

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 1 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** `copyItem` sets the copy's `workspaceId` from the caller's argument or the source item, never from the folder it lands in, so a copy from a workspace into a personal folder keeps the workspace. Pre-existing, before item 67.
- **Fix:** take `workspaceId` from the destination folder.
- **Status 2026-11-09: resolved** (`1941759`). `lockDestinationFolder` returns the folder's `workspaceId` and the copy takes it; membership is checked on that workspace when it differs from the source's. The unused `targetWorkspaceId` argument is gone (no route calls `copyItem`). Old code: a workspace file copied into a personal folder kept the workspace id; now none, and a copy into a workspace folder joins that workspace. The `item_copied` event's `cross_workspace` is now "the copy's workspace differs from the source's".

### 76. The trashed-destination tests cover only trash first

*Test debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 2 h · source: review of `d3a241f..69f7da7`, 8 Nov*

- **Evidence:** "a create, move or copy into a folder in trash" (`upload-folder-tree.test.ts`) holds the trash and starts the writer. The other order, where the writer holds the folder and the trash waits, is tested only for a move out of a folder (item 69).
- **Fix:** add the writer-first case for `createFolder`, `moveItems` and `copyItem`.
- **Status 2026-11-09: resolved** (`1941759`). Each writer holds its folder and waits in its child-count trigger (`Folder` held `SHARE`); the trash waits for it (each test takes about 370 ms with a 300 ms hold), then trashes what it wrote. Coverage only: green on the old code.

### 77. A move may accept a folder's grandchild as its target

*Code debt · Impact 3 · Risk 3 · Effort 1 → **30** · est. 1 h · source: fixing item 70, 8 Nov*

- **Evidence:** `moveItems` refused a target that was the item itself (`item.id === targetFolderId`) or the item's direct child (`targetFolder.parentId === item.id`), and nothing deeper. Live-DB tests on `28d603f` (empty folders, so no size cascade ran on the loop): moving a folder into its grandchild, and into a folder 5 levels down, both succeeded and set its parent to a folder under it, a loop cut off from the root; into its direct child was refused. The dev database held no such loop (a `CYCLE` walk over all 720 folders found 0).
- **Fix:** when a folder moves, `moveItems` walks up from the target once (one statement for every folder in the call, as many rows as the target is deep) and refuses any moved folder it meets: `Cannot move a folder into its own subfolder`. The walk uses `UNION`, not `UNION ALL`, so a loop already in the data ends it.
- **Measured:** the three depths (1, 2, 5) are refused and the folder keeps its parent; a move into a sibling's subfolder still works. Cost on the idle dev DB, a folder holding one 10-byte file moved between two siblings 10 levels deep, 5 rounds × 100 moves, `28d603f` and the fix alternated three times: median round p50 8.55 / 10.32 / 9.65 ms before, 9.48 / 11.28 / 9.83 ms after (+10.9%, +9.3%, +1.9%; mean of all 15 rounds 9.56 → 10.59 ms, +10.8%). The walk itself takes 1.05–1.68 ms of server time from a folder 200+ levels deep; the rest is a round trip. One walk per call, so a move of 100,000 files in one call pays it once (`.claude/evidence/move-into-subtree/`, local).
- **Status 2026-11-08: resolved** (`a917e36`). Not covered (read from the code, not reproduced): two moves that cross at the same moment, A into a folder under B and B into a folder under A, each walk a tree the other hasn't changed yet. The row locks they take (`FOR KEY SHARE`) don't conflict with the other's parent update, so both could commit and make a loop.

### 78. A dropped folder is filed flat into the destination

*Code debt · Impact 4 · Risk 3 · Effort 1 → **35** · est. 1 h · source: owner's report, 9 Nov*

- **Evidence:** dragging the `app` folder onto a drop zone created every file directly under the stash root and no folders. `collectFiles` (`useUpload.ts`) reads dropped files with `FileSystemFileEntry.file()`, and a `File` made that way has an empty `webkitRelativePath`: the browser fills it only for `<input webkitdirectory>`. The path is on `entry.fullPath`. `addBatch` builds the folder tree from `webkitRelativePath`, so it found no folders. The `stashly-upload-xstate` skill said the gap was closed. That held for the folder picker, not for drops.
- **Fix:** `withEntryPath(file, entry.fullPath)` gives a dropped file in a folder its `fullPath` as `webkitRelativePath`. A loose file, or one that already has a path, is left as it is.
- **Status 2026-11-09: resolved** (`063e006`; skill corrected in `6969de5`). 3 unit tests on `withEntryPath`. Not verified: a real folder drop in the browser.

### 79. A freed upload slot goes to a file that already holds one

*Code debt · Impact 3 · Risk 2 · Effort 1 → **25** · est. 1 h · source: owner's report, 9 Nov*

- **Evidence:** after dropping the `app` folder, the upload panel showed about 10 uploads running, against a limit of 100 (item 38). A file stays `pending` until its multipart create returns, but it already sits in `queues.active`. `uploadPendingFiles` picked pending files in the order they were added, so it took those first, `upload.start` refused them as already active, and the freed slot went unused. Each completion could lose a slot, so the active count fell well under the limit as a large batch went on.
- **Fix:** the refill skips files already in `queues.active`.
- **Status 2026-11-09: resolved** (`0fb542a`). `upload-concurrency-limit.test.ts` "a freed slot" fails on the old filter and passes on the fix: a limit of 2, one file whose create fails, one still creating, one waiting; the waiting file starts. Not measured: files in flight during a real large drop.

### 80. Home suggestions list files that were only just uploaded

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 2 h · source: owner's report, 9 Nov*

- **Evidence:** `getSuggestedItems` (`item-actions.ts`), home's only caller, listed fresh uploads. An upload stamps `createdAt`, `updatedAt` and the owner's own `Permission` row at once, so every new file looked recently edited and recently shared.
- **Fix:** an owned item needs an `openedAt`, or an `updatedAt` more than 5 s after `createdAt` (a rename, move or restore counts as an edit). A shared item comes from a live grant on someone else's item, checked with `itemAccessSql`. The owner's own upload grant no longer counts. Items are ordered by the latest of opened, edited and shared.
- **Status 2026-11-09: resolved** (`c311f5d`). Dev DB, 2 users: every result was an opened file, with no fresh uploads. 27–40 ms warm for the larger user (1,668 items). Owner, 10 Nov: edits count, as built.

### 81. The rollup start test can time out in a full parallel run

*Test debt · Impact 1 · Risk 2 · Effort 2 → **12** · est. 2 h · source: full-suite run, 9 Nov*

- **Evidence:** `size-rollup.test.ts` "loading the server module starts the rollup loop" failed at its 5 s timeout (5,047 ms) in one full local run (1330/1331 in 108 files). The same file passed alone in 361 ms, and CI passed on `6969de5` and `1de8462`. The likely cause is importing the server module while the other files load the CPU, but that hasn't been measured.
- **Fix:** time the import under a full run first. Then either give that test a longer timeout, with the measured reason, or make the import cheaper. Don't skip or exclude it.
- **Status 2026-11-09: open.**
- **Status 2026-11-12: resolved** (`78fd5ad`). The import was timed inside the test (a temporary log, removed). Alone, 3 runs: 593, 507 and 363 ms. In one full parallel `pnpm test` (1343/1343 in 108 files): 724 ms, so the 9 Nov timeout didn't recur. Beside 16 CPU-bound node processes on this 16-core machine: 2,490 and 1,735 ms, 4–7× alone. The import is the whole server module (Express, React Router, Vinktar) and its time follows the machine's load, so the test now has a 20 s timeout, four times the worst seen, with the numbers in a comment. Making the import cheaper would mean changing the server's entry for a test; not done. Nothing is skipped.

### 82. Anyone could pin any item and read it back

*Code debt · Impact 4 · Risk 4 · Effort 1 → **40** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `pinItem` (`pin-actions.ts`) created a row for any item id, with no access check, and `getPinnedItems` listed every pinned item through `itemListSelect` (name, size, owner, drive, workspace, the `File` row with bucket and key, parent, favoriters, pinners) with a signed thumbnail. So `POST /api/pins {intent:'pin', itemId}` on another user's id, then `GET /api/pins`, read that item; it also wrote a "pinned" activity onto it. A pin also outlived a revoked share, a left workspace and the item's trashing.
- **Fix:** `pinItem` asserts read first (`assertItemsAccess`, so a missing id is refused like a forbidden one). `getPinnedItems` keeps only items the user can still read (`itemAccessWhere`) and that are not in trash.
- **Status 2026-11-12: resolved** (`b3736c3`). 3 tests in `pin-actions.test.ts`, each red on the old code: a stranger's pin is refused 403 with no row, a pin row without access is left out, a trashed pinned item is left out. Not changed: `itemListSelect` still carries `file: true`, which now reaches only users who may read the item.

### 83. Anyone could list any item's invitations

*Code debt · Impact 4 · Risk 4 · Effort 1 → **40** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `GET /api/invitations?itemId=` (the share dialog's read) called `listItemInvitations(itemId)`, which took no user and queried `where: { itemId }`. Any signed-in user got the sender's and every recipient's email and role, the grantees' emails, the personal message, the item's `File` row and signed thumbnails (for a folder, up to 6 children's too).
- **Fix:** `listItemInvitations(userId, itemId)` starts with `assertCanManageItemShares` (owner or a live `write`/`owner` grant), the guard of the dialog's share-link read. The loader answers a typed 403/404 with its status instead of a 500.
- **Status 2026-11-12: resolved** (`10a30ce`). In `share-access.test.ts`: a stranger, a read grantee and an expired writer get 403 (red on the old code); the owner and a live writer list the invitation.

### 84. Copy and move answer 401 or 500 when they refuse

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: item 13's tests, 12 Nov*

- **Evidence:** `copyItem` answers a caller without read on the source with `toRouteError(UNAUTHORIZED)`, a 401 to a signed-in user. Its refusal of a destination on another drive is `COPY_ITEM_FAILED`, and `moveItems` refuses another drive, an item already in the target, a folder into itself and a root folder with `MOVE_ITEM_FAILED`; both codes are 500 in `api.errors.ts`, and no route remaps them. So a refused request reads as a server failure: in the network tab, and to `requestTimingMiddleware`, which reports 5xx as `route_request_failed`. Pinned by `upload-folder-tree.test.ts`, which asserts the error codes, not the statuses.
- **Fix:** 403 for no access to the source, as for the destination; 400 (`INVALID_INPUT`) for a destination the item can't go to. The copy test for no access asserts `errorCode: 'UNAUTHORIZED'` and changes with it.
- **Status 2026-11-15: resolved** (`79f7e06`). `upload-folder-tree.test.ts` and `upload-item-safety.test.ts` now assert the statuses: copy with no read on the source answers 403 `FORBIDDEN` (was 401), and every `COPY_ITEM_FAILED` / `MOVE_ITEM_FAILED` refusal answers 400 (was 500); red first (6 failures). The code is 400 in the `api.errors.ts` table, since every throw of it is a refusal, so no route remap was needed.

### 85. The workspace gallery ignores its URL filters and lists trashed media

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `getGalleryMedia` spreads the URL filters (`buildItemFilters`, one `{ AND: [...] }`) and then, for a workspace, `itemAccessWhere(...)`, which is also `{ AND: [...] }` and replaces it. The default `status: ['normal']` goes with it, as do date, query, tag, extension and folder filters. A member's `/:me/workspaces/W/gallery` lists W's trashed media they can read, with signed thumbnails, and ignores every filter.
- **Fix:** combine the clauses with one `AND` (media, URL filters, scope, not in trash) instead of spreading them.
- **Status 2026-11-12: resolved** (`d12f642`, test types `78257d1`). `route-query-actions.test.ts`: with the default filters a member's trashed workspace image is left out, and a name filter is applied (both red on the old code; the existing workspace test also went red once a trashed image existed). The owner test passed a raw `ownerId` the builder never produces and relied on the spread overriding it; under `AND` it finds nothing, which still can't widen, and now asserts that.

### 86. A writer can revoke or expire an owner-role grant

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: authz audit of the gallery (share dialog), 12 Nov*

- **Evidence:** granting `owner` needs `owner` (`grantItemPermissionForUser`), but `revokeItemPermissionForUser` and `expirePermissionForUser` need only `write`, so a writer can remove or expire a co-owner's grant through `/api/permissions`.
- **Fix:** require `owner` when the grant being revoked or expired carries the `owner` role.
- **Status 2026-11-12: resolved** (`9689cd1`). `permission-live-grants.test.ts`: a writer's revoke and expire of a co-owner's grant answer 403 and leave it untouched (red on the old code); a writer still expires and revokes a read grant; the item's owner revokes the co-owner.

### 87. Anyone can create a thumbnail row on any item

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `POST /api/thumbnails/:itemId` calls `createThumbnail(itemId, …)`, which takes no user and checks only that the item exists. Any user writes a `Thumbnail` row (a placeholder colour) on another user's item, and the reply tells a real id (200) from a missing one (500).
- **Fix:** pass the user and check read access, as `updateThumbnail` does; a missing item is refused like a forbidden one.
- **Status 2026-11-12: resolved** (`515f8aa`). `permission-live-grants.test.ts`: a live grantee creates the row; an expired or deleted grant gets 403 and no row; a missing item gets 403 (all red on the old code).

### 88. The thumbnail routes sign URLs for items in trash

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `getThumbnailSource` and `resolveThumbnailBucket` check access with `itemAccessWhere`, which has no status condition. After Alice trashes a file, Bob, holding a read grant, still gets a signed GET of the original (`?intent=source`) and can presign thumbnail writes. `getDownloadUrls` refuses the same item.
- **Fix:** a trashed item is reachable only by its owner here (the owner's Trash page still draws its thumbnails).
- **Status 2026-11-12: resolved** (`2501cef`). `thumbnailAccessWhere` (read access, and trash only for the owner) backs `getThumbnailSource`, `resolveThumbnailBucket` and `createThumbnail`. `permission-live-grants.test.ts`: a live grantee of a trashed item gets 403 from all four calls and no row is written (red on the old code); the owner still reaches it.

### 89. The gallery loader sends storage keys to the browser

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 0.5 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `getGalleryMedia` selects `file.key` and the gallery loader returns it as `fileKey`. In a workspace gallery a member receives other members' S3 keys. Nothing in `app/` reads `fileKey`.
- **Fix:** drop both.
- **Status 2026-11-12: resolved** (`26d504b`). `route-query-actions.test.ts`: the gallery media carries no `file` row (red on the old code).

### 90. Add-to-collection skips membership, trash and type checks

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 1 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `addItemsToCollection`'s readability check is owner or any live grant, with no workspace-membership clause and no status check, and the collection check is `assertItemPermission` (no trash check, no `type = 'collection'`). A user who left a workspace still owns their uploads there and can add them to a collection, and trashed items can be added; a trashed collection can still be written to.
- **Fix:** read the items through `itemAccessSql(userId, 'read')` and not in trash, and require the target to be a live collection.
- **Status 2026-11-12: resolved** (`a2e8f29`). Both adds go through `assertWritableCollection` (write, then a live collection in reach, else 404 `COLLECTION_NOT_FOUND`); the batch reads items through `itemAccessSql` and skips trash, the single add refuses trash like no access. `collection-actions.test.ts`: a trashed item and an item in a workspace the caller isn't in are skipped; a trashed collection and a folder are refused as targets (all red on the old code). Not changed: `clearCollection`/`removeItemFromCollection` still check `write` alone, and the covers' `readableBy` has the same membership gap; neither adds anything.

### 91. The collections page loader scopes collections itself

*Architecture debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 0.5 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `routes/stash/collections.tsx` passes `{ ownerId, status: 'normal' }` to `findAllCollections`, which "does not enforce permissions". It doesn't fail open today, but authorization belongs in actions (CLAUDE.md), and the add-to-collection menu loads this route.
- **Fix:** an action, `listCollectionsForUser(userId, orderBy)`, owns the scope.
- **Status 2026-11-12: resolved** (`12df144`). `collection-actions.test.ts`: the user's live collection is listed, a trashed one and another user's are not.

### 92. The personal gallery lists the user's trash on request

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 0.5 h · source: authz audit of the gallery, 12 Nov*

- **Evidence:** `getGalleryMedia` takes its status from the URL filters, so `/:me/stash/images?status=trashed` lists the user's own trashed media with signed thumbnails. Only their own items, so nothing leaks, but the gallery isn't meant to show trash.
- **Fix:** keep trash out in the action's scope (with item 85's fix).
- **Status 2026-11-12: resolved** (`d12f642`, with item 85). `route-query-actions.test.ts`: `?status=trashed` lists nothing in either gallery (red on the old code).

### 93. A trash or restore can deadlock with the size cascade and with the rollup

*Code debt · Impact 2 · Risk 2 · Effort 3 → **12** · est. 0.5–1 day · source: migration review of item 51, reproduced 12 Nov*

- **Evidence:** `20261106210000_status_change_rollup` (item 51) locks a status change's folders in `stashly_apply_folder_deltas()`: `Folder` rows, then `Item` rows, each in id order. Two other lock orders meet it, and both deadlock (`40P01`), reproduced on the dev database with three connections, every transaction rolled back (`.claude/evidence/p51-deadlock/`, local: script and logs; deadlock_timeout 1 s):
  - **A. The per-row size cascade locks ancestors bottom-up.** A copy, a move, a permanent delete, an idle upload or any size change writes its parent, which writes its parent, up to the root. Ids are random, so on a shared chain id order runs top-down about half the time per pair of ancestors. Tree root → A → B → C, trash of a folder under C, a copied row inserted into a sibling of it, both queued behind a third transaction holding B (as a long copy holds it): with the ancestors' ids ascending from the root down, **10 of 10 deadlocked** (the trash lost 7, the copy 3); with them descending, **0 of 10**. Without the third transaction, both fired together, **0 of 50**: the cascade finished before the trash's trigger ran, so the cycle needs a third transaction (another copy, a move, the rollup) holding a middle ancestor.
  - **B. A trash takes its folders' `Item` rows before any `Folder` row.** `lockSubtreeFolders` holds the subtree's folders `FOR UPDATE`, then the status update's trigger wants their `Folder` rows. The rollup (`apply_item_size_deltas`) takes `Folder` first, then `Item`. A pending delta for a folder being trashed (an upload into it logged while the database was busy) applied between the two steps: **10 of 10 deadlocked in each id order** (20 of 20; the rollup was the one cancelled in all 20). An earlier batch of 2 per case agreed: A 2 of 2 against 0 of 2, B 4 of 4, with the trash cancelled in 1 of the 4.
  - Restore runs the same trigger, so it has both. A trash that is cancelled fails its request; a rollup that loses logs `size rollup run failed` and retries next tick. Vinktar shows no `deadlock` issue in the 30 days to 12 Nov, so it hasn't been seen in production yet.
- **Fix (not made; the migration stays as it is):** one lock order for every writer. For A, the folder writes could lock deepest first (ties by id), the order the cascade already takes along a chain; for B, the trash could take its `Folder` rows with its folders, before the status update, as the rollup does. Measure both on the 20,000-file trash of item 51.
- **Status 2026-11-12: resolved** (`0bcc713`).
  - **A, the cascade:** `stashly_apply_folder_deltas()` locks the `Item` rows by absolute depth (steps to the root), deepest first, ties by id, in the array's order. A descendant is always deeper than its ancestors, so a chain is taken in the cascade's order, and the order depends only on the set of folders, so two calls that started from different folders can't take two unrelated folders in opposite orders (ordering by the longest path within one walk agreed with the cascade but not across calls). The `Folder` rows keep id order, before `Item`.
  - **B, the rollup:** `trashItems` and `restoreItems` take `pg_advisory_xact_lock_shared(hashtext('stashly.item_size_rollup'))` as the first thing in their transaction, before they hold any row. The rollup's lock is the exclusive one, so it waits (or skips its tick); trashes and restores share it. Uploads under way log their sizes, as whenever that lock is taken. **This differs from the row's proposal** ("`Folder` before `Item` in trash"): an upload or a create, move or copy into the folder holds `FOR KEY SHARE` on its `Item` row and then updates its `Folder` row (`update_child_count`), so a trash holding `Folder` and waiting for `FOR UPDATE` on `Item` would form a cycle with it. Restore is now a transaction (20 s timeout, as trash).
  - **Test:** `status-change-deadlock.test.ts` with `DEADLOCKS_TODAY = false`: 4 of 4, no case deadlocks; the cascade case deadlocked 10 of 10 before the migration was applied, the rollup cases 20 of 20. The 141 tests of the trash, size, upload-tree and delete files pass.
  - **Measured** (dev DB, 3,000 files in 20 subfolders under a 10-deep chain, 2 runs, statements counted at the pg driver): trash 500 / 557 ms, 11 / 13 statements → 530 / 509 ms, 12 / 14; restore 567 / 538 ms, 5 → 594 / 618 ms, 8 (the transaction and the lock). No change in time within the run-to-run spread. The depth walk is one upward walk per affected folder: a trash under a 509-level chain (40 files) took 474 / 484 ms, 12 / 14 statements; there is no before for that case, and it was not run again on the old function.
  - **Not covered:** the absolute-depth order across two calls was argued, not forced by a test; no deadlock between two multi-folder calls is known.
  - **2026-11-12, test:** `app/.server/__tests__/status-change-deadlock.test.ts` forces both cycles with the real `trashItems` and the real triggers (raw connections for the other side, a blocker to fix the order, every raw transaction rolled back, a `lock_timeout` on each). `DEADLOCKS_TODAY = true` asserts that each forced case cancels exactly one side, so the file passes and CI stays green; the fix flips it to `false`, and from then on every case must finish with no deadlock. 10 runs of the file: **A, ids top-down: 10 of 10 deadlocked** (the trash cancelled 9, the copy 1; which side loses varies, the copy lost 2 of 3 in a later check); A, ids bottom-up: 0 of 10; **B: 20 of 20 deadlocked** (10 per id order, the rollup cancelled in all 20). About 6.5 s per run, deadlock_timeout 1 s.
  - **Lock order, A** (X holds `Item` B; W = a copied row into S; T = the trash of TF): W takes `Item` S, `Folder` S, `Item` C (cascade, bottom-up), then waits on `Item` B. T takes `Item` TF `FOR UPDATE` (`lockSubtreeFolders`), runs the status update, and the trigger takes `Folder` root, A, B, C, then `Item` root, A (id order), then waits on `Item` B. X commits; W gets `Item` B and waits on `Item` A, held by T. Cycle: W → T (`Item` A), T → W (`Item` B). Postgres's report agrees: a cancelled copy fails `while updating tuple … in relation "Item"` four `update_size()` levels up from S, which is A.
  - **Lock order, B** (K holds file f1 `FOR SHARE`; R = the rollup applying a delta for TF): T takes `Item` TF `FOR UPDATE`, then its status update waits on f1. R takes `Folder` TF, then waits on `Item` TF, held by T. K lets go; T's trigger wants `Folder` TF, held by R. Cycle: T → R (`Folder` TF), R → T (`Item` TF). The cancelled rollup fails `while locking tuple … in relation "Item"` in `stashly_apply_folder_deltas` line 48, its `Item` step, so it already held the `Folder` row.

### 94. Emptying a bucket deletes its rows before checking the bucket, and a lost bucket is never repaired

*Code debt · Impact 5 · Risk 3 · Effort 2 → **32** · est. 0.5 day · source: the dev-gvili bucket loss, 17 Nov*

- **Evidence:** `emptyUserBucket` deleted the user's rows first and the bucket's objects last. When the bucket was already gone (dev-gvili, 17 Nov: `NoSuchBucket`), the S3 step failed after 10,066 items had been deleted, and the caller still got a 500. Separately, nothing checked that a user's bucket still existed: every upload reads the bucket name from the session cookie cache, so a user whose bucket was deleted outside the app could sign in but never upload.
- **Fix:** the wipe runs `HeadBucket` before it touches a row: a 404 answers `BUCKET_NOT_FOUND`, any other failure `EMPTY_BUCKET_FAILED`, and nothing is deleted. At sign-in, `ensureUserBucket` runs one `HeadBucket`; on a 404 it creates a new bucket, `repointUserBucket` moves the user row, every `File` and `Thumbnail` row and the drive name in one statement, and the session cookie is rewritten.
- **Status 2026-11-18: resolved** (`b1b92f3`, `32eb7f3`). A first attempt that only raised the wipe's transaction limit (`9c98a35`) was reverted (`46eb0ca`). `empty-user-bucket.test.ts` and `user-bucket-repair.test.ts` run on the real database and S3 client, plus `tests/e2e/bucket-repair.spec.ts`. Measured on dev and Tigris: sign-in hook 0.5 → 76.3 ms p50 (one `HeadBucket`); a missing bucket repaired in 1,431 ms p50; the repoint 6.5 ms p50 for 185 files and 143 thumbnails.

### 95. A resumed upload fails, and pause keeps sending

*Code debt · Impact 3 · Risk 3 · Effort 2 → **24** · est. 0.5 day · source: owner's report, 22 Nov*

- **Evidence:** a file paused at 45% later showed 98%, and resuming it ended in "failed". Two causes in `streamParts` (`s3.multipart.stream.ts`). Each worker waiting in `waitIfPaused()` took the next part number on resume without checking one was left, so a 22-part file paused at 46% handed 29 parts to complete, 7 of them empty PUTs past the end, and S3 refused the complete. And pause only stopped new parts: up to 10 parts of 5 MB already sending carried on.
- **Fix:** a worker re-checks the part index after the wait. `PauseController` holds a signal that aborts on pause; each part PUT runs on `AbortSignal.any([upload, pause])`, and a part cancelled by a pause is sent again on resume.
- **Status 2026-11-22: resolved** (`0a9d9f2`). Two contract tests in `streamParts.contract.test.ts` (one part per chunk when paused near the end; in-flight parts cancelled and re-sent). Real upload of 57 audio files to Tigris: paused files sent 0 PUTs while paused, a file resumed at 10 of 18 parts sent only 11–18, all 57 rows created at their disk sizes, 0 failed.

### 96. Nothing caps the parts sending at once across files

*Architecture debt · Impact 3 · Risk 2 · Effort 2 → **20** · est. 0.5 day · source: owner's report, 22 Nov*

- **Evidence:** about 15 uploads froze between 45% and 55% while later ones finished. Not pause: the manager runs up to 100 files and each file runs 10 part workers, so up to 458 parts were sending at once over a 9.8 MB/s uplink. A part's median time was 157 s, and each file moved in 10-part jumps.
- **Fix:** `createPartSlots(12)`, one set of slots shared by every file. A free slot goes to the file that started first, so early files finish instead of all advancing together.
- **Status 2026-11-22: resolved** (`9643ba9`). Contract test: two files on 2 slots peak at 2 PUTs, and every part of the first starts before any of the second. Same real files before and after: 9.8 → 10.1 MB/s, part median 157 → 5.8 s, files done by 60/120/180/240 s 9/10/20/26 → 12/19/25/31, last file at 361 → 367 s. Left: a file waiting for a slot shows as uploading at 0%.

### 97. Every search on the Images page failed

*Code debt · Impact 4 · Risk 2 · Effort 1 → **30** · est. 1 h · source: git history, 21 Nov*

- **Evidence:** the Images page called `useItemSearch` with `take: 200`, but the search route caps `take` at 100, so `GET /api/search/items` answered 400 for every query and the page showed "No images match" even when images matched.
- **Fix:** ask for `take: RANK_DEPTH` (100). Raising the cap would buy nothing: the server fuses at most 100 ids per search, so `skip=100` always returns 0 rows (measured on the dev drive).
- **Status 2026-11-21: resolved** (`2128ebf`). A unit test pins that the route accepts that page size and refuses one above `SEARCH_MAX_TAKE`.

### 98. Untyped audio, video and image files are filed as unknown

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: owner's question, 22 Nov*

- **Evidence:** Chrome takes a file's type from the OS; a Windows machine with nothing registered for `.m4a` (or a drag from some apps) hands over `''`. `toCategory` reads media from the type alone, so such a file was filed as unknown with no stored type and no metadata read: 114 untyped `.m4a` copies on the dev drive, all unknown.
- **Fix:** `normalizeFile` (`utils/sniff.ts`), which every upload passes through, gives an untyped or `application/octet-stream` file its type from the extension (`MEDIA_TYPES`: audio, video and image extensions).
- **Status 2026-11-22: resolved** (`e45dd99`). 3 tests in `converters.test.ts`. A real upload of 3 untyped `.m4a` files stored them as audio, `audio/mp4`.

### 99. The file viewer's previous/next arrows step onto trashed files

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 0.5 h · source: git history, 13 Nov*

- **Evidence:** `getMediaSiblings` feeds the viewer's arrows and its "n of N" counter. A trashed file keeps its `parentId`, and the query had no status filter, so it counted the file and pointed an arrow at it.
- **Fix:** filter to `status: 'normal'`.
- **Status 2026-11-13: resolved** (`8ec6e63`). `media-siblings.test.ts` trashes through the real `trashItems` and checks the arrows step over the trashed image.

### 100. Raw SQL compares and stamps `timestamp` columns in local time

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: git history, 15–16 Nov*

- **Evidence:** the columns are `timestamp without time zone` holding UTC, and the dev database's session zone is Asia/Jerusalem. Two raw-SQL sites used `NOW()`, which is local. The collection listing and covers kept a share live while `expiresAt > NOW()`, so a share expiring later today already counted as expired and its files dropped out of the collection. `setSearchChunkVectors` stamped `SearchChunk.updatedAt` 2–3 hours ahead (measured in a rolled-back transaction: `NOW()` +120 min), which could hide a newer `Search` row from the reindex check.
- **Fix:** `(now() AT TIME ZONE 'UTC')` at both sites, as `permission-actions`, `trashItems` and `restoreItems` already do.
- **Status 2026-11-16: resolved** (`773b3d6`, `9ac4296`). Tests for a share expiring in an hour and one that expired an hour ago, and one in `search-index-access.test.ts` that fails on a non-UTC database. Not done: a sweep of every remaining `NOW()` in raw SQL.

### 101. A NUL character in extracted text stops a file being indexed

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: CI's e2e Postgres log, 12 Nov*

- **Evidence:** Postgres refuses a NUL in a text column ("invalid byte sequence for encoding UTF8: 0x00"), so a file whose extracted text held one failed the whole `Search` upsert and was never indexed. CI's e2e Postgres log showed six such failed INSERTs on 12 Nov while the run stayed green.
- **Fix:** strip NULs at the three entry points (`saveMediaMetadata`, `appendSearchPage`, reindex) before chunking, so chunk offsets index the stored string.
- **Status 2026-11-12: resolved** (`11a8aeb`). Tests in `search-text.test.ts`.

### 102. The embedding worker keeps a failed model load and a lost device

*Code debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 1 h · source: git history, 15 Nov*

- **Evidence:** `embedding.worker.ts` cached its pipeline promise once and never cleared it, so a rejected load (a network blip during the download) failed every later embed until the 60 s idle release ended the worker, and a lost device kept the dead model.
- **Fix:** the worker keeps its model in `createModelCache` from `ai-queue.ts`, as GLM-OCR and Florence-2 do: a failed load is forgotten and retried, and a lost-device error drops and disposes the model.
- **Status 2026-11-15: resolved** (`fa2e0e2`). `embedding-worker.test.ts` runs the worker module with transformers.js mocked; 3 of its 6 cases fail before.

### 103. OCR picks its fallback engine by recognizer confidence, not by language

*Architecture debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 1–2 days · source: owner, 2 Dec*

- **Evidence:** `streamOcrPdf` sends a page to Tesseract (Hebrew + English) when PaddleOCR reads it below `PADDLE_FALLBACK_BELOW` (0.89). A low score is a proxy for "a script Paddle has no characters for": it also sends a degraded English scan to Tesseract, and it would miss a Hebrew page that Paddle happens to misread confidently. Measured 2 Dec on a real 2-page Hebrew scan: Paddle 0.71 and 0.69, Tesseract 0.87 and 0.88.
- **Fix:** detect the page's language or script with a model, as the AI pipeline machine does elsewhere, and pick the engine from that; keep the confidence check only as a fallback.
- **Status 2026-12-02: open** (owner: "in the future we will need to replace this logic with a real language detection model").
- **Status 2026-12-03: closed, measured.** Every replacement was tried on the real 2-page Hebrew passport-payment scan and the real 12-page English "Stashly upload load audit.pdf" (GTX 1650, warm), and none beats the current pipeline:
  - **A text language model** (`onnx-community/language_detection-ONNX`, MIT, 201 languages) can't decide before OCR: Paddle's output has no Hebrew letters to judge, so it would need Tesseract on every page first.
  - **No routing at all, Tesseract (`heb`+`eng`, stock or Rivok's `heb_rivok`) on every page:** English word precision 94.5–95.0% against 95.4% for Paddle, 1.7–1.8 s a page against 1.2 s, and its layout step loses a phone number on the Hebrew scan with either data file.
  - **Paddle's detector with Rivok's `paddleocr-hebrew` recognizer on every page:** keeps every value on the Hebrew scan and matches English accuracy (94.8%), but its recognizer took 10.6–20.3 s a page on WebGPU (full precision), and 91–110 s with the 8-bit file, against 1.2–1.3 s for Paddle.
  - **A page-script model** (`tpendragon/ocr-runner-page-models` `script_crops.onnx`, Apache-2.0, 50–120 ms a page): Hebrew wins the scan's pages only by plurality (shares 0.20 and 0.29, under its own 0.35 vote), it scattered English code pages across Devanagari, Han and Hangul, and it never saw one or three Hebrew lines drawn onto an English page (Hebrew at most 0.13).
  - **Kept:** Paddle, then Tesseract below 0.89 with Paddle's confident lines merged in (`19589ff`). The 0.89 rule is the right signal for "Paddle couldn't read this page". The remaining gap is a Hebrew line on a page Paddle otherwise reads well; nothing measured closes it.

### 104. Select-all can't reach rows that aren't loaded yet

*Architecture debt · Impact 3 · Risk 2 · Effort 3 → **15** · est. 2–3 days · source: TASKS.md "Select-all, phase 3 onward" and `.claude/evidence/select-all-p1/`, added 8 Dec*

- **Evidence:** a bulk action (trash, restore, delete, move, add to collection) takes the ids the page has loaded, so "select all" over a folder longer than one page acts on the loaded rows only. Phase 1 (23 Nov) pushed 5,000–25,000-row selections through the existing actions on a throwaway database, `stashly_p51`, and found five bugs on that path, each fixed with a red-first test:
  - restore and permanent delete failed above 21,845 ids, because each id was one bind parameter, up to three uses per statement, against Postgres' 65,535 limit (25,000 answered `08P01`). Id lists are now one `= ANY($1::text[])` parameter (`9a0f34f`). Trash 25k 9,542 → 9,752 ms and restore 25k fail → 5,418 ms; delete 25k fail → 65,957 ms.
  - a permanent delete rewrote the parent folder once per row: 20,000 files took 54.5 s (45–57 s across runs), 33.3 s of it in `update_size`. The statement-level `item_delete_rollup` writes each folder once: 10.9 s, the trigger 79 ms (`4aad7c4`).
  - Trash entries were read back and written through the client: 3.2–3.6 s of a 6.5–7 s trash of 20,000 items. Two `INSERT … SELECT` statements: 1.1–1.2 s, a first trash 6.9–8.6 → 4.4–4.5 s (`1dff641`).
  - `renameItem` checked no permission, so any signed-in user could rename any item whose id they knew. It now asserts write first (`62e5c6a`).
  - `move_items`, `move_item` and `rename_item` answered a refusal with 200 `{ success: false }`. They now answer with the real status (`85417f5`, `60efb6f`).
- **Fix:** phase 2, a server-side selection scope (`61429e2`), was reverted the same day as over-built (`d85856d`): it wrapped what the three loaders already write inline, and nothing called it. The next step is a simple design with no scope layer and no wrappers over the loaders, proposed to the owner before any code. Open questions: the caps (10,000 roots, 200 per page), add-to-collection for a select-all, the chevron icon.
- **Status 2026-12-08: open**, waiting on that proposal. The five phase-1 fixes are on `main`. Leftover: drop `stashly_p51` (TASKS.md), a database change that waits for the owner's word.
- **Status 2026-12-13: closed as split.** Items 105–109, added the same day, cover the same ground one item each: the fixes are items 105 (delete rollup), 106 (Trash entries), 107 (parameter limit), 110 (rename permission) and 111 (real statuses), the design is item 108 and the throwaway database is item 109. Follow those items from here.

### 105. A permanent delete rewrites each folder once per deleted row

*Architecture debt · Impact 3 · Risk 2 · Effort 2 → **20** · est. 0.5 day · source: select-all phase 1 (TASKS.md "Select-all, phase 3 onward"), 23 Nov; recorded here 8 Dec*

- **Evidence:** the per-row DELETE triggers (`item_size_decrement`, `item_child_count_delete`) rewrote the parent folder once per deleted row, and each rewrite of the same row in one transaction costs more than the last. That is item 51's cause; item 51 fixed it for trash and restore, and its "still open" line left permanent delete at 13.0 s for 20,000 files. Deleting 20,000 files from one folder on the throwaway database `stashly_p51`: 50.9 s, of which `update_size` 32.7 s and `update_child_count` 6.0 s, 60,000 calls each (`.claude/evidence/select-all-p1/fns2-20000.json`, local). A real select-all makes deletes that size reachable.
- **Fix:** a statement-level `item_delete_rollup` trigger sums the deleted rows per surviving parent and calls `stashly_apply_folder_deltas()`, the walk the status-change trigger and the size rollup share (each folder once, `Folder` before `Item`, ancestors deepest first). Rows whose parent went in the same delete are dropped with `GROUP BY` and `bool_or`, never a join (item 51's plan trap).
- **Status 2026-11-23: resolved** (`4aad7c4`; the schema doc in `b874fb9`). Same database, 20,000 files: delete 45–57 s across runs → 10.9 s, the new trigger 79 ms in one call (`delrollup-20000.json`). After a 1-row delete cached the plan on the same connection, a 20,300-row delete took 5.8 s. Every folder matched `recount_folder_sizes` after live, trashed, mixed bulk and cascade deletes. Test: `item-size-trigger` "a bulk delete keeps sizes and child counts equal to a recount". The rest of the 10.9 s is the foreign-key cascades and `deleteFromTrash`'s S3-key read, not touched here.

### 106. Trash writes its Trash entries through the client

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: select-all phase 1, 23 Nov; recorded here 8 Dec*

- **Evidence:** `recordDirectlyTrashed` read every trashed id back with `findMany`, then wrote one `TrashItem` per id with `createMany`: 3.2–3.6 s of a 6.5–7 s trash of 20,000 items.
- **Fix:** two `INSERT … SELECT` statements in the trash's transaction: the drive's `Trash` row first (`ON CONFLICT DO NOTHING`), then the entries (`ON CONFLICT ("itemId") DO NOTHING`, so an entry trashed again keeps its `trashedAt`). Two statements, not one, so a `Trash` row another trash creates meanwhile is visible to the second; one statement's snapshot would miss it.
- **Status 2026-11-23: resolved** (`1dff641`). `stashly_p51`, 20,000 items: the step 3.2–3.6 → 1.1–1.2 s; a first trash 6.9–8.6 s across the earlier runs → 4.4–4.5 s (`.claude/evidence/select-all-p1/trashentries1-20000.json`, `trashentries2-20000.json`, local). `trash-roots` also checks the entry and `Trash` id shapes; its UTC, `trashedById` and keep-`trashedAt` tests cover the rest.

### 107. A list of more than 21,845 ids overflows Postgres's parameter limit

*Code debt · Impact 3 · Risk 2 · Effort 1 → **25** · est. 1 h · source: select-all phase 1, 23 Nov; recorded here 8 Dec*

- **Evidence:** trash, restore and permanent delete spliced one bind parameter per id per use (`IN (${Prisma.join(ids)})`), up to three uses per statement, and Postgres takes at most 65,535 parameters. At 25,000 ids restore and delete failed with `08P01` "bind message has 9464 parameter formats but 0 parameters" (`.claude/evidence/select-all-p1/before-25000.json`, local). `lockSubtreeFolders` and `addItemsToCollection` had the same pattern.
- **Fix:** `= ANY(${ids}::text[])`: one parameter at any size.
- **Status 2026-11-23: resolved** (`9a0f34f`). `stashly_p51`, N files as roots, ms:

  |  | trash | restore | delete |
  |---|---|---|---|
  | 5,000 | 1,726 → 1,948 | 1,100 → 1,049 | 5,411 → 5,940 |
  | 20,000 | 8,617 → 7,987 | 4,932 → 4,203 | 50,898 → 45,684 / 57,225 |
  | 25,000 | 9,542 → 9,752 | failed → 5,418 | failed → 65,957 |

  Trash and restore are within run-to-run noise; delete spans 45–57 s on both sides (item 105 then took it to 10.9 s). Test: `item-trash-access` "a selection larger than the parameter limit" (22,000 ids, red with `08P01` on the old SQL).

### 108. Select-all has no design past phase 1

*Architecture debt · Impact 2 · Risk 1 · Effort 3 → **9** · est. not estimated (depends on the proposal) · source: TASKS.md "Select-all, phase 3 onward", 24 Nov; recorded here 8 Dec*

- **Evidence:** phase 1 (23 Nov) made the server paths safe at select-all sizes (items 105–107). Phase 2, a server-side selection layer (`selection-actions.ts`, selection schemas, `count_selection`; `61429e2`), was reverted the same day (`d85856d`) as over-built: it wrapped code the folder, All files and Trash loaders already wrote inline, behind a scope object, and `resolveSelection` and `count_selection` had no production caller. The fixes in their own commits stayed: items 105–107, 110 and 111.
- **Fix:** a simple design with no scope layer and no wrappers over existing loader or action code, proposed to the owner before any code. Open questions for the proposal: the caps (10,000 / 200), add-to-collection for a select-all, the chevron icon.
- **Status 2026-12-08: open**, waiting on that proposal. TASKS.md names a handoff, `handoff-stashly-select-all.md` (untracked); it isn't at the repo root or in `docs/` on 8 Dec.
- **Re-checked 2026-12-25: open.** No `selection-actions.ts` in the code, and TASKS.md still lists the proposal.

### 109. The throwaway database `stashly_p51` is still on the dev server

*Infrastructure debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 5 min · source: TASKS.md, 24 Nov; recorded here 8 Dec*

- **Evidence:** the select-all phase work ran its benches on a local throwaway database, `stashly_p51` (the bench scripts refuse any other database). It isn't needed after the revert.
- **Fix:** `DROP DATABASE stashly_p51` on the local Postgres.
- **Status 2026-12-08: open.** A database mutation, so it waits for the owner's word (CLAUDE.md). Whether it still exists was not checked on 8 Dec.
- **2026-12-27: open.** The computer it was made on is no longer available, so it may be gone already. Not checked.

### 110. Rename checked no permission

*Code debt (security) · Impact 3 · Risk 3 · Effort 1 → **30** · est. 1 h · source: select-all phase 1, 23 Nov; recorded here 13 Dec*

- **Evidence:** `renameItem` (`item-actions.ts`) took an optional `userId` and used it only to attribute the activity, so any signed-in user could rename any item whose id they knew. Trash and restore already asserted write; rename was the one item action that didn't. Found while pushing select-all sizes through the existing actions.
- **Fix:** assert write on the item before the update, as trash and restore do, and make `userId` required (its one caller already passed it).
- **Status 2026-11-23: resolved** (`62e5c6a`). **Tests:** `item-trash-access.test.ts` "refuses a user with no access, or only read: 403, name untouched" and "allows the owner and a user granted write access".

### 111. A refused move or rename answered 200

*Code debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: select-all phase 1, 23 Nov; recorded here 13 Dec*

- **Evidence:** `move_items`, `move_item` and `rename_item` in `/api/items` answered a failure with 200 `{ success: false }` and the raw error object, so a refused move read as a success to the fetcher and in the network tab. Item 84 fixed the statuses `moveItems` throws; the route still swallowed them.
- **Fix:** every item action answers with `toErrorInfo`'s status and message, and logs only a server failure (5xx), so a refusal raises no issue.
- **Status 2026-11-23: resolved** (`85417f5`; inlined in `60efb6f`, statuses unchanged). **Test:** `items-invalid-input.test.ts` "POST /api/items answers a refused action with its real status", for all three intents.

### 112. A move from several folders records one origin for every item

*Code debt · source: Dec 13 AI follow-ups, read from the code 19 Dec; impact, risk and effort not scored*

- **Evidence:** `moveItems` (`app/.server/item-actions.ts:452`) sets `sourceId = currentParentId || items[0]?.parentId`, then names that one folder as the origin (`fromParentId`, `fromParentName`) in the activity it writes and in the `from_folder_id` event, for every id in the move. When the items come from more than one folder (a search result, a selection across a collection), the folder the caller sent, or the first item's folder, is recorded for all of them. Anything built on the recorded origin is wrong for the rest, for example the Librarian's undo record (`docs/local-ai-features.md`). Read from the code only; not reproduced against the dev database.
- **Fix:** read each item's own `parentId` in the transaction before the update (the items are already loaded there) and record the origin per item, or one activity per source folder.
- **Status 2026-12-26: resolved.** `moveItems` reads each item's own `parentId` in the transaction and writes it to that item's activity; the client's `currentParentId` is no longer trusted for it. `items_moved.from_folder_id` is null when the items came from more than one folder. Reproduced first on a local Postgres 16 with every migration: three files from folders A, B and C were all recorded as from A, and are now recorded as from A, B and C. Rows written before the fix keep the wrong origin: nothing in them says which are wrong. Tests: `upload-folder-tree.test.ts`, and `move-origins.spec.ts` with real uploads.

### 113. An unknown `?layout=` in Trash answers 500

*Code debt · Impact 1 · Risk 2 · Effort 1 → **15** · est. 0.5 h · source: the old task list, moved here 27 Dec*

- **Evidence:** `trash.tsx` puts the raw `?layout=` value into the `Thumbnail.view` filter, an enum of `list`, `grid`, `river` and `waterfall`. The gap was noted in `3e681bc` (item 3) and split into a task of its own on 23 Oct, when `65fe46b` fixed the other malformed parameters (item 28). **Run 27 Dec** on a local Postgres with every migration: the query with `view: 'bogus'` throws `PrismaClientValidationError` ("Invalid value for argument `view`. Expected ViewType"), and with `view: 'grid'` it runs. The page itself wasn't opened. No other loader passes the layout to a query.
- **Fix:** check the value against `ViewType` before the query; an unknown one becomes a 400 like every other bad parameter, or `grid`.
- **Status 2026-12-27: open.**

### 114. Some quotas may still count uploads that never got a row

*Code debt · Impact 2 · Risk 3 · Effort 2 → **20** · est. 0.5 day · source: the old task list, moved here 27 Dec*

- **Evidence:** the commit message of `4d84ea9` records one session where 16 of 16 files the client counted as uploaded have **no `Item` row**: the bytes were stored and the quota charged. The cause is gone (the event loop was blocked, transactions timed out, and a sign-in redirect was parsed as JSON), and so are the bytes: on 2 Oct `scripts/sweep-s3-orphans.ts --apply` deleted 652 unreferenced objects and aborted 85 stale multipart uploads, 0 failures, and every bucket was fully referenced afterwards (item 9). The charge was never looked at.
- **Fix:** compare each user's `Quota` with the sum of their `Item` rows. If any are off, decide whether to recompute them.
- **Open question:** how many users are affected. Not investigated.
- **Status 2026-12-27: open.** Nothing in the code or `scripts/` recomputes a quota yet.

### 115. Deleting a folder waits on storage

*Architecture debt · Impact 3 · Risk 2 · Effort 2 → **20** · est. 0.5–1 day · source: the old task list, moved here 27 Dec*

- **Evidence:** deleting a 640-item folder took 20.8 s, of which the database statement is about 0.65 s (item 8). `/api/items` answers only after `removeStoredObjects` has finished (`item-actions.ts`, `deleteFromTrash`). The split is inferred from those two measurements, not timed directly.
- **Fix:** time the storage removal on its own first. If it is the 20 s, answer once the rows are gone and remove the objects after; the orphan sweep (item 59) catches what a crash leaves behind.
- **Status 2026-12-27: open.** Tracked in the task list since 9 Oct (`4d8e7f9`). Read again in the code on 27 Dec: the call is still awaited.

### 116. A real new-account sign-up was never tried with the session cache

*Test debt · Impact 2 · Risk 2 · Effort 1 → **20** · est. 0.5 h · source: the old task list, moved here 27 Dec*

- **Evidence:** on sign-up, better-auth caches the session before onboarding writes `bucket`, `rootId` and `driveId`. `withOnboardingFields` fills them in (item 35) and has unit tests only.
- **Fix:** sign up with a fresh OAuth account. Check that `fetch('/api/auth/get-session')` shows the real bucket at once, and that a first upload lands in it.
- **Status 2026-12-27: open**, since 25 Oct. It needs a person with an account that has never signed in.

### 117. Old test users and uploads are still in the dev data

*Infrastructure debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 0.5 h · source: the old task list, moved here 27 Dec*

- **Evidence:**
  - **Two users**, "PinTest main" and "PinTest other", made on 18 Sep with 0 items and `bucket: "default-bucket"`, a bucket that answers `AccessDenied`. Every thumbnail ACL sweep fails on it, harmlessly (found 1 Oct).
  - **From the 25 Oct upload audit:** five test uploads in the account it used (`audit-10MB.jpg`, `audit-100MB.jpg`, `audit-10MB-after.jpg`, `audit-100MB-after.jpg`, `audit-10MB-expired.jpg`), the worktree `x:\stashly-rebase-wt`, and the branches `backup/upload-quota-enforcement-pre-rebase` and `backup/main-pre-quota-rebase`.
  - **From measuring items 43 and 44 on 30 Oct:** five folders, `p43-before-a`, `p43-before-b`, `p43-after-a`, `p43-after-b` and `p44-before`, holding 30 PNGs of about 470 bytes. They are in Trash at the owner's request; emptying Trash removes them for good.
- **Fix:** delete the two rows, the uploads, the worktree and the branches, and empty Trash. **Only when the owner asks.**
- **The cause of the two users is gone.** `pin-actions.test.ts` deleted its items in bulk, which used to abort on the size triggers before the users were deleted. **Run 27 Dec** on an empty database with every migration: 12 passed, and 0 users were left. The likely reason is the statement-level delete of 23 Nov (item 105).
- **Status 2026-12-27: open.** Not checked today: whether these still exist. The computer they were made on is no longer available, so the worktree, the branches (neither is on GitHub) and the local rows may be gone with it.

### 118. The old home overview is unused code

*Code debt · Impact 1 · Risk 1 · Effort 1 → **10** · est. 0.5 h · source: the old task list, moved here 27 Dec*

- **Evidence:** `app/components/views/overview-components/` holds 17 files. The home page stopped using it in `c48b31d`; on 27 Dec no file outside the folder imports it.
- **Fix:** delete the folder. **Only when the owner says so.** Run the `dead-code-verification` skill first.
- **The other half of the old task**, dropping the git stash "home overview rework", can't be checked: a stash lives only on the computer that made it, and that one is no longer available.
- **Status 2026-12-27: open**, since 6 Nov.

### 119. Page loaders repeat their cursor and filter code

*Code debt · Impact 1 · Risk 1 · Effort 2 → **8** · est. 0.5 day · source: the old task list, moved here 27 Dec*

- **Evidence:** found by the loader audit of 13 Sep, read again 27 Dec. Nothing here has to run before parallel loaders, so a plain function is enough and no middleware is needed.
  - **The cursor is read four ways:** `favorites.tsx` and `pinned.tsx` use `getQueryParam(…) ?? undefined`, `shares.tsx` reads `searchParams` with `?? undefined`, `collection.tsx` takes it from the parsed parameters, and `file.tsx` uses `|| ''`, which turns a missing cursor into an empty string.
  - **`parseSearchParams` with `buildItemFilters` is repeated in five loaders** (`all`, `collection`, `folder`, `search`, `trash`; `collections` and `gallery` parse on their own). Each sets different parameters first (`currentUserId` with `parentId`, `owner`, `status=trashed`), which is why one shared middleware can't own it.
- **Fix:** one cursor helper, and `parseItemFilters(request, seed)`.
- **Done from the same audit:** `toLibraryStats` (`app/utils/library-stats.ts`, 6 Nov, 5 tests) replaced 12 identical lines in `all.tsx` and `trash.tsx`; the bare `Error` that made a bad parameter a 500 was fixed by `65fe46b` (item 28).
- **Status 2026-12-27: open, low priority.** Moved to Someday on 9 Oct after 26 days without a start.

### 120. SQL that hides itself can still empty a database

*Infrastructure debt · Impact 1 · Risk 4 · Effort 2 → **20** · est. 1 day · source: the owner, 27 Dec*

- **Evidence:** the owner asked for a real block after a session once migrated on its own and broke the whole database. Three locks went in on 27 Dec ([database-safety.md](database-safety.md)). Tried against a throwaway Postgres with both guards on, a script that put `DROP TABLE` together from pieces still dropped the table. Where hooks don't run (threads of a Claude project), a plain `psql` isn't stopped either.
- **Fix:** the four proposals in [database-safety.md](database-safety.md#proposals-that-need-the-owner). The first closes the gap: a login for the app that can't drop, empty or alter a table. On the throwaway server Postgres itself then refused every one of those.
- **Status 2026-12-27: open, waits on the owner.** Each proposal changes the env, a database or a setting. The login is ready and CI runs every test on it ([the app's own login](database-safety.md#the-apps-own-login)); no real database uses it yet.

### 121. A server that just started can lose its first database connection

*Infrastructure debt · Impact 2 · Risk 1 · Effort 1 → **15** · est. 1 h · source: Vinktar 3273, 3274, 3276 and 3277*

- **Evidence:** Vinktar has 40 database errors from the preview between 25 and 27 Dec. In 36 of them the size rollup's first query, the first one a server makes, lost its connection within seconds of a start: `Server has closed the connection` (a reset) or `Connection terminated unexpectedly` (a close). Set against the deploy logs, 30 of 86 preview deploys had one, between 2 s before and 4 s after Fly reported the machine started. The other 6 came at starts with no deploy, so most likely the preview waking up. The database was up: in all 86 the release command had just run its migrations on it. No server reported a second one after its retry 5 s later, and each deploy passed its health check. No page or health check failed at those starts.
- **The other four** are one event, 25 Dec 06:40 UTC, when Postgres stalled on memory and a signed-in page failed too ([deploy/postgres](../deploy/postgres/README.md#7-memory-on-a-256-mb-machine)). None like it since.
- **Reproduced** with the built server, a real Postgres 17 and a TCP proxy between them that cuts the first connection: the same two errors, from the same line of the build.
- **Not proven:** what cuts the connection. It lies between the app's machine and Postgres, on Fly's private network, whose logs weren't reachable.
- **Fix:** the loop already retried after 5 s, so only the report was wrong. The first lost connection in a row is now logged as `info` (stdout, breadcrumbs and `stashly_size_rollup_errors_total` keep it); a second in a row, or any other failure, is still an error.
- **Status 2026-12-27: open until seen on the preview.** Close it when Vinktar shows no new one after about ten deploys with the fix (one in three had it before).
- **Status 2026-12-28: resolved** (`1553122`). 11 preview deploys had the fix, from 27 Dec 20:25 to 22:53 UTC, each checked in its deploy log. Vinktar has no database error from the preview since, or any other error; at the old rate about four of the eleven would have had one. The preview still had its Vinktar key at the last of them, but no visit reached Vinktar in that time, so its silence wasn't tested with a real report. What cuts the connection stays unknown.

### 122. Dropping thousands of files froze the page

*Performance debt · Impact 5 · Risk 3 · Effort 1 → **40** · est. 1 day · source: owner, 31 Dec*

- **Evidence:** measured in Chromium on GitHub's 4-core runner, against the production build, a real Postgres and a real folder pick. Storage was a stand-in that counts the bytes and answers after 40 ms. The longest task the page was held by, and the first byte after the pick:

  | files | speed | before | after | the same pick on an empty page | first byte, before → after |
  |---|---|---|---|---|---|
  | 100 | full | 220 ms | none over 50 ms | — | 0.4 → 0.2 s |
  | 1,000 | full | 1,068 ms | 126 ms | 128 ms | 1.4 → 0.5 s |
  | 1,000 | quarter | 7,109 ms | 345 ms | 632 ms | 8.0 → 1.1 s |
  | 10,000 | full | 41,053 ms | 1,170 ms | 2,715 ms | 44 → 2.9 s |
  | 10,000 | quarter | 170,983 ms | 3,312 ms | 7,769 ms | 180 → 7.9 s |

  GitHub's runners differ: an earlier round, on a faster one, gave 563 ms and 1.7 s for 10,000 files. What is left is Chrome itself, which builds the list of picked files in one task before the page hears of the pick. After it, no task over 50 ms at full speed in the minute measured, and up to 122 ms at a quarter speed. A dragged folder of 10,000 files has no such task at all.
- **Why:** since September 2025 the upload manager started a file machine, a hash and a first request for every file the moment it was added; only the requests waited for one of the 100 slots. Every event copied the whole list, and the panel and the thumbnail runner counted it again.
- **Fix:** a file is only listed when it is added (`upload.add.batch`, in slices of about 8 ms, `app/utils/in-turns.ts`). It is prepared when it gets its slot, ten per page turn (`startWaitingFiles`). The manager keeps the counts and the ids as files change (`putFile`), so no event walks the list, and stops the machine that wrote a file's row. A file still waiting can now be cancelled; before, the cancel was dropped.
- **Also measured:** 10,000 small files of 1–4 KB, start to last row: 506 → 442 s on two runners; in turn on one runner, three times: 393, 409 and 533 → 355, 370 and 430 s. 1,000 files, both versions in turn on one runner, three times: 44.4, 42.9 and 41.9 → 39.6, 40.3 and 41.6 s. 650 source files the same way: 32.3, 32.3 and 30.7 → 30.5, 32.5 and 35.3 s, no difference beyond the noise. Of the 10,000, 6,775 got their content hash before and all 10,000 after: hashes made at the drop were thrown away five minutes later (`ABANDONED_TTL_MS`), and they are now made with the slot. Tasks over 50 ms while it uploaded: 77, up to 131 ms → 8, up to 96 ms. Memory: item 126; the 7% more first reported here compared an app that had read 591 files with one that had read all 10,000.
- **Not covered:** 10,000 loose files dragged in, not in a folder. The browser hands them over one at a time and only during the drop event, which held the page for about 1.9 s. A real phone, and a real link to storage at this size.
- **Tests:** `upload-many-files.test.ts` (red on the old code), `in-turns.test.ts`, `upload-rows.test.ts`, and `tests/e2e/upload-many-files.spec.ts`, which picks 100, 1,000 and 10,000 real files and fails on any task over 50 ms.
- **Status 2026-12-31: resolved** (`54a46b2`).

### 123. An upload draws a card for every file in the open folder

*Performance debt · Impact 3 · Risk 3 · Effort 2 → **24** · est. half a day · source: item 122's measurements, 31 Dec*

- **Evidence:** the folder page inserts a card per new row and keeps every one mounted. 1,000 files dropped loose into an open folder took 228 s, and long tasks held the page for 204 s of it, 515 ms at the worst; the same files into a closed folder took 51 s. Item 122's change shows the rows together every 300 ms, in a transition, beside cards that don't draw again: 41–43 s, about 13 s of it in long tasks, 318 ms at the worst. It still grows with the folder.
- **Fix:** let an upload grow the page to at most 200 rows and leave the rest to the Load More button, as when the folder is opened. The page knows the first row it left out and starts the next page there, so no row is lost and nothing reloads. Measured the same way: 1,000 files 41 s with 2 tasks over 50 ms (77 ms), 10,000 files with none during the upload.
- **Status 2026-12-31: open, waiting for the owner.** It changes what a person sees: today every new card appears as it lands.

### 124. A change made while the share window saves may be undone

*Code debt · Impact 2 · Risk 2 · Effort 2 → **16** · est. 2 h · source: a red CI run, 31 Dec*

- **Evidence:** `share-link.spec.ts`, "can take the password off", failed once in CI on a commit that doesn't touch sharing (run 53042973178, 31 Dec): 5 s after the last Apply the link still had its password. The same commit passed on the re-run, and again on `main` after its merge (`bc465b7`).
- **Not proven, the reading of the code:** after a save the window loads the link again, and when what is saved changed (`savedKey` in `share-dialog.tsx`), it sets every switch to it. The test turns "Password protect" off right after the save before it. If that reload lands after the click, the switch goes back on and Apply saves the password again. A person who changes a second setting quickly would lose it the same way, without a word.
- **Fix:** first reproduce it with the reload held back. Then a reload must not write over switches changed since the save.
- **Status 2026-12-31: open.** The test is right as it stands: don't loosen it.

### 125. Word search reads every file's whole text

*Performance debt · Impact 3 · Risk 3 · Effort 3 → **18** · est. 1 day · source: measuring speech in search, 31 Dec*

- **Evidence:** `rankByKeyword` on PostgreSQL 17, one drive with an hour-long recording per file (52,000 characters each), a word that is in every file: 0.14 s with 10 files, 1.3 s with 100, about 7 s with 500. A word in none of them: 0.03, 0.2 and 0.9 s. The query doesn't know speech from documents, so long documents cost the same today.
- **Why:** `word_similarity` compares the query with the whole text of every file that matches: 5.2 of the 7 s. Each `ILIKE` on all 500 texts is another 0.6 s, and the statement has several.
- **Fix, tried but not built:** compare the query with the 500 characters around the first hit. With 100 files: 1,267 → 482, 1,327 → 473, 1,503 → 711, 1,344 → 678 and 1,332 → 677 ms. Four of the five searches gave the same order and scores; one came out in another order.
- **Status 2026-12-31: open, waiting for the owner.** It changes ranking for everyone.

### 126. An uploaded file's text stayed in memory until the tab closed

*Performance debt · Impact 4 · Risk 2 · Effort 1 → **30** · est. half a day · source: owner, 31 Dec, on item 122's memory numbers*

- **Evidence:** the memory of the page's own process, in MB, read from the system while Chromium uploaded real files of 1–4 KB on GitHub's runner, against the production build and a stand-in for storage. The three versions ran in turn on one runner. "Before" is `main` without item 122's change.

  | files | what | before | with item 122 | with this fix |
  |---|---|---|---|---|
  | 100, 3 rounds | peak | 319–334 | 307–322 | 309–312 |
  | 1,000, 3 rounds | peak | 458–460 | 391–408 | 397–402 |
  | 1,000, 3 rounds | held by the app's code after it, 8 before | 28 | 23 | 14 |
  | 10,000, 3 rounds | peak | 896–1,369 | 940–1,045 | 504–625 |
  | 10,000, 3 rounds | held by the app's code after it, 8 before | 159–165 | 115–118 | 24 |
  | 10,000, 3 rounds | whole upload | 393, 409, 533 s | 355, 370, 430 s | 339, 349, 420 s |

  Four uploads of 1,000 files one after the other in one tab: each left 12 MB behind, now 2. With larger documents it was their whole text, so the loss grew with the files and not only with their number.
- **Why:** three things, none of them new in item 122. XState keeps a finished child in its parent's snapshot until it is stopped, and the indexing queue and the thumbnail manager never stopped theirs: a file's text and a thumbnail's picture stayed with each. Every job waiting for its vectors carried its file's passages, and those jobs wait for the whole upload to end. And exifr keeps what it prepares per options object, 4 KB for every photo, because each call made a new one.
- **Fix:** both managers stop a child when it reports its end. A job names its file, and `embed.machine` asks the server for the passages without a vector when its turn comes (`findItemChunksToEmbed`). All photos share one options object. A collected hash clears its five-minute timer.
- **Also measured, nothing changed:** fewer files at once on a weak device. At phone size and a quarter speed, two rounds of 1,000 small files: 100 at once peaked at 388 and 399 MB in 41 and 38 s, 50 at 373 and 363 in 39 and 42, 25 at 349 and 352 in 39 and 44, 10 at 348 and 362 in 44 and 56. With large files on a 50 Mbit line the limit made no difference beyond the noise (333–375 MB). The page with nothing uploading takes about 240 MB.
- **Not covered:** a real phone. The vectors themselves: the models can't be downloaded there, so each job ended after loading its passages. What is still kept per file, about 2 KB, is its line in the upload panel and the file handle its thumbnail may need.
- **Tests:** the queue and the thumbnail manager keep no finished child (red on the old code); `embed.machine.test.ts` for loading the passages; `search-index-access.test.ts` for who may read them.
- **Status 2027-01-01: resolved** (#95).

## Changes since the audit

These commits touched a register item, oldest first. Commits that don't touch any register item are left out, such as page size, the rename dialog, the search `ZodError`, and the Vite typegen watch.

| Date | Commit | Item | Change |
|------|--------|------|--------|
| 2026-09-12 | `8ab1249` | 3 | 4xx errors survive production sanitization via `toRouteError`. This predates the audit; the register missed it. |
| 2026-09-24 | `3e681bc`, `af779ee` | 3 | The trash loader defaults `layout` to grid, with a test. |
| 2026-09-25 | `8cb73a7` | 3 | `layout=grid` is written into the URL when missing, so clean URLs render. |
| 2026-09-25 | `0235f0e` | 9, 4 | Item creation moves into a db machine that never throws; failures show as `itemFailed`. |
| 2026-09-25 | `68e5cc9` | 5 | Signed thumbnail reads re-landed with a per-window cache, uploads have no ACL, and the ACL sweep script was added. |
| 2026-09-25 | `d8bf186` | 6, 16, 17 | Unused and unmaintained dependencies dropped, `radix-ui` pinned, Web Crypto replaces `crypto-js`, icon libraries folded into `icons.tsx`. |
| 2026-09-26 | `87bf54d`, `a0f658a` | 5 | Thumbnail `bucket` and `color` columns added; reads use them instead of the URL locator. |
| 2026-09-26 | `1a778fd` | 14 | Upload thumbnail jobs take priority over queued backfill jobs. |
| 2026-09-26 | `d66205a`..`7e2f5a0` | 11 | Chat history and exports untracked, `.gitattributes` added, stray files removed, Prisma client generated on install. |
| 2026-09-27 | `c6751b2` | 9, 13 | Quota charged once, only after the Item row exists, with 7 new db-machine tests. |
| 2026-09-29 | `b7ec938` | 8 | `Permission_itemId_fkey` changed to `ON DELETE CASCADE`, with a cleanup of orphaned rows. |
| 2026-09-29 | `62ddd1c` | 8 | Folder access check and `openedAt` writes moved from loaders into actions. |
| 2026-09-30 | `0c1db6d` | 8 | `getCollectionForUser` checks existence before permission again, so a missing collection is 404, not 403. |
| 2026-09-30 | `1f030cf`, `14f2ca9` | 6, 13 | The dead `/recent` link now points to `/all`; the page-size test expects the new default of 50. |
| 2026-09-30 | `b95cdd5` | 1 | CI workflow added, plus the hook's `--all` mode. |
| 2026-09-30 | `0b98234` | 1 | Actions moved to their Node 24 majors (`checkout@v7`, `setup-node@v7`, `cache@v6`). |
| 2026-09-30 | `e8a61eb`, `326c317`, `eda8fc7` | 2 | Dockerfile rebuilt for pnpm and Node 24, `fly.toml` with a migration release command, and a CI docker job that boots the image. |
| 2026-10-01 | `ba437d3`, `fc655be` | 6, 8 | The last four unused packages removed; the quota read in `retrieveUserUsageMetrics` now runs inside its transaction. |
| 2026-10-01 | `76c69a5`, `b955723` | 7, 13 | Test files import their Vitest globals and pass the right arguments; the baseline is down to 11 errors, and CI fails on leftover allowance. |
| 2026-10-01 | `ea4c2a1`, `7e34556` | 17 | The favorites work in progress was finished: `unfavorite` returns data and bulk favorite clears the selection. Both were confirmed in the browser. |
| 2026-10-01 | no commit (operation) | 5 | ACL sweep applied to every bucket: 7 grants made private, one bucket's object-ACL flag turned off. Signing cost re-measured: a concurrent `SELECT 1` peaked at 15 ms, against the 697 ms that forced the revert. |
| 2026-10-01 | `736d6ca` | 8 | Drive and notification filter keys aligned with their schemas, guarded by a new coverage test. |
| 2026-10-01 | `e6ac762`..`e506455` | 1, 13 | Honest CI: real Postgres for both jobs, a health check that queries the database, every test run, output never hidden, invalid filter values rejected with a 400. |
| 2026-10-01 | `6030753`, `5727307` | 1, 13 | The filter 400 is tested on filters the app really has. A `roles` filter of the wrong kind (member roles on a personal stash, or the reverse) was cast and answered 500; each branch now parses its own kind. |
| 2026-10-01 | `6218641`, `3d5e1d7` | 9 | Permanent delete now removes S3 objects; `sweep-s3-orphans.ts` cleans up what was left behind. |
| 2026-10-02 | no commit (operation) | 9 | Orphan sweep applied: 652 objects deleted, 85 stale uploads aborted, 0 failures; every bucket now fully referenced. |
| 2026-10-02 | `c554b8c` | 8 | Permanent delete needs `owner` on every item, with workspace membership read from the item, and answers 403. |
| 2026-10-02 | `8e41013` | 8 | The quota UPDATE locates its own row: one round-trip per quota change instead of two. |
| 2026-10-02 | `e04d07d` | 8, 13 | Trash and restore need `write`. Trash's quota over-count is fixed, and delete works only from trash. Each is one statement with batched activities; upload activity no longer races its transaction. 20 new tests. |
| 2026-10-02 | `1b41e45` | 8 | `onActiveItemsDeleted` removed: permanent delete only takes items from trash, so it had no callers. |
| 2026-10-02 | `4396da6` (migration `20261002090000_fix_inclusive_size_rollup`) | 8 | `update_size()` passes a folder's `inclusiveSize` up and reacts to its changes; every folder recounted (5 corrected on dev, 3,542,674 bytes). 15-step regression test. |
| 2026-10-02 | `1eac608` | 8 | An upload no longer files into a trashed folder of the same name; it creates a fresh one. |
| 2026-10-03 | `935a923`, `d11ffae`, `d41dd8e` | 14 | Legacy thumbnail hooks deleted (1,389 lines); the XState scheduler is the only path; thumbnails only for on-screen cards; pipeline split by file type. |
| 2026-10-03 | `eaf71e4` | 10 | Filter flag toggles no longer nested inside the trigger button. |
| 2026-10-03 | `bcb227d` | 13, 20 | Thumbnail e2e spec passes again, fixed in its setup. |
| 2026-10-03 | `fc8934b`, `1821ca4`, `9422c8b` | 22 | Uploads never guess a destination, check folder access before any bytes, and free a failed file's slot. |
| 2026-10-03 | `32d1431`, `23eb94a` | 29, 8 | Trash lists only the signed-in user's items (it listed everyone's); trashed folders open inside Trash. Raw `now()` stamps in trash, restore and the activity insert are written in UTC (they were 3 h ahead). |
| 2026-10-08 | `2fc9d4d` | 18, 22, 13 | `/api/quota` is read-only; every write action answers 400. Uploads are charged in `createUploadedItem`'s transaction, and the client charge and its retry loop are gone, which settles item 22's first question. 2 new test files: 9 of 13 route tests fail against the old route, 3 of 4 charge tests fail with the server charge removed. |
| 2026-10-08 | `9081555` | 13, 20 | Upload e2e spec: 1 test to 11, covering filing, the exact quota charge and the refused quota writes. Passes locally; not in CI. |
| 2026-10-08 | `bb321a3` | 25, 23 | Every share-link action takes the acting user and checks it (owner, or a live write permission); the `/api/shares` loader no longer queries Prisma. 37 new tests: 403 for a stranger, a read-only and an expired grantee on all 11 operations. |
| 2026-10-08 | `e9f163b` | 23, 13 | The shares and gallery routes call actions instead of Prisma; a test fails on any new `@/services/db` import under `app/routes/` (one listed exception, `workspace.tsx`). |
| 2026-10-08 | `08324f8` | 13 | CI was red on `e9f163b`: the gallery query test signed a real thumbnail URL, which needs an S3 endpoint the check job doesn't set. Signing is now replaced in that test. |
| 2026-10-08 | `1a8102a` | 26, 13 | Every access check counts only live grants (not soft-deleted, not expired), including the `accessibleBy` listing filter. Confirmed first in a rolled-back transaction; 14 new tests, 8 of which fail on the old code. |
| 2026-10-09 | `df68279` | 21, 13 | The embedding model runs in a dedicated worker, and a Web Lock lets one tab drain the backfill. Measured in Chrome: main-thread blocking while embedding went from 1,279 ms to 0 ms. |
| 2026-10-09 | `57f499c` | 24 | Server dependencies bundled into the server build (1,697 files loaded on the first request → 38), and dotenvx replaced by `process.loadEnvFile`. First page after a fresh start: 4,055–15,119 ms → 761–1,724 ms. |
| 2026-10-10 | `65f3891` | 4 | Vinktar error tracking and product analytics on server and browser; off under Vitest. |
| 2026-10-10 | `d78b724` | 4 | Hidden browser source maps uploaded to Vinktar in the Docker build stage, then deleted from the image. |
| 2026-10-10 | `1419e08`, `b237941` | 2 | The Fly Postgres image installs pgvector, so the migrations' `CREATE EXTENSION vector` works on a fresh cluster; steps fixed against the real cluster. |
| 2026-10-23 | `65fe46b` | 28, 13 | Form and search values decoded once by `qs`; numbers only on an exact round-trip; `toUserText` on 20 free-text fields; bad input is a 400. 26 new parser tests. |
| 2026-10-23 | `6522ba0` | 27, 13 | Favoriting and the Favorites list need read access (`itemAccessWhere`); duplicate rows no longer stack or survive Unfavorite; parse inside the `try`. 16 new DB tests and the e2e seed for a second user. |
| 2026-10-23 | `4004b9d` | 21 | The backfill status rendered "unavailable" on the server and "available" in the browser; the hydration mismatch discarded the search view's server HTML. Now `useSyncExternalStore` with a `false` server snapshot. |
| 2026-10-23 | `a581626`..`b83faa1` | 20, 13 | E2E on one worker with traces kept on failure; navigation, search, pinned, favorites and thumbnail specs brought in line with the UI; stage 3 asserted at 512×512. 51 passed, 1 skipped locally. |
| 2026-10-24 | `839f933` | 8, 13 | `LockedItem_itemId_fkey` is `ON DELETE CASCADE`: a locked file no longer fails its folder's permanent delete. One new live-DB test. |
| 2026-10-24 | `e286ffd` | 30 | The new `last-account` cookie signs with the same `COOKIE_SECRET ?? 'secret'` fallback as the theme cookie. |
| 2026-10-25 | `059d0aa` (PR #26) | 31, 13 | The 10 Oct quota fix and the upload call audit, rebased and squash-merged: the server refuses a charge past the total with a 507, and the client pre-check is honoured. 5 new tests; 914/0 in 74 files, CI green. |
| 2026-10-25 | no commit (measurement) | 35, 39 | Upload audit re-run with real 10 MB and 100 MB JPEGs on `059d0aa`: 18 and 54 browser requests, 12 and 30 session lookups, 10 inserts and 4 updates each. Baseline kept in `.claude/evidence/upload-audit-before.json`. |
| 2026-10-25 | `41f2efe` | 32, 13 | The three search-index writes take the session user and check `write`; a refusal is a 403. 12 new tests with a second user; 926/0 in 75 files. |
| 2026-10-25 | `8ac03d9` | 34, 13 | `retryFetch` fails a 4xx other than 429 on the first answer. 8 new tests. |
| 2026-10-25 | `8a79e89` | 33, 13 | A cancelled upload, and one whose part retries ran out, aborts its S3 multipart upload. 3 new tests; 937/0 in 77 files. |
| 2026-10-25 | `c1dc745` | 35, 13 | 5-minute session cookie cache; `authMiddleware` forwards the refreshed cookie, and `customSession` fills onboarding fields a pre-onboarding cache lacks. 11 new tests; 948/0 in 78 files. Not yet measured. |
| 2026-10-25 | `e4aeb0e` | 33, 13 | A failed complete also aborts the multipart upload; the route answers an already-aborted upload as done. 5 new tests; 953/0 in 79 files. |
| 2026-10-25 | `fix(auth): encrypt the session cache cookie` | 35 | The session cache cookie is encrypted (`jwe`). Measured server-side: cached lookups 0 `session` scans, uncached 5 per 5. |
| 2026-10-25 | no commit (measurement) | 32–35 | Upload audit re-run on `fa00eae` (`upload-audit-after.json`): requests 18 and 54 as before, writes unchanged, session scans 12 → 0 (10 MB) and 30 → 14 (100 MB, cookie expired mid-upload). |
| 2026-10-25 | `fd23cad` | 35, 13 | The four upload API routes run `authMiddleware`, so they forward the refreshed cookie. Expired-cookie 10 MB upload: 1 session scan. 7 new tests; 960/0 in 80 files. |
| 2026-10-26 | `265c9d6` | 36, 38, 13 | A folder upload resolves its tree once (`resolve_upload_folders`: one query per depth level, one INSERT for all missing folders, one lock per uploader), and each file row plus its quota charge is one statement. Real `app/` upload (639 files, 71 folders, all checked in DB and S3): 11,600 → 1,284 statements, 1,278 → 1 transactions, 1,824 → 1 locks, 707 → 554 s. 9 new tests; 969/0 in 81 files. |
| 2026-10-26 | `074c06e` | 30 | Both signed cookies call `cookieSecret()` (`env.ts`): `SESSION_SECRET`, required in production at module load. Probe before/after: production with no secret loaded and signed with `'secret'` → throws; with a secret, verifies against `'secret'` → against that secret only. 3 new tests; 972/0 in 81 files. |
| 2026-10-26 | `78a63f3` | 38 | The upload manager's initial `maxConcurrentUploads` is 100, matching the schema default that `upload.config` applies. 3 new tests; 975/0 in 82 files. |
| 2026-10-26 | `3ddbf90` | 39 | Part URLs signed a window of 100 at a time, the first window in the create answer; a part whose URL answers 403 is signed again once. Browser, before → after: 10 MB 12 → 10 requests to our server, 100 MB 30 → 10. 16 new tests; 991/0 in 85 files. |
| 2026-10-26 | `51ca00d` | 40 | An empty file sends no `save_media_metadata` (`hasMetadataToSave`, the indexing machine's `nothingToSave` guard), and each facet write is one `upsert` on `itemId`. 28 new tests; 1019/0 in 87 files. Before → after, 5 runs: 2 → 1 statements per save; 8 racing first saves, 7 refused → 0; a zip's request 1 → 0. |
| 2026-10-26 | `12e3f74` | 41 | The three `shouldRevalidate` checks for `create_upload_item` (sent only by `fetch`) deleted, and the upload manager no longer spawns the quota machine, which never received an event; the file is kept. 1019/0 in 87 files. Probe before → after: actors created 6 → 5, everything else the same. |
| 2026-10-30 | no commit (code read) | 42 | Item 42's evidence re-read on `main` at `26bd89c`. Since `265c9d6` the file row and its quota charge are one statement with no transaction, so the ancestor locks the rollup takes are released when it commits; `update_size()` skips a zero change, so new empty folders lock nothing. Declined; nothing measured. |
| 2026-10-30 | `5155d96` | 43, 13 | The thumbnail presign, PATCH and source calls check read access in the item lookup (`itemAccessWhere`) instead of `hasItemPermission` plus a second read: 3 → 1 statements per call, 9 → 3 per uploaded image. 3 new cases in `permission-live-grants.test.ts`. |
| 2026-10-30 | `0828f99` | 43 | The layout loader reads the sidebar's workspaces; `workspaceMiddleware` is unregistered. 20 client navigations: 20 → 0 `WorkspaceMember` scans. |
| 2026-10-30 | `d7592ff` | 43, 20 | The post-upload reload counts only `itemCreated`. With item creation held 1.5 s: rows in the reload 0 → 6 of 6, cards on screen 0 → 6. New E2E test, red on the old count, 3/3 green. 1022/0 in 87 files. |
| 2026-10-30 | no commit (measurement) | 42 | 646-file `app/` upload on `638f455`: 3,994 `update_size()` calls, 3,141 ancestor rewrites, 0.48 s database time, 95% HOT, no `Item` autovacuum, ~1.2% of WAL. `WHEN` clauses on the `Item` triggers: calls 11,129 → 4,504 but trigger time 462 → 506 ms in rolled-back runs; undone, never committed. Batched-rollup prototype, every 25 files: rewrites 3,141 → 192, size work 434 → 129 ms, identical sizes in 20 runs. Awaits a decision. |
| 2026-10-30 | no commit (measurement) | 42 | Concurrency, one shared folder, prototype session-gated on the dev database and restored after: 32 uploaders, today 1,837–2,047 files/s with 21 of 32 waiting on locks; rollup by each 25th uploader 2,478–2,599; single-flight 9,603; single-flight 200 ms timer 8,981 files/s, 0 waiting, 3,644 ancestor updates instead of 100,512, sizes at most 342 ms stale. Exact sizes in all 27 runs. |
| 2026-10-30 | `92c804e`, `839f435` | 42, 45–47 | Item 42 resolved: migrations `20261030140000_upload_size_delta_log` and `20261030160000_upload_size_inline_when_idle`, `app/.server/size-rollup.ts`, 16 new test cases (1038/0 in 88 files). Measured: one uploader 0 deltas logged and size work 757 ms (615 before); 32 uploaders into one shared folder 2,017 → 8,334 files/s, 0.06 lock waiters, 2,821 ancestor writes instead of 100,512. Logging every upload (3.5× costlier for one uploader) and a lock-first decision that starved the rollup were measured and replaced. Items 45–47 registered. |
| 2026-10-30 | `46b3a2b` | 48 | `/api/items` answers a malformed body with 400, not 500: the three item-list intents 500 → 400 (measured), 5 new route tests red → green. About 25 other handlers with the same pattern recorded. |
| 2026-10-30 | no commit (measurement) | 44 | On `aa91fb4`: `assertCanUploadTo` is 1 statement (~3 ms warm), three per file. Per file, complete 249–537 ms, a 44–113 ms browser gap, create 120–288 ms; 12 of the batch's 46 requests. Declined. |
| 2026-10-31 | `ec4b521` | 52, 45 | The upload panel's rows lose framer-motion's layout animation: 650-file upload 698 → 243 s, main-thread blocking 70% → 38%, folder reloads 139 → 9. |
| 2026-10-31 | `999b5a1` | 52 | Only the visible upload rows are mounted, and the thumbnail runner has one queue subscription instead of a watcher per file: the same upload 233 → 90 s, blocking 38% → 0%. Per-file machine subscriptions were measured first, changed nothing, and were reverted. |
| 2026-10-31 | `42502a5` | 53, 13 | Indexing split into a metadata machine (right after `itemCreated`), an embed machine and an OCR machine; the GPU lane waits while uploads run. 655-file upload: every metadata save by 256 s (273 by 399 s before), every markdown and image facet saved. 18 new tests; 1054/0 in 91 files. |
| 2026-10-31 | `6651a44` | 54, 13 | A lost WebGPU device (Windows TDR during GLM-OCR) no longer fails every later AI job in the tab: OCR drops its cached model and stops the run, the embedding worker restarts. 3 new tests; 1057/0. |
| 2026-10-31 | `91e530f`, `71be088` | 54, 13 | PaddleOCR PP-OCRv6 (official ONNX, 31 MB) is the default OCR engine; GLM-OCR re-reads low-confidence pages. Real 12-page scan: about 28 min → 17.6 s; recognition batched 8 lines a run, 12.9 → 7.0 s. 19 new tests; 1076/0. |
| 2026-10-31 | `0f63f4b` | 54, 13 | Empty, picture-shaped regions no longer count toward a page's confidence: an English cover with icons scored 0.848 and was sent to GLM-OCR, which hung the GPU; now 0.92. 2 new tests; 1078/0. |
| 2026-10-31 | `8aaa67e` | 54, 13 | PaddleOCR runs in a dedicated worker that restarts after any error, so a GPU reset no longer leaves OCR broken until a reload. 12-page scan 17.6 → 12.4 s warm, 0 main-thread long tasks. 4 new tests; 1082/0 in 93 files. |
| 2026-10-31 | `4e52727` | 53 | The upload's own calls to our server go at `priority: 'low'`, so metadata saves get dev's six HTTP/1.1 sockets first. Against a control run in the same tab: saves landed by the last of 660 rows 49 → 630, last save +6.9 → +0.3 s after it, upload no slower. |
| 2026-10-31 | `9f4cf1e`, `a836add` | 4 | Vinktar records every user action, upload and indexing phase (61 server events), pageviews by route, and slow or failed requests by route pattern. Properties carry no user content. JSON logger still open. |
| 2026-10-31 | `92ad800` | 4 | Item 4 resolved: `log` writes JSON to stdout, Vinktar breadcrumbs and issues for warn/error, with a request id on every line and error; every server `console` call moved to it. |
| 2026-10-31 | no commit (measurement) | 55 | Upload call audit re-run on `2ce72f3`: the upload's calls unchanged since 26 Oct (16 and 34 requests, 10 inserts and 4 updates each); one `/stash` reload read 3,353,317 rows, 96% of it the activity feed. |
| 2026-10-31 | `e3c5c25` | 55, 13 | The activity feed picks its 12 ids first, then joins: 696 → 61 ms, 3.2 M → 52 K rows read. Replaced the same day by `92e06a7`. |
| 2026-10-31 | `c3e0833` | 55 | `Item(ownerId)` index (migration `20261031100000_item_owner_index`): small owners stop reading every user's items. |
| 2026-10-31 | `92e06a7` | 55, 13 | The activity feed is one raw statement: 2 → 1 round trips, 21.8 → 16.7 ms for 8,798 activities and 6.6 → 2.0 ms for 1; ties ordered by time id. 6 live-DB tests; 1107/0. |
| 2026-10-31 | `ed9349b` | 56, 13 | `wipeTestUsers` drops the user's pending size deltas under the rollup lock first: full runs failing 3 of 8 → 0 of 12. |
| 2026-10-31 | `158b98b` | 55, 13 | Favorites filtered before their cards are built, in one statement: 165–200 → 5–8 ms, 4,463 → 1 loops; `itemAccessSql` tested against `itemAccessWhere`. One `/stash` reload 3,353,317 → 134,249 rows. 1117/0 in 96 files. |
| 2026-10-31 | `7383976`, `6029219`, `0564240` | 58 | Uploads charged from a HEAD of the stored object, not the form's size; a key a `File` row serves is refused at create and complete; `File(bucket, key)` index. A forged size 0: 3 × 10 MB charged 0 → 10,000,000 each, measured. 1140/0 in 96 files. |
| 2026-11-01 | `85335f6`, `ebfd3da` | 58, 60 | Each upload has its own object key (`<root>/<itemId>/<name>`), folders in `File.uploadPath`; same-name uploads are separate items again (409 → filed, measured). Permanent delete keeps an object a copy still names. 1152/0 in 96 files. |
| 2026-11-01 | `8b292f0` | 61, 13 | `/api/permissions` checks the caller: list needs read, grant, revoke and expire need write (owner to grant owner); users trimmed to id, name, email, image. A stranger 403 on list and grant, measured. 5 live-DB tests; 1194/0. |
| 2026-11-01 | `da59fdd` | 62, 13 | Every API route reads the session through `authMiddleware`; the guard covers all of `api/*.ts` with 9 named exceptions. 1214/0 in 100 files. |
| 2026-11-01 | `bacb903` | 63, 13 | `GET /api/collections` and `GET /api/subscription` parse their payload through an output schema, as `/api/quota` does; 500 → 200, measured. 2 new tests; 1216/0 in 101 files. |
| 2026-11-01 | `85f85b9`, `461f7e8` | 20 | CI's `e2e` job runs the 8 Playwright specs on every push (dev server, throwaway Postgres, Tigris keys from repository secrets); teardown deletes the E2E bucket, retrying Tigris's late `BucketNotEmpty`; sidebar tests wait for the `?layout=grid` rewrite. 65 passed in CI. |
| 2026-11-07 | `d3a241f` | 51, 13 | Trash and restore write each folder once (statement-level `item_status_change` trigger) and restore's `Orphaned` step can't take a quadratic plan. Restore of 20,000 files 122 → 2.7–3.2 s, trash of 50,000 failed → 6.6–6.9 s, rollup timeouts 395–850 → 0. 7 new tests; 1287/0 in 105 files. |
| 2026-11-07 | `bfbaa75` | 66, 67, 13 | An upload or folder tree racing a trash of its folder is refused (trash first) or trashed with it (upload first): parent read `FOR KEY SHARE`, trash locks its folders `FOR UPDATE` before it walks. Reproduced 6/6 → 0/6; trash's lock step 3–8 ms on 20,000 files, upload statement within noise. 4 new tests; 1291/0 in 105 files. Item 67 registered. |
| 2026-11-08 | `43a5dd5` | 67, 68, 13 | `createFolder`, `moveItems` and `copyItem` read their destination `FOR KEY SHARE` and refuse one in trash (404); accepted 4/4 → refused 6/6. `copyItem`, broken on every call, rewritten: copier owns and pays, bytes shared, live contents only. Create +0.25 ms, move +0.75 ms at p50. 9 new tests; 1300/0 in 105 files. Item 68 registered. |
| 2026-11-08 | `220203b` | 69, 13 | `moveItems` holds the folders its items leave `FOR KEY SHARE` and refuses a trashed item; trash locks its folders in id order. A trashed file moved into a live folder 2/2 → refused, a move-first deadlock → item live in its new folder. Move p50 7.77 → 8.72 ms. 3 new tests; 1303/0 in 105 files. |
| 2026-11-08 | `5219936` | 69 | The source-folder lock moved into `lockDestinationFolder`'s statement: back to two statements per move; p50 8.60 → 7.51 ms (`69f7da7` 7.86 in the same session). 1303/0. |
| 2026-11-08 | `f47fa34` | 70, 71, 13 | `copyItem` refuses a destination inside the folder it copies (timed out at 5 s → 400 in under 1 s) and charges in one guarded UPDATE (two racing copies both charged against the same free space → one refused 507). Copy p50 +4% in two of three paired runs. 2 new tests; 1305/0 in 105 files. Items 72–77 registered. |
| 2026-11-08 | `a917e36` | 77, 13 | `moveItems` refuses a move of a folder anywhere under itself, not only into its direct child (grandchild and 5-level moves accepted → refused, 4 new tests); one ancestor walk per folder move, +10.8% at p50. |
| 2026-11-09 | `c311f5d` | 80 | Suggested items need an open, an edit more than 5 s after creation, or a live grant from another user; a fresh upload no longer shows. Dev DB: 0 fresh uploads in 2 users' results, 27–40 ms warm. |
| 2026-11-09 | `0fb542a` | 79, 13 | The slot refill skips files already in `queues.active`, so a freed slot starts a waiting file. New test fails on the old filter. |
| 2026-11-09 | `063e006`, `6969de5` | 78, 13 | Dropped folders keep their paths (`withEntryPath`), so `addBatch` builds their folders; 3 unit tests; skill corrected. CI green on `6969de5`, 1330/1331 locally in 108 files (item 81). |
| 2026-11-09 | `1941759` | 73, 74, 75, 76, 13 | Trash's folder lock compares id lists, not counts (a create into an unheld folder accepted → 404; +2.5–3.3%). Move and copy check `write` before the trash check (404 → 403 for no access). A copy takes the destination folder's workspace. Writer-first tests for create, move and copy. 6 new tests; 1337/0 in 108 files. |
| 2026-11-09 | `10f58f9` | 72, 13 | A folder upload's tree locks its root and found folders in one statement in id order, after the lookups, and re-reads them: a trash of the root deadlocked with it (`40P01`, reproduced) → trash completes, tree refused 404. Resolve time within noise. 1 new test; 1338/0 in 108 files. |
| 2026-11-12 | `cba58b3`, `4c837a1` | 13, 84 | Tests for `copyItem` (6), `moveItems` (5) and `createFolder` (3): facets, totals after the rollup, collaborator and no-access refusals, rollback over quota; 56/56 in `upload-folder-tree.test.ts`, CI green on `cba58b3`. Found item 84. |
| 2026-11-12 | `78fd5ad` | 81 | The rollup start test's timeout is 20 s, from measured import times (363–593 ms alone, 724 ms in a full run, up to 2,490 ms under CPU load). 1343/0 in 108 files. |
| 2026-11-12 | `b3736c3` | 82 | A pin needs read access, and the pinned list shows only readable items not in trash. 3 tests, red first. |
| 2026-11-12 | `10a30ce` | 83 | Listing an item's invitations needs share-manage access; the loader keeps a 403/404. New `share-access.test.ts` cases, red first. |
| 2026-11-12 | `d12f642`, `78257d1` | 85, 92 | `getGalleryMedia` is one `AND` of media, URL filters and scope, and keeps trash out: the workspace gallery keeps its filters, neither gallery lists trash. 2 tests, red first. |
| 2026-11-12 | `26d504b` | 89 | The gallery stops sending `file.key` to the browser. Test red first. |
| 2026-11-12 | `9689cd1` | 86 | Revoking or expiring an `owner` grant needs `owner`. 3 tests, red first. |
| 2026-11-12 | `515f8aa` | 87 | `createThumbnail` needs read access; no access or no item is one 403. Tests red first. |
| 2026-11-12 | `2501cef` | 88 | The thumbnail calls reach a trashed item only for its owner. 2 tests, red first. |
| 2026-11-12 | `a2e8f29` | 90 | Add-to-collection checks membership and trash on its items and a live collection as its target. 4 tests, red first. |
| 2026-11-12 | `12df144` | 91 | `listCollectionsForUser` owns the collections page's scope. 1 test; CI 1379/0 in 108 files on `12df144`. |
| 2026-11-12 | `b2d3375` | 68, 93 | `copySubtree`: a copy inserts each table once with `stashly.rollup` on and writes the destination's ancestors once in id order. 26 statements for any size; 1,000 files 5.09 → 0.35 s; the largest copy inside 5 s ~950 → ~10,000 files. 1 parity test. |
| 2026-11-12 | `2e105e0` | 12 | ESLint 10 + `typescript-eslint`, flat config; `as any` banned everywhere; `pnpm lint` runs in CI after the typecheck; its 130 findings fixed with real types. |
| 2026-11-12 | `b56d9b5` | 59 | `scripts/backfill-file-sizes.ts`: HEAD each stored object and resize the rows that differ (dry run by default). `--apply` on dev: 0 rows, 0 bytes, 0 failures. |
| 2026-11-15 | `79f7e06` | 84 | Copy with no read on the source answers 403 `FORBIDDEN`; `COPY_ITEM_FAILED` and `MOVE_ITEM_FAILED` answer 400. 6 status assertions, red first. |
| 2026-11-01 | `7e2e9c1`, `36eff9f` | 22, 17 | A failed onboarding runs again on the next session read: each step finds before it creates, a new bucket is written to the row at once, a complete row ends in `alreadyOnboarded`. Red 4 of 18 → 20 of 20; 1252/0 in 103 files. Workspace uploads moved to item 17. |
| 2026-11-12 | `11a8aeb` | 101 | NUL characters stripped from extracted text before the `Search` upsert. Tests. |
| 2026-11-13 | `8ec6e63` | 99 | The viewer's siblings leave trashed files out. DB test. |
| 2026-11-15 | `fa2e0e2` | 102 | The embedding worker forgets a failed load and drops a lost-device model. 3 of 6 cases red first. |
| 2026-11-15 | `773b3d6` | 100 | `SearchChunk.updatedAt` stamped in UTC. Test fails on a non-UTC DB. |
| 2026-11-16 | `9ac4296` | 100 | Collection share expiry compared with UTC now. 2 tests. |
| 2026-11-18 | `b1b92f3`, `32eb7f3` | 94 | The bucket wipe checks the bucket before deleting rows; sign-in recreates a missing bucket and repoints its rows. Real DB and S3 tests, one E2E spec. |
| 2026-11-21 | `2128ebf` | 97 | Images search asks for 100 results, within the route's cap. Unit test. |
| 2026-11-22 | `0a9d9f2` | 95 | Pause cancels the parts in flight; a resumed file no longer sends parts past its end. 2 contract tests, real upload 57/57. |
| 2026-11-22 | `9643ba9` | 96 | 12 part slots shared across files. Contract test; part median 157 → 5.8 s. |
| 2026-11-22 | `e45dd99` | 98 | Untyped media files typed from their extension. 3 tests, real `.m4a` upload. |
| 2026-11-23 | `62e5c6a` | 110 | Rename requires write access on the item. Test. |
| 2026-11-23 | `85417f5`, `60efb6f` | 111 | Refused move and rename answer their real status, not 200. Test. |
| 2026-11-23 | `61429e2`, `d85856d` | 108 | Server-side selection scope added and reverted the same day as over-built. |
| 2026-11-23 | `9a0f34f` | 107 | Id lists go to Postgres as one `text[]` parameter; a 25,000-id restore and delete finish. Test with 22,000 ids, red first. |
| 2026-11-23 | `4aad7c4`, `b874fb9` | 105 | A statement-level delete rollup writes each folder once; deleting 20,000 files 45–57 → 10.9 s. Recount test. |
| 2026-11-23 | `1dff641` | 106 | Trash entries written with two `INSERT … SELECT`; a first trash of 20,000 items 6.9–8.6 → 4.4–4.5 s. |
| 2026-12-03 | `19589ff` | 103 | Closed after measuring: Paddle, then Tesseract below 0.89 with Paddle's confident lines merged in, kept. |
| 2026-12-27 | `1553122` | 121 | The size rollup reports a lost database connection only when its retry loses it too. 5 new tests; 11 preview deploys with 0 reports, against 30 of 86. |
| 2026-12-31 | `54a46b2` | 122 | A file is prepared when it gets an upload slot, not when it is added. 10,000 files: longest task 41 s → 0.6–1.2 s, Chrome's own; first byte 44 → 1.7–2.9 s; all 10,000 content hashes kept, 6,775 before. |
| 2027-01-01 | #95 | 126 | A file's text leaves memory once it is read. 10,000 files: the page's peak 940–1,045 → 504–625 MB; each further 1,000 files leave 2 MB behind, 12 before. |

## Phased remediation plan

### Phase 0 · this week

*about 2 days, alongside feature work*

Quick wins that shrink the surface area before anything else. Also finish or revert the favorites work-in-progress from the last item.

- ~~Two known 500s on ordinary requests (0.5 day)~~: resolved
- ~~Unused, unpinned and unmaintained dependencies (0.5 day)~~: resolved 2026-10-01
- ~~Generated and personal files in git (0.5 day)~~: resolved 2026-09-26

*Status 2026-10-01:* Phase 0 is done.

### Phase 1 · next two weeks

*about 20% of time*

Build the safety net: CI, a deploy that works, error tracking and a linter. Every later fix depends on these to stay fixed.

- ~~No CI: nothing runs typecheck, tests or build automatically (0.5–1 day)~~: resolved 2026-09-30
- ~~Deploy path is broken and runs an end-of-life Node (1–2 days)~~: resolved in code 2026-09-30
- ~~No error tracking or structured logging (1 day)~~: resolved 2026-10-31
- ~~No linter (1 day + fixes)~~: resolved 2026-11-12
- ~~The type baseline is stale, and escape hatches are growing (1–2 days)~~: resolved 2026-10-01

*Status 2026-10-01:* CI, the deploy path and the type baseline are done, though the first `fly deploy` is still to confirm. Error tracking and the linter aren't started. *Status 2026-12-25:* both are done; only the first `fly deploy` is still to confirm.

### Phase 2 · this month

*one focused slice per week*

Privacy and data correctness. Merge the thumbnail paths first, then make signing cheap and turn off public-read, then reconcile orphaned bytes and quota.

- ~~Two thumbnail orchestrators (2–3 days)~~: resolved 2026-10-03
- ~~Thumbnails of private files are publicly readable (3–5 days)~~: resolved 2026-10-01
- ~~Failed uploads leave S3 bytes and charged quota with no Item (2–3 days)~~: resolved 2026-10-02
- ~~Data-integrity gaps in loaders and deletes (1–2 days)~~: resolved 2026-10-01

*Status 2026-10-08:* Phase 2 is done; the orchestrator merge landed 3 Oct. *Status 2026-10-02:* only the orchestrator merge (item 14) remains. Signing shipped *before* the orchestrators were merged, the reverse of the planned order, so the signing change had to land on both paths.

### Phase 3 · ongoing

*boy-scout rule on every feature PR*

Pay down on each touch: add tests for any loader or action you change, and fix accessibility on components you edit.

- UI accessibility and responsive debt (5–8 days)
- Tests are missing where the risk is (ongoing, ~2 weeks)
- ~~`item-actions.ts` god module (3–5 days, incremental)~~: declined 2026-09-29
- Overlapping UI primitives (2–3 days): partly done
- Unfinished migrations left in place (2–4 days): favorites work in progress finished; workspace stubs and duplicate routes left, deferred 4 Oct

### Phase 4 · added 8 Oct

*item 18 done 8 Oct; item 20 is next; the rest fit the Phase 3 cadence*

New items from the 8 Oct re-scan, in the order to do them:

1. ~~**`/api/quota` trusts the client (item 18, 0.5–1.5 days).**~~ **Done 8 Oct** (`2fc9d4d`, e2e in `9081555`). Still open within it: the charged size comes from the client form, not from S3.
2. ~~**Playwright in CI (item 20, 0.5–1 day).**~~ **Done 1 Nov** (`85f85b9`, `461f7e8`). This puts the upload and thumbnail flows under the safety net that Phase 1 built. Now the next item: the upload spec checks quota from the browser, and the job must run with one worker or a user per worker.
3. **Stripe webhook (item 19, 1–2 days).** Needed before anyone pays. It's also the right server-side home for `updateTotalQuota`.
4. ~~**Prisma out of routes (item 23, 0.5–1 day).**~~ **Done 8 Oct for every personal route**; `workspace.tsx` deferred. A test stands in for the linter rule. It turned up items 25 (fixed) and 26.
5. ~~**The three open decisions (item 22).**~~ **Done 1 Nov** (`7e2e9c1`, `36eff9f`); the workspace one moved to item 17. These are decisions rather than code. Item 18's server-side charge settles one of them.
6. ~~**Embedding backfill in a worker, one tab (item 21, 1–2 days)**~~ **done 9 Oct, measured: 1,279 → 0 ms of main-thread blocking** and ~~**cold first load (item 24, 1–3 days)**~~ **done 9 Oct: first page 4–15 s → ~1 s, by bundling the server dependencies.**
7. ~~**`hasItemPermission` and revoked grants (item 26, 0.5 day).**~~ **Done 8 Oct**: confirmed, then every access check filtered to live grants.
8. ~~**Favorites access and the text decoders (items 27, 28).**~~ **Found and done 23 Oct** in the post-pull E2E pass. Item 20 is still next: the suite is now green locally on one worker, so the CI job is the only step left, plus deciding how the E2E bucket should outlive a run.
9. ~~**Trash scoped to its owner (item 29).**~~ **Done 3 Oct**, recorded 25 Oct from git history.
10. ~~**Cookie secret fallback (item 30, 0.5 day).**~~ **Done 26 Oct** (`074c06e`): a release missing `SESSION_SECRET` now stops at boot instead of signing with `'secret'`. Set that Fly secret before the first `fly deploy` (item 2).

### Phase 5 · added 25 Oct

*items 31–44, from the upload call audit; the first step is under a day*

1. **Now:** ~~merge PR #26 (item 31)~~ done 25 Oct (`059d0aa`); ~~add the ownership checks to the three search-index writes (item 32)~~ done 25 Oct (`41f2efe`); ~~stop retrying 4xx answers (item 34)~~ done 25 Oct (`8ac03d9`). Two security gaps and a slow failure, each a small diff with a test.
2. **On the next upload task (about 1.5 days):** ~~abort cancelled and failed multipart uploads (33~~ done 25 Oct, `8a79e89`; Tigris offers no lifecycle rule to fall back on); ~~settle the `.ts` sniff (37)~~ done 1 Nov, ~~the metadata writes (40)~~ done 26 Oct (`51ca00d`) and ~~the dead branches (41)~~ done 26 Oct (`12e3f74`); ~~measure the concurrency limit and correct the skill (38)~~ done 26 Oct (`78a63f3`).
3. **A measured performance pass (3–5 days):** ~~the session cookie cache (35)~~ done 25 Oct, measured; ~~part URLs in bulk (39)~~ done 26 Oct (`3ddbf90`), signed 100 at a time, measured; ~~the folder tree once per batch (36)~~ done 26 Oct (`265c9d6`), measured; ~~the revalidation and thumbnail overhead (43)~~ done 30 Oct (`5155d96`, `0828f99`, `d7592ff`), measured. Repeat the audit's measured upload before and after; the CLAUDE.md debugging rules require the numbers.
4. **Only if contention is measured:** ~~the rollup redesign (42)~~ declined 30 Oct (since `265c9d6` its locks last one statement), then measured and resolved the same day and ~~merging the requests (44)~~ declined 30 Oct (measured: about 3 ms per check, one request and 0.16–0.39 s per file). High effort for an unproven payoff.

---

*Method: read-only scan of the working tree on your computer — file and line counts, grep for type escapes and markers, an import scan against `package.json`, the tsc baseline, Dockerfile, `.gitignore`/`.dockerignore`, git history since June, and TASKS.md. The generated Prisma client (`app/prisma/`) is excluded from code metrics. "No import found" for a dependency means none in `app/`, `server*`, `scripts/` or `vite.config.ts`; confirm with a build before removing. 40 files had uncommitted changes at the time; findings reflect the working tree.*

*Re-audit 8 Oct: same read-only method over 109 commits since the audit, TASKS.md (triaged 4 Oct) and `docs/project-analysis-2026-10-04.md`. Item 18 was verified by reading the route, schema and `applyQuotaDelta`, not by calling the endpoint. UI findings in item 10 weren't re-measured in a browser.*

*History check 25 Oct: every non-merge commit since 25 Jul that touches `app/`, `server`, `prisma/`, `deploy/`, the Dockerfile, `fly.toml` or `.github/` was matched against this register; commits it doesn't name were read and either added above or left out as feature work (collections sort and covers, invitations, sign-in redesign, item-card rename, styling). Test counts are from CI's log for `bfefbbf`. Items 29 and 30 were read from the commits and the code; neither was reproduced.*

*Upload audit 25 Oct: items 31–44 were taken from `docs/upload-call-audit.md` (10 Oct, on PR #26) and re-checked with targeted reads of `main` at `6173a8c`. Items 36, 42, 43 and 44 are marked "per the audit" and weren't re-read that day. Item 42 was re-read on 30 Oct and declined; item 43 was re-read, measured and resolved the same day, and item 44 measured and declined. Item 32 was confirmed from the action signatures, not reproduced with a second user. Traced call counts are the audit's; the only measurement behind them is its single 8.46 MB upload.*
