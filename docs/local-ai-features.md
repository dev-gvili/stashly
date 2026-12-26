# Future Local-AI Features for Stashly: 20 On-Device Ideas, Easy to Moonshot

*2026-12-02, eight ideas added 2026-12-12 · Alon Gvili*

The best path is to build 12 features in three tiers. Four quick wins come first: **Tripwire, Echo, Earmark, Parallax**. They make the case for what only a local model can do. Then **One Space**, a single multimodal embedding index built on the Apache-2.0 `onnx-community/embeddinggemma-2-ONNX`, which the later work depends on. On top of that sit four moonshots: **Witness, Blackout, Kin, Librarian**. Google and Dropbox can't easily copy these, because each one means running AI over files users would never send to a cloud model.

A second pass (12 Dec 2026) adds eight more on the same platform: three Advanced (**Chronicle, Rosetta, Duplicate Radar**), three Complex (**Watchtower, Vault Script, Sentinel**) and a new Moonshot tier (**Foundry, Swarm**). They also appear on the roadmap page in the app (`/:me/stash/ai/roadmap`), which reads the same catalogue (`app/ai/roadmap/features.ts`).

> **What exists, checked 25 Dec 2026.** This file is a plan. Only the parts listed here are in the code:
>
> - **Foundations:** built, with the differences noted in that section.
> - **1 Tripwire:** built for text. Faces, the `sensitivity` facet and Blackout's redaction are not.
> - **2 Echo:** built, with sentence highlighting instead of word highlighting.
> - **3 Earmark:** built.
> - **4 Parallax:** part built. The depth map, the 2.5D effect in the viewer and the gallery's sway exist. The focus-pull slider, the subject cutout and depth-guided crops do not.
> - **15 Duplicate Radar:** only an ordinary page for exact copies exists (`/:me/stash/storage/duplicates`: same name and size, then a hash comparison). Nothing perceptual or semantic.
> - **5–14 and 16–20:** ideas only, no code.
>
> Two things the ideas call "existing" are not: speech transcription (Whisper) and the text model run only on the `/:me/stash/demo` page and save nothing, and GLM-OCR was removed on 2 Dec 2026 (OCR text now comes from PaddleOCR and Tesseract). The pictures are prototypes drawn before anything was built; the shipped screens look different.

## TL;DR

- **The moat is privacy, not compute cost.** Cloud embeddings are cheap ($0.02 per 1M tokens for OpenAI `text-embedding-3-small`) [1]. Cloud transcription ($0.006/min) [2] and structured document extraction ($30 per 1,000 pages on Google Form Parser) [3] are not. What a cloud provider can't offer at any price is "the AI never saw your ID card, payslip or family video." Every idea below leans on that.
- **2026 is the right moment.** Transformers.js v4 ships a C++ WebGPU runtime, tested across about 200 supported model architectures. WebGPU is on by default in Chrome/Edge, Firefox and Safari 26. Apache/MIT models now cover every modality Stashly stores: SigLIP 2, EmbeddingGemma 2, Qwen3.5-VL-class models, GLiNER-PII, pyannote, Kokoro, Depth Anything V2.
- **Build order:** Foundations (VRAM-budgeted ai-queue, OPFS model cache, AI Lab) → 4 Easy features (about 3 weeks in total) → One Space and Who Said What (they unlock everything else) → Ledger and Redline → the four Complex features. Avoid the non-commercial models that are tempting but unusable for an OSS product: jina-clip-v2, RMBG-1.4, InsightFace buffalo_l, EdgeFace [4][5][6].

> **Status of the figures.** Model IDs, sizes, licences and VRAM numbers come from the research task and model cards. They are not independently verified. Pin revisions and measure on the GTX 1650 before quoting any of them in product copy. VRAM figures are engineering estimates.

---

## Executive summary

**Thesis: private, zero-marginal-cost on-device intelligence as Stashly's moat.** Dropbox Dash is built into Dropbox [7], and its search relies on third-party APIs. Each of those calls is a per-file cost and a privacy disclosure. Stashly turns this around: the user's GPU does the work, the host stores only derived data, and the most sensitive files (IDs, medical, legal, family media) get the *most* AI rather than the least.

### Summary table

