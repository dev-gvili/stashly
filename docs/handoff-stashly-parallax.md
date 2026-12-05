# active-memory handoff: Stashly Parallax (depth-aware photos)

**Handoff #2** · 2026-12-05 · Lineage: #1 (2026-12-04): depth-map button, parallax effect, model swap, download hint, layout fixes, committed and pushed; #2 (2026-12-05): phase 3 (depth map saved to S3, no table), share-dialog 390 px overflow fixed, always-on gallery sway for images with a depth map, all on `main` with CI green

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Stashly local-AI feature 4, "Parallax (depth-aware photos)" (`docs/local-ai-features.md`): Depth map button in the item panel, pointer-driven parallax on the image page, the map saved for later visits, and an always-on "idle orbital sway" on gallery thumbnails of images that have a depth map.
- **Done looks like:** The effect looks and behaves right on real photos, in light and dark, at 390 px and desktop, on touch too; the gallery stays smooth with many swaying tiles; CI green on `main`.
- **Context:** Phases 2a–2c (item page), 3 (persist) and the gallery sway are done and on `main`. Remaining: real-photo/touch checks and a multi-tile frame-rate measurement.

## 2. About the user (as relevant to this work)
- Alon (alon gvili, poshil@outlook.co.il in git; git name used for commits: `alon-gvili`). Solo builder/owner of Stashly. Strong TypeScript, not a beginner.
- Windows machine, PowerShell and Git Bash. Repo at `X:\stashly`. Dev server on port 80; he manages it.
- Reviews UI by eye in Chrome; Claude checks pages through Claude in Chrome on `http://localhost`.
- Sends very short messages (often with typos, e.g. "do ythaty" = "do that").

## 3. Style & communication
- **Language:** English only, never Hebrew.
- **Tone:** direct, professional.
- **Reply length:** short; lead with the result.
- **Formatting:** light markdown; no bullet lists when declining.
- **Working style:** act first on small clear fixes; plan and wait for approval before 3+ file changes, big UI changes, schema, migrations, hooks, new dependencies. Reproduce/measure before fixing; test a fix live before editing when possible.
- **Avoid:** guessing, unmeasured claims, narrating steps, fabricated numbers.

