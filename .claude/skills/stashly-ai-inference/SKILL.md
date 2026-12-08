---
name: stashly-ai-inference
description: Stashly browser-side AI inference — the shared WebGPU ai-queue and its priorities, Echo text to speech (BlueV3, RenikudPlus, phonemizer), PDF OCR (PaddleOCR PP-OCRv6 default on onnxruntime-web, Tesseract.js Hebrew+English fallback for low confidence, Florence-2, engine + pixel-budget dev switches, per-page streaming), image captions (Florence-2 in a worker, saved as the item description), the search-embedding backfill, and the Tripwire feature. Load when working on OCR, embeddings, image captions, the AI queue, Tripwire, or anything that runs a model in the browser in the Stashly repo.
---

# Stashly Browser AI Inference

Every model in Stashly runs **client-side** on WebGPU, via `@huggingface/transformers` except PaddleOCR, which uses `onnxruntime-web` directly. There is no server-side inference. Consumers: image saliency (thumbnail stage 3), text embedding, PDF OCR.

## The shared queue — `app/workers/ai-queue.ts`

One WebGPU context. Concurrent inference crashes with device-lost / context-busy errors, so **every consumer funnels through `enqueue(fn, priority)`** and exactly one job touches the GPU at a time. Never call a model directly.

```ts
type AiPriority = 'interactive' | 'default' | 'background'
```

| Priority | For |
|----------|-----|
| `interactive` | Someone is watching a spinner — a search query being embedded. Jumps the queue. |
| `default` | Upload-time pipeline work. |
| `background` | Backfills, OCR. Nobody is blocked. |

FIFO within a priority; a waiting `interactive` job goes ahead of waiting `background` work. **A running job is never preempted** — WebGPU gives no way to do that. That constraint is why long jobs must *enqueue in small pieces*: `ocrPages` enqueues per page so an interactive job never waits behind more than one page, and `embedTexts` enqueues per `EMBED_BATCH_SIZE` (16) texts. Any new long-running consumer must do the same.

**Batch size is also a memory limit.** GPU memory grows with batch × sequence length²: MPNet's attention scores alone are batch × 12 heads × 512 × 512 × 4 bytes, about 12.6 MB per text. Unbatched, a 338-chunk file asked WebGPU for one 4,253,024,256-byte buffer, over its 2 GiB per-buffer limit; the call failed and **every later embedding in the tab failed with the same message**. A 170-chunk file fit and took the GPU process from about 5 GB to 10.9 GB, which it never gave back (measured 2 Oct 2026). Never pass a model an unbounded array.

**Models hold their memory until disposed.** On integrated graphics (the dev machine is an Intel UHD with 0 MB dedicated) every byte the GPU holds is system RAM, and a loaded pipeline keeps its buffers until `dispose()` or the tab closes. `embedding.ai.ts` releases the embedding model after `EMBEDDING_IDLE_RELEASE_MS` (60 s) without use, as a `background` queue job so it never releases under a running inference; the next call reloads it. Measured: GPU process 1,551 → 199 MB about 60 s after the last batch (2 Oct, when the model still ran on the page). Captions, depth, Echo, Tripwire and PaddleOCR (`PADDLE_IDLE_RELEASE_MS`, 8 Dec 2026) do the same; Florence-2 OCR, a dev switch, is only evicted.

**Loaded models share a 3,000 MB budget** (8 Dec 2026; `gpuBudgetMB(chosenGpuMemoryGB())`, per tab: a 4 GB card unless the person chose another size in Settings, kept in localStorage and read for every job). `enqueue(fn, priority, model)` takes a `GpuModel` (`{ id, vramMB, release, busy? }`) and first ends the least recently used models until the new one fits. Every client of a GPU model passes one, and calls `gpuModelEnded(model)` whenever its worker ends, for any reason, or the budget counts a model that is gone. `busy` protects a model that works outside the queue (Echo between sentences). `vramMB` is declared on the `AiModel`: the measured peak, null for a model with no WebGPU variant. A new model needs a measurement, not its file size:

| Model | Peak on the GTX 1650, 8 Dec 2026 |
|---|---|
| PaddleOCR small | 1,406 MB |
| MPNet embeddings | 1,328 MB (about 944 at rest) |
| Florence-2 | 1,139 MB |
| Depth Anything V3 | 680 MB |
| GLiNER (Tripwire) | 605 MB |
| BlueV3 (Echo) | 568 MB |

