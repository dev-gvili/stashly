# active-memory handoff: Stashly Parallax (depth-aware photos)

**Handoff #1** · 2026-12-04 · Lineage: #1 (2026-12-04): depth-map button, parallax effect, model swap, download hint, layout fixes, committed and pushed

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Stashly local-AI feature 4, "Parallax (depth-aware photos)" (`docs/local-ai-features.md`): a Depth map button in the item panel and a pointer-driven parallax effect on the image page.
- **Done looks like:** The effect looks and behaves right on real photos, in light and dark, at 390 px and desktop, on touch too. The depth map persists. CI is green on `main`.
- **Context:** Phases 2a (model plumbing), 2b (panel button), 2c (effect, toggle, model swap, download hint) are done and pushed. Phase 3 (persist the map) is not started.

## 2. About the user (as relevant to this work)
- Alon (alon gvili, poshil@outlook.co.il in git). Solo builder/owner of Stashly. Strong TypeScript, not a beginner.
- Windows machine, PowerShell and Git Bash. Repo at `X:\stashly`. Dev server runs on port 80 and he manages it.
- Reviews UI by eye in his browser (Claude in Chrome tab, localhost).

## 3. Style & communication
- **Language:** English only, never Hebrew.
- **Tone:** direct, professional.
- **Reply length:** short; lead with the result.
- **Formatting:** light markdown; no bullet lists when declining.
- **Working style:** act first on small clear fixes; plan and wait for approval before 3+ file changes, schema, migrations, hooks, new dependencies.
- **Avoid:** guessing, unmeasured claims, narrating steps, fabricated numbers.

## 4. Hard rules (word for word, from CLAUDE.md and the session)
1. "Every instruction here is mandatory." (CLAUDE.md)
2. "Never run destructive git commands (`git checkout -- <file>`, `git reset --hard`, `git clean`) on files with uncommitted changes. Ask first."
3. "Never restart or kill the dev server — the user manages it."
4. "Never add or install a new dependency ... without asking first."
5. "Never run DB mutations or migrations unless explicitly requested."
6. Stage files explicitly, never `git add -A`; assume a dirty tree.
7. "Never fully rounded corners": no `rounded-full`.
8. Icons only from `app/components/icons.tsx`; if one is missing, stop and tell the user.
9. UI changes: check in light and dark, at phone (375/390) and desktop widths, before pushing. Big UI changes also need a plan and approval first.
10. Never copy personal data from the owner's passport-payment PDF; show it masked only.
11. The other session's files stay uncommitted (section 10).
12. Bug fixes: red test then green, before/after probe. Commits are conventional with a why-body.
13. Commit trailers: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_014kBKivyMG73gMjejX5yPLV`.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Used a placeholder `BoxFillIcon` that rendered as a coloured cube | The icon he supplied: `LayersFillIcon` |
| 2 | First parallax shader copied the near figure onto the background (ghosting) | "Fix the ghosting problem and tune shift UNTIL its looks and behave as expected" |
| 3 | Download hint wrapped to 3 lines and grew the panel row 48 to 64 px | Fix the layout ("fix those"); now "Downloading · N% of M MB" at 2 lines |
| 4 | Left the long file title overflowing the narrow panel as "existing issue" | "fix !!!": `max-w-full` on the `h1` in `item-panel.tsx` |
| 5 | Earlier cleared the depth map whenever another feature ran (caught in review) | Only a real depth map publishes; never clear on other features |
| 6 | Used an old model | "update the model to use `Jens-Duttke/Depth-Anything-3-MONO-ONNX`" |

## 6. Decisions
| Decision | Why |
|---|---|
| Forward-warped vertex mesh (160x160, 16-bit indices) | Stretches instead of ghosting |
| `PARALLAX_MAX_SHIFT` 0.015 | By eye: 0.012 too subtle, 0.02 smeared at corners |
| Depth input 252 px | Same-looking map as 364; 1.0 s vs 2.5-3.2 s |
| Depth map kept in a small store, not persisted | Persistence is phase 3 |
| Download progress via a store keyed by feature id | No loader revalidation, no XState change |
| Effect off when zoom above 100%, reduced motion, no CORS pixels, WebGL failure, toggle off | Falls back to the plain image |
| Commit locally as 4 commits | One per concern |

## 7. Changed / rejected
- Per-pixel shifted sampling (and an iterative-depth variant) → vertex mesh (ghosting)
- `BoxFillIcon` placeholder → `LayersFillIcon`
- Previous depth model → Depth Anything V3 Mono Large q4f16
- "Downloading model · N% of M MB" → "Downloading · N% of M MB"
- CPU fallback for the depth model: not used (WebGPU only)

## 8. Data & facts (exact)
- Model: `Jens-Duttke/Depth-Anything-3-MONO-ONNX`, commit `2a8856d55304cba605b6d381a95cdcc9424caa84`, file `da-v3-mono-large_q4f16_opset21_optimized.onnx`, 352,473,291 bytes, Apache-2.0.
- Input: square fp16, ImageNet-normalised, sizes 252, 364, 518, 728 or 1036; chosen 252. Output disparity in [0, 5], near = high; unsupported size gives a 1x1x1x1 NaN tensor.
- Cache Storage name: `stashly-depth-da3-mono-v1`. Stored map: 8-bit PNG, about 256 px, nearest = 255.
- Timing (GTX 1650, 1376x768 comic page, warm): 252 px 1.0 s; 364 px 2.5-3.2 s; 518 px 4.5 s. First press: 21.5 s at 518, 18.2 s at 252 with fresh download; 3.8 s at 252 with file cached.
- Tests last run (isolated copy): 85 passed in 5 files earlier; `app/ai` 23 passed after the hint change.
- Commits: `103dca2` parallax math; `f8503d6` Depth map feature plus panel title fix; `97e1575` image-stage effect, toggle, LayersFillIcon; `81cbd4a` TASKS.md share dialog note. Later: `8c5abd4` handoff docs (user), `1ac06cf`, `59bfbf4`, `b4c927a` (other work).
- State seen: local `main` = `origin/main` = `b4c927a`; terminal at `X:\stashly` (main checkout, not a worktree).
- Test item: `http://localhost/usr_LVqcTP9vnfq3BrLUZ8pM_w/stash/folders/item_zt6a58XCg7vN_-UsKHy3tg/files/item_q4K6K4Esar3eYKc879-2wA`. Tab ids change between sessions.