## 4. Hard rules (word for word, from CLAUDE.md and the session)
1. "Every instruction here is mandatory." (CLAUDE.md)
2. "Never run destructive git commands (`git checkout -- <file>`, `git reset --hard`, `git clean`) on files with uncommitted changes. Ask first."
3. "Never restart or kill the dev server — the user manages it."
4. "Never add or install a new dependency ... without asking first."
5. "Never run DB mutations or migrations unless explicitly requested."
6. Stage files explicitly, never `git add -A`; assume a dirty tree.
7. "Never fully rounded corners": no `rounded-full`; switches use `shape="square"`.
8. Icons only from `app/components/icons.tsx`; if one is missing, stop and tell the user.
9. UI changes: check in light and dark, at phone (375/390) and desktop widths, before pushing. Big UI changes need a plan and approval first, and are not pushed to `main` until seen rendering.
10. Never copy personal data from the owner's passport-payment PDF; show it masked only.
11. Load the matching `.claude/skills/` skill before touching an area (ui-conventions, ai-inference, thumbnail-pipeline, item-lifecycle, gallery-views, prisma-data).
12. Bug fixes: red test then green, before/after probe. Commits are conventional with a why-body.
13. Commit trailers: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_014kBKivE5WN3YDd8ZZKMkmP` (use the current session's model and link if they differ).

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Used a placeholder `BoxFillIcon` that rendered as a coloured cube | The icon he supplied: `LayersFillIcon` |
| 2 | First parallax shader copied the near figure onto the background (ghosting) | "Fix the ghosting problem and tune shift UNTIL its looks and behave as expected" |
| 3 | Download hint wrapped to 3 lines and grew the panel row 48 to 64 px | Fix the layout ("fix those"); now "Downloading · N% of M MB" at 2 lines |
| 4 | Left the long file title overflowing the narrow panel as "existing issue" | "fix !!!": `max-w-full` on the `h1` in `item-panel.tsx` |
| 5 | Earlier cleared the depth map whenever another feature ran (caught in review) | Only a real depth map publishes; never clear on other features |
| 6 | Used an old model | "update the model to use `Jens-Duttke/Depth-Anything-3-MONO-ONNX`" |
| 7 | Proposed an on/off control for the sway (icon toggle or settings row) | "leave it on as default for now": no control; always on |

## 6. Decisions
| Decision | Why |
|---|---|
| Forward-warped vertex mesh (160x160 item page, 64x64 gallery, 16-bit indices) | Stretches instead of ghosting |
| `PARALLAX_MAX_SHIFT` 0.015 (item page and gallery) | By eye: 0.012 too subtle, 0.02 smeared at corners |
| Depth input 252 px, stored map 256 px long edge | User: "revert back to 252" (his uncommitted 518/1024 edit was undone) |
| Depth map saved as S3 objects, no table | Phase 3 plan approved |
| Saving needs write access; a 403 → hint "view only", map stays in the tab | Viewer can't replace owner's map (user approved plan) |
| Colour copy `depth/{id}.webp` saved with each map | Thumbnails are 512 squares / stage-3 crops; map can't align (user: "Go as proposed") |
| Gallery sway always on, no toggle; only reduced motion stops it | User: "leave it on as default for now"; "this effect needs to be 'always on' on the thumbnail"; "for images that depth ma was generated to them" |
| One shared WebGL context for all gallery tiles, 30 fps, textures only while on screen | Chrome keeps ~16 WebGL contexts per page |
| Share dialog fix scoped to `share-dialog.tsx` only | Shared `ui/dialog` and `ui/scroll-area` left alone |
| Build/push from a cloud clone when the device is disconnected | User chose "Push from the cloud clone" |

## 7. Changed / rejected
- Per-pixel shifted sampling (and an iterative-depth variant) → vertex mesh (ghosting)
- `BoxFillIcon` placeholder → `LayersFillIcon`
- Previous depth model → Depth Anything V3 Mono Large q4f16
- "Downloading model · N% of M MB" → "Downloading · N% of M MB"
- ❌ CPU fallback for the depth model (WebGPU only)
- Depth input 518 / map 1024 (user's uncommitted edit) → 252 / 256
- Depth map in a tab-only store → saved to S3 (`depth/{id}.png`) and reloaded
- ❌ Sway on/off control (icon toggle or labelled switch row): not now
- ❌ Drawing the depth map over the existing gallery thumbnail (misaligned on cropped thumbnails)
- ❌ One WebGL context per tile (context limit)
- Commit trailer `Claude Sonnet 5.5` + session `..._014kBKivyMG73gMjejX5yPLV` → `Claude Opus 5.5` + `..._014kBKivE5WN3YDd8ZZKMkmP`

## 8. Data & facts (exact)
- Model: `Jens-Duttke/Depth-Anything-3-MONO-ONNX`, commit `2a8856d55304cba605b6d381a95cdcc9424caa84`, file `da-v3-mono-large_q4f16_opset21_optimized.onnx`, 352,473,291 bytes, Apache-2.0.
- Input: square fp16, ImageNet-normalised, sizes 252, 364, 518, 728 or 1036; chosen 252. Output disparity in [0, 5], near = high; unsupported size gives a 1x1x1x1 NaN tensor.
- Cache Storage name: `stashly-depth-da3-mono-v1`. Stored map: 8-bit PNG, 256 px long edge, nearest = 255.
- S3 keys (in the bucket of the item's file): map `depth/{itemId}.png`; colour copy `depth/{itemId}.webp`, `DEPTH_COLOR_LONG_EDGE` = 512, WebP quality 0.85, uploaded before the map.
- Presign: `GET /api/depth-map/:itemId?intent=presign` → `{ uploadUrl, colorUploadUrl }`, 300 s PUTs, write access.
- Gallery listing: `ListObjectsV2` Prefix `depth/` per bucket, `DEPTH_LIST_MAX_PAGES` = 10; signed GETs 2 h (`THUMBNAIL_URL_EXPIRES_IN_S`), file name carries last-modified ms.
- Sway: `SWAY_PERIOD_MS` 6000; `SWAY_GRID_SEGMENTS` 64; `SWAY_FRAME_MS` 1000/30; `SWAY_MAX_BUFFER_EDGE` 768; tile loads within 200 px of the viewport; phase from item id (FNV hash).
- Timing (GTX 1650, 1376x768 comic page, warm): 252 px 1.0 s; 364 px 2.5-3.2 s; 518 px 4.5 s. First press: 21.5 s at 518, 18.2 s at 252 with fresh download; 3.8 s at 252 with file cached. Press with save: "Depth map saved · 5.0 s" (4 Dec), "· 5.3 s" (5 Dec, with colour copy).
- Gallery fps (sidebar toggle, 4 cycles, 900 ms settle; 85 tiles, 1 swaying; window 2258x1148, dpr 1.695, dev build): baseline 50 / 51 avg, sway 51 / 52 avg; worst frame 50–67 ms either way. Skill's older 58–59 fps was with 39 images.
- Headless SwiftShader: 40 tiles, 1 WebGL context, all drawn and moving; 9 fps (software GL, not meaningful).
- Gallery at 390 px: sway tile 330x433 CSS, buffer 586x734. Images page shows 85 tiles; only the comic has a map.
- Share dialog before fix: grid column 345 px vs 306 px inside padding at 390 px; rows 16–20 px past the box. After: scrollWidth = clientWidth (353 at 390 px, 575 at desktop).
- Tests: phase 3 targeted 233 passed; gallery work targeted 297 passed in 20 files (incl. live-DB `item-delete-objects` 17).
- Commits on `main` (oldest → newest): `24a0a36` presign/read saved map; `af7a463` delete + orphan sweep; `2e95789` save after run / load on visit; `ddd141a` share dialog 390 px; `c109c6f` (user) ngrok tunnel; `dbb9c96` colour copy + gallery listing; `a4163ef` gallery sway. Earlier: `103dca2`, `f8503d6`, `97e1575`, `81cbd4a`, `cace234` (handoff #1 docs). CI green on `2e95789`, `ddd141a`, `a4163ef`.
- Remote branch `feat/gallery-sway` = `a4163ef` (rebased; still exists).
- Test item: `http://localhost/usr_LVqcTP9vnfq3BrLUZ8pM_w/stash/folders/item_zt6a58XCg7vN_-UsKHy3tg/files/item_q4K6K4Esar3eYKc879-2wA`. Images page: `http://localhost/usr_LVqcTP9vnfq3BrLUZ8pM_w/stash/images`. Tab ids change between sessions.

