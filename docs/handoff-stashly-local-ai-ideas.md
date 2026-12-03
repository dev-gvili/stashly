# active-memory handoff: Stashly future Local-AI features report

**Handoff #1** · 2026-12-02 · Lineage: #1 (2026-12-02): user asked for a 12-idea Local-AI feature report; research task ran and the report was delivered in chat

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** A detailed report of future on-device ("local AI") features for Stashly, 12 ideas in total: 4 Easy, 4 Advanced, 4 Complex.
- **Done looks like:** Every idea has: name, real-world use case, models needed, cost, implementation overview, description, and a UI prototype screenshot or illustration. The user said "make me proud".
- **Why it matters / context:** Stashly is a solo-built file-management app. All AI inference runs in the browser on WebGPU. Privacy-first, zero-marginal-cost inference is the intended moat.

## 2. About the user (as relevant to this work)
- Alon (Alon Gvili), solo designer, builder and owner of Stashly. Expert TypeScript developer, not a beginner. Most coding is for Stashly. Based in Israel (Asia/Jerusalem).
- Stashly stack: React Router 8 (framework mode, SSR) + Vite, Express 5, Prisma + PostgreSQL (pgvector, HNSW), XState 5, Tailwind 4 + shadcn/ui, Tigris (S3-compatible, per-user private buckets) on Fly.io, Stripe, better-auth.
- Existing Local AI (do not re-propose): hybrid search (trigram + pgvector, RRF, chunked passages, evidence cards), PDF OCR (GLM-OCR q4f16), saliency thumbnails, Whisper transcription, small LLM (tiny-aya-global 3.35B) for transcript correction, image captioning (being refactored).
- In progress: refactor of the AI pipeline into plug-and-play "features" (registry; each feature runs on upload/backfill and on demand from an item-panel button, without re-fetching from S3).
- Hardware reference: GTX 1650 (4 GB VRAM) with a multi-adapter `WebGPUDeviceManager` and crash recovery.
- Design language: greyscale "Ink" palette, indigo primary, Share Tech Mono, radius 0.75rem, glass/elevated/inset surfaces.

## 3. Style & communication
- **Language:** English.
- **Tone:** Expert-to-expert, concrete and specific, TypeScript-fluent. The user asked for bold, "outside the box" thinking.
- **Reply length:** Short for chat replies; the report itself is long and detailed.
- **Formatting:** Tables for comparisons, short TypeScript sketches only where they clarify.
- **Working style:** Act first, explain second (project CLAUDE.md). For changes touching 3+ files, give a short numbered plan and wait for approval.
- **Avoid:** Fabricated or placeholder values (Data Honesty rule); non-commercial-licence models; generic ideas such as plain auto-tagging.