Measured as the GPU process's committed memory (Windows counter "GPU Process Memory"), less its idle level. 3,000 MB keeps OCR and embeddings loaded together, which alternate on every scanned page: 0.55–0.63 s to embed a page's text, against 3.1–3.35 s when the model reloads each time. To read `loadedGpuModels()` in a dev page, import the `ai-queue.ts?t=…` URL that the clients import: the bare URL can be a second, empty copy after an edit.

**The embedding model and PaddleOCR run in dedicated workers** (`app/workers/embedding.worker.ts` since 2026-10-09, `paddle-ocr.worker.ts` since 2026-10-31; see PDF OCR). `embedding.ai.ts` is only its main-thread client, and its API is unchanged. Each batch is still one `ai-queue` job, and that job awaits the worker's reply, so the one-GPU-job-at-a-time rule holds across the page and the worker even though the worker has its own WebGPU device. Release is `worker.terminate()`, which frees that whole device; a worker that errors is discarded and the next call starts a fresh one. Unit tests can't run a real `Worker` (Node env): `app/workers/__tests__/fake-embedding-worker.ts` speaks the same message protocol. The other models (saliency, OCR) still run on the page.

A failure settles the caller *and* frees the queue (`.finally`), because an unreleased `running` flag deadlocks every later job.

**A lost GPU device must drop every cached model.** Windows' GPU watchdog (TDR) can reset the device mid-inference (`DXGI_ERROR_DEVICE_HUNG`, seen 31 Oct 2026 on page 1 of a GLM-OCR run on an NVIDIA Turing card). That reset kills every WebGPU device on the adapter, the embedding worker's included. A model cached across jobs then fails every later call with `[Device] is lost`, and before the fix 30 indexing jobs in a row did. `isDeviceLostError` (`ai-queue.ts`) is the shared check. A model cached on the page goes in `createModelCache(load, dispose)` from the same file: it loads once, forgets a failed load, and `failed(err)` drops and disposes the model on a lost device, returning true so a page loop can `break`. Florence-2 (`ocr-florence.ai.ts`) uses it (GLM-OCR did, until it was deleted on 2 Dec 2026); Florence kept its dead model until 12 Nov 2026. `createModelCache` is tested in `app/utils/__tests__/ai-queue.test.ts`. The worker-backed models end their worker instead: `embedding.ai.ts` on a device-lost reply, `paddle-ocr.ai.ts` on any error. `embedding.worker.ts` also keeps its model in `createModelCache`, so a failed download is retried by the next request rather than replayed until the idle release (15 Nov 2026; tested in `app/workers/__tests__/embedding-worker.test.ts` with transformers.js mocked). `streamOcrPdf` stops the run instead of reloading 623 MB to hang the GPU again on the next page. Saliency runs no model today (native `FaceDetector`, then a centre crop; the ViT call in `thumbnail.ai.ts` is commented out). The demo-only `PipelineManager` (`stash.ai.ts`) resets on its own device's `device.lost`, which an adapter-wide reset triggers. Any new consumer that caches a model uses `createModelCache` or ends its worker.

`aiQueueDepth()` exposes `{ waiting, running }` for status UI.

## The feature registry — `app/ai/`

Model work that runs per item is a **feature**: a folder `app/ai/features/<id>/` exporting one `defineAiFeature({...})`, listed once in `app/ai/registry.ts`. The indexing queue (`selectFeatures` after the metadata step), the item panel's buttons (`manualFeatures`) and, from phase 6 of Tripwire, the share dialog (`shareFeatures`) run features without naming them. Caption and OCR are features. OCR runs through the registry by default, and the `stashly:ai-registry` localStorage switch returns features to their legacy machines (`registry-switch.ts`).

The contract (`app/ai/feature.ts`): `id`, an optional `gate` (an `AiGates` key), a pure `appliesTo(target)`, optional `manual: { label }` for a button, `run(run)`, which gets the in-memory `File`, a signal and `emitChunks`, and two optional fields added 2 Dec 2026:

- `share.run({ itemId, trigger: 'share', signal })` runs before a share link exists. There is **no File** at share time, so it reads what the server stored or what an upload-time run cached. It is gated like an upload run.
- `models`: every model the feature may load, each an `AiModel` (`app/ai/models.ts`): `{ id, name, variants }`, variants best first, each the set of files loaded together. A file is an `AiModelSpec`, `{ repo, revision, file, bytes, sha256, backend: 'webgpu' | 'wasm', dtype }` (`dtype: null` for a config or vocabulary). `defineAiFeature` rejects a revision that isn't a 40-character commit, so a branch never decides what runs. All five features declare theirs since 8 Dec 2026; the embedding model isn't a feature and is in `app/ai/embedding-model.ts`. Tesseract's language data isn't declared (it comes from an npm CDN, not a Hugging Face commit).

