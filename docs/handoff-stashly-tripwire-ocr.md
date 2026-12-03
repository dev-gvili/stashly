# active-memory handoff: Stashly — Tripwire + Hebrew OCR

**Handoff #1** · 2026-12-03 · Lineage: #1 (2026-12-03): built and shipped Tripwire (phases 1–6), replaced GLM-OCR with Tesseract, merged Paddle lines into the fallback, added an exact phone detector, measured and rejected language/script detection, closed tech-debt 103.

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** Stashly's local-AI features from `docs/local-ai-features.md`, starting with feature 1, Tripwire (scan a file's indexed text for sensitive data before sharing), plus reliable OCR of Hebrew + English scanned PDFs so Tripwire sees all the text.
- **Done looks like:** shipped to `main`, CI green, verified on the owner's real files in the browser (light/dark, 390 px and desktop for UI).
- **Context:** all AI runs in the browser (WebGPU / WASM); the repo's `CLAUDE.md` is binding.

## 2. About the user (as relevant to this work)
- Alon (Alon Gvili, git `alon gvili <poshil@outlook.co.il>`), solo owner/builder of Stashly; experienced TypeScript developer.
- Stack: React Router 8 (SSR), Express 5, Prisma 7 + PostgreSQL/pgvector, XState 5, Vite, pnpm 12, Vitest (node env), Playwright.
- Repo on the owner's machine: `X:\stashly` (Windows); dev server on port 80, signed-in account `usr_LVqcTP9vnfq3BrLUZ8pM_w`. GPU: GTX 1650.
- Writes short, blunt messages; often types-quotes a fragment of the previous reply as the answer.

## 3. Style & communication
- **Language:** English only, never Hebrew.
- **Tone:** direct, plain, no fluff.
- **Reply length:** short; results first, then numbers/tables when measured.
- **Formatting:** bullets and tables are fine; tables for measurements.
- **Working style:** propose a plan and wait for approval before 3+ file changes, schema, migrations, hooks, dependencies; measure on real data before deciding; act (commit + push) without asking once work is finished and verified.
- **Avoid:** guessing causes without evidence; synthetic benchmarks presented as real; repeating rejected ideas.