## 4. Hard rules (word for word)
1. "Create a detailed report with ideas on what future local ai features can be add to the app, split them into 3 categories easy, advanced and complex." (user's request)
2. "for every idea add a real world use case, the models needed, the cost, implementation overview, description, name, ui prototype screenshot or illustration." (user's request)
3. "Give me total of 12 ideas, 4 in every category" (user's request)
4. All inference stays client-side on WebGPU; no server-side AI and no cloud fallback.
5. Project CLAUDE.md: "Never add or install a new dependency … without asking first."
6. Project CLAUDE.md Data Honesty: never display fabricated or placeholder values; omit the field or label it unavailable.
7. Do not delete legacy files until the user has verified everything works and approved the deletion.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| – | None recorded in this chat. | – |

## 6. Decisions
| Decision | Why |
|---|---|
| 12 ideas, 4 per tier, ordered as a roadmap | User's request |
| Ideas must be feasible on a 4 GB GPU in the browser | Stashly's reference hardware is a GTX 1650 |
| Models must be commercially usable (Apache-2.0 / MIT / CC BY with attribution) | Stashly aims at an OSS and commercial release |
| Deliver as a polished report, not a plain chat reply | Research brief given to the research task |

## 7. Changed / rejected
- ❌ jina-clip-v2 (CC BY-NC 4.0), RMBG-1.4 (non-commercial), InsightFace buffalo_l/antelopev2 (non-commercial), EdgeFace (CC BY-NC-SA), AuraFace's bundled SCRFD/landmark files (non-commercial), Xenova/wavlm-base-plus-sv (CC BY-SA, only if share-alike is unwanted). Rejected because of licence.
- ❌ Kokoro for Hebrew: no Hebrew support, so the Echo button is hidden for `he` documents.
- Not proposed because already built: plain embeddings and hybrid search, OCR, Whisper, captioning, saliency crops.

## 8. Data & facts (exact)
Report title: "Future Local-AI Features for Stashly: 12 On-Device Ideas, Easy to Moonshot". Source: research task `wf-68c04acb-b141-8cf0-a26b-01507aa44fe4`.

| # | Feature | Tier | Effort | Core models | VRAM (est.) | First-run download |
|---|---|---|---|---|---|---|
| 1 | Tripwire (pre-share leak gate) | Easy | 3–4 d | `knowledgator/gliner-pii-edge-v1.0` (~49 MB) / `gliner-pii-small-v1.0` (~86 MB), BlazeFace; Hebrew opt-in `onnx-community/gliner_multi_pii-v1` (~365 MB) | <300 MB | ~50–90 MB |
| 2 | Echo (render docs to audio once) | Easy | 3–5 d | `onnx-community/Kokoro-82M-v1.0-ONNX` via `kokoro-js` (fp32 recommended on WebGPU) | ~350 MB | 88–310 MB |
| 3 | Earmark (search sounds) | Easy | 4–5 d | `Xenova/clap-htsat-unfused` (q8 ~160 MB, 48 kHz) | ~500 MB | ~160 MB |
| 4 | Parallax (depth-aware photos) | Easy | 3–4 d | `onnx-community/depth-anything-v2-small` (~27 MB) + `Xenova/modnet` (6.6 MB) | <250 MB | ~34 MB |
| 5 | One Space (one multimodal index) | Advanced | 2–3 wk | `onnx-community/embeddinggemma-2-ONNX` (text ~175 MB, +vision 109 MB, +audio 189 MB at q4); alt `onnx-community/siglip2-base-patch16-224-ONNX` | ~0.7–1 GB | ~175–473 MB |
| 6 | Who Said What (library-wide voiceprints) | Advanced | 2 wk | `onnx-community/pyannote-segmentation-3.0` (MIT) + `onnx-community/wespeaker-voxceleb-resnet34-LM` (CC BY 4.0) | <300 MB | ~34 MB |
| 7 | Ledger (receipts to verified rows) | Advanced | 2–3 wk | `onnx-community/Qwen3.5-0.8B-ONNX` (→ `Qwen3.5-2B-ONNX`); text fallback `Qwen3-0.6B-ONNX` | ~1–2 GB | ~0.5–1.5 GB |
| 8 | Redline (semantic version diff) | Advanced | 1.5–2 wk | existing embeddings + tiny-aya; optional `Qwen3-Reranker-0.6B-ONNX` | reuses | 0 |
| 9 | Witness (cited chat that self-audits) | Complex | 4–6 wk | `Qwen3-Reranker-0.6B-ONNX` + `Qwen3.5-2B-ONNX` / `Qwen3-4B-ONNX` | ~2.5–3 GB peak | ~1.5–2.5 GB |
| 10 | Blackout (cross-modal verified redaction) | Complex | 5–8 wk | GLiNER-PII + YuNet (`opencv/face_detection_yunet`, MIT) / BlazeFace + Whisper | ~1 GB | ~100–400 MB |
| 11 | Kin (face + voice + name identity) | Complex | 6–10 wk | YuNet/BlazeFace + `opencv/face_recognition_sface` (opt-in `fal/AuraFace-v1` glintr100) + #6 + GLiNER | ~0.5–1.2 GB | ~50–300 MB |
| 12 | Librarian (idle-GPU organiser, approve and undo) | Complex | 6–10 wk | `Qwen3-4B-ONNX` / `Qwen3-0.6B-ONNX`, alt `granite-4.0-350m-ONNX-web` + One Space | ~2–3 GB | ~0.4–2.5 GB |

- Dependencies: 5 → 9, 11, 12 · 6 → 11 · 1 → 10, 11 · 7 → 12 · 3 may later fold into 5.
- Roadmap: Phase 0 Foundations (~1 wk: VRAM-budget scheduler on `ai-queue.ts`, OPFS model cache, AI Lab settings page, `DerivedArtifact` table). Phase 1 Easy (~3 wk, order Tripwire, Parallax, Echo, Earmark). Phase 2 Advanced (~7–9 wk, order One Space, Who Said What, Ledger, Redline). Phase 3 Complex (order Witness, Blackout, Kin, Librarian).
- Key sizing numbers: VRAM budget ≈ 3,000 MB on a 4 GB card. Vector sizes: `halfvec(768)` = 1,536 B, `halfvec(256)` = 512 B, `halfvec(128)` = 256 B. One Space at 256-d for 100k files × 10 vectors ≈ 0.5 GB plus HNSW overhead. Depth maps ≈ 20–40 KB per photo (≈ 3 GB per 100k photos). Earmark ≈ 0.7 MB per audio hour at `halfvec(512)`.
- Cloud cost comparison (illustrative 100k-file library): OCR ≈ $300; structured extraction ≈ $6,000; image labels ≈ $58.50; transcription ≈ $720 ($360 mini); embeddings ≈ $10. Total ≈ $7,090 against $0 local inference.
- Pricing used: Google Enterprise Document OCR $1.50/1,000 pages; Form Parser / Custom Extractor $30/1,000 pages; `gpt-4o-transcribe` $0.006/min; `text-embedding-3-small` $0.02/1M tokens; Cloud Vision labels $1.50/1,000.
- Capability tiers: T0 no WebGPU (WASM, models under 100 MB, other jobs deferred), T1 ≤4 GB, T2 6–8 GB, T3 ≥12 GB.
- Caveats from the report: Qwen3.5-0.8B prefill benchmark of 16,031 ms for 110 tokens against 536 ms for Qwen3-0.6B (benchmark before committing); Kokoro fp16 NaN issues on WebGPU; Firefox on Linux/Android not yet stable; SFace training-data provenance is an open question (opencv_zoo issue #313).

## 9. People, terms & names
- **People:** Alon / Alon Gvili: the user, solo owner of Stashly.
- **Terms & nicknames:** "Lego parts" / "feature" = a decoupled AI pipeline module (the user prefers "feature" over "step"). "Local AI" = on-device WebGPU inference. "Data Honesty" = never show fabricated values. "Ink" = the greyscale design system.
- **Names in use:** `app/workers/ai-queue.ts`, `WebGPUDeviceManager`, `DerivedArtifact`, `halfvec`, AI Lab; feature names Tripwire, Echo, Earmark, Parallax, One Space, Who Said What, Ledger, Redline, Witness, Blackout, Kin, Librarian; research task id `wf-68c04acb-b141-8cf0-a26b-01507aa44fe4`.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| 12-idea report | Draft delivered in chat (user can see it) | Research task `wf-68c04acb-b141-8cf0-a26b-01507aa44fe4` | Not saved as a doc, artifact or file. Model IDs, sizes and licences come from the research task and are not independently verified. |
| UI prototypes for all 12 ideas | Drafted as inline HTML/CSS snippets in the report | Same | Not yet rendered or published as visuals; they share one "Ink" mockup stylesheet. |
| Foundations (registry contract, VRAM scheduler, OPFS cache, AI Lab) | Proposed only | Report "Foundations" section | Nothing built. |
| Report written to project docs or memory | Not done | – | – |

## 11. Next steps
1. **Next action:** Turn the report into a shareable deliverable with all 12 UI prototypes actually rendered (Docs artifact, or an HTML artifact if rendered mockups are preferred), then give the user the link plus a one-line summary.
2. Spot-check the model IDs, sizes and licences of the riskiest claims (EmbeddingGemma 2, Qwen3.5 ONNX, the GLiNER-PII licences) on Hugging Face before the user commits to them.
3. Offer to scope the first build: the Foundations phase plus Tripwire, mapped onto the feature registry refactor.

## 12. Open questions ⚠️
- Preferred final format: Docs artifact (editable report), standalone HTML with rendered prototypes, or both? Default if unanswered: Docs artifact with rendered prototype images/embeds.
- Should the report or its summary be saved to the Stashly Project docs (for example a `docs/` or `TASKS.md` entry)? Not requested yet.

## 13. Re-attach checklist
- [ ] Nothing to attach. The full report text lives in research task `wf-68c04acb-b141-8cf0-a26b-01507aa44fe4`; if it is not retrievable in the new chat, ask the user to paste it.

---
<sub>Audit: 13/13 sections · 7 rules · 0 corrections · 40+ data points · secrets removed: none found · generated by active-memory</sub>