**What this browser can run** (`app/ai/capabilities.ts`, 8 Dec 2026): `detectAiDevice()` asks for the adapter once per tab (`webgpu`, `shaderF16`, `maxBufferSize`, `gpuName`). `modelUnavailableReason(model, device)` says why no variant runs here, and `pickModel(specs, device)` takes the first file that can; both know that fp16 and q4f16 need `shader-f16` on WebGPU. Don't write another `requestAdapter` check in a client. WebGPU doesn't report a card's memory, so `aiTier(device, memoryGB = 4)` takes it as an argument: T0 no WebGPU, T1 under 6 GB, T2 under 12 GB, T3 the rest.

**Model files: `app/ai/model-cache.ts`** (8 Dec 2026), one Cache Storage bucket (`stashly-models-v1`) keyed by pinned URL. Never `caches.open` or `fetch` a model file in a worker.
- `loadModelFile(spec, onChunk?)` / `loadModelJson` return a file's bytes: stored, moved from an older bucket, or downloaded. A file is stored only after its size and SHA-256 match its declaration, so reads don't hash again. Storing a file drops the same repo's other revisions, so a new pin needs no bucket rename. `trackDownload(specs, report)` gives the `onChunk` that reports one total across several files and stays silent when all are stored.
- transformers.js models load inside `withVerifiedFiles(env, files, report, load)`. It fetches and checks every declared file first, serves them through `env.customCache`, and answers 404 through `env.fetch` for any other file of that model, so **every file the load reads must be declared**. Not `local_files_only` (throws in a browser unless `allowLocalModels`, which would ask our own server for `/models/…`) and not a download inside the custom cache (the library swallows the cache's error and downloads unchecked).
- Don't load a pinned model with `pipeline()`: transformers.js 4.3.0 reads `config.json` from `main` whatever `revision` says. `embedding.worker.ts` builds `FeatureExtractionPipeline` from `AutoTokenizer` and `AutoModel`, with identical vectors.
- `app/ai/model-library.ts` is the settings page's view of it: every model (Tesseract included) with what is stored, `modelLibrary.download` and `modelLibrary.remove`. A store outside React, so a download outlives the page. A new model appears there through its feature's `models`; its `use` line is shown under its name. A variant is what loads together: BlueV3 has one per voice. `keepModelsStored()` asks for persistent storage when someone presses an AI button (`runFeatureNow`), because Firefox shows a prompt.
- The five older buckets (`OLD_CACHES`) are read until each file is first used. Tesseract keeps its own data in IndexedDB; ONNX Runtime's WASM stays in `transformers-cache`.

**Every saved result leaves a `DerivedArtifact` row** (8 Dec 2026, `prisma/models/derived-artifact.prisma`): one per item and feature, with the output version, the status and the weight files that ran (`AiModelUse`: repo, revision, file, dtype, backend). The result itself stays where it was; the row says the feature ran and what made it.
- Captions, OCR pages and Tripwire scans write it in the transaction that saves the result (`artifactUpsert`), from the `madeBy` field (Tripwire: its own model fields). `recordResult` (`app/ai/results.ts`, intent `record_ai_result`) is for what the browser finishes alone: depth maps and narrations after their PUTs, the end of an OCR run, a caption run with nothing to say. A new feature uses one of the two.
- OCR is `partial` from its first page and `complete` only when every page was read and saved, so a closed tab, a failed page or a document past `OCR_MAX_PAGES` stays partial.
- `models` is null when it wasn't recorded (results older than the table) and `[]` when no model ran. Name what actually ran, never the declared default: `paddleOcrPage` returns its `backend`, and a browser without a GPU adapter goes straight to the CPU path.
- Raise a version in `AI_RESULT_VERSIONS` when a feature's output changes enough to make old results again (Tripwire: `SENSITIVE_DETECTORS_VERSION`).
- Whatever drops a scan drops its row, and replacing an item's chunks drops OCR's too. Not recorded: embeddings, a depth run that found no depth, saliency crops.
- Two upload paths save captions: the legacy `caption.machine` (the default) and the registry feature. Both send `madeBy`.

**Tripwire** (`app/ai/features/tripwire/`, gate `shareScan`, off by default): `runTripwire` reads the item's chunks (`intent=sensitive_scan_text`), runs the exact detectors (`app/utils/sensitive-detectors.ts`: cards, Israeli IDs, IBANs, Israeli phones, credentials; `SENSITIVE_DETECTORS_VERSION` 2 since phones on 3 Dec 2026) over all of them, then GLiNER-PII chunk by chunk through `tripwire.ai.ts` → `tripwire.worker.ts` (one AI-queue job per chunk; fp32 on WebGPU, quint8 on WASM after any WebGPU failure; worker ended after 60 s idle), merges the two (exact wins on overlap) and saves. A stopped run saves what it has as `partial`. The pure decoder is `app/utils/gliner.ts`. Measured 2 Dec 2026 on real PDFs, GTX 1650: about 850 ms per full 1,500-character chunk on WebGPU (17 s for a 20-chunk PDF), 685 ms warm per short text on WASM. Most files therefore won't fit a 4 s share budget, and the upload-time scan is the main path. No `password` label (it fired on code identifiers), and `national id number` has its own 0.65 floor (SVG path data scored 0.51–0.60).

**Tripwire's stored scans** (`app/.server/sensitivity-actions.ts`, `prisma/models/sensitive.prisma`) hold one `SensitiveScan` per item with its `SensitiveFinding`s. Findings are offsets into the indexed text, never the value. No scan row means "not scanned yet", never "clean". Every write to an item's `SearchChunk` rows (`upsertSearchChunks`, `appendSearchPage`, `saveImageCaption`) deletes its scan in the same transaction. `save_sensitive_scan` sends back the `textVersion` that `intent=sensitive_scan_text` reported (a hash of the item's chunk ids: rewriting or appending text changes it, writing vectors doesn't) and is refused with a 409 when the text changed in between. A new chunk writer must delete the scan and its `DerivedArtifact` row too (`sensitivity-actions.test.ts` covers the three).

Retry server writes inside `run` with `retryAsync` (`app/ai/retry.ts`). A model that failed once won't succeed on a second try. Note: `feature.ts` points at an `app/ai/README.md` that doesn't exist.

## The backfill: files saved earlier

`app/ai/backfill.ts` (pure, tested) with `useAiBackfill` in the layout runs a feature that declares `backfill` on the person's own files that have no current `DerivedArtifact` row: an upload from a phone, a closed tab, a raised version. Captions, OCR and Tripwire have it; depth maps and narrations stay button-only. It follows the AI & privacy switches.

- **What is left comes from the server**, one file per request (`GET /api/items?intent=ai_backfill_candidate`, `findAiBackfillCandidate`): `BACKFILL_WORK` holds each feature's condition. A file must be an hour old (its upload tab may still be working) and, where the browser reads it, at most 50 MB. A partial row counts as not done.
- **When:** 30 s without input, AI queue and indexing queue empty, nothing uploading; checked before each download and each run. A running file finishes. One tab holds the `stashly:ai-backfill` lock, the others wait for it. A pass repeats every 15 minutes, or at once after `wakeBackfill()` (a `BroadcastChannel`): Settings sends it when a switch saves, with the new switches, because the working tab may be another one, and the model library when a download ends.
- **It never downloads a model.** `isBackfillReady` needs the WebGPU files of every model in `backfill.models` stored already. OCR also needs Tesseract's `heb` and `eng` data in IndexedDB, which a browser gets the first time it reads a low-confidence page, so **OCR stays off in a browser that never has**. Tripwire gets only its WebGPU model here.
- **A file that ended, however it ended, isn't run again in this browser**; one cut short gets three tries (`stashly:ai-backfill-attempts` in localStorage). To run one again, remove it there.
- **Settings → AI & privacy shows what is left** (`AiBackfillCard`): `listAiBackfill` gives the ids once per page load, and `useBackfillProgress` subtracts the files this browser finished and reads which feature runs now from the `stashly:ai-backfill:<feature>` Web Locks, in whichever tab.

## Failed runs are counted

`reportAiFailure(featureId, error)` (`app/utils/report-degraded.ts`) sends the feature, a closed reason (`device_lost` among them) and the device tier to `POST /api/metrics`, which raises the Prometheus counter and sends the Vinktar event `ai_run_failed`. Once per feature and reason in a page load, never the error's text. The indexing queue calls it for every failed feature job, and OCR calls it itself because it ends a broken run without throwing. A new feature id goes in `DEGRADED_STAGES` and `AI_FEATURES`.
- `appendSearchPage` skips a page the item already has, so two devices reading one PDF don't repeat its text.
- Not covered: OCR cut short (its saved pages count as text), and a PDF with a text layer that was never indexed.
- Measured 8 Dec 2026, GTX 1650: 40 real images captioned in about 3.5 minutes; a 12-page scan read in about 15 s; Tripwire 8 to 25 s a file with another browser on the same GPU.

## Parallax (depth map)

`app/ai/features/parallax/`, manual button only ("Depth map", never queued after an upload). Depth Anything V3 Mono Large q4f16 (`DEPTH_MODEL`, pinned commit) in `app/workers/depth.worker.ts`, WebGPU only, input 252 px (`DEPTH_INPUT_SIZE`), map 256 px long edge (`DEPTH_MAP_LONG_EDGE`), 8-bit grey PNG with nearest = white. The image stage draws it as a forward-warped mesh (`parallax-canvas.tsx`, `PARALLAX_MAX_SHIFT` 0.015).

**Saved since 4 Dec 2026, found by key, not by table.** After a run, `saveDepthMap` (`run.ts`) gets a 5-minute PUT from `GET /api/depth-map/:itemId?intent=presign` (`presignDepthMapUpload`, **write** access, so a viewer can't replace the owner's map; a 403 is reported as `view-only` and the map stays in that tab) and PUTs the PNG to `depth/{itemId}.png` beside the file, with no ACL header. Plain `fetch`, retried with `retryAsync` (a 403 isn't, via `shouldRetry`). The hint says `saved`, `view only` or `not saved`. It also saves a colour copy of the whole photo, `depth/{itemId}.webp` (512 px long edge, `makeColorCopy`, uploaded before the map), which the gallery's always-on sway draws from (`stashly-gallery-views` skill); without one the map still works on the item page. On a later visit the item page's loader streams `getStoredDepthMap` (one item read + one `HeadObject`, unawaited) and `useStoredDepthMap` publishes it to the `depthMaps` store unless this tab already made one; the signed file name carries the object's last-modified time, so a map made again isn't served from the browser cache. Delete and orphan-sweep handling: `stashly-item-lifecycle` skill.

## Echo (read aloud), phases 1–2 of 5

Text to speech for Hebrew and English (`docs/local-ai-features.md` feature 2; spike 7 Dec 2026, owner listened and chose). **BlueV3** v3.0.1 fp32 on WebGPU (`notmax123/BlueV3-onnx` @e9fbcd9: MIT, vocoder BigScience OpenRAIL-M, voices LibriTTS-R CC BY 4.0 — credit them where the feature shows), voices `noa` and `adam`; **RenikudPlus** int8 on WASM for Hebrew G2P (@679c56c, Apache-2.0 weights); **eSpeak NG through `phonemizer` 1.2.1** for English and Latin words inside Hebrew (owner's choice over building polyg2p to WASM; eSpeak NG is GPL-3.0). Pins and exact sizes: `app/ai/features/echo/models.ts` (388 MB BlueV3, +312 MB once for Hebrew). Kokoro was dropped: its fp16/q4f16/q8f16 graphs give NaN audio on the GTX 1650, fp32 ran at 2.6× real time against BlueV3's 4–6×, and it has no Hebrew. Echo reads only `he` and `en` (`detectEchoLanguage`); other languages get no button.

- `app/utils/echo-text.ts` (pure, tested against blue_onnx's `ipa_text.py` output): language check, sentences, ≤300-token chunks, Latin runs inside Hebrew → English G2P, `normalizeIpa` / `encodeTagged` (ids wrapped in `<he>`…`</he>`; dropping the tags gave wrong durations upstream), `limitPeak` 0.95.
- `app/utils/renikud.ts`: exact-MAP decode, identical to `renikud_onnx.py` on 9/9 real sentences with the same int8 file (7 Dec 2026); `readOnnxMetadata` because ORT Web doesn't expose custom metadata. `app/utils/hebrew-numbers.ts`: the digit front end, word-for-word with the Python on 15 sentences (gender from the counted noun, years, hours, ordinals, identifiers).
- `app/workers/echo.worker.ts` + `echo.ai.ts`: `readAloud(text, { voice })` → 44.1 kHz samples + one `{ text, start, end }` per sentence. One sentence per chunk, one `background` AI-queue job per chunk; G2P is a separate request outside the queue (CPU). 8 Euler steps, CFG 4 baked into the graph, seeded noise per chunk. Worker ended on any error and after 60 s idle.
- Measured on the GTX 1650 (quiet page): 0.8–1.4 s per 5 s Hebrew sentence warm, 5 s for the first (shader compile); G2P 0.7–0.9 s per sentence. **On the Images page with the gallery sway running, inference was 4–5× slower**: don't run Echo beside the sway. int8 BlueV3 and RenikudPlus on WebGPU were 3–5× slower than fp32 / WASM.
- Word timings don't exist (the duration predictor gives one length per chunk), so highlighting is per sentence.
- **Saved since phase 2, found by key, not by table**, like depth maps: `saveNarration` (`app/ai/features/echo/save.ts`) resamples to 48 kHz (`OfflineAudioContext`), encodes Opus 64 kbps mono with WebCodecs `AudioEncoder`, muxes it with our own `app/utils/ogg-opus.ts` (RFC 7845; granules in 48 kHz samples from the pre-skip, last page trimmed to the real end), then PUTs `narration/{itemId}.ogg` and, last, `narration/{itemId}.json` (`NarrationMeta`: lang, voice, model `repo@revision`, duration, sentence segments) through `GET /api/narration/:itemId?intent=presign` (write access; 403 → `view-only`). `?intent=stored` returns signed GETs once the sidecar exists (`getStoredNarration`, one `HeadObject`). Measured 7 Dec 2026: 7.90 s of speech → 63.9 KB (64.7 kbps), encoded in 71 ms, Chrome decodes 7.895 s. Lifecycle: `stashly-item-lifecycle` skill.

## PDF OCR

Recovers text from PDFs that have **no text layer**. Entry: `streamOcrPdf` (in `@/utils/thumbnail-ocr`) runs after `pdfText` compute comes back empty — `ocr.machine.ts` in `app/machines/indexing/` (actor `transcribeScannedPdf` in `indexing.actors.ts`), in the indexing queue's deferred lane, which is paused while uploads are in flight and resumes after 2 s idle. It saves each page and hands the page's chunks to `embed.machine.ts` for vectors; OCR embeds nothing itself (tech-debt item 53).

- **Rasterization** goes through the compute worker (off main thread); **inference** runs on the main thread through the shared queue, matching every other model.
- **Per-page streaming.** `streamOcrPdf(file, onPage)` renders → transcribes → hands over → drops, one page at a time. Two reasons: a closed tab at page 12 of 15 no longer throws away twelve pages of work (~30s/page), and exactly one decoded bitmap is alive at a time. `onPage` is awaited so persistence back-pressures rendering.
- Each page is persisted immediately via the `save_ocr_page` intent on `POST /api/items`. That intent is in `SEARCH_INDEX_INTENTS` (`app/utils/revalidation.ts`) — it must not revalidate loaders.
- `ocrPdfFallback` is the non-streaming counterpart; the upload path uses the streaming one.
- **Best-effort by construction.** No WebGPU, a model that won't download, a page that won't rasterize — the document stays indexed by name and tags, exactly as it would have been. The failure is *reported*, not swallowed, so a systematically broken OCR path is visible rather than looking like "this PDF just has no text".
- `OCR_MAX_PAGES = 15`, in `ocr-engine.ts` (engine-neutral).

### Default engine: PaddleOCR PP-OCRv6 (since 31 Oct 2026)

`app/workers/paddle-ocr.worker.ts` runs Baidu's official `PaddlePaddle/PP-OCRv6_small_det_onnx` (10 MB) and `_small_rec_onnx` (21 MB) in a **dedicated worker**; `paddle-ocr.ai.ts` is its main-thread client (one AI-queue job per page awaits the worker's reply). **Any error reply or crash ends the worker** and the next page starts a fresh one: after a GPU reset, ONNX Runtime on the page stayed broken until a reload (`DEVICE_REMOVED`, then "another WebGPU EP inference session is being created" forever, plus a bare-number error that `isDeviceLostError` can't match). Measured 31 Oct 2026: zero main-thread long tasks during a 12-page run, 12.3–12.5 s warm (17.5 s on the page). These are the same files `paddlex --paddle2onnx` produces from the Paddle models (PaddleOCR docs, "Obtaining ONNX models"); convert ourselves only for a graph we change (e.g. GPU argmax) or a model with no ONNX release. It uses **`onnxruntime-web` directly** (`onnxruntime-web/webgpu`, WebGPU then WASM), not transformers.js. transformers.js 4.3 has no `paddleocr_vl` architecture, and the PaddleOCR-VL ONNX exports on the Hub are CPU/OpenVINO builds without a KV cache, so VL is not an option in the browser. Port of the `runemic-ai/ocr-arena` Space's `paddle.js`.

- **Pure half** in `app/utils/paddle-ocr.ts`, unit-tested: dictionary from `inference.yml`, detector input (long side 960, multiples of 32, BGR, ImageNet norm), DB box extraction with v6 thresholds 0.2 / 0.45 / unclip 1.4 (the Space hard-codes v5's), recognizer input (height 48), greedy CTC, reading order, `pageConfidence`.
- **Models pinned to commits** in `app/ai/features/ocr/models.ts`, stored by the shared model cache.
- **Sessions are created one after the other**: ORT's WebGPU backend throws "another WebGPU EP inference session is being created" on a parallel create.
- The ORT WASM file is the build's own asset (Vite emits it from `import.meta.url`), not a CDN.
- **No Hebrew.** A page whose `pageConfidence` is below `PADDLE_FALLBACK_BELOW` (0.89) is re-read with **Tesseract** (`app/workers/tesseract-ocr.ai.ts`, tesseract.js 7, Apache-2.0, `heb`+`eng` best_int data from jsDelivr, cached in IndexedDB) in `streamOcrPdf`. Tesseract runs on the CPU in WebAssembly in its own worker, so it can't reset the GPU; it doesn't go through `ai-queue`. Its worker script and SIMD+LSTM core are our own `?url` assets (`tesseract.js-core` is a direct dependency for that). Measured 2 Dec 2026 on a real 2-page Hebrew scan: Paddle 0.71/0.69 → Tesseract 0.87/0.88, about 1,000 characters a page, 10 s for the document including model loads. The threshold means "Paddle couldn't read this page", not a language guess; language and script detection were measured on 3 Dec 2026 and rejected (tech-debt item 103: Tesseract alone loses lines, Rivok's Hebrew recognizer is 10–80× slower than Paddle on this GPU, a page-script model misses Hebrew lines on English pages). **A fallback merges, it doesn't replace:** Paddle's lines at confidence ≥ `PADDLE_KEEP_LINE_CONFIDENCE` (0.95) that Tesseract's text lacks are appended to it (`linesMissingFrom` in `app/utils/paddle-ocr.ts`, fed by `PaddlePage.readLines`). Paddle's low page score comes from its guesses at Hebrew (≤ 0.89 on the real scan); its digit and Latin lines read 0.97–1.0, and Tesseract's layout step skipped a phone number in a field of its own at every render size, plus a repeat of an ID (3 Dec 2026). `pageConfidence` skips empty *picture-shaped* regions (aspect < `EMPTY_LINE_MIN_ASPECT` = 3), and empty *line-shaped* regions still count, or a Hebrew page that reads as nothing looks blank. **GLM-OCR was deleted on 2 Dec 2026**: it reset the GPU (Windows TDR) on this NVIDIA Turing again and again.
- Measured 31 Oct 2026 (NVIDIA Turing) on the real 12-page, 443-line "Stashly upload load audit.pdf": 17.5–17.8 s warm through `streamOcrPdf`. `PADDLE_MAX_PIXELS = 2_000_000` (≈A4 at 150 dpi), untuned.
- **Small models, chosen on numbers (31 Oct 2026).** All four det/rec pairs of `PP-OCRv6_small_*_onnx` and `_medium_*_onnx` were run on the same 12 rendered pages of that scan (in-app browser, warm, two passes in opposite orders), scored against its source markdown (word precision / recall; recall is low for all because the markdown carries link URLs the page doesn't show). small/small 31 MB: 97.8% / 59.5%, 780 lines, 9.6–13.5 s. medium det: +6 lines, +0.3 pt precision, 15.1–24.7 s. medium rec: +0.1 pt, 20.1–24.8 s. medium/medium 139 MB: 98.2% / 59.9%, 33.9–41.7 s. About 0.4 pt of words for 2.5–3.5× the time and 4.5× the download, so small stays. Re-test medium on degraded scans or small print if those appear; the four medium/small files share the same `inference.yml` settings, so a swap is URLs and pins only.
- **Cost grows with lines, not pixels.** Each page logs `detect / recognize / decode` and the recognizer output size. The recognizer emits ~18,000 class scores per step, so a dense page copies 120–370 MB back from the GPU, and that readback dominates. Lines are batched 8 per run, sorted by aspect ratio and zero-padded (`REC_BATCH_SIZE`): recognition 12.9 → 7.0 s on that file, total −25%. The next lever is an argmax on the GPU (an ONNX graph edit), not more batching. Measure on a real PDF, not a synthetic page: synthetic pages hid this speed-up.

- **Lost GPU: the page is read again on the CPU**, and the tab's later pages stay there (8 Dec 2026). A CPU page gave the same text in 39–44 s against about 3 s, so CPU pages take turns among themselves and stay off the AI queue: searches took 24–65 ms while one was being read. Tested with a simulated lost device, not a real GPU reset.

### Dev switches (localStorage, not settings or env)

`app/utils/ocr-engine.ts`. Tesseract alone and Florence-2 base-ft (~340MB, English-only) stay selectable:

| Key | Values | Notes |
|-----|--------|-------|
| `stashly:ocr-engine` | `paddle` (default) \| `tesseract` \| `florence` | A stored `glm` or `compare` (both removed) falls back to `paddle` |
| `stashly:ocr-max-pixels` | number | Pixel budget per page render, for whichever engine runs |

They live in `localStorage` because they are developer switches that must survive a reload mid-experiment and change without a rebuild. Blocked storage falls back to the default rather than breaking uploads.

Engines without a budget of their own (Florence-2, Tesseract alone) render at `OCR_DEFAULT_MAX_PIXELS` (≈1.0M px); a Tesseract re-read uses the Paddle render (2.0M px). Report real measurements, never `unknown` placeholder telemetry.

## Image captions

`app/workers/caption.worker.ts` runs **Florence-2 base-ft** (`onnx-community/Florence-2-base-ft`, MIT), task `<MORE_DETAILED_CAPTION>`, in a dedicated worker with the OCR path's dtypes (fp16 vision and embeddings, q4 encoder/decoder, ~340 MB, one browser cache for both). `caption.ai.ts` is its page client: one `'background'` queue job per image, the worker ended on **any** error or after `CAPTION_IDLE_RELEASE_MS` (60 s) unused, and `{ status: 'unavailable' }` (no throw) without WebGPU `shader-f16`. The worker decodes the uploaded `File` itself and draws it at most 1024 px on its long side. Florence-2's processor is **image first**, `processor(image, task)`; the chat VLMs (SmolVLM) are text first, `processor(prompt, images)`. `cleanCaption` (`app/utils/caption-text.ts`, unit-tested) drops "In this image we can see …" and similar openers, repeated and unfinished sentences, and anything under three words.

**Chosen on numbers, 30 Nov 2026**: 24 real stash images (14 UI screenshots, 6 phone photos, 4 diagrams), NVIDIA Turing, in-app browser, warm. SmolVLM2-256M (Apache 2.0, 189 MB) called most screenshots "a Google search for …", returned nothing for 3 photos, and with image splitting returned nothing at all and took 65 s on one photo. SmolVLM-500M (358 MB) read diagram titles but named apps and quoted chat text that weren't there. Florence-2 described photos accurately, read diagram titles and kept screenshots vague without invented names: through the worker 1.62 s median, 2.52 s p90 per image, no errors, identical over two passes. Screenshot captions say little ("white boxes… a button that says Search"); re-test if a better MIT/Apache model appears, on the same mix.

Runs from the indexing queue's deferred lane (`caption.machine.ts`, gated by the **Caption** switch, `getAiGates().caption`); the server writes `Item.description` only when it is empty (`saveImageCaption`). See the `stashly-search` skill for the index side.

## Search-embedding backfill

Heals `SearchChunk` rows whose `vector` is NULL — chunk text is written server-side *before* the browser embeds it, so any interrupted run (tab closed, navigation, WebGPU fault) leaves passages permanently invisible to semantic search with no error to show for it.

Pure policy in one file, effects in a hook:

- `app/utils/embedding-backfill.ts` — pure policy, no fetch/DOM, unit-tested. `PENDING_EMBEDDING_BATCH = 32`, `PENDING_EMBEDDING_MAX = 100`, `MAX_BACKFILL_BATCHES = 8`. `clampPendingLimit` treats the limit as untrusted URL input (`''`, `'abc'`, `'-5'`, `'1e9'` must all land somewhere sane).
- `app/hooks/useEmbeddingBackfill.ts` — effects. **Once per tab** (module flag, not per-mount, so client navigation doesn't restart it) and **one tab at a time** (the `stashly:embedding-backfill` Web Lock via `runInOneTab`; a tab that finds it held reports `skipped`, "Running in another tab"), idle-scheduled, batched and capped, enqueued at `background` priority, silent on failure.
- `pending_search_embeddings` loader intent + `save_search_chunk_embeddings` action intent in `app/routes/api/items.ts`.
- Status UI: `app/components/core-components/embedding-backfill-status.tsx`.

A document whose owner never returns stays unembedded — covering that would need a server-side pass.

## Related

- Thumbnail stage 3 (salient crop) also rides this queue — see the `stashly-thumbnail-pipeline` skill.
- What consumes the OCR text and the embeddings — see the `stashly-search` skill.
- Tests: `app/utils/__tests__/ai-queue.test.ts`, `embedding-backfill.test.ts`.