## 4. Hard rules (word for word)
1. "Always respond in English, never Hebrew" (stored preference).
2. The owner's personal data (passport-payment PDF: phone, ID, bank account, email) must never be copied into chat, code, tests, logs or commits; show it masked only; compare in the page and return yes/no.
3. "Leave the whole experiment uncommitted." (the other session's files: `app/.client/stashly-ai.ts`, `app/routes.ts`, `app/workers/stash.ai.ts`, `app/routes/api/dev-ai-timing.ts`, `app/routes/stash/ai-playground.tsx`, `app/workers/dev-decode-bench.worker.ts`, `docs/handoff-stashly-local-ai-ideas.md`). Stage files explicitly.
4. From `CLAUDE.md`: approval required before schema files, migrations, `.claude/hooks`, new dependencies; never restart the dev server; push UI only after browser verification; bug fixes go red test → green; conventional commits with a why-body.
5. "Im not going o start training a model for the hebrew, we do all or nothing language detaction based on the first page / batch / lines of text".
6. On OCR routing: "counting on the confidence score is wrong" (owner, 3 Dec) — resolved: the 0.89 rule is kept only as the "Paddle couldn't read this page" signal after every alternative was measured (see section 7).

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Said Prisma `migrate dev` runs `generate` | It doesn't in Prisma 7: run `migrate dev`, then `pnpm prisma generate`, then restart the dev server |
| 2 | Spiked the GLiNER model on CPU | "webgpu" — measure on WebGPU |
| 3 | Treated "real findings" as clear | Explain plainly: are the model's findings correct values in the document |
| 4 | Reported Tripwire done without checking phone numbers | Phone numbers are part of the sensitive set; they must be found |
| 5 | Proposed training a Hebrew script classifier | No training; all-or-nothing detection per document |

## 6. Decisions
| Decision | Why |
|---|---|
| GLiNER-PII edge, fp32 on WebGPU, quint8 on WASM fallback | owner chose "b" after measured spike |
| Scan invalidation: any write to an item's chunks deletes its scan in the same transaction | owner chose option (a) |
| New "Scan before sharing" switch (`aiShareScan`, default off) | owner's choice |
| Share dialog blocks sharing until "Share anyway"; exact-only checks when the switch is off; icon `WarningFillIcon` | owner's answers 1–3 |
| GLM-OCR deleted; Tesseract.js 7 (`heb`+`eng`) is the fallback | "delete this fucking model" — it crashed the GPU |
| Fallback merges Paddle lines ≥ 0.95 that Tesseract lacks | Tesseract dropped the phone and an ID; measured |
| Exact Israeli phone detector (detectors version 2) | owner's phone was missed |
| Keep Paddle → Tesseract (<0.89) + merge; close tech-debt 103 | every alternative measured worse (section 8) |
| Stop-hook rule: Tripwire paths run `tripwire` E2E spec | owner said "ok" |

## 7. Changed / rejected
- Page confidence as a *language* signal → kept only as "Paddle couldn't read this page".
- ❌ `onnx-community/language_detection-ONNX` (text model; Paddle output has no Hebrew letters to judge).
- ❌ Tesseract alone on every page, stock or `heb_rivok` (loses the phone line; slower on English).
- ❌ Paddle detector + Rivok `paddleocr-hebrew` recognizer (10–110 s a page on the GTX 1650).
- ❌ `tpendragon/ocr-runner-page-models` `script_crops.onnx` (misses Hebrew lines on English pages; confused by code pages).
- ❌ Training a per-line script classifier (owner refused).
- ❌ PaddleClas PULC language classifier (no Hebrew), Tesseract OSD (fails on lines), OCRia-nano router (restrictive licence), Surya (licence/size).
- ❌ `password` GLiNER label (fired on code identifiers).

## 8. Data & facts (exact)
| Item | Value |
|---|---|
| `main` head | `5ce2b6f` (CI run 47034077781 green) |
| Session commits | `95d6ac4`, `05f3777`, `5ae317e`, `0c3a247`, `ec97ada` (to `ec97ada`), `6d9bf1c` hook, `c2802cf` phone detector, `19589ff` OCR merge, `5ce2b6f` tech-debt 103 |
| GLiNER model | `knowledgator/gliner-pii-edge-v1.0` rev `9b7f39b0a2da971a5beea78d35f1539d4009c891`, Apache-2.0; fp32 181,078,966 bytes, quint8 45,820,894 bytes |
| Tripwire thresholds | `TRIPWIRE_THRESHOLD` 0.5; national ID floor 0.65; `SENSITIVE_SCAN_MAX_CHUNKS` 400; `SENSITIVE_FINDINGS_MAX` 2000 |
| OCR constants | `PADDLE_FALLBACK_BELOW` 0.89; `PADDLE_KEEP_LINE_CONFIDENCE` 0.95; `PADDLE_MAX_PIXELS` 2_000_000; `OCR_MAX_PAGES` 15 |
| `SENSITIVE_DETECTORS_VERSION` | 2 |
| Test item (owner's passport-payment PDF) | `item_xU_pM7Ptmg5TQEiVF9FG9Q` in folder `item_xRxd_m9x1-sPuqKlYB-iKQ`; stored text predates the merge (no phone) |

Measurements, 3 Dec, GTX 1650, warm:
| Setup | English audit s/page | English precision | Passport keeps phone/ID/bank/email |
|---|---|---|---|
| Today (Paddle → Tesseract + merge) | 1.2 | 95.4% | all ✓ |
| Tesseract `heb`+`eng` | 1.7 | 94.5% | phone ✗ |
| Tesseract `heb_rivok` | 1.8 | 95.0% | phone ✗ |
| Paddle det + Rivok CTC (unbatched / batched GPU) | 8.0 / 10.6 | 94.8% | all ✓ |
| Rivok 8-bit, GPU / CPU | 110 / 91 (passport) | — | — |
| `script_crops.onnx` | 0.05–0.12 GPU, ~1 CPU | — | Hebrew shares 0.20 / 0.29; missed drawn Hebrew lines |

## 9. People, terms & names
- **People:** Alon — owner. Another Claude session — owns the uncommitted AI experiment files.
- **Terms:** "Tripwire" = scan-before-share feature; "Lego parts" / registry = `app/ai/` feature registry (`defineAiFeature`, `selectFeatures`, `manualFeatures`, `shareFeatures`); "real findings" = model findings that are true values.
- **Names in use:** `app/utils/sensitive-detectors.ts`, `app/utils/gliner.ts`, `app/workers/tripwire.worker.ts` / `tripwire.ai.ts`, `app/ai/features/tripwire/` (`run.ts`, `api.ts`, `index.ts`), `app/hooks/useTripwireScan.ts`, `app/components/core-components/tripwire-panel.tsx`, `share-dialog.tsx`, `app/.server/sensitivity-actions.ts`, `prisma/models/sensitive.prisma`, `app/utils/thumbnail-ocr.ts` (`streamOcrPdf`), `app/utils/paddle-ocr.ts` (`linesMissingFrom`), `app/workers/paddle-ocr.worker.ts` (`readLines`), `app/workers/tesseract-ocr.ai.ts`, `docs/tech-debt.md` item 103 (closed), `.claude/skills/stashly-ai-inference/SKILL.md`.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Tripwire phases 1–6 | final | `main` | 3 E2E tests pass in CI |
| Phone detector | final | `c2802cf` | 05X/07X bare or grouped, landlines with separator, +972 |
| OCR fallback merge | final | `19589ff` | verified on owner's PDF |
| Tech-debt 103 | closed | `5ce2b6f` | remaining gap: Hebrew line on a page Paddle reads well |
| Stored text of test PDF | stale | dev DB | owner must re-upload to see the phone in Tripwire |
| Share dialog at 390 px | pre-existing bug | `share-dialog.tsx` | fields overflow; not started |

Push path used: bundle on the owner's machine → stage → fetch in a cloud clone → `git push origin <ref>:main` → wait for CI → `git update-ref refs/remotes/origin/main <sha>` on the machine.

## 11. Next steps
1. **Next action:** owner re-uploads the passport-payment PDF; confirm the share dialog shows the phone finding (masked) alongside ID, bank account and email.
2. Optional: switch Tesseract to `heb_rivok` (`tesseract-ocr.ai.ts`), measure on the PDF.
3. Optional: fix the share dialog overflow at 390 px; scan scanned PDFs again after OCR finishes.
4. Next feature from `docs/local-ai-features.md` when the owner asks.

## 12. Open questions ⚠️
- Switch Tesseract to `heb_rivok`? (yes / no — unmeasured on Hebrew quality)
- Which local-AI feature comes after Tripwire? (owner's call)

## 13. Re-attach checklist
- [ ] `CLAUDE.md` and `docs/local-ai-features.md` are in the repo; connect the `X:\stashly` folder so the new chat can read them.
- [ ] The passport PDF stays in Stashly; never attach it to chat.

---
<sub>Audit: 13/13 sections · 6 rules · 5 corrections · 30 data points · secrets removed: none found · generated by active-memory</sub>