| # | Feature | Tier | Effort (solo) | Core models | VRAM (est.) | First-run download |
|---|---|---|---|---|---|---|
| 1 | Tripwire: pre-share leak gate | Easy | 3–4 d | Shipped: GLiNER PII Edge + exact detectors | ~610 MB (measured) | ~185 MB (WebGPU) or ~49 MB (WASM) |
| 2 | Echo: listen to any doc, render once | Easy | 3–5 d | Shipped: BlueV3 + RenikudPlus + eSpeak NG | ~570 MB (measured) | 388 MB (+312 MB once for Hebrew) |
| 3 | Earmark: search sounds, not words | Easy | 4–5 d | Shipped: CLAP HTSAT-unfused + OPUS-MT for Hebrew queries | 77 MB of GPU buffers (measured) | ~187 MB (+~367 MB once for Hebrew queries) |
| 4 | Parallax: living, depth-aware photos | Easy | 3–4 d | Shipped: Depth Anything V3 Mono Large | ~680 MB (measured) | 352 MB |
| 5 | One Space: one index for every modality | Advanced | 2–3 wk | EmbeddingGemma 2 (text+vision+audio) | ~0.7–1 GB | ~175–473 MB |
| 6 | Who Said What: library-wide voiceprints | Advanced | 2 wk | pyannote-seg-3.0 + WeSpeaker | <300 MB | ~34 MB |
| 7 | Ledger: receipts → verified rows | Advanced | 2–3 wk | Qwen3.5-0.8B (→2B) VLM | ~1–2 GB | ~0.5–1.5 GB |
| 8 | Redline: semantic version diff | Advanced | 1.5–2 wk | existing embeddings + local LLM | reuses | 0 (reuse) |
| 9 | Witness: cited chat that self-audits | Complex | 4–6 wk | Qwen3-Reranker-0.6B + Qwen3.5-2B/Qwen3-4B | ~2.5–3 GB peak | ~1.5–2.5 GB |
| 10 | Blackout: cross-modal redaction | Complex | 5–8 wk | GLiNER + YuNet/BlazeFace + Whisper | ~1 GB | ~100–400 MB |
| 11 | Kin: one identity across face, voice, name | Complex | 6–10 wk | YuNet + SFace/AuraFace + #6 + GLiNER | ~0.5–1.2 GB | ~50–300 MB |
| 12 | Librarian: idle-GPU organiser agent | Complex | 6–10 wk | Qwen3-4B / Qwen3-0.6B + One Space | ~2–3 GB | ~0.4–2.5 GB |
| 13 | Chronicle: temporal timeline & expiry radar | Advanced | 2 wk | Date/duration parser + Qwen3-0.6B / Qwen3.5-0.8B | ~0.5–1 GB | 0–500 MB |
| 14 | Rosetta: on-device bilingual overlay & subtitle translator | Advanced | 2–3 wk | Qwen3-1.7B / Qwen3-0.6B + optional OPUS-MT pairs | ~0.5–1.4 GB | ~70 MB–1.1 GB |
| 15 | Duplicate Radar: exact, perceptual & semantic deduplication | Advanced | 1.5–2 wk | One Space vectors + Canvas pHash + Laplacian sharpness | reuses (~420 MB fallback) | 0 MB (or ~150 MB) |
| 16 | Watchtower: local knowledge graph & contradiction detector | Complex | 5–7 wk | GLiNER + Qwen3.5-2B/Qwen3-4B + Qwen3-Reranker-0.6B | ~2–3 GB peak (swapped) | 0 MB (reuses #1, #7, #9) |
| 17 | Vault Script: visual & audio storyboard editor for raw footage | Complex | 6–9 wk | Silero VAD + #3 CLAP + #5 One Space + #6 + WebCodecs | ~0.7–1.2 GB | ~2 MB (reuses #3, #5, #6) |
| 18 | Sentinel: zero-knowledge encrypted search & vaults | Complex | 6–10 wk | EmbeddingGemma 2 (int8 MRL-128) + WebCrypto + OPFS Shards | ~0.7–1 GB | 0 MB (reuses #5, #9) |
| 19 | Foundry: personal idle-GPU retrieval & LoRA adapter | Moonshot | 3–4 mo | Contrastive Projection Adapter (T1) / Qwen3-0.6B LoRA (T2+) | <50 MB (T1) / ~3 GB (T2+) | 0–400 MB |
| 20 | Swarm: peer-to-peer WebRTC compute & encrypted vault mesh | Moonshot | 3–5 mo | E2EE WebRTC DataChannels + PeerWorkerTransport on ai-queue.ts | Host-tier dependent | 0 MB (shared runtime) |

### Roadmap and dependencies

1. **Phase 0, Foundations (≈1 week):** VRAM budget scheduler, OPFS cache, AI Lab, DerivedArtifact table.
2. **Phase 1, Easy (≈3 weeks):** Tripwire → Parallax → Echo → Earmark. Each one ships on its own.
3. **Phase 2, Advanced (≈7–9 weeks):** One Space first (it is the backbone for 9, 11 and 12), then Who Said What (needed by 11), then Ledger (its schemas feed 12), then Redline.
4. **Phase 3, Complex:** Witness (needs 5) → Blackout (generalises 1) → Kin (needs 6 + faces + GLiNER from 1) → Librarian (needs 5, 7 and the plan/undo engine).
5. **Added 12 Dec, Advanced:** Duplicate Radar (needs 5, uses 4) → Chronicle (needs 7) → Rosetta (needs 6). Each can follow its dependency in Phase 2.
6. **Added 12 Dec, Complex:** Watchtower (needs 1, 5, 7, 9, 13) → Vault Script (needs 3, 5, 6) → Sentinel (needs 1, 5, 9).
7. **Phase 4, Moonshot:** Foundry (needs 5, 7, 11, 12) and Swarm (needs 5, 9, 14, 18). Both are research projects as much as features.

Dependencies: 5 → 9, 11, 12, 15, 16, 17, 18, 19, 20 · 6 → 11, 14, 17 · 1 → 10, 11, 16, 18 · 7 → 12, 13, 16, 19 · 9 → 16, 18, 20 · 3 → 17 · 4 → 15 · 11, 12 → 19 · 13 → 16 · 14, 18 → 20 · 3 may later fold into 5.

---

## Foundations: the shared platform that makes all 20 cheap

> **Built on 8 Dec 2026.** The text below is the original proposal; the `stashly-ai-inference` skill describes what exists. Decided differently:
>
> - Models are in Cache Storage, not OPFS. Their SHA-256 is checked before they are stored.
> - The browser doesn't report graphics memory, so the person chooses it (default 4 GB). An integrated GPU shares system memory, so there the default is a quarter of the device's memory, up to the same 3,000 MB budget.
> - `DerivedArtifact` has no file version, device tier or result JSON.
> - No COOP/COEP headers, so WASM stays single-threaded.
> - No "use larger model" switch. OCR was the one candidate: the medium models gave 98.2% word precision against 97.8%, took about three times as long and are 139 MB instead of 31 MB.

**1. Feature registry contract.** Each feature declares its triggers, inputs, VRAM cost and output sinks, so the queue can schedule it and the item panel can render its button with no special-case code.

```ts
type Modality = 'image'|'pdf'|'audio'|'video'|'text'|'code';
interface AIFeature<I, O> {
  id: string;                       // 'tripwire'
  accepts: Modality[];
  triggers: ('upload'|'backfill'|'on-demand'|'on-share'|'idle')[];
  models: { id: string; dtype: 'q4'|'q4f16'|'q8'|'fp16'|'fp32'; vramMB: number; bytes: number }[];
  priority: (ctx: JobCtx) => number;     // on-demand > on-share > upload > backfill > idle
  run(input: I, rt: Runtime, signal: AbortSignal): Promise<O>;
  sink(out: O): Promise<Sinks>;          // DB rows, pgvector rows, facets, S3 renditions
  fallback?: 'wasm'|'defer'|'hide';
}
```

**2. VRAM budget scheduler on `ai-queue.ts`.** The queue admits a job only if the resident set of loaded models plus the job's `vramMB` fits within the budget. That is about 3,000 MB on a 4 GB card, since browser and compositor overhead eat the rest. Otherwise it evicts least-recently-used pipelines first. Eviction must call the model's `dispose()`: resetting a cached pipeline reference does not free the underlying ONNX Runtime sessions. Wire `device.lost` into the existing `WebGPUDeviceManager` so it re-queues and drops to the next dtype down.

**3. Model cache.** Store models in OPFS keyed by `{repo, revision, dtype}`, call `navigator.storage.persist()`, and verify SHA-256 the way privacy-focused GLiNER apps pin revisions [8]. The Transformers.js 4 `ModelRegistry` API lets dtype selection be computed at runtime instead of hard-coded. Serve weights straight from the HF CDN, which costs the host $0 in egress, with an optional Tigris mirror for pinning.

**4. Capability detection.** Read `navigator.gpu.requestAdapter()`, `adapter.features.has('shader-f16')` (q4f16 vs q4), and `adapter.limits.maxBufferSize`, then sort the device into a tier: *T0 no WebGPU*, *T1 ≤4 GB*, *T2 6–8 GB*, *T3 ≥12 GB*. Without WebGPU, only models under 100 MB run on WASM. Everything else is **deferred, not faked**: jobs sit in the user's server-side queue until any signed-in WebGPU desktop picks them up ("your laptop processed 312 files overnight"). Multi-threaded WASM needs `crossOriginIsolated` (COOP/COEP) for SharedArrayBuffer [9].

**5. Derived-data convention.** A single `DerivedArtifact` table holds `{fileId, fileVersionId, featureId, modelId, modelRev, dtype, schemaVersion, deviceTier, createdAt, s3Key?, json?}`. Every value in the UI traces back to a model and revision, which is the project's Data Honesty rule. Bumping `schemaVersion` triggers a selective backfill.

**6. AI Lab (settings page).** Per-feature toggles, per-model disk usage with an evict button, the detected tier, a per-feature "use larger model" switch, a privacy statement ("inference ran on: this device · GPU: NVIDIA GTX 1650"), and anonymous counters for degraded or failed runs (feature, tier, error class; never content).

### WebGPU reality, December 2026

- **Desktop:** Chrome 113+ (Android since 121), Edge, Firefox, and Safari 26 on macOS/iOS/iPadOS/visionOS. Firefox shipped it in 141 on Windows, added macOS Tahoe on Apple silicon in 145, and extended it to all supported macOS versions on Apple silicon in 147 [10]. As of August 2026, Firefox on Linux and Android was limited to pre-release builds.
- **Mobile:** treat it as a viewer of derived data. Run only tiny models on-device (BlazeFace at ~230 KB, MODNet at 6.6 MB) and defer the rest.
- **Honest 4 GB limits:** one decoder LLM of about 2B parameters at q4 *or* a stack of encoders at once, never both. Expect 1–3 s model swap costs. Watch for fp16 numerical quirks: Kokoro's maintainers recommend fp32 on WebGPU, and a patched fp16 build exists because of NaNs and crackles [11][12]. Qwen3.5's hybrid recurrent layers needed new WebGPU contrib kernels. In the sokuji project's issue #306, a 110-token prompt took 16,031 ms to prefill on Qwen3.5-0.8B against 536 ms on Qwen3-0.6B. Benchmark before you commit.

---

## EASY: four quick wins (1–5 days each)

### 1. Tripwire: the share dialog that reads before you send

**Category / effort:** Easy · 3–4 days.

**Description.** When the user opens *Share* or *Create link*, Tripwire scans the file's existing OCR text, transcript or code, plus image pixels, and shows an **exposure manifest** before the link exists: "This link exposes 1 Israeli ID number, 2 faces, 1 AWS secret key (high entropy), 1 IBAN." One click either opens Blackout (#10) or shares anyway with an audit note. Generic auto-tagging labels files nobody asked about. Tripwire acts at the single moment that matters, the moment data leaves. It only works because the scan is local: a cloud DLP scan would itself be the leak.

**Use case.** A freelance accountant shares a "Q3 docs" folder with a new client and doesn't notice that a scanned payslip carries another client's ID number. Tripwire catches it in the dialog.

**Models.**

- Shipped (2 Dec 2026): `knowledgator/gliner-pii-edge-v1.0` (Apache-2.0, commit `9b7f39b0`), fp32 on WebGPU (181,078,966 bytes, ~610 MB measured on a GTX 1650) and quint8 on WASM (45,820,894 bytes) after any WebGPU failure, plus exact detectors for cards, Israeli IDs, IBANs, Israeli phones and credentials. About 850 ms per 1,500-character chunk on WebGPU. Files are scanned when shared, never after an upload (owner, 13 Dec 2026). The small model and BlazeFace below are not built.
- `knowledgator/gliner-pii-edge-v1.0` (~49 MB quint8) as the default, `knowledgator/gliner-pii-small-v1.0` (~86 MB quint8) on T2+. Their cards advertise 60+ predefined PII categories and FP16/UINT8 ONNX [13][14]. Confirm the licence on each card before shipping.
- For Hebrew and other languages, `onnx-community/gliner_multi_pii-v1` (Apache-2.0, ~365 MB uint8) as an opt-in [8][14].
- Runtime: **GLiNER.js** (`npm i gliner`) on ONNX Runtime Web with `executionProvider: "webgpu"` [15]. It is not a Transformers.js pipeline.
- Faces: MediaPipe **BlazeFace short-range** (~230 KB, Apache-2.0) [16] via `@mediapipe/tasks-vision`.
- Deterministic detectors, which are cheaper and exact: regexes for cloud keys and JWTs, Shannon entropy, Luhn for cards, the Teudat Zehut check digit, IBAN mod-97.

**Cost.** Host: about 200 B per finding row, effectively $0. User: ~50–90 MB once; around 100–300 ms per page of text on WebGPU (estimate). Dev: 3–4 days.

**Implementation.** *As built, 13 Dec 2026; the original plan had an upload trigger, a 4 s budget and a `shareMachine`, none of which were built.* The share dialog runs Tripwire through `useTripwireScan`, which calls `runTripwire` itself:

- If the item has a stored scan, it is shown without scanning again, unless it is out of date (`needsRescan`): older exact detectors made it, or "Scan before sharing" is on and the stored scan ran no model or is `partial`. A file whose text is truncated never completes, so with the switch on it is read again on every open (accepted, owner, 19 Dec 2026).
- Otherwise the exact detectors' findings show at once. With "Scan before sharing" on, GLiNER then reads the text chunk by chunk at `interactive` priority, with progress ("3/15").
- There is no time budget. Closing the dialog stops the scan, which saves what it has as `partial`.
- There is never a fake "clean": no stored scan means "not scanned yet".

The registry feature declares `share.run`, but nothing calls it yet (`shareFeatures` is planned, not wired). There is no idle backfill: Tripwire scans only at share time, so the dialog is the only place a stored scan is brought up to date (owner, 13 Dec; backfill removed 19 Dec 2026). Storage is `SensitiveScan` with its `SensitiveFinding` rows (`app/.server/sensitivity-actions.ts`): offsets into the indexed text, never the value. Every write to an item's chunks drops its scan, and a save whose text changed meanwhile is refused with a 409. The `sensitivity:high|medium` facet and image pixels (faces) are not built: the shipped scan finds no faces, so the "2 faces" in the example above is not something it reports.

```ts
const findings = await gliner.inference({ texts: chunks, entities: ['person','id number','credit card','iban','email','phone','address'], threshold: 0.5 });
```

**UI prototype.**

![Tripwire prototype](images/local-ai-features/proto-01-tripwire.png)

---

### 2. Echo: render any document to audio once, listen anywhere

**Category / effort:** Easy · 3–5 days.

**Description.** "Listen" turns a PDF, Markdown note or OCR'd scan into narrated audio with word-level highlighting in the reader. The new part is that the audio is saved as a **derived Opus rendition** in the user's bucket. The desktop GPU renders it once, and the user listens on a phone, offline, without any model there. It works like a private podcast feed of your own documents.

**Use case.** A law student queues 30 pages of case PDFs on her desktop at night and listens on the bus the next morning, following the highlighted words when she opens the file.

**Models.** `onnx-community/Kokoro-82M-v1.0-ONNX` (82M params, Apache-2.0) via `kokoro-js` [12]. q8 is ~88 MB; fp32 is ~310 MB, and the kokoro-js README recommends fp32 on WebGPU. Voices are ~510 KB each [12][17]. Languages: en, es, fr, hi, it, pt, ja, zh [18]. **Kokoro has no Hebrew**, so the button is hidden for `he` documents rather than producing bad audio. A Hebrew TTS can be added later in the same slot.

**Shipped instead (7–8 Dec 2026, owner's choice after a spike).** Echo does not use Kokoro: its fp16 graphs gave NaN audio on the GTX 1650, fp32 ran at 2.6× real time against 4–6× for the replacement, and it has no Hebrew. It runs `notmax123/BlueV3-onnx` v3.0.1 (commit `e9fbcd9`) in fp32 on WebGPU: MIT, vocoder BigScience OpenRAIL-M, voices Noa and Adam trained on LibriTTS-R (CC BY 4.0), 388 MB, ~570 MB measured. Hebrew pronunciation comes from `notmax123/RenikudPlus` int8 on WASM (commit `679c56c`, Apache-2.0 weights, 312 MB, loaded only for Hebrew), English and Latin words from eSpeak NG through `phonemizer` 1.2.1 (GPL-3.0). It reads only Hebrew and English. The model gives no word timings, so the reader highlights the sentence being read, not the word. Narrations are saved as 48 kHz Opus at 64 kbps (`narration/{itemId}.ogg`) with a JSON sidecar of sentence segments; 7.90 s of speech was 63.9 KB. Warm, a 5 s Hebrew sentence took 0.8–1.4 s on a GTX 1650.

**Cost.** Host: about 0.5 MB per minute of Opus at 64 kbps, roughly 0.2 MB per page (estimate), in the user's own Tigris bucket. User: 88–310 MB once; GPU time is a fraction of real time (measure on the 1650). Dev: 3–5 days. Licence: Apache-2.0.

**Implementation.** *The original plan. As built, the Listen button runs the feature, and there is no `Rendition` table, `narrationMachine`, word timing or "Queue for my desktop"; see "Shipped instead" above.* Feature `echo` with triggers `['on-demand']` and low priority (it can run for minutes). Text comes from the existing OCR and Markdown extraction. Split it into sentences, synthesise, and stream chunks into WebCodecs `AudioEncoder` (Opus). Alignment: Kokoro's ONNX graph outputs `duration` per token [19], so map phonemes back to words. Fallback: run the existing Whisper word-timestamp pass on the generated audio. Store `Rendition {kind:'narration', s3Key, voice, wordTimings jsonb}`. XState `narrationMachine` covers `idle → synthesising(progress) → encoding → saved`. On T0 devices the button reads "Queue for my desktop".

**UI prototype.**

![Echo prototype](images/local-ai-features/proto-02-echo.png)

---

### 3. Earmark: search the sounds, not just the words

> **Built on 12 Dec 2026 (PR #46).** How it works now is in the `stashly-ai-inference` skill, under Earmark. One change from the proposal below: there is no `/search?mode=sound` page and no prefix. Sound matches appear in the normal search results as a "Sounds like" group, and matches under a cosine of 0.28 are hidden.
>
> **Model test on 11 Dec 2026, owner's pick on 12 Dec.** The text below is the original proposal. Measured on the GTX 1650 over 15 real clips with 13 queries in English and in Hebrew (`docs/measurements/earmark-model-test-2026-12-11.md`):
>
> - **Model: CLAP A, as proposed.** `Xenova/clap-htsat-unfused` @ `c28f2883`, audio fp16 on WebGPU (60.4 MB) and text q8 on WASM (126.6 MB). English 13 of 13, 178× real time, 77 MB of GPU buffers. EmbeddingGemma 2 found 7 of 13 at best (q4f16, fp16, q8 and q4 variants all tried), at 52× and 376 MB or more, so it doesn't replace CLAP here and Earmark isn't One Space's backbone.
> - **Hebrew goes through a translator.** Neither model's text side understands Hebrew (CLAP 1 of 13, EmbeddingGemma 2 2 of 13). Hebrew queries are translated to English on the CPU first by OPUS-MT tc-big Hebrew→English (`sivelsguy/opus-mt-tc-big-he-en-onnx` @ `12ea8a2c`, q8 on WASM, about 367 MB, CC BY 4.0 from Helsinki-NLP, so it needs a credit). With it CLAP A found 12 of 13. Only the query is translated; indexing doesn't change.
> - **The translator will probably change.** tc-big covers one language pair. Earmark needs one model that translates many languages into many (at least many into English), so a query in any language reaches CLAP's English text side. The many-to-English candidate tried, `Xenova/opus-mt-mul-en`, gave unusable English ("Stainless Steel" for "applause"), and the multilingual CLAP text tower (`northlight-ai/clap-htsat-multilingual-onnx`, no Hebrew on its card) was never run. Keep the translator behind one interface so it can be swapped without touching the index.

**Category / effort:** Easy · 4–5 days.

**Description.** Earmark covers sound, where a transcript would cover speech (speech is not transcribed for search today). It covers the *rest* of the soundtrack. A query like "dog barking", "glass breaking", "applause" or "baby laughing" jumps straight to timestamps in any audio or video file. It is zero-shot, so users can type any sound. Results render as markers on the existing player timeline next to transcript hits.

**Use case.** A family archivist with 400 hours of home videos types "baby laughing" and gets a reel of 37 moments.

**Models.** `Xenova/clap-htsat-unfused` (LAION CLAP: HTSAT audio encoder + RoBERTa text encoder in a shared 512-d space). The q8 ONNX is ~160 MB and expects 48 kHz mono input [20]. It is a built-in Transformers.js `zero-shot-audio-classification` pipeline, and the split audio and text towers can be used for embeddings [21][22]. Confirm the upstream LAION licence on the card. Long term, the EmbeddingGemma 2 audio encoder from #5 could replace CLAP and fold it into One Space.

**Cost.** Host: windows of 10 s with a 5 s hop give 720 vectors per hour of audio. At `halfvec(512)` that is 1 KB each, so about 0.7 MB per hour. User: 160 MB once; on WebGPU, well under real time (estimate). Dev: 4–5 days.

**Implementation.** Feature `earmark` with triggers `['upload','backfill','on-demand']`, accepting audio and video. Decode with WebCodecs/`AudioContext` and resample to 48 kHz. Prisma: `AudioMoment {fileId, tStart, tEnd, emb halfvec(512)}` with an HNSW index. The search route `/search?mode=sound` embeds the query with the CLAP text tower and runs kNN. Results are grouped by file and merged with Whisper transcript hits into one "moments" list. Gotcha: skip windows Silero/energy VAD marks as silent to cut the vector count.

```ts
const clap = await pipeline('zero-shot-audio-classification','Xenova/clap-htsat-unfused',{dtype:'q8',device:'webgpu'});
```

**UI prototype.**

![Earmark prototype](images/local-ai-features/proto-03-earmark.png)

---

### 4. Parallax: photos that breathe, with depth as metadata

**Category / effort:** Easy · 3–4 days.

**Description.** Every photo gets a depth map. The gallery hover becomes a subtle 2.5D parallax, and the viewer gains a **focus-pull slider** (synthetic depth of field) and a **one-click subject cutout** exported as a transparent PNG. Depth also improves the existing saliency thumbnail crops by favouring the nearest subject (**not built**, like the slider and the cutout: today's crop is described under Implementation). It is the most demo-able feature in the set, and it costs about 34 MB.

**Use case.** A wedding photographer sends a client gallery where hovering brings the shots to life, then exports transparent cutouts for an album layout without leaving the drive.

**Models.**

- Shipped (3 Dec 2026): `Jens-Duttke/Depth-Anything-3-MONO-ONNX`, q4f16 (Depth Anything V3 Mono Large, Apache-2.0, 352,473,291 bytes, commit `2a8856d5`), on onnxruntime-web at a 252 px square input. First run downloads that file once into Cache Storage; warm runs measured 1.0 s on a GTX 1650. Replaced `onnx-community/depth-anything-v2-small` (24.8M params, ~19 MB q4f16) [23][24]. The ~34 MB first-run figure below is out of date: depth alone is now ~336 MiB.
- `Xenova/modnet` (6.6 MB, Apache-2.0, `background-removal` pipeline) [23].
- Optional: `Xenova/swin2SR-lightweight-x2-64` (7 MB, Apache-2.0) to upscale cutouts [23].
- **Avoid `briaai/RMBG-1.4`**: its card says it is released under a Creative Commons licence for non-commercial use [25].

**Cost.** Host: an 8-bit 256-px depth PNG is ~20–40 KB per photo (estimate), so 100k photos is about 3 GB of Tigris storage. User: 34 MB once; tens of ms per image on WebGPU (estimate). Dev: 3–4 days.

**Implementation.** *As built, only the "Depth map" button runs it, never an upload or the backfill. The map is saved as `depth/{itemId}.png` with a 512 px colour copy, `depth/{itemId}.webp`, which the gallery's sway draws from, and WebGPU is required. The rest of this paragraph is the original plan, except where it says otherwise.* Feature `parallax` with triggers `['upload','backfill','on-demand']`. It reuses the decoded bitmap already on the page, so there is no S3 re-fetch. Store `DerivedArtifact(kind:'depth', s3Key)`. A small WebGL/WebGPU fragment shader displaces the thumbnail by depth × pointer offset, with `prefers-reduced-motion` respected. Depth-guided crops are **not built** (checked 19 Dec 2026): thumbnail stage 3 (`generateSalientCrop`, `app/workers/thumbnail.ai.ts`) never reads the depth map and runs no model. It crops a 512 px square, WebP, centred on the largest face when the browser has a native `FaceDetector` (none on Windows Chrome 158 or Edge 159), otherwise a geometric centre crop; the ViT call is commented out. On T0 devices, WASM is fine at this model size.

**UI prototype.**

![Parallax prototype](images/local-ai-features/proto-04-parallax.png)

---

## ADVANCED: new pipelines and views (1–3 weeks each)

### 5. One Space: a single semantic index for text, images, PDF pages, audio and video

> **Model test, 26 Dec 2026.** EmbeddingGemma 2 found the right Hebrew passage first for 77.4% of questions (MPNet, today's search model: 6.2%) and the right photo for 78.3% of Hebrew captions. WeMM-Omni 0.9B was about equal once the query was also translated, and far better at sounds (13 of 14 against 8). A browser build of WeMM with sound now exists and keeps most of that quality; its speed on a graphics card is not measured. CPU only, public data; no model is picked yet. [Results](measurements/one-space-model-test-2026-12-26.md).

**Category / effort:** Advanced · 2–3 weeks. **Unlocks 9, 11 and 12.**

**Description.** Today Stashly has a text-embedding index. One Space adds **one shared 768-d vector space for every modality**, so a query like "whiteboard sketch of the Q3 pricing tiers" returns the phone photo, the slide on page 14 of a PDF (matched visually, ColPali-style, without OCR), and the 3-minute mark of the recording where it was discussed, ranked together. Add **Lens Lasso**: drag a box over any region of an image or page to search the library with it ("find other docs with this logo / this chart / this signature").

**Use case.** A researcher with 6 years of lab photos, poster PDFs and talk recordings searches "western blot with smeared lane 3" and finds a figure, its raw photo and the lab meeting where it was discussed.

**Models.**

- `onnx-community/embeddinggemma-2-ONNX` (Apache-2.0). 740M params in total: a 270M text backbone plus vision (170M) and audio (300M) encoders that load only the modalities required [26].
- 768-d output, with MRL truncation to 512/256/128 and an 8K context. It covers 100+ languages including Hebrew.
- Download at q4: text ~175 MB, vision +109 MB, audio +189 MB [27].
- Alternative or complement for pure image–text: `onnx-community/siglip2-base-patch16-224-ONNX` (Apache-2.0, ships q4/q4f16/fp16 graphs) [28][29].
- Avoid `jinaai/jina-clip-v2`, which is CC BY-NC 4.0 [6].

**Cost.** Host: per vector, `halfvec(768)` is 1,536 B and `halfvec(256)` is 512 B. 100k files × 10 vectors at 256-d is about 0.5 GB, plus HNSW overhead of a similar order (estimate). The quality cost of 256-d is small: MTEB multilingual drops from 61.36 to 60.41. User: 175–473 MB once, depending on which modalities are enabled. Dev: 2–3 weeks. Licence: Apache-2.0.

**Implementation.** Feature `one-space` with per-modality sub-jobs: image, PDF page raster (reusing the OCR page renders), 30 s audio windows, and video keyframes plus audio. Prisma: `MediaVector {id, fileId, modality, anchor jsonb /*page,bbox,tStart*/, emb halfvec(256)}` with an HNSW index on `halfvec_cosine_ops`. Fusion: add a third RRF leg next to sparse trigram and the dense text index. Queries use the prefix `task: search result | query:`. Lens Lasso crops in canvas, embeds the region, and runs kNN. The VRAM scheduler loads only the encoder the job needs. Backfill is ordered by recency. Risk: mixing old text embeddings with One Space scores, so keep the legs separate in RRF and do not compare raw cosines across models.

```ts
const model = await AutoModel.from_pretrained('onnx-community/embeddinggemma-2-ONNX',{device:'webgpu',dtype:'q4'});
```

**UI prototype.**

![One Space prototype](images/local-ai-features/proto-05-one-space.png)

---

### 6. Who Said What: speaker voiceprints across the whole library

**Category / effort:** Advanced · ~2 weeks. **Feeds #11.**

**Description.** This adds diarisation on top of Whisper transcripts (which don't exist in the app yet, only on the demo page). The real feature is that **speaker identity persists across files**: name "Speaker 2" as "Dana" once and every past and future recording where Dana speaks is labelled. Users can then search "Dana talking about budget" or filter the audio library by person. Chapters and action items per meeting come from a local LLM (tiny-aya was dropped: its licence is non-commercial). Diarisation is language-agnostic, so Hebrew meetings work out of the box.

**Use case.** A small agency owner has 200 recorded client calls and asks: "every call where the client's CFO spoke, newest first, with what he asked for."

**Models.**

- `onnx-community/pyannote-segmentation-3.0` (MIT; Transformers.js `AutoModelForAudioFrameClassification` with `post_process_speaker_diarization`) [30][31].
- `onnx-community/wespeaker-voxceleb-resnet34-LM` speaker embeddings (CC BY 4.0: attribution required, commercial use allowed) [32].
- An in-browser reference port puts the whole diarisation stack at **~34 MB** [32][33].
- Avoid `Xenova/wavlm-base-plus-sv` if share-alike is unwanted (CC BY-SA 3.0) [31].

**Cost.** Host: one 256-d centroid per speaker per file, so a few KB per recording. User: 34 MB once; faster than real time on WebGPU or WASM (estimate). Dev: ~2 weeks. Licence: MIT + CC BY 4.0 attribution in AI Lab.

**Implementation.** Feature `diarize`, dependent on `whisper` (registry `dependsOn`). Pipeline: segmentation over 10 s windows → embedding per turn → agglomerative clustering per file → match to library `SpeakerProfile` centroids (cosine threshold, user-confirmed). Prisma: `SpeakerProfile {id, ownerId, name?, centroid halfvec(256), nSamples}`, `SpeakerTurn {fileId, speakerProfileId?, localLabel, tStart, tEnd}`. Words are joined to turns by timestamp overlap. Facet `speaker:<id>`. A "People in audio" view groups profiles. Risk: overlapping speech and short turns, so show low-confidence turns greyed instead of guessing.

**UI prototype.**

![Who Said What prototype](images/local-ai-features/proto-06-who-said-what.png)

---

### 7. Ledger: receipts and invoices become verified rows

**Category / effort:** Advanced · 2–3 weeks. **Feeds #12.**

**Description.** Drop receipts, invoices, payslips or utility bills into a collection and Ledger turns it into a **spreadsheet view** (vendor, date, total, VAT, currency, invoice no.) with CSV/XLSX export. Under Stashly's Data Honesty rule, *every cell must be grounded*: the VLM's value has to be found in the OCR text layer at a bounding box. Ungrounded values are shown as "unverified" and left out of exports. Click any cell to jump to the highlighted region on the page.

**Use case.** An Israeli freelancer prepares annual VAT reports from 600 mixed Hebrew/English receipts. These are exactly the files she would not upload to a US cloud API.

**Models.**

- `onnx-community/Qwen3.5-0.8B-ONNX` (Apache-2.0, vision-language) as the default, at about 500 MB. Its card reports OCRBench 74.5/79.1 and OmniDocBench1.5 61.0/70.6 [34][35][36].
- `onnx-community/Qwen3.5-2B-ONNX` (~1.5 GB, OCRBench 84.5/85.4) for T2+ GPUs [34][36].
- Text-only fallback: `onnx-community/Qwen3-0.6B-ONNX` over the existing OCR text [37].

**Cost.** Cloud comparison: Google Document AI Form Parser/Custom Extractor is $30 per 1,000 pages, and its specialised invoice/expense parsers are $0.10 per document (up to 10 pages) [38][39]. Here: about 1–3 KB of JSON per document. User: 0.5–1.5 GB once; several seconds per page (estimate; benchmark Qwen3.5 decode speed first). Dev: 2–3 weeks.

**Implementation.** Feature `ledger`, `dependsOn: ['ocr']`, and opt-in per collection ("This is a receipts collection"). Prompt with a JSON schema in the system message; parse strictly, retry once, then fail visibly. Grounding: fuzzy-match each value (normalised digits and dates, Hebrew-aware) against the OCR tokens and store `{value, bbox, page, grounded}`. Prisma: `DocRecord {fileId, schema:'receipt.v1', fields jsonb, grounded bool}`, plus facets `vendor:`, `amount:` (numeric range filter) and `doc:receipt`. Deterministic checks: totals = sum of lines ± rounding, and valid dates.

```ts
interface ReceiptV1 { vendor: Cell<string>; date: Cell<string>; total: Cell<number>; vat?: Cell<number>; currency: Cell<'ILS'|'USD'|'EUR'> }
type Cell<T> = { value: T; page: number; bbox: [number,number,number,number]; grounded: boolean };
```

**UI prototype.**

![Ledger prototype](images/local-ai-features/proto-07-ledger.png)

---

### 8. Redline: what actually changed between two versions

**Category / effort:** Advanced · 1.5–2 weeks.

**Description.** Pick two file versions, or any two PDFs, and Redline produces a **semantic diff**. Paragraphs are aligned by meaning, so moved clauses show as moves rather than as a delete plus an add. Numbers, dates and parties that changed are flagged deterministically. A short summary from the local LLM must cite the anchors of the clauses it describes. It works on OCR'd scans too, which no text-diff tool does.

**Use case.** A lawyer gets "v4_final_FINAL.pdf" back from opposing counsel as a scan. Redline shows the moved liability clause, the cap changed from 2M to 1M, and the new governing-law sentence.

**Models.** Reuses existing chunk embeddings and a local LLM for summaries (tiny-aya was the first pick; its licence is non-commercial). Optional: `onnx-community/Qwen3-Reranker-0.6B-ONNX` (q4/q8 on WebGPU, built for Transformers.js v4) [40] to settle ambiguous alignments.

**Cost.** Host: one JSON diff per version pair (KBs). User: no new downloads unless the reranker is enabled. Dev: 1.5–2 weeks.

**Implementation.** Feature `redline`, on-demand from the Versions panel. Align chunks with an embedding cosine matrix plus a greedy/Hungarian assignment above a threshold, and classify each chunk as `same|moved|edited|added|removed`. Run a character diff on edited pairs. Extract numbers and dates with regex and compare them by entity. The LLM receives only the change list, never the full documents, which keeps context small and hallucination low. Every summary bullet must reference change IDs, and bullets that don't are dropped. Cache `VersionDiff {aVersionId, bVersionId, json}`.

**UI prototype.**

![Redline prototype](images/local-ai-features/proto-08-redline.png)

---

### 13. Chronicle: Temporal timeline & expiry radar

**Category / effort:** Advanced · 2 wk. Minimum tier T1; ~0.5–1 GB VRAM; 0–500 MB first-run download. *Added 12 Dec 2026.*

**Description.** Turns static folders of leases, passports, insurance policies, and vendor contracts into a live chronological deadline radar ("Lease auto-renews in 42 days · 60-day notice window starts Friday"), with private .ics export.

**Use case.** A studio owner catches an automatic annual SaaS contract renewal three days before the cancellation cutoff without forwarding legal PDFs to a cloud AI calendar.

**Models.**

- Deterministic Hebrew/English date & span parser: Candidate extraction & DD/MM locale heuristics. Internal OSS, CPU, <1 MB.
- `onnx-community/Qwen3-0.6B-ONNX`: Clause role classification & notice-window binding. Apache-2.0, q4, ~400 MB (reuses #7/#8).

**Cost.** Host: ~500 B per TimelineEvent row. User: 0–400 MB; skips docs with no candidate dates. Dev: 2 wk.

**Implementation.** Only chunks with deterministic date/duration hits enter the LLM classifier. Prisma TimelineEvent indexed by (ownerId, isoDate) with due:<30d|90d|expired facets.

**Builds on.** #7 Ledger.

**Data honesty.** Ambiguous numeric dates (e.g. 04/05/2027 without locale confirmation) are marked ambiguous:true for user selection rather than silently guessing US vs IL order.

```ts
interface TimelineEvent {
  fileId: string; kind: 'expiry'|'renewal'|'notice_cutoff'|'payment_due'|'warranty_end';
  isoDate: string; noticeDays?: number; ambiguous: boolean; grounded: boolean;
}
```

**UI prototype.**

![Chronicle prototype](images/local-ai-features/proto-13-chronicle.png)

---

### 14. Rosetta: On-device bilingual overlay & subtitle translator

**Category / effort:** Advanced · 2–3 wk. Minimum tier T1; ~0.5–1.4 GB VRAM; ~70 MB–1.1 GB first-run download. *Added 12 Dec 2026.*

**Description.** Translates confidential foreign-language contracts, civil records, medical labs, or recorded calls without touching Google Translate or DeepL. Paints translations over original PDF regions or syncs with Who Said What (#6) speaker turns.

**Use case.** A family navigating overseas immigration or medical care translates 40 pages of birth certificates and lab reports in place with full privacy.

**Models.**

- `onnx-community/Qwen3-1.7B-ONNX`: 100+ language contextual translator (T2+). Apache-2.0, q4, ~1.1 GB.
- `onnx-community/Qwen3-0.6B-ONNX`: Compact translator fallback (T1). Apache-2.0, q4, ~400 MB.
- `Xenova/opus-mt-* (selected permissive pairs)`: Optional ultra-fast T0/T1 WASM pair packs. CC BY 4.0 / MIT (verify per pair), q8, ~70–150 MB per pair.
- Avoid: facebook/nllb-200-* / Xenova/nllb-200-* (CC BY-NC 4.0).

**Cost.** Beats ~$20/1M chars Cloud Translation API. Host: cached translation JSON/VTT (KBs/page). Dev: 2–3 wk.

**Implementation.** Groups OCR blocks in column-aware reading order, translates in 512-token streaming batches, and emits DerivedArtifact(kind:"translation") + .vtt subtitles.

**Builds on.** #6 Who Said What.

**Data honesty.** Deterministic check verifies numbers, dates, and currency codes against source blocks and flags mismatches with check_numbers.

**UI prototype.**

![Rosetta prototype](images/local-ai-features/proto-14-rosetta.png)

---

### 15. Duplicate Radar: Exact, perceptual & semantic deduplication

**Category / effort:** Advanced · 1.5–2 wk. Minimum tier T0; reuses (~420 MB fallback) VRAM; 0 MB (or ~150 MB) first-run download. *Added 12 Dec 2026.*

**Description.** Goes far beyond SHA-256 byte hashes to spot resized image forwards, cropped screenshots, contracts re-scanned at different DPIs, and clipped audio duplicates. Side-by-side comparison scores resolution, blur, EXIF richness, and active shares.

**Use case.** After importing 10 years of phone backups, a user reclaims 38 GB of compressed duplicates without breaking any shared folder links.

**Models.**

- One Space (#5) MediaVector + Canvas 64-bit pHash: Near-duplicate candidate discovery & sharpness ranking. Apache-2.0, Reuse + CPU/WASM, 0 MB extra.
- `onnx-community/siglip2-base-patch16-224-ONNX`: Optional standalone visual embedder if #5 is off. Apache-2.0, q4, ~150 MB.

**Cost.** Host: 8 B bigint pHash + DuplicateGroup metadata. User: 0 MB extra when One Space is active. Dev: 1.5–2 wk.

**Implementation.** Pre-filters via Hamming distance ≤6 on pHash or cosine ≥0.94 on MediaVector, verified by aspect ratio and OCR Jaccard similarity. Transfers tags/shares atomically on merge.

**Builds on.** #5 One Space, #4 Parallax.

**Data honesty.** Never auto-deletes files; every cluster enters DuplicateGroup as pending review and soft-deletes replicas to Trash.

**UI prototype.**

![Duplicate Radar prototype](images/local-ai-features/proto-15-duplicate-radar.png)

---

## COMPLEX: moonshots that are still buildable (1–3 months each)

### 9. Witness: chat with a folder, where every sentence must hold up

**Category / effort:** Complex · 4–6 weeks. **Needs #5.**

**Description.** Ask a folder anything. Answers cite PDF page and bounding box, audio timestamp, code line or image region. The twist is a **self-audit pass**: after generating, Witness re-scores every answer sentence against the passage it cites using a cross-encoder. Unsupported sentences are struck through and marked "not found in your files". No local chatbot does this, and it puts the Data Honesty principle into the UI.

**Use case.** A journalist with 900 leaked documents (which can't be uploaded anywhere) asks "who approved the March transfer?" and gets 2 supported sentences with citations, plus 1 struck sentence she now knows not to trust.

**Models.**

- Retrieval: the existing hybrid search plus One Space.
- Rerank and verify: `onnx-community/Qwen3-Reranker-0.6B-ONNX` (q4, yes/no logit scoring) [40].
- Generator: `onnx-community/Qwen3.5-2B-ONNX` (~1.5 GB) on 4 GB cards, or `onnx-community/Qwen3-4B-ONNX` on T2+ [34].
- T0 fallback: **evidence-only mode**, with ranked passages and no generated prose.

**Cost.** Host: chat threads as rows of KBs. User: ~1.5–2.5 GB once; peak ~2.5–3 GB VRAM, managed by swapping (the reranker unloads before generation and reloads for the audit). Expect several seconds to first token on a 1650 (estimate). Dev: 4–6 weeks.

**Implementation.** XState `witnessMachine`: `retrieve → rerank → swapModels → generate(stream) → swapModels → audit → done`, cancellable at every step. The prompt forces a `[c3]`-style citation per sentence. The audit splits sentences, pairs each with its cited chunks, and applies a reranker score threshold; unsupported sentences get `status:'unsupported'`. Prisma: `ChatThread`, `ChatTurn {answer jsonb /*sentences[], citations[], audit[]*/}`. Scope is folder, collection or selection. Respect sharing permissions server-side when retrieving candidates.

**UI prototype.**

![Witness prototype](images/local-ai-features/proto-09-witness.png)

---

### 10. Blackout: redaction across every modality, verified

**Category / effort:** Complex · 5–8 weeks. **Generalises #1.**

**Description.** Blackout creates a **redacted copy** (never touching the original) of:

- **PDFs:** black boxes are burned into a rasterised page, the text layer is stripped, then the result is *re-OCR'd to prove nothing leaks*.
- **Images:** faces and plates are blurred.
- **Audio:** spoken credit-card or ID numbers are bleeped, using Whisper word timestamps plus GLiNER.
- **Video:** faces are blurred frame by frame and PII is bleeped, re-encoded with WebCodecs.

Bleeping a phone number someone read aloud in a voice memo is something no consumer drive does.

**Use case.** An HR manager shares an investigation recording with an external lawyer, with the complainant's name bleeped and bystanders' faces blurred, all prepared in the browser.

**Models.**

- GLiNER-PII (from #1; `onnx-community/gliner_multi_pii-v1` for Hebrew).
- Faces: `opencv/face_detection_yunet` (MIT, ~233 KB ONNX, runs on ORT Web WebGPU/WASM) or BlazeFace full-range (~1.1 MB, Apache-2.0) [41][42][43][44].
- Whisper (demo page only today) for timings, and the existing OCR for verification.

**Cost.** Host: one redacted rendition per share, which counts against the user's storage quota. User: ~100–400 MB once; video costs real time × detection fps (estimate: sample every 2nd frame and track in between). Dev: 5–8 weeks (WebCodecs muxing is the long pole).

**Implementation.** Feature `blackout`, on-demand from Tripwire or the share dialog. `RedactionPlan {targets[], method:'box'|'blur'|'bleep', approvedBy}` is reviewed in a dialog and can be edited box by box. Renderers: pdf.js → canvas → PDF/A (raster); OffscreenCanvas blur; AudioBuffer splice with a 1 kHz tone; WebCodecs `VideoDecoder → canvas → VideoEncoder` plus an mp4 muxer. Verification step: re-run OCR, Whisper and GLiNER on the output, and **refuse to finish** if any target is still detected. Gotcha: YuNet's training data (WIDER FACE) has research-oriented terms separate from the MIT weights licence [45], so document this in AI Lab.

**UI prototype.**

![Blackout prototype](images/local-ai-features/proto-10-blackout.png)

---

### 11. Kin: one identity across faces, voices and names

**Category / effort:** Complex · 6–10 weeks. **Needs #6, #1/#10 detectors, #5.**

**Description.** Google Photos clusters faces, and some meeting tools cluster voices. **Kin links them.** Dana's face cluster, Dana's voiceprint, and "Dana Levi" as named in contracts become one person node, but only after the user confirms each cross-modal link. Open the person page and see her photos, every meeting where she spoke, and every document that mentions her. The whole identity graph stays on the user's own storage and device.

**Use case.** A family archivist builds "Grandpa Moshe": 1,200 photos across 60 years, his voice in 14 old cassette digitisations, and his name in 30 scanned letters.

**Models.**

- Detection: YuNet (MIT) or BlazeFace (Apache-2.0).
- Embeddings: `opencv/face_recognition_sface` (MobileFaceNet, 128-d, Apache-2.0, ~9.9 MB int8) by default; `fal/AuraFace-v1` `glintr100.onnx` (ResNet100 ArcFace-style, Apache-2.0, 261 MB, 512-d per third-party conversions) as an opt-in on T2+ [46][47][48][49].
- Voices from #6; names from GLiNER `person` spans.
- **Do not use InsightFace `buffalo_l`/`antelopev2`.** InsightFace states these are available for non-commercial research purposes only, and Immich notes its own permission does not extend to redistribution or commercial use of their models by third parties [50][51][52][53]. The same goes for EdgeFace (CC BY-NC-SA 4.0) and AuraFace's bundled SCRFD/landmark files, which are InsightFace non-commercial [4][54][55].

**Cost.** Host: 128-d `halfvec` is 256 B per face, so 100k faces is about 26 MB plus the index. User: 10–270 MB once. Dev: 6–10 weeks (clustering UX and merge/split tooling are most of the work).

**Implementation.** Feature `faces`: detect, align to the 5-point template, embed, then `FaceInstance {fileId, bbox, emb halfvec(128)}`. Clustering runs incrementally in a worker (HDBSCAN-style or leader clustering) into `PersonCluster`. Prisma: `Person {id, displayName}` and `PersonLink {personId, kind:'face'|'voice'|'name', refId, confirmedAt}`. Suggestions come from co-occurrence (a voice cluster and face cluster appear in the same video, or a name appears in a file's caption or metadata) but are **never auto-merged**. Hard requirements: an opt-out per person, "exclude from sharing" (feeds Blackout), and a single "delete all biometric data" button. Risk: SFace's training-data provenance is an open question (opencv_zoo issue #313) [56]; disclose it.

**UI prototype.**

![Kin prototype](images/local-ai-features/proto-11-kin.png)

---

### 12. Librarian: an organiser that works in idle GPU time

**Category / effort:** Complex · 6–10 weeks. **Needs #5, #7.**

**Description.** When the machine is idle (no input for N minutes, tab visible, plugged in), the Librarian clusters recent uploads in One Space and drafts **organisation proposals**, for example: "These 41 files look like your 2025 tax year: move to /Taxes/2025, tag `tax`, collection 'Accountant'". Each proposal shows the reasoning and a dry-run diff, and **executes nothing** until the user approves. Approved plans run through existing intents, with one-click undo through the activity feed. The same engine handles typed commands ("move all 2023 tax PDFs into Taxes") with the same preview and undo.

**Use case.** A small-business owner returns Monday to an inbox of 3 proposals covering 200 weekend scans, approves 2, edits 1, and is done in a minute.

**Models.**

- Planner: `onnx-community/Qwen3-4B-ONNX` (T2+) or `onnx-community/Qwen3-0.6B-ONNX` (T1) via Transformers.js text-generation with tool schemas. The Transformers.js tutorial advises reasoning models like Qwen3 for tool calling [57].
- Alternative tiny router: `onnx-community/granite-4.0-350m-ONNX-web` (Hermes-style tool calls) [57][58].
- Clustering uses One Space vectors; Ledger fields supply typed hints (vendor, year).

**Cost.** Host: proposals as JSON rows. User: 0.4–2.5 GB once; runs only when idle and on AC power where the Battery API is available. Dev: 6–10 weeks.

**Implementation.** The LLM **names and justifies** clusters; it does not discover them, which keeps hallucination down. Tools are typed, and the server re-validates permissions and file existence on apply.

```ts
type Op = { op:'move'; fileIds:string[]; to:string } | { op:'tag'; fileIds:string[]; tag:string } | { op:'collect'; fileIds:string[]; collection:string };
interface Proposal { id:string; title:string; rationale:string; ops:Op[]; evidence:{fileId:string; why:string}[]; status:'draft'|'approved'|'applied'|'undone' }
```

XState `librarianMachine` covers `idleWatch → cluster → draft → awaitReview → apply → undoable`. Hard guardrails: never delete, never share, at most N ops per proposal, and model output is parsed against the `Op` union.

**Undo.** *Draft, 19 Dec 2026; not built.*

The activity feed can't undo on its own: an `Activity` row holds the item and the action, not the state before it (no old folder, no tag list). So **an applied proposal keeps its own undo record**, written in the same transaction as each op, and the Librarian's **Applied** list offers Undo from it. The activity feed only records what happened; it has no Undo.

- **What is recorded, per op and per file**, before the op changes anything:
  - `move`: the file's `parentId` before, and the folder it was moved to. Any folder the proposal created on the way (`/Taxes/2025`) is recorded as created.
  - `tag`: whether the file already had the tag.
  - `collect`: whether the file was already in the collection, and whether the proposal created the collection.
- **Undo inverts only what the proposal changed**:
  - A file is moved back to its recorded folder.
  - A tag is removed only from files that didn't have it before.
  - A file is removed from a collection only if the proposal added it (`removeItemsFromCollection`).
  - A folder or collection the proposal created is **trashed** (`trashItems`, `trashCollection`), never deleted, and only once it is empty. Nothing is lost: trash restores it. That keeps the "never delete" guardrail for undo too.
- **Files changed since are left alone.** Before inverting a file, undo checks that the file is still where the proposal left it: same folder, still tagged, still in the collection, not trashed. A file that fails the check is skipped and listed ("3 files were moved since, left where they are"). The same goes for a file whose old folder is now trashed or gone. Undo never overwrites a later change by the person or another device.
- **Same rules as the apply.** Undo runs through the same `*-actions.ts` functions as any other change, so `assertItemAccess` checks again, and a collaborator who has lost write access can't undo. A move never changes drive (`moveItems` refuses one). The apply step checks this too, so a proposal with a cross-drive move never reaches review.
- **One op at a time, each in its own transaction.** A failure part-way leaves every op either fully undone or untouched. The record says which ones, and the proposal's status becomes `'undone'` only when nothing was skipped. Otherwise it stays `'applied'` with the skipped files listed. Undo never retries in a loop.
- **No redo.** To apply the plan again, run it as a new proposal, which gets a fresh dry-run diff against the library as it is now.
- **Activity.** Apply and undo each write one activity per file through the existing actions, so the feed shows both. Undo adds no new activity kind (`stashly-activity-recording` skill).
- **Tests.**
  - Unit tests against the real database: apply then undo leaves the tree, tags and collections as they were.
  - A file moved by the person between apply and undo stays where they put it, and is reported.
  - A tag the file already had survives undo.
  - A created folder with a new file in it is not trashed.
  - A collaborator who has lost write access gets a 403 on undo.
  - E2E: approve a proposal, press Undo in the Applied list, and see the files back in their folders.

**Needs before building:**

1. A `LibrarianProposal` table for proposals and their undo records. This is a schema change, so the owner approves the schema before it is written.
2. An action that adds and removes item tags. Today nothing writes `Item.tags` after upload, so the `tag` op has no intent to run through yet.

**Limits (owner, 19 Dec 2026):** at most 5 ops and 50 items per proposal, a bigger cluster is split into parts, and at most 3 proposals wait for review at once.

**How long undo stays available:** 30 days after the apply (owner, 19 Dec 2026).

**UI prototype.**

![Librarian prototype](images/local-ai-features/proto-12-librarian.png)

---

### 16. Watchtower: Local knowledge graph & contradiction detector

**Category / effort:** Complex · 5–7 wk. Minimum tier T1; ~2–3 GB peak (swapped) VRAM; 0 MB (reuses #1, #7, #9) first-run download. *Added 12 Dec 2026.*

**Description.** Continuously builds a private entity-and-claim graph across Legal, Medical, or Vendor folders and surfaces cross-document anomalies: an invoice IBAN differing from the master contract, conflicting insurance deductibles, or changed medical dosages.

**Use case.** Before wiring $45,000, a finance lead catches a spoofed IBAN on a vendor PDF invoice that contradicts the original signed supplier onboarding agreement.

**Models.**

- `onnx-community/Qwen3.5-2B-ONNX`: Structured {subject, predicate, object, effectiveDate} triple extraction. Apache-2.0, q4, Reuses #7 / #9.
- `onnx-community/Qwen3-Reranker-0.6B-ONNX`: Cross-claim contradiction verification. Apache-2.0, q4, Reuses #9.

**Cost.** Host: GraphEntity & ClaimEdge rows (~1–2 KB/doc). User: 0 MB extra if #1, #7, #9 cached. Dev: 5–7 wk.

**Implementation.** Opt-in per folder. Sequential VRAM-swapped extractor → OCR grounding check → deterministic numeric/IBAN inequality + cross-encoder contradiction pairing.

**Builds on.** #1 Tripwire, #5 One Space, #7 Ledger, #9 Witness, #13 Chronicle.

**Data honesty.** Every claim requires a grounded OCR span before entering the graph; contradictions offer "Intentional update (supersedes older doc)" to suppress false alarms.

**UI prototype.**

![Watchtower prototype](images/local-ai-features/proto-16-watchtower.png)

---

### 17. Vault Script: Visual & audio storyboard editor for raw footage

**Category / effort:** Complex · 6–9 wk. Minimum tier T1; ~0.7–1.2 GB VRAM; ~2 MB (reuses #3, #5, #6) first-run download. *Added 12 Dec 2026.*

**Description.** Turns folders of NDA customer interviews or family footage into a text-and-moment rough-cut editor. Search quotes, speaker turns (#6), laughter/applause (#3), or visual frames (#5), reorder clips like paragraphs, snap cuts to silence, and export MP4 or EDL/FCPXML.

**Use case.** A product researcher edits 18 hours of confidential user interviews into a 4-minute highlight reel with optional Blackout (#10) face blurring—without uploading 4K footage.

**Models.**

- `snakers4/silero-vad (ONNX)`: Speech pause snapping for clean non-clipped cuts. MIT, fp32, ~2 MB.
- Reuses #3 CLAP, #5 One Space, #6 Diarize + WebCodecs: Multimodal moment retrieval & hardware-accelerated MP4 muxing. Apache-2.0 / MIT, Reuse + WebCodecs, 0 MB extra.

**Cost.** Host: StoryCut JSON timelines (KBs). User: 2 MB Silero VAD; byte-range HTTP reads avoid full downloads. Dev: 6–9 wk.

**Implementation.** XState vaultScriptMachine: queryMoments → assembleEditList → snapVadBoundaries → preview → encodeMp4 | exportEdl. Optional Blackout pass hooks into the Canvas frame loop.

**Builds on.** #3 Earmark, #5 One Space, #6 Who Said What.

**Data honesty.** Timeline clips preserve exact source fileId + millisecond timestamps so reviewers can jump straight to unedited original context.

**UI prototype.**

![Vault Script prototype](images/local-ai-features/proto-17-vault-script.png)

---

### 18. Sentinel: Zero-knowledge encrypted search & vaults

**Category / effort:** Complex · 6–10 wk. Minimum tier T1; ~0.7–1 GB VRAM; 0 MB (reuses #5, #9) first-run download. *Added 12 Dec 2026.*

**Description.** For ultra-sensitive vaults ("Medical", "Legal", "Personal Keys"), Sentinel encrypts files AND derived artifacts (text chunks, embeddings, JSON records) before upload. Queries download compact encrypted int8 MRL-128 index shards into OPFS and run kNN + Witness (#9) purely in client RAM.

**Use case.** A therapist or investigative journalist gets full semantic search and cited Q&A across synced devices while proving Stashly’s database cannot inspect files or search indexes.

**Models.**

- `onnx-community/embeddinggemma-2-ONNX (128-d int8 MRL)`: Ultra-compact 128 B/vector embeddings (~12.8 MB per 100k chunks). Apache-2.0, q4, Reuses #5.
- Browser SubtleCrypto (AES-256-GCM + HKDF + Argon2id): Zero-knowledge shard & chunk encryption. Web Standard, Native, 0 MB.

**Cost.** Host: opaque encrypted shard blobs on S3/Tigris (no plaintext pgvector rows). User: ~12.8 MB shard per 100k chunks. Dev: 6–10 wk.

**Implementation.** Vault encryptionMode: "zero-knowledge". Append-only encrypted ShardLog synced via ETag cursors and compacted in background; SIMD/WebGPU scan decrypts shards in ephemeral RAM.

**Builds on.** #1 Tripwire, #5 One Space, #9 Witness.

**Data honesty.** Explicitly discloses trade-offs: server-side SQL facets are disabled in Sentinel vaults, and a lost recovery key permanently locks vault data.

**UI prototype.**

![Sentinel prototype](images/local-ai-features/proto-18-sentinel.png)

---

## MOONSHOT: frontier systems (3–5 months each)

Added 12 Dec 2026. Both depend on most of the platform above and are research projects as much as features.

### 19. Foundry: Personal idle-GPU retrieval & LoRA adapter

**Category / effort:** Moonshot · 3–4 mo. Minimum tier T1; <50 MB (T1) / ~3 GB (T2+) VRAM; 0–400 MB first-run download. *Added 12 Dec 2026.*

**Description.** Trains a lightweight personal adaptation layer strictly from your own local feedback signals: accepted Librarian (#12) moves, corrected Ledger (#7) cells, confirmed Kin (#11) links, and search clicks. Uses a <50 MB contrastive projection adapter on 4 GB T1 GPUs and rank-4 WebGPU LoRA on T2/T3.

**Use case.** An architecture studio with decades of bespoke material codes and shorthand aliases sees internal queries like "Tamar facade pre-municipality" rank the exact CAD PDF first after two weeks.

**Models.**

- Tier A: Contrastive Linear/MLP Residual Adapter (256×256) + Lexicon: T1 4 GB compatible online metric learning over One Space vectors. Internal OSS, fp32 (WebGPU/WASM), <1 MB weights.
- Tier B: Rank-4 LoRA on Qwen3-0.6B / EmbeddingGemma 2 (T2/T3): Gradient-checkpointed WebGPU/ORT Training delta (~8–20 MB). Apache-2.0 base, fp16/q4, ~400 MB base + 12 MB delta.

**Cost.** Host: ~5–20 MB encrypted personal adapter blob. User: runs strictly idle + AC-plugged. Dev: 3–4 mo.

**Implementation.** XState foundryMachine: collectFeedbackPairs → validateHoldout → trainEpoch(idleSlice) → evalBeforeAfter → promote | discard.

**Builds on.** #5 One Space, #7 Ledger, #11 Kin, #12 Librarian.

**Data honesty.** Every epoch is gated by MRR@10 evaluation on a held-out golden slice; AI Lab provides a "Compare Base vs Personalised" toggle and one-click adapter reset.

**UI prototype.**

![Foundry prototype](images/local-ai-features/proto-19-foundry.png)

---

### 20. Swarm: Peer-to-peer WebRTC compute & encrypted vault mesh

**Category / effort:** Moonshot · 3–5 mo. Minimum tier T0; Host-tier dependent VRAM; 0 MB (shared runtime) first-run download. *Added 12 Dec 2026.*

**Description.** Turns passive server deferral into live peer-to-peer GPU offload across two modes: (1) your phone streams encrypted chunks straight to your home desktop GPU for 4-second Witness (#9) or Blackout (#10) runs; (2) trusted small teams share Sentinel (#18) vaults where online members’ GPUs form a serverless private AI cluster.

**Use case.** A lawyer in court on an iPad (T0) queries a 600-page encrypted case folder; her iPad connects via WebRTC to her office RTX workstation and gets cited bounding boxes in 4 seconds.

**Models.**

- PeerWorkerTransport (ai-queue.ts) + WebRTC DTLS + ECDH P-256: End-to-end encrypted remote execution of any registered AIFeature. Web Standards / OSS, Transport, 0 MB.

**Cost.** Host: WebSocket signalling + optional TURN relay (carries ciphertext only; zero GPU cost). Dev: 3–5 mo.

**Implementation.** Peers exchange signed TierManifest cards ({deviceTier, loadedModels, acPower}) so jobs route to whichever trusted node already holds the required weights warm in VRAM.

**Builds on.** #5 One Space, #9 Witness, #14 Rosetta, #18 Sentinel.

**Data honesty.** Every remote DerivedArtifact is signed by the computing peer’s key with {modelId, modelRev, inputHash} so recipients can verify provenance or spot-audit locally.

**UI prototype.**

![Swarm prototype](images/local-ai-features/proto-20-swarm.png)

---

## Cost comparison: local vs cloud for one 100k-file library

Assumptions (illustrative): 200k PDF pages, 40k images, 2,000 hours of audio/video, 500M text tokens.

| Workload | Cloud API (list price) | Cloud cost | Stashly local |
|---|---|---|---|
| OCR, 200k pages | Google Enterprise Document OCR $1.50 / 1,000 pages [38][59] | ≈ $300 | $0 inference |
| Structured extraction (Ledger-style) | Form Parser / Custom Extractor $30 / 1,000 pages [3][38] | ≈ $6,000 | $0 inference |
| Image labels, 40k | Cloud Vision label detection $1.50 / 1,000 units (first 1,000 free) [60] | ≈ $58.50 | $0 inference |
| Transcription, 120k min | `gpt-4o-transcribe` $0.006/min (`gpt-4o-mini-transcribe` $0.003) [2] | ≈ $720 ($360) | $0 inference |
| Embeddings, 500M tokens | `text-embedding-3-small` $0.02 / 1M tokens [1] | ≈ $10 | $0 inference |
| **Total (one pass)** | | **≈ $7,090** | storage only |

What the host still pays: derived data. At 256-d `halfvec`, One Space is about 0.5 GB per 100k files; depth maps about 3 GB per 100k photos; transcripts and JSON are negligible. Model bandwidth is $0 when served from the HF CDN. The cloud total recurs on every model upgrade or re-index. Honest caveat: embeddings alone are cheap in the cloud. The cost argument is strongest for OCR, transcription and structured extraction, and the privacy argument applies everywhere.

---

## Risks and honest caveats

- **Licences.** Use only: Apache-2.0 (EmbeddingGemma 2, SigLIP 2, Qwen3/3.5, Depth Anything V3 Mono, MODNet, Swin2SR, GLiNER PII edge and multi PII, RenikudPlus, CLAP, BlazeFace, SFace, AuraFace `glintr100`), MIT (BlueV3 with its BigScience OpenRAIL-M vocoder, pyannote-seg-3.0, YuNet), GPL-3.0 (eSpeak NG, through `phonemizer`), and CC BY 4.0 with attribution (WeSpeaker; the LibriTTS-R voices of BlueV3; OPUS-MT, Earmark's Hebrew translator). Avoid: jina-clip-v2 (CC BY-NC 4.0), RMBG-1.4 (non-commercial), InsightFace packs (non-commercial), EdgeFace (CC BY-NC-SA) [25][50][4][6][61]. Note that EmbeddingGemma **1** ships under the Gemma licence, unlike v2 [62]. Re-check every card at pin time.
- **WebGPU fragmentation.** Firefox Linux/Android is not yet stable, mobile is patchy [63][64], and fp16 numerics vary by driver. Mitigate with per-tier dtype maps, CI on 3 GPU vendors, and "deferred" instead of "failed".
- **4 GB VRAM.** Never co-load an LLM with encoders. Swap costs are real, so batch jobs by model to amortise loads. *Measured 13 Dec 2026: batching by model is not needed in the queue.* Real uploads at the 4 GB setting (a 3,000 MB budget, the smallest Settings offers), a 12-page scanned PDF with and without 6 PNGs: each GPU model loaded once, no model ended while work remained, and at most 1 job ever waited, so a loaded-model preference in `ai-queue.ts` has nothing to choose between. OCR plus embeddings need 2,734 MB together, so both fit. The old 3.1 to 3.35 s per page reload came from a smaller budget that Settings no longer offers. The indexing lane already runs captions first, then OCR with embeddings. If reloads come back, check queue depth first; if it stays at 1, the fix belongs where the work is created, not in `ai-queue.ts`.
- **Downloads.** The full suite is roughly 3–5 GB if everything is enabled. Make every model opt-in beyond the Easy tier, show sizes before download, and offer "evict" in AI Lab.
- **Battery and thermals.** Idle and backfill jobs run only on AC power where `navigator.getBattery()` exists (Chromium). Elsewhere, require an explicit user toggle.
- **Accuracy and hallucination.** Grounding checks (Ledger), self-audit (Witness), verification passes (Blackout) and user-confirmed merges (Kin) carry the Data Honesty rule into each feature. When unsure, show "not found / unverified / not scanned yet" and never a placeholder.
- **Fast-moving claims.** Several sizes above come from model cards or third-party catalogues and may change between revisions. Pin revisions and measure on the GTX 1650 before you quote numbers in product copy.

## Sources

The numbered references above, in order:

1. [OpenAI API pricing in 2026](https://www.eesel.ai/blog/openai-api-pricing)
2. [OpenAI API Pricing: A Complete Breakdown for 2026](https://www.g2.com/articles/openai-api-pricing)
3. [Google Document AI API pricing](https://openapipricing.com/blog/docai/google-document-ai)
4. [EdgeFace-XXS model card (cc-by-nc-sa-4.0)](https://huggingface.co/Idiap/EdgeFace-XXS)
5. [deepinsight/insightface](https://github.com/deepinsight/insightface)
6. [jinaai/jina-clip-v2 model card (cc-by-nc-4.0)](https://huggingface.co/jinaai/jina-clip-v2)
7. [Dropbox Dash: search and explore your content](https://help.dropbox.com/view-edit/dropbox-dash-search-and-explore)
8. [lamerentertainment/batch_anonymization](https://github.com/lamerentertainment/batch_anonymization)
9. [kinncj/Qwen3.5-0.8B-WebGPU](https://github.com/kinncj/Qwen3.5-0.8B-WebGPU/tree/main)
10. [Firefox (Wikipedia)](https://en.wikipedia.org/wiki/Firefox)
11. [tituslhy/Kokoro-82M-v1.0-ONNX-webgpu](https://huggingface.co/tituslhy/Kokoro-82M-v1.0-ONNX-webgpu)
12. [kokoro-js on npm](https://www.npmjs.com/package/kokoro-js)
13. [knowledgator/gliner-pii-small-v1.0](https://huggingface.co/knowledgator/gliner-pii-small-v1.0)
14. [Athroniaeth/piighost-browser](https://github.com/Athroniaeth/piighost-browser)
15. [Knowledgator/GLiNER.js](https://github.com/Knowledgator/GLiNER.js)
16. [MediaPipe BlazeFace Short-Range](https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range)
17. [Kokoro-82M in the browser on an M1 Max (Brian B. Tung)](https://briantung.me/blog/tts-engines-in-the-browser/)
18. [Kokoro 82M v1.0 demo](https://ai.hjlabs.in/models/onnx-community/kokoro-82m-v1.0-onnx)
19. [ovas10/kokoro-82m-german-onnx](https://huggingface.co/ovas10/kokoro-82m-german-onnx)
20. [CLAP zero-shot audio classification (Web AI Showcase)](https://webai.show/models/clap-zero-shot-audio/)
21. [Transformers.js pipelines docs](https://huggingface.co/docs/transformers.js/api/pipelines)
22. [transformers.js SKILL.md](https://github.com/huggingface/transformers.js/blob/main/.ai/skills/transformers-js/SKILL.md)
23. [decitre/lmlite PR #42](https://github.com/decitre/lmlite/pull/42)
24. [Smart Background Removal in the Browser](https://medium.com/@geronimo7/smart-background-removal-in-the-browser-9b9dd97b838d)
25. [briaai/RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4)
26. [onnx-community/embeddinggemma-2-ONNX](https://huggingface.co/onnx-community/embeddinggemma-2-ONNX)
27. [EmbeddingGemma 2 Vector Search in the Browser with RxDB](https://rxdb.info/articles/embeddinggemma-2-vector-search.html)
28. [onnx-community/siglip2-base-patch16-224-ONNX](https://onnx.bimant.com/models/onnx-community/siglip2-base-patch16-224-ONNX)
29. [megathumbs/siglip2-base-patch16-224-ONNX](https://huggingface.co/megathumbs/siglip2-base-patch16-224-ONNX)
30. [onnx-community/pyannote-segmentation-3.0 working example](https://huggingface.co/onnx-community/pyannote-segmentation-3.0/discussions/3)
31. [incubated-geek-cc/whisper-onnx-diarization](https://github.com/incubated-geek-cc/whisper-onnx-diarization)
32. [adamwulf/speech-diarization](https://github.com/adamwulf/speech-diarization)
33. [Speech Recognition & Diarization demo](https://speech-diarization.milestonemade.com/)
34. [Qwen Models in the Browser](https://localmode.dev/blog/models/qwen)
35. [raphaelmansuy/qwen3.5-0.8b-onnx-webgpu](https://huggingface.co/raphaelmansuy/qwen3.5-0.8b-onnx-webgpu)
36. [onnx-community/Qwen3.5-0.8B-ONNX](https://huggingface.co/onnx-community/Qwen3.5-0.8B-ONNX)
37. [Qwen3 0.6B ONNX](https://huggingface.co/onnx-community/Qwen3-0.6B-ONNX)
38. [Google Document AI Pricing: Real Costs Explained](https://skillzbench.com/insights/what-is-the-pricing-for-google-document-ai)
39. [Is Google Document AI Free?](https://skillzbench.com/insights/is-google-document-ai-free)
40. [onnx-community/Qwen3-Reranker-0.6B-ONNX](https://huggingface.co/onnx-community/Qwen3-Reranker-0.6B-ONNX)
41. [MediaPipe BlazeFace Model Card (Full Range)](https://storage.googleapis.com/mediapipe-assets/MediaPipe%20BlazeFace%20Model%20Card%20(Full%20Range).pdf)
42. [skillsafe-ai/yunet](https://huggingface.co/skillsafe-ai/yunet)
43. [opencv/face_detection_yunet ONNX](https://huggingface.co/opencv/face_detection_yunet/blob/main/face_detection_yunet_2023mar.onnx)
44. [opencv_zoo face_detection_yunet README](https://huggingface.co/opencv/opencv_zoo/blob/8ac861ccd0a7accd6097dd304c313dd82a3cb29b/models/face_detection_yunet/README.md)
45. [UniFace license attribution](https://yakhyo.github.io/uniface/license-attribution/)
46. [RuiSumida/AuraFace-v1-CoreML](https://huggingface.co/RuiSumida/AuraFace-v1-CoreML)
47. [fal/AuraFace-v1 glintr100.onnx](https://huggingface.co/fal/AuraFace-v1/blob/main/glintr100.onnx)
48. [opencv/face_recognition_sface](https://huggingface.co/opencv/face_recognition_sface)
49. [opencv/face_recognition_sface (pinned revision)](https://huggingface.co/opencv/face_recognition_sface/tree/c140188d35b7d0050f2dcfdfb8fe3e98d516744f)
50. [DigitalCyberSoft/ImmichVideoFace](https://github.com/DigitalCyberSoft/ImmichVideoFace)
51. [immich machine-learning README](https://github.com/immich-app/immich/blob/main/machine-learning/README.md)
52. [facet THIRD_PARTY_MODELS.md](https://github.com/ncoevoet/facet/blob/master/docs/THIRD_PARTY_MODELS.md)
53. [insightface on PyPI](https://pypi.org/project/insightface/0.7/)
54. [eungsang/auraface-v1-tflite](https://huggingface.co/eungsang/auraface-v1-tflite)
55. [AuraFace v1: commercially licensed face recognition (Mixpeek)](https://mixpeek.com/models/auraface-v1)
56. [opencv_zoo issue #313: SFace commercial-use and training-data clarification](https://github.com/opencv/opencv_zoo/issues/313)
57. [Building a Next.js AI Chatbot with Vercel AI SDK (Transformers.js)](https://huggingface.co/docs/transformers.js/en/tutorials/next-ai-sdk)
58. [ADK Transformers.js docs](https://adk.nht.io/batteries/llm/transformers-js.html)
59. [Google Document AI Pricing 2026](https://docuocr.com/google-document-ai-pricing)
60. [Google Cloud Vision API pricing](https://apis.io/providers/google-cloud-vision/)
61. [InsightFace licensing](https://www.insightface.ai/)
62. [onnx-community/embeddinggemma-300m-ONNX](https://www.endorlabs.com/ai-model/onnx-community-embeddinggemma-300m-onnx)
63. [WebGPU (Wikipedia)](https://en.wikipedia.org/wiki/WebGPU)
64. [WebGPU in 2026 (CODERCOPS)](https://blog.codercops.com/blog/webgpu-browser-gpu-compute-2026)