## 9. People, terms & names
- **Terms:** "the hint" = the line under the Depth map button; "the pill" = the stage controls; "Depth effect" = the toggle.
- **Names:** `app/utils/parallax.ts`, `app/utils/depth-map.ts`, `app/workers/depth.worker.ts`, `app/ai/model-progress.ts`, `app/hooks/useDepthMap.ts`, `useModelProgress.ts`, `usePrefersReducedMotion.ts`, `app/components/views/item-page/parallax-canvas.tsx`, `image-stage.tsx`, `item-panel.tsx`, `app/components/core-components/ai-actions.tsx`, `app/ai/features/parallax/`.

## 10. Work state
| Item | Status | Location | Notes |
|---|---|---|---|
| Depth map button and model | final, pushed | `f8503d6` | not persisted across reload |
| Parallax effect and toggle | final, pushed | `97e1575` | checked by eye on one comic page only |
| Hint wording and panel title fix | final, pushed (via `f8503d6`) | `model-progress.ts`, `item-panel.tsx` | verified light, 386 px |
| CI result for the push | unknown | GitHub | `gh` is not available in the device shell |
| Typecheck, `registry.test.ts`, full suite | never run for real | user's machine | |
| Other session's files | leave uncommitted | `app/routes.ts`, `app/workers/stash.ai.ts`, `app/.client/stashly-ai.ts`, `app/routes/api/dev-ai-timing.ts`, `app/routes/stash/ai-playground.tsx`, `app/workers/dev-decode-bench.worker.ts` | |

Tool notes: the device shell is a Linux sandbox; the repo's Windows `node_modules` and pnpm do not work there, so tests run on a copy in the cloud container. `resize_window` has no effect; a 390 px view works by loading the page in a 390 px iframe inside the tab. Git in the sandbox needs `-c user.name/-c user.email`, and delete permission for `.lock` files.

## 11. Next steps
1. **Next action:** get the CI conclusion for the pushed commits (user runs `bash .claude/scripts/wait-for-ci.sh` in PowerShell, or pastes the result), then run `node .claude/hooks/check-staged-types.mjs --all` and `pnpm test app/ai/__tests__/registry.test.ts` on his machine.
2. Check the effect in dark mode at 390 px, with touch drag, and on real photos.
3. Phase 3: persist the depth PNG as an S3 object (no new table), only after the user says go.
4. Share dialog overflow at 390 px (logged in TASKS.md, not started).

## 12. Open questions ⚠️
- None blocking. Open: did CI pass on `b4c927a` and the Parallax commits?

## 13. Re-attach checklist
- [ ] Nothing to attach. The repo is at `X:\stashly`; this file is `docs/handoff-stashly-parallax.md`.

---
<sub>Audit: 13/13 sections · 13 rules · 6 corrections · 14 data points · secrets removed: none found · generated by active-memory</sub>