## 9. People, terms & names
- **People:** Alon: owner. Another session/agent also commits to `main` (e.g. `c109c6f`).
- **Terms:** "the hint" = line under the Depth map button; "the pill" = stage controls; "Depth effect" = item-page toggle; "Idle Orbital Sway" = the gallery thumbnail sway (from his screenshot).
- **Files:** `app/utils/parallax.ts` (math, shaders incl. `SWAY_VERTEX`, `coverCrop`, `swayOffset`, `swayPhase`), `app/utils/depth-map.ts` (`depthMapKey`, `depthColorKey`, `parseDepthKey`), `app/utils/depth-sway-renderer.ts` (`addSwayTile`), `app/.server/depth-map-actions.ts` (`presignDepthMapUpload`, `getStoredDepthMap`, `getGalleryDepthMaps`), `app/routes/api/depth-map.ts`, `app/routes/stash/file.tsx`, `app/routes/stash/gallery.tsx`, `app/hooks/useDepthMap.ts` (`useStoredDepthMap`), `app/hooks/useGalleryDepthMaps.ts`, `app/hooks/useDepthSway.ts`, `app/components/gallery/gallery-sway-canvas.tsx`, `gallery-tile.tsx`, `app/components/Gallery.tsx`, `app/ai/features/parallax/run.ts` (`saveDepthMap`, `makeColorCopy`), `app/ai/retry.ts` (`shouldRetry`), `app/utils/s3-orphans.ts` (`itemScopedId`, verdict `orphan-depth-map`), `scripts/sweep-s3-orphans.ts`, `app/components/core-components/share-dialog.tsx`, `ai-actions.tsx`, `image-stage.tsx`, `parallax-canvas.tsx`, `workers/depth.worker.ts`.

## 10. Work state
| Item | Status | Location | Notes |
|---|---|---|---|
| Depth map button, model, item-page parallax | final, on `main` | `f8503d6`, `97e1575` | |
| Phase 3: save/load depth map (S3, no table) | final, on `main` | `24a0a36`, `af7a463`, `2e95789` | checked light/dark, 390 px, desktop |
| Share dialog 390 px overflow | final, on `main` | `ddd141a` | TASKS.md moved to Done |
| Gallery always-on sway | final, on `main` | `dbb9c96`, `a4163ef` | checked light/dark, 390 px, desktop, view transition; fps with 1 tile only |
| Multi-tile fps, touch, real photos | not done | | needs maps on several photos |
| User's local checkout | on stale branch `feat/gallery-sway` (`d47471e`) | `X:\stashly` | must `git checkout main`, `git pull`, `git branch -D feat/gallery-sway` |
| `app/ai/feature.machine.ts` | uncommitted (one `@xstate-layout` line, not Claude's) | user's tree | leave alone unless told |
| Skills docs | updated | gallery-views, ai-inference, item-lifecycle | |

Tool notes:
- The device bridge (`mcp__remote-devices__*`, device_bash) disconnected mid-session. A cloud clone at `/home/claude/stashly` was used; it may not survive.
- Pushing works from the cloud clone after `add_repo` with push access; `gh` token in the cloud is invalid; the device shell has no git credentials (move commits with `git bundle`).
- CI result: unauthenticated GitHub API `actions/runs?head_sha=<sha>` (public repo), polled by a small Python script.
- Live-DB tests: Postgres 16 + pgvector in the container, port 5433, `.env` `DATABASE_URL=postgresql://postgres@localhost:5433/stashly`, `pnpm prisma migrate deploy`.
- 390 px view: load the page in a 390x844 iframe inside the tab. Claude in Chrome sometimes errors "Cannot access a chrome-extension:// URL" right after navigate: retry.
- `performance.getEntriesByType('resource')` caps at 250 entries.

## 11. Next steps
1. **Next action:** confirm the user's checkout is back on `main` at `a4163ef` (he runs `git checkout main`, `git pull`, `git branch -D feat/gallery-sway`).
2. Ask the user to press Depth map on several real photos (or get his OK to do it), then re-measure gallery fps with many swaying tiles on screen (same sidebar method).
3. Check the item-page effect and gallery sway on real photos and with touch drag.
4. Delete remote branch `feat/gallery-sway` if the user agrees.

## 12. Open questions ⚠️
- Should Claude press Depth map on a handful of the user's photos for the multi-tile fps test (writes maps to his S3), or will he do it?
- Delete the remote branch `feat/gallery-sway`? (yes / keep)
- Add an on/off control for the sway later? (user said "for now" no)

## 13. Re-attach checklist
- [ ] Nothing to attach. The repo is at `X:\stashly`; this file is `docs/handoff-stashly-parallax.md`.

---
<sub>Audit: 13/13 sections · 13 rules · 7 corrections · 30 data points · secrets removed: none found · generated by active-memory</sub>
