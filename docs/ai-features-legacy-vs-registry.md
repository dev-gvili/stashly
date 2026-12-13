# AI features: the legacy machines vs the feature registry

**Written 13 Dec 2026, from `main` at `340df992`. Not committed.**

Every statement below was read from the code at that commit, from its git history, or from this session's E2E runs. Each one links to its source. Where something is a judgement rather than a fact (the pros and cons), it says so. Measured numbers are quoted with their source; none were taken for this report.

---

## Contents

1. [The short version](#1-the-short-version)
2. [What runs where today](#2-what-runs-where-today)
3. [How we got here](#3-how-we-got-here)
4. [The parts both ways share](#4-the-parts-both-ways-share)
5. [The old way: one machine per feature](#5-the-old-way-one-machine-per-feature)
6. [The new way: the feature registry](#6-the-new-way-the-feature-registry)
7. [The switch that chooses between them](#7-the-switch-that-chooses-between-them)
8. [Caption and OCR side by side](#8-caption-and-ocr-side-by-side)
9. [Model workers, one by one](#9-model-workers-one-by-one)
10. [The design doc against the code](#10-the-design-doc-against-the-code)
11. [Server side: routes, actions, tables](#11-server-side-routes-actions-tables)
12. [Findings](#12-findings)
13. [Tests](#13-tests)
14. [What this report did not check](#14-what-this-report-did-not-check)

---

## 1. The short version

There are two ways a browser AI job runs after an upload, and **both are live at the same time**:

- **The old way (legacy).** One hand-written XState machine per job (`caption.machine.ts`, `ocr.machine.ts`). The indexing queue names each one and spawns it.
- **The new way (registry).** A job is a "feature", meaning a folder under `app/ai/features/<id>/` exporting one `defineAiFeature({...})`. It is listed once in `app/ai/registry.ts`, and one generic machine (`feature.machine.ts`) runs every feature.

Which way runs **after an upload** is decided per feature, per browser, by a developer switch in localStorage (`stashly:ai-registry`, [`registry-switch.ts`](../app/ai/registry-switch.ts#L23)). With nothing stored, only `ocr` takes the registry ([`DEFAULT_REGISTRY_FEATURES`](../app/ai/registry-switch.ts#L26)). The switch is read in **one place only**, the upload path ([`indexing-queue.machine.ts:161-174`](../app/machines/indexing/indexing-queue.machine.ts#L161)). The item panel's buttons and the idle backfill always use the registry.

It is not a user setting. User settings are the AI & privacy switches, stored in the database. The developer switch can't turn on a feature whose AI & privacy switch is off, because [`selectFeatures`](../app/ai/registry.ts#L45) checks that switch first. It only chooses which code runs a feature that is already allowed.

The model code underneath is **the same for both ways**: both call `captionImage` ([`caption.ai.ts:127`](../app/workers/caption.ai.ts#L127)) and `streamOcrPdf` ([`thumbnail-ocr.ts:75`](../app/utils/thumbnail-ocr.ts#L75)). The two ways differ in orchestration (who decides, retries, records and reports), not in how models load or run.

Findings, detailed in [section 12](#12-findings) (the design doc's drift is in [section 10](#10-the-design-doc-against-the-code)):

1. **Earmark never runs after an upload.** It isn't in the default list and has no legacy machine, so with "Sound search" on, uploads aren't indexed for sound. Found by this session's E2E spec.
2. **Tripwire's code is built to scan uploads and saved files**, not only at share time. That contradicts the owner's rule (13 Dec): Tripwire scans only when someone shares. Today it doesn't scan uploads only because it is missing from the default list. The backfill does scan saved files when "Scan before sharing" is on.
3. **The registry's share hooks (`shareFeatures`, `AiFeature.share.run`) have no caller.** The share dialog runs Tripwire directly.
4. **Caption runs one way at upload and the other way everywhere else**: legacy at upload, registry for the button and the backfill.
5. `feature.ts` and `ai-actions.tsx` point to `app/ai/README.md`, which **does not exist**.
6. **Settings shows two switches that do nothing.** "Transcribe audio" and "Transcribe video" are on by default, but nothing runs Whisper on uploads ([ai-gates.ts:9](../app/machines/indexing/ai-gates.ts#L9)).
7. **The design doc (`docs/local-ai-features.md`) has drifted from the code** on all four built features and on the Foundations. Its Tripwire section still says "most files are scanned at upload".

---

## 2. What runs where today

A feature can start from four triggers ([`AiTrigger`](../app/ai/feature.ts#L37)). This table shows which code runs for each, with no `stashly:ai-registry` value stored.

| Feature | After an upload | Item panel button | Idle backfill (saved files) | Share dialog |
|---|---|---|---|---|
| **caption** (Florence-2) | **Old way**: [`caption.machine.ts`](../app/machines/indexing/caption.machine.ts#L37), if the "Caption" switch is on | New way: "Caption" button | New way, if "Caption" is on | — |
| **ocr** (PaddleOCR + Tesseract) | **New way**: [`features/ocr`](../app/ai/features/ocr/index.ts), if "Read PDFs for search" is on | — (no `manual`) | New way, if that switch is on | — |
| **tripwire** (detectors + GLiNER) | **Not run.** Allowed by its definition, but missing from the default list | — | New way, if "Scan before sharing" is on | **Neither way**: `useTripwireScan` → `runTripwire` directly |
| **earmark** (CLAP) | **Not run.** Missing from the default list, no legacy machine (finding 1) | New way: "Index sounds" | New way, if "Sound search" is on | — |
| **parallax** (Depth Anything V3) | — (`manualOnly`) | New way: "Depth map" | — | — |
| **echo** (BlueV3 TTS) | — (`manualOnly`) | New way: "Listen" | — | — |
| *search embeddings* (MPNet) | Not a feature: [`embed.machine.ts`](../app/machines/indexing/embed.machine.ts#L33), for both ways | — | Not a feature: `useEmbeddingBackfill` | — |

Sources: each feature's `index.ts` under [`app/ai/features/`](../app/ai/features), [`deferFollowUps`](../app/machines/indexing/indexing-queue.machine.ts#L144), [`drainBackfill`](../app/ai/backfill.ts#L192), [`AiActions`](../app/components/core-components/ai-actions.tsx#L141) and [`useTripwireScan`](../app/hooks/useTripwireScan.ts#L61).

What each feature declares (this decides which of the four triggers can reach it):

| Feature | `gate` (AI & privacy switch) | `manual` | `manualOnly` | `backfill` | `share` | Declared in |
|---|---|---|---|---|---|---|
| caption | `caption` | "Caption", only without a description | — | `input: 'file'`, models caption + embedding | — | [caption/index.ts](../app/ai/features/caption/index.ts#L12) |
| ocr | `index` | — | — | `input: 'file'`, models OCR + embedding, `ready`: GPU and Tesseract data stored | — | [ocr/index.ts](../app/ai/features/ocr/index.ts#L13) |
| tripwire | `shareScan` | — | — | `input: 'none'`, GPU model, `ready`: GPU model works here | `run` at `interactive` priority | [tripwire/index.ts](../app/ai/features/tripwire/index.ts#L27) |
| parallax | — | "Depth map" | yes | — | — | [parallax/index.ts](../app/ai/features/parallax/index.ts) |
| echo | — | "Listen", `input: 'none'` | yes | — | — | [echo/index.ts](../app/ai/features/echo/index.ts) |
| earmark | `soundSearch` | "Index sounds", `input: 'none'` | — | `input: 'none'`, CLAP audio model | — | [earmark/index.ts](../app/ai/features/earmark/index.ts#L25) |

---

## 3. How we got here

From `git log` on the files involved:

| Date | Commit | What changed |
|---|---|---|
| 31 Oct 2026 | `42502a5d` | Metadata saved at once; embedding and OCR moved into their own machines in a deferred lane (tech-debt item 53). This is the start of the old way's current shape. |
| 30 Nov 2026 | `cb5f7b3e` | `caption.machine.ts` added to the deferred lane: the old way's caption. |
| 1 Dec 2026 | `e72414bd` | **Registry introduced**, with caption as the pilot. Its message says caption "runs side by side with the legacy caption machine behind a per-feature localStorage switch (stashly:ai-registry), so nothing is removed until it is verified". It also added `deferred.runNow` (the button path). |
| 1 Dec 2026 | `9d2bc886` | OCR ported and **made the registry default**. Tested on one real 15-page scan: "the same hit counts as the legacy-processed copy". It says "Caption stays on its legacy machine until it is verified the same way" and "Nothing is removed until the owner approves." |
| 2 Dec 2026 | `f2624bf9` | Registry features can declare `share` and their models. |
| 2 Dec 2026 | `c3623304` | Tripwire as a registry feature. Its message says it "runs at upload (not scanned PDFs, which OCR rewrites, nor media) and at share time". |
| 3 Dec 2026 | `f8503d65` | Depth map, a manual-only registry feature. |
| 7 Dec 2026 | `029bf641` | Echo's Listen button, a manual-only registry feature. |
| 8 Dec 2026 | `324a5105`, `9e6bc28f`, `4019d4ad`, `f9999d9c`, `f805bf4a`, `c81402f6` | Device detection and pinned model declarations; one verified model cache; `DerivedArtifact` records; the idle backfill; cross-tab wake-up; the Settings view of all of it. |
| 12 Dec 2026 | `340df992` | Earmark, a registry feature with a button and a backfill. It has no legacy machine and isn't in the default list. |

---

## 4. The parts both ways share

Neither way works alone. Both sit on the same upload hand-off, queue, metadata step, embedder, model clients, server intents and records.

### 4.1 Diagram: the shared pipeline and where it splits

```mermaid
flowchart TD
  U["Upload finishes: status itemCreated<br/>upload.machine.ts"] --> R["UploadThumbnailRunner<br/>upload-thumbnail-runner.tsx"]
  R -->|"enqueueIndexing(itemId, file)"| Q["indexingQueue actor<br/>client.ts"]
  R -->|"pause while bytes move,<br/>resume 2 s after"| Q
  Q --> M["metadata lane<br/>indexingItemMachine"]
  M -->|"POST save_media_metadata"| S1[("Search + SearchChunk<br/>+ facets")]
  M -->|"item.finished: chunks, needsOcr, file"| D{"deferFollowUps"}
  D -->|"chunks"| E["embed job<br/>embedMachine"]
  D -->|"legacy: needsOcr, index on,<br/>registry flag off for ocr"| LO["ocrMachine"]
  D -->|"legacy: captionable image, caption on,<br/>registry flag off for caption"| LC["captionMachine"]
  D -->|"registry: selectFeatures and<br/>isRegistryFeatureEnabled"| F["featureMachine<br/>one per feature and item"]
  LO -->|"pageChunks"| E
  LC -->|"captionChunks"| E
  F -->|"chunks"| E
  E -->|"POST save_search_chunk_embeddings"| S2[("SearchChunk.vector")]
  B["Item panel button<br/>useAiFeature.run"] -->|"runFeatureNow, trigger manual"| F
  BF["Idle backfill<br/>useAiBackfill"] -->|"runFeatureNow, trigger backfill"| F
```

### 4.2 Shared components

| Name | Kind | What it does | Why both ways need it | Where |
|---|---|---|---|---|
| `UploadThumbnailRunner` | React component | Watches the upload actor. For every file that reaches `itemCreated` it calls `enqueueIndexing` once and holds the file for its thumbnail. Pauses the deferred lane while any file is in flight and resumes it 2 s (`DEFERRED_RESUME_DELAY_MS`) after none is. | It is the only place uploads enter indexing. | [upload-thumbnail-runner.tsx:52](../app/components/upload/upload-thumbnail-runner.tsx#L52), hand-off [:66](../app/components/upload/upload-thumbnail-runner.tsx#L66), pause/resume [:121](../app/components/upload/upload-thumbnail-runner.tsx#L121) |
| `indexingQueue` | XState actor (module scope) | The tab's one queue. Started at import, exposed on `window.__indexingQueue`. | Spawns legacy machines and the feature machine alike. | [client.ts:14](../app/machines/indexing/client.ts#L14) |
| `enqueueIndexing` | Function | Sends `enqueue { itemId, file }`. | Upload entry point. | [client.ts:43](../app/machines/indexing/client.ts#L43) |
| `pauseDeferredIndexing` / `resumeDeferredIndexing` | Functions | Send `pauseDeferred` / `resumeDeferred`. A pause starts nothing new; running jobs finish. | Keeps GPU work off the upload's bandwidth. | [client.ts:54](../app/machines/indexing/client.ts#L54), [:65](../app/machines/indexing/client.ts#L65) |
| `indexingQueueMachine` | XState machine (parallel) | Metadata lane (2 at a time) and deferred lane (2 at a time, `running` / `paused`). | **The fork between the two ways is inside it** (`deferFollowUps`). | [indexing-queue.machine.ts:52](../app/machines/indexing/indexing-queue.machine.ts#L52) |
| `deferFollowUps` | Machine action | After a file's metadata step ends `indexed`, queues an embed job for its chunks, then the legacy OCR job, the legacy caption job and the registry feature jobs (§7). | Decides which way runs. | [indexing-queue.machine.ts:144](../app/machines/indexing/indexing-queue.machine.ts#L144) |
| `startDeferredJobs` | Machine action | Spawns the next deferred job by `kind` (`embed`, `feature`, `caption`, `ocr`), wires its emitted events (chunks → embed job; failed → console + `reportAiFailure`) and frees the slot when it completes. | Runs both kinds of job. | [indexing-queue.machine.ts:212](../app/machines/indexing/indexing-queue.machine.ts#L212) |
| `DeferredJob` | Type | `embed` \| `ocr` \| `caption` \| `feature`. | The queue's vocabulary covers both ways. | [indexing.types.ts:205](../app/machines/indexing/indexing.types.ts#L205) |
| `indexingItemMachine` | XState machine | Reads metadata in the compute worker, saves it (`save_media_metadata`), retries the save (`MAX_ATTEMPTS` 2, `RETRY_DELAY_MS` 800). Outputs `chunks`, `needsOcr` and `file`. | Produces the `needsOcr` and `file` that both ways' `appliesTo` / guards read. | [indexing-item.machine.ts:49](../app/machines/indexing/indexing-item.machine.ts#L49) |
| `embedMachine` | XState machine | Embeds a set of chunks on the GPU and saves the vectors; ends `embedded` or `withoutVectors`. | Neither way makes vectors. Both hand chunks out and the queue turns them into embed jobs. | [embed.machine.ts:33](../app/machines/indexing/embed.machine.ts#L33) |
| Actors `readMetadataFromFile`, `saveMetadataToServer`, `embedChunksOnGpu`, `saveVectorsToServer` | `fromPromise` actors | One step each: read, save, embed, save vectors. | Used by the shared machines above. | [indexing.actors.ts:37](../app/machines/indexing/indexing.actors.ts#L37), [:52](../app/machines/indexing/indexing.actors.ts#L52), [:78](../app/machines/indexing/indexing.actors.ts#L78), [:97](../app/machines/indexing/indexing.actors.ts#L97) |
| `useIndexingRevalidation` | Hook | One `revalidate()` per batch once metadata saves drain, only on facet routes. | AI writes never revalidate. This is the one write that does. | [hooks.ts](../app/machines/indexing/hooks.ts) |
| `AiGates`, `getAiGates`, `setAiGates` | Module state | The tab's copy of the AI & privacy switches. Defaults: caption, index and transcribe on; `shareScan` and `soundSearch` off. | Read synchronously by the legacy guards and by `selectFeatures`. | [ai-gates.ts](../app/machines/indexing/ai-gates.ts) |
| Layout loader + effect | Route | `getAiPreferences(userId)` in the loader, then `setAiGates(aiPrefs)` in an effect. | Seeds the gates on every page load. | [layout.tsx:56](../app/routes/layout.tsx#L56), [:91](../app/routes/layout.tsx#L91) |
| `AiSettings` | Component | Calls `setAiGates(prefs)` and `wakeBackfill({ gates })` when a switch saves. | Keeps this tab and the backfill tab current. | [ai-settings.tsx:86](../app/components/settings/ai-settings.tsx#L86) |
| `/:me/settings/ai` action | Route action | `set_ai_pref` → `setAiPreference`. | Where a switch is saved (database, `UserPreference`). | [settings/ai.tsx:25](../app/routes/settings/ai.tsx#L25), [`getAiPreferences`](../app/.server/settings-actions.ts#L257) |
| `enqueue(fn, priority, model?)` | Function | One GPU job at a time, FIFO within `interactive` > `default` > `background`. Makes room in the GPU budget for `model` first. A failure settles the caller and frees the queue. | Every model call of both ways goes through it. | [ai-queue.ts:149](../app/workers/ai-queue.ts#L149) |
| `isDeviceLostError`, `createModelCache`, `gpuModelEnded`, `aiQueueDepth` | Functions | Device-lost check; a page-side model cache that drops on device loss; tell the budget a worker ended; queue depth for idle checks. | Shared model plumbing. | [ai-queue.ts:188](../app/workers/ai-queue.ts#L188), [:216](../app/workers/ai-queue.ts#L216), [:108](../app/workers/ai-queue.ts#L108), [:253](../app/workers/ai-queue.ts#L253) |
| `captionImage` | Function | Florence-2 in `caption.worker.ts`, one AI-queue job per image, default priority `background`. Returns `unavailable` without WebGPU `shader-f16`. | **Called by both** the legacy actor and the registry feature. | [caption.ai.ts:127](../app/workers/caption.ai.ts#L127) |
| `streamOcrPdf` | Function | Renders → transcribes → `onPage` (awaited) one page at a time, up to `OCR_MAX_PAGES`. Engine by `stashly:ocr-engine` (PaddleOCR by default, Tesseract re-read for low confidence, Florence-2 or Tesseract alone as dev switches). | **Called by both** OCR ways. | [thumbnail-ocr.ts:75](../app/utils/thumbnail-ocr.ts#L75) |
| `madeBy`, `modelUse`, `recordResult` | Functions | Build the `madeBy` field (output version + weight files that ran); POST `record_ai_result`, retried, never throwing. | **Used by both**: the legacy actors import them too ([indexing.actors.ts:24-25](../app/machines/indexing/indexing.actors.ts#L24)). | [results.ts:39](../app/ai/results.ts#L39), [:46](../app/ai/results.ts#L46), [:66](../app/ai/results.ts#L66) |
| `captionMadeBy` | Function | `madeBy('caption', …)` for Florence-2's one variant. | The legacy caption save imports it from the registry folder. | [caption/api.ts:24](../app/ai/features/caption/api.ts#L24) |
| `reportAiFailure` | Function | Sends feature id, a closed reason and the device tier to `/api/metrics` (Prometheus counter + Vinktar `ai_run_failed`). Once per feature and reason per page load. | Both ways report through it. The queue calls it for legacy `caption` / `ocr` and for any feature id. | [report-degraded.ts:121](../app/utils/report-degraded.ts#L121) |
| `SEARCH_INDEX_INTENTS` | Set | Intents that never revalidate loaders: `save_ocr_page`, `save_search_chunk_embeddings`, `save_image_caption`, `save_sensitive_scan`, `record_ai_result`, `save_audio_moments`. | Both ways' writes are in it. | [revalidation.ts:34](../app/utils/revalidation.ts#L34) |

---

## 5. The old way: one machine per feature

### 5.1 Explanation

Each job has its own machine with named states, and the queue knows each one by name:

- `deferFollowUps` has an `if` per legacy job that checks its own condition and its AI & privacy switch ([`:161`](../app/machines/indexing/indexing-queue.machine.ts#L161), [`:165`](../app/machines/indexing/indexing-queue.machine.ts#L165)).
- `startDeferredJobs` has a branch per kind that subscribes to that machine's own events (`captionChunks`, `pageChunks`, `failed`) ([`:241-265`](../app/machines/indexing/indexing-queue.machine.ts#L241)).
- The work itself is in `fromPromise` actors in [`indexing.actors.ts`](../app/machines/indexing/indexing.actors.ts).

Adding a job means a new machine, new actors, a new `DeferredJob` kind, a new `if` in `deferFollowUps` and a new branch in `startDeferredJobs`. The old way covers only two jobs, both upload-time: caption and OCR. It has no button path, no backfill and no share path.

`caption.machine.ts` opens with `// legacy: pending removal — replaced by app/ai/features/caption/. Kept running (default) until the owner has verified the registry path and approved deleting this file.` ([caption.machine.ts:1-2](../app/machines/indexing/caption.machine.ts#L1)). `ocr.machine.ts` has no such header. The queue marks its OCR branch `legacy: pending removal` ([indexing-queue.machine.ts:159](../app/machines/indexing/indexing-queue.machine.ts#L159)).

### 5.2 Components

| Name | Kind | What it does | Why it exists | Where |
|---|---|---|---|---|
| `captionMachine` | XState machine | `captioning` → `savingCaption` ⇄ `waitingToRetrySave` → `captioned` \| `kept` \| `skipped` \| `failed`. Emits `captionChunks` after a save and `failed` on failure. | Captions an uploaded image and saves the caption as its description, never overwriting one. | [caption.machine.ts:37](../app/machines/indexing/caption.machine.ts#L37) |
| `captionImageInBrowser` | Actor | `captionImage(file)` with no options, so priority `background`. | The model step. | [indexing.actors.ts:167](../app/machines/indexing/indexing.actors.ts#L167) |
| `saveCaptionToServer` | Actor | POST `save_image_caption` with `caption`, `durationMs`, `madeBy`. Throws on non-2xx. | The save step; the machine retries it. | [indexing.actors.ts:181](../app/machines/indexing/indexing.actors.ts#L181) |
| `ocrMachine` | XState machine | `transcribing` → `transcribed` \| `failed`. Emits `pageChunks` per saved page and `failed`. | OCR of a scanned PDF, page by page. | [ocr.machine.ts:30](../app/machines/indexing/ocr.machine.ts#L30) |
| `transcribeScannedPdf` | Actor | `streamOcrPdf` with an `onPage` that POSTs `save_ocr_page` (**no retry**: a failed page increments `lost` and is skipped) and hands the page's chunks out. Calls `recordResult` when the run was complete, `lost === 0` and not aborted. | The whole OCR run as one actor, so saving back-pressures rendering. | [indexing.actors.ts:118](../app/machines/indexing/indexing.actors.ts#L118) |
| `MAX_ATTEMPTS`, `RETRY_DELAY_MS` | Constants | 2 and 800 ms. With the `canRetry` guard (`attempts < MAX_ATTEMPTS`) a save gets three tries in all. | Shared retry budget for server writes. | [indexing-item.machine.ts:35](../app/machines/indexing/indexing-item.machine.ts#L35) |

### 5.3 Flow: legacy caption after an upload

```mermaid
sequenceDiagram
  autonumber
  participant Run as UploadThumbnailRunner
  participant Q as indexingQueue
  participant Meta as indexingItemMachine
  participant Cap as captionMachine
  participant W as captionImage / caption.worker
  participant AQ as ai-queue enqueue
  participant API as POST /api/items
  participant Emb as embedMachine

  Run->>Q: enqueue {itemId, file}
  Q->>Meta: spawn (metadata lane)
  Meta->>API: save_media_metadata
  API-->>Meta: chunks
  Meta-->>Q: item.finished {chunks, needsOcr, file}
  Note over Q: deferFollowUps: isCaptionableImage(file.type)<br/>and getAiGates().caption<br/>and not isRegistryFeatureEnabled('caption')
  Q->>Q: deferred += {kind: 'caption'}
  Note over Q: deferred lane paused while uploads move bytes,<br/>resumed 2 s after the last one
  Q->>Cap: spawn (deferred lane)
  Cap->>W: captionImageInBrowser(file)
  W->>AQ: enqueue(job, 'background', gpuModel)
  AQ-->>W: caption text or unavailable
  W-->>Cap: CaptionResult
  alt captioned and caption not null
    Cap->>API: save_image_caption (up to 3 tries, 800 ms apart)
    API-->>Cap: {saved, chunks}
    alt saved
      Cap-->>Q: emit captionChunks
      Q->>Emb: spawn embed job for those chunks
    else description already there
      Note over Cap: kept
    end
  else unavailable or nothing worth keeping
    Note over Cap: skipped (no record written)
  end
```

### 5.4 Flow: legacy OCR after an upload

Runs only when the switch value is `-ocr` or `none`, since OCR defaults to the registry.

```mermaid
sequenceDiagram
  autonumber
  participant Q as indexingQueue
  participant Ocr as ocrMachine
  participant T as transcribeScannedPdf
  participant S as streamOcrPdf
  participant API as POST /api/items
  participant Emb as embedMachine

  Note over Q: deferFollowUps: needsOcr and getAiGates().index<br/>and not isRegistryFeatureEnabled('ocr')
  Q->>Ocr: spawn {kind: 'ocr'}
  Ocr->>T: invoke
  T->>S: streamOcrPdf(file, onPage)
  loop each page, up to OCR_MAX_PAGES
    S-->>T: onPage {pageNum, text, models}
    T->>API: save_ocr_page (one try)
    alt 2xx
      API-->>T: chunks
      T-->>Ocr: onPageChunks
      Ocr-->>Q: emit pageChunks
      Q->>Emb: embed job
    else not 2xx
      Note over T: lost++ and go on
    end
  end
  alt complete and lost == 0 and not aborted
    T->>API: record_ai_result (featureId ocr)
  end
  T-->>Ocr: characters
  Note over Ocr: transcribed, or failed on a throw
```

### 5.5 State charts

```mermaid
stateDiagram-v2
  direction LR
  state "captionMachine" as C {
    [*] --> captioning
    captioning --> savingCaption: hasCaption
    captioning --> skipped: otherwise
    captioning --> failed: error
    savingCaption --> captioned: wasSaved
    savingCaption --> kept: not saved
    savingCaption --> waitingToRetrySave: error, retry left
    savingCaption --> failed: error, none left
    waitingToRetrySave --> savingCaption: 800 ms
  }
```

```mermaid
stateDiagram-v2
  direction LR
  state "ocrMachine" as O {
    [*] --> transcribing
    transcribing --> transcribing: pageSaved / emit pageChunks
    transcribing --> transcribed: done
    transcribing --> failed: error
  }
```

### 5.6 Pros and cons (assessment)

Pros:

- Every step is a named, described state, which the Stately editor can show (`state-descriptions.test.ts` requires a `description` on each).
- Retries are visible in the chart (`waitingToRetrySave`).
- No indirection: reading the queue tells you exactly what runs.
- Caption on this path is the one the owner hasn't yet approved replacing ([caption.machine.ts:1](../app/machines/indexing/caption.machine.ts#L1)).

Cons:

- Five places to touch per job (machine, actors, `DeferredJob` kind, `deferFollowUps`, `startDeferredJobs`), and the queue grows with every job.
- Upload only. Buttons, backfill and share can't use these machines, so any job that needs them also needs a registry copy. Caption has both today.
- Legacy OCR drops a page whose save fails on the first try, and still ends `transcribed`, without saying so. The registry's own commit message says so ("where the legacy machine dropped it silently", `9d2bc886`).
- Legacy caption writes no record when the model says too little, so the backfill picks the image up again later (§8).

---

## 6. The new way: the feature registry

### 6.1 Explanation

A feature declares what it is: id, switch, which files it applies to, its models, and optionally a button, a backfill and a share run. It also supplies one `run` function. Nothing outside its folder names it except one line in [`registry.ts`](../app/ai/registry.ts#L19).

- **After an upload**, `deferFollowUps` asks [`selectFeatures`](../app/ai/registry.ts#L45) which features apply. That means switch on, not `manualOnly`, and `appliesTo` true, then filtered by `isRegistryFeatureEnabled`. It queues each as a `feature` job.
- **For a button or the backfill**, [`runFeatureNow`](../app/machines/indexing/client.ts#L99) puts a `feature` job at the front of the same deferred lane.
- **In all cases**, one [`featureMachine`](../app/ai/feature.machine.ts#L79) runs the feature's `run` and forwards the chunks it emits to the embedder.

Results are traced: every save sends `madeBy`, and the server keeps a `DerivedArtifact` row per item and feature.

### 6.2 Components

#### Contract and registry

| Name | Kind | What it does | Why | Where |
|---|---|---|---|---|
| `AiFeatureTarget` | Type | `{ itemId, file, needsOcr }`: the facts `appliesTo` may read. | One place to add a new fact every feature can use. | [feature.ts:22](../app/ai/feature.ts#L22) |
| `AiTrigger` | Type | `'upload' \| 'manual' \| 'share' \| 'backfill'`. | A feature may act differently per trigger (priority, model choice). | [feature.ts:37](../app/ai/feature.ts#L37) |
| `AiFeatureRun` | Type | Target + `trigger`, `signal`, `emitChunks`. | What `run` receives. | [feature.ts:40](../app/ai/feature.ts#L40) |
| `AiShareRun` | Type | `{ itemId, trigger: 'share', signal }`, with no `File`. | Share time has no file in memory. | [feature.ts:58](../app/ai/feature.ts#L58) |
| `AiFeature` | Type | `id`, `gate?`, `appliesTo`, `manual?`, `manualOnly?`, `share?`, `backfill?`, `models?`, `run`. | The contract. | [feature.ts:87](../app/ai/feature.ts#L87) |
| `toFeatureResult` | Function | Turns a bare outcome string into `{ outcome }`. | `run` may return either. | [feature.ts:83](../app/ai/feature.ts#L83) |
| `defineAiFeature` | Function | Checks the id pattern and `assertModel` on each declared model (a pinned 40-character commit, a complete spec). Throws at import time. | A typo fails at load, not as a job that never starts. | [feature.ts:182](../app/ai/feature.ts#L182), [`assertModel`](../app/ai/models.ts#L99) |
| `aiFeatures` | Constant | `[caption, ocr, tripwire, parallax, echo, earmark]`, frozen. Order is queue and backfill order. | The one list. | [registry.ts:19](../app/ai/registry.ts#L19) |
| `createRegistry` | Function | Rejects duplicate ids, freezes the list. | Two features with one job key would replace each other's job. | [registry.ts:27](../app/ai/registry.ts#L27) |
| `selectFeatures` | Function | Switch on, not `manualOnly`, `appliesTo` true (a throw counts as false). | Upload-time choice. | [registry.ts:45](../app/ai/registry.ts#L45) |
| `manualFeatures` | Function | Has `manual` and `appliesTo` true; **ignores the switch** ("a button press is an explicit request"). | The item panel's buttons. | [registry.ts:67](../app/ai/registry.ts#L67) |
| `shareFeatures` | Function | Has `share` and switch on. | Meant for the share dialog; **no caller** (finding 3). | [registry.ts:90](../app/ai/registry.ts#L90) |
| `featureJobKey` | Function | `${feature.id}-${itemId}`. | One running job per feature and item. | [registry.ts:98](../app/ai/registry.ts#L98) |

#### Runner

| Name | Kind | What it does | Why | Where |
|---|---|---|---|---|
| `FeatureJob` | Type | `{ feature, itemId, file, needsOcr, trigger, onDone? }`. | The job a `feature` slot carries. | [feature.machine.ts:21](../app/ai/feature.machine.ts#L21) |
| `runFeature` | Actor | Calls `feature.run({... , signal, emitChunks })` and normalises the result. | The one actor that runs any feature. | [feature.machine.ts:58](../app/ai/feature.machine.ts#L58) |
| `featureMachine` | XState machine | `running` (forwards `chunksReady` as emitted `chunks`) → `done` \| `failed` (emits `failed`). No retry: the feature retries its own writes. | One generic machine instead of one per job. | [feature.machine.ts:79](../app/ai/feature.machine.ts#L79) |
| `runFeatureNow` | Function | Sends `deferred.runNow` with a `feature` job keyed `${jobKey}-${trigger}`. A second call shares the first run's promise. Calls `keepModelsStored()` on a manual run of a feature with models. | Buttons and backfill run in the same lane, so one GPU job at a time still holds. | [client.ts:99](../app/machines/indexing/client.ts#L99) |
| `addRunNowJob` | Machine action | Puts the job at the **front** of the deferred lane. | A button press jumps queued upload work. | [indexing-queue.machine.ts:203](../app/machines/indexing/indexing-queue.machine.ts#L203) |
| `isIndexingIdle` | Function | Nothing queued or running, and the deferred lane `running`. | The backfill's idle test. | [client.ts:134](../app/machines/indexing/client.ts#L134) |
| `retryAsync`, `SERVER_WRITE_RETRY` | Function, constant | Retries a write twice more, 800 ms apart; abort and `shouldRetry: false` end it at once. | Same budget as the legacy machines' `MAX_ATTEMPTS`, as a function. | [retry.ts:39](../app/ai/retry.ts#L39), [:18](../app/ai/retry.ts#L18) |
| `AI_RESULT_VERSIONS` | Constant | `{ caption: 1, ocr: 1, parallax: 1, echo: 1, earmark: 1 }`. | Raising one makes the backfill redo older results. | [results.ts:15](../app/ai/results.ts#L15) |

#### Button path (UI)

| Name | Kind | What it does | Where |
|---|---|---|---|
| `AiActions` | Component | Lists `manualFeatures` for the item from its MIME type (an empty `File` with that type), hiding `onlyWithoutDescription` features when there is a description. | [ai-actions.tsx:141](../app/components/core-components/ai-actions.tsx#L141) |
| `ManualFeatureButton` | Component | Runs the feature with the stage's displayed image (`useDisplayedImage`) or with an empty `File` (`input: 'none'`). Shows progress (`useModelProgress`, `useRunHint`). Publishes a caption to the panel and a depth map to the stage. | [ai-actions.tsx:31](../app/components/core-components/ai-actions.tsx#L31) |
| `useAiFeature` | Hook | Local `AiFeatureState`; `run(file)` → `runFeatureNow` → `toFeatureState`. Ignores a result for an item it no longer shows. | [useAiFeature.ts:15](../app/hooks/useAiFeature.ts#L15) |
| `toFeatureState`, `manualButtonView` | Pure functions | Output → button state; state + pixel status → label, disabled, hint. | [feature-state.ts:12](../app/ai/feature-state.ts#L12), [:38](../app/ai/feature-state.ts#L38) |
| `modelProgress`, `runHints` | Stores | Download progress and the line beside the button, per feature id. | [model-progress.ts:69](../app/ai/model-progress.ts#L69), [:99](../app/ai/model-progress.ts#L99) |

#### Backfill path

| Name | Kind | What it does | Where |
|---|---|---|---|
| `useAiBackfill` | Hook, mounted in the layout | Only where `navigator.gpu` and Web Locks exist. Tracks input; one tab holds `stashly:ai-backfill`; takes gate updates over a `BroadcastChannel`; runs each file under `stashly:ai-backfill:<feature>`. | [useAiBackfill.ts:108](../app/hooks/useAiBackfill.ts#L108), mounted [layout.tsx:98](../app/routes/layout.tsx#L98) |
| `keepDraining` | Function | Drains when online and the connection isn't too slow, then waits 15 min (`REPEAT_EVERY_MS`) or a wake-up. | [useAiBackfill.ts:79](../app/hooks/useAiBackfill.ts#L79) |
| `drainBackfill` | Function | For each feature with `backfill`, in registry order: wait for idle (30 s without input, empty AI queue, idle indexing); stop if the switch is off or `isBackfillReady` is false; fetch the next candidate; count the attempt **before** running; download (`input: 'file'`) or make an empty `File`; check `appliesTo`; wait for idle again; run via `runFeatureNow(…, 'backfill')`. A device-lost failure throws. | [backfill.ts:192](../app/ai/backfill.ts#L192) |
| `isBackfillReady` | Function | Every backfill model's **WebGPU** files already stored (`gpuFiles` + `areStored`), then the feature's own `ready()`. Never downloads. | [backfill.ts:124](../app/ai/backfill.ts#L124) |
| `fetchBackfillCandidate`, `downloadCandidate` | Functions | GET `ai_backfill_candidate`; download the signed URL (120 s timeout, a 4xx means gone). | [backfill.ts:135](../app/ai/backfill.ts#L135), [:154](../app/ai/backfill.ts#L154) |
| `attemptStore`, `MAX_ATTEMPTS` (3) | Function, constant | Attempts per feature and file in localStorage (`stashly:ai-backfill-attempts`, at most 1,000 remembered). A file that ended, however it ended, is set to the maximum. | [backfill.ts:44](../app/ai/backfill.ts#L44) |
| `wakeBackfill` | Function | Posts on the `stashly:ai-backfill` channel, optionally with new gates. | [backfill.ts:114](../app/ai/backfill.ts#L114) |

### 6.3 Flow: a registry feature after an upload (OCR, the default)

```mermaid
sequenceDiagram
  autonumber
  participant Q as indexingQueue
  participant Sel as selectFeatures + isRegistryFeatureEnabled
  participant FM as featureMachine
  participant Run as runOcr (features/ocr/run.ts)
  participant S as streamOcrPdf
  participant API as POST /api/items
  participant Emb as embedMachine

  Q->>Sel: deferFollowUps, item.finished {needsOcr: true, file}
  Note over Sel: gate 'index' on, not manualOnly,<br/>appliesTo(needsOcr) true,<br/>'ocr' in DEFAULT_REGISTRY_FEATURES
  Sel-->>Q: [ocrFeature]
  Q->>Q: deferred += {kind: 'feature', key: 'ocr-itemId', trigger: 'upload'}
  Q->>FM: spawn when a deferred slot is free
  FM->>Run: run({itemId, file, needsOcr, trigger, signal, emitChunks})
  Run->>S: streamOcrPdf(file, onPage)
  loop each page
    S-->>Run: page
    Run->>API: save_ocr_page via retryAsync (up to 3 tries)
    alt saved
      API-->>Run: chunks
      Run-->>FM: emitChunks(chunks), sent as chunksReady
      FM-->>Q: emit chunks
      Q->>Emb: embed job
    else still failing
      Note over Run: pagesLost++, onPageLost logs it
    end
  end
  alt aborted
    Note over Run: outcome skipped
  else complete and pagesLost == 0
    Run->>API: record_ai_result (complete)
    Note over Run: outcome transcribed
  else
    Note over Run: outcome partial
  end
  FM-->>Q: done (or failed on a throw, then reportAiFailure)
```

### 6.4 Flow: a button press

```mermaid
sequenceDiagram
  autonumber
  participant P as Item panel: AiActions
  participant Btn as ManualFeatureButton
  participant H as useAiFeature
  participant C as runFeatureNow (client.ts)
  participant Q as indexingQueue
  participant FM as featureMachine
  participant F as feature.run

  P->>P: manualFeatures(aiFeatures, empty File with the item's MIME type)
  P->>Btn: one button per feature
  Btn->>H: run(displayed image, or empty File for input none)
  H->>C: runFeatureNow(feature, {itemId, file}, 'manual')
  C->>C: keepModelsStored() if the feature has models
  C->>Q: deferred.runNow (front of the lane)
  Note over Q: still waits while an upload moves bytes
  Q->>FM: spawn
  FM->>F: run(trigger 'manual')
  F-->>FM: {outcome, data}
  FM-->>C: onDone(output)
  C-->>H: FeatureOutput
  H-->>Btn: toFeatureState, then manualButtonView
```

### 6.5 Flow: the idle backfill

```mermaid
flowchart TD
  A["useAiBackfill mounts in the layout"] --> B{"navigator.gpu and<br/>navigator.locks?"}
  B -->|no| Z["nothing runs in this browser"]
  B -->|yes| L["Web Lock stashly:ai-backfill<br/>one tab works, the others wait"]
  L --> K["keepDraining:<br/>online and fast enough?"]
  K --> D["drainBackfill: next feature with backfill,<br/>in registry order"]
  D -->|all features done| W["wait 15 min or a<br/>wakeBackfill message"]
  W --> K1(["back to keepDraining"])
  D --> I["waitUntilIdle: 30 s no input,<br/>AI queue empty, isIndexingIdle"]
  I --> G{"switch on and<br/>isBackfillReady?"}
  G -->|no| D1(["next feature"])
  G -->|yes| N["GET ai_backfill_candidate<br/>findAiBackfillCandidate"]
  N -->|none left| D2(["next feature"])
  N --> T["attempt count + 1,<br/>before the run"]
  T --> F["input file: download the signed URL<br/>input none: empty File"]
  F --> AP{"appliesTo?"}
  AP -->|yes| R["runFeatureNow, trigger backfill<br/>lock stashly:ai-backfill:featureId"]
  AP -->|no| M["mark finished in this browser"]
  R --> M
  M --> I1(["back to waitUntilIdle,<br/>next file"])
```

### 6.6 State chart

```mermaid
stateDiagram-v2
  direction LR
  state "featureMachine" as F {
    [*] --> running
    running --> running: chunksReady / emit chunks
    running --> done: run resolved
    running --> failed: run threw / emit failed
  }
```

### 6.7 Pros and cons (assessment)

Pros:

- One folder and one registry line per feature. The queue has one generic branch (`kind: 'feature'`) however many features exist.
- One `run` serves four triggers: upload, button, backfill and (by design) share. The legacy machines serve one.
- Saved results carry `madeBy`, and the backfill uses those records to know what is left, across browsers.
- Declared, pinned models with sizes let Settings show and manage downloads.
- OCR reports lost pages (`partial`) instead of dropping them quietly.
- Pure parts are tested without React or a browser (feature tests, `registry.test.ts`, `backfill.test.ts`).

Cons:

- **Indirection.** Whether a feature runs after an upload depends on four things in three files: its declaration, its AI & privacy switch, `selectFeatures`, and a developer flag in localStorage. That is how Earmark ended up never running after uploads (finding 1).
- Steps inside `run` aren't machine states, so the Stately editor shows only `running` / `done` / `failed`. Retries live in code (`retryAsync`), not in the chart.
- Declared extension points can be unused: `share` / `shareFeatures` (finding 3).
- `backfill` runs regardless of the developer flag. A feature kept on its legacy machine at upload still runs through the registry in the backfill (caption today).
- The README the contract points to doesn't exist (finding 5).

---

## 7. The switch that chooses between them

| Name | What it does | Where |
|---|---|---|
| `REGISTRY_FLAG_KEY` | `'stashly:ai-registry'`, a localStorage key. | [registry-switch.ts:23](../app/ai/registry-switch.ts#L23) |
| `DEFAULT_REGISTRY_FEATURES` | `new Set(['ocr'])`: features on the registry when nothing is stored. | [registry-switch.ts:26](../app/ai/registry-switch.ts#L26) |
| `parseRegistryFlag` | Splits the stored string on commas into tokens. | [registry-switch.ts:29](../app/ai/registry-switch.ts#L29) |
| `isRegistryFeatureEnabled(id)` | `none` or `-<id>` → false; otherwise `all` or `<id>` → true; otherwise `DEFAULT_REGISTRY_FEATURES.has(id)`. Blocked storage → defaults. | [registry-switch.ts:55](../app/ai/registry-switch.ts#L55) |

The file calls itself a "Temporary migration switch" and says to "Delete this file together with the legacy machines once every feature is ported and verified (owner's approval required first)" ([registry-switch.ts:1-20](../app/ai/registry-switch.ts#L1)).

**Where it is read:** only `deferFollowUps`, three times (lines [161](../app/machines/indexing/indexing-queue.machine.ts#L161), [168](../app/machines/indexing/indexing-queue.machine.ts#L168), [174](../app/machines/indexing/indexing-queue.machine.ts#L174)), and in tests. `runFeatureNow` (buttons, backfill) and `useTripwireScan` (share) don't read it.

**What it can do:** for each feature, it decides at upload time whether the legacy job or the registry job is queued. For a feature with no legacy machine (tripwire, earmark), "not enabled" means **no upload-time run at all**. It can't override an AI & privacy switch, because `selectFeatures` drops a feature whose switch is off before the flag is read ([registry.ts:51](../app/ai/registry.ts#L51)). The legacy guards check their switch too.

```mermaid
flowchart TD
  S["item.finished, outcome indexed"] --> C{"chunks?"}
  C -->|yes| E["queue embed job"]
  S --> O{"needsOcr and gates.index<br/>and NOT flag(ocr)?"}
  O -->|yes| LO["queue legacy ocr job"]
  S --> P{"captionable image and gates.caption<br/>and NOT flag(caption)?"}
  P -->|yes| LC["queue legacy caption job"]
  S --> SF["selectFeatures: gate on, not manualOnly, appliesTo"]
  SF --> FL{"flag(feature.id)?"}
  FL -->|yes| FJ["queue feature job"]
  FL -->|no| X["nothing for that feature"]
```

With nothing stored, `flag(ocr)` is true and every other id is false. So OCR goes to the registry, caption to its legacy machine, and tripwire and earmark get no upload-time run.

---

## 8. Caption and OCR side by side

Both features exist in both ways. Compared line by line:

| | Legacy caption | Registry caption | Legacy OCR | Registry OCR |
|---|---|---|---|---|
| Runs when (no flag stored) | Upload | Button, backfill (upload only with flag `caption` or `all`) | Upload only with flag `-ocr` or `none` | Upload, backfill (no button) |
| Model call | `captionImage(file)` | `captionImage(file, { priority })` | `streamOcrPdf` | `streamOcrPdf` |
| Queue priority | `background` (default) | `interactive` for a button, `background` otherwise ([run.ts:44](../app/ai/features/caption/run.ts#L44)) | per page, inside the engines | same |
| Save | `save_image_caption`, 3 tries (machine states) | `save_image_caption`, 3 tries (`retryAsync`) | `save_ocr_page`, **1 try**, a failed page skipped | `save_ocr_page`, 3 tries per page |
| Model said too little | `skipped`, **no record** | `skipped` + `record_ai_result`, so the backfill won't redo it ([run.ts:48](../app/ai/features/caption/run.ts#L48)) | — | — |
| End record | Server writes `DerivedArtifact` in `saveImageCaption` | same | `partial` per page; `record_ai_result` when complete and no page lost | same |
| Outcomes | `captioned`, `kept`, `skipped`, `failed` | same, plus `data` for the button | `transcribed`, `failed` | `transcribed`, `partial`, `skipped`, plus `failed` from the machine |
| Chunks to the embedder | emitted `captionChunks` | `emitChunks` → emitted `chunks` | emitted `pageChunks` | `emitChunks` → emitted `chunks` |
| Failure report | `reportAiFailure('caption')` | `reportAiFailure('caption')` | `reportAiFailure('ocr')` | `reportAiFailure('ocr')` |
| Code | [caption.machine.ts](../app/machines/indexing/caption.machine.ts), [actors :167-198](../app/machines/indexing/indexing.actors.ts#L167) | [features/caption/run.ts](../app/ai/features/caption/run.ts), [api.ts](../app/ai/features/caption/api.ts) | [ocr.machine.ts](../app/machines/indexing/ocr.machine.ts), [actor :118](../app/machines/indexing/indexing.actors.ts#L118) | [features/ocr/run.ts](../app/ai/features/ocr/run.ts), [api.ts](../app/ai/features/ocr/api.ts) |

Because the backfill only picks files with no current `DerivedArtifact` ([`backfillWhere`](../app/.server/derived-artifact-actions.ts#L156)), a legacy caption that said too little leaves the image eligible. The registry caption then runs on it in the backfill.

---

## 9. Model workers, one by one

The two ways differ in who calls a model. The model code itself is shared: the legacy actors and the registry features call the same main-thread clients (`app/workers/*.ai.ts`), and each client drives its own dedicated worker (`*.worker.ts`). This section covers every client and worker, both ways' callers, and how loading changed on 8 Dec.

### 9.1 The pattern every client follows

Read from each client below. Exceptions are noted in the per-model table.

1. **The client owns the worker.** It keeps one `Worker`, a `pending` map of request ids, and a `nextRequestId`. The worker schedules nothing.
2. **One request is one AI-queue job.** The client calls `enqueue(job, priority, gpuModel)` ([ai-queue.ts:149](../app/workers/ai-queue.ts#L149)), and the job posts one request and waits for the worker's reply. So only one model job touches a GPU at a time, across the page and every worker.
3. **A GPU model declares its memory.** It passes a `GpuModel { id, vramMB, release, busy? }`, so the queue can end the least recently used models before loading it. The client calls `gpuModelEnded` whenever its worker ends, for any reason.
4. **Any error ends the worker.** After a GPU reset, ONNX Runtime in that worker never recovers, so the next request starts a fresh worker on a fresh WebGPU device.
5. **Idle release.** The worker ends after 60 s without use, which gives back its GPU memory.
6. **Files come from one cache.** `loadModelFile` serves the ONNX Runtime models and `withVerifiedFiles` the transformers.js ones ([model-cache.ts:164](../app/ai/model-cache.ts#L164), [:270](../app/ai/model-cache.ts#L270)). Tesseract is the one exception.
7. **The client checks the device first.** It asks [`detectAiDevice`](../app/ai/capabilities.ts#L48), then `modelUnavailableReason` / `pickModel` / `runnableFiles` ([models.ts](../app/ai/models.ts#L126)), before it starts a worker.

### 9.2 Who calls which client

```mermaid
flowchart LR
  subgraph OLD["Old way (legacy machines)"]
    LCa["captionImageInBrowser<br/>indexing.actors.ts"]
    LOc["transcribeScannedPdf<br/>indexing.actors.ts"]
  end
  subgraph NEW["New way (registry features)"]
    RCa["runCaption<br/>features/caption/run.ts"]
    ROc["runOcr<br/>features/ocr/run.ts"]
    RTw["runTripwire<br/>features/tripwire/run.ts"]
    REa["runEarmark<br/>features/earmark/run.ts"]
    RPa["parallax run<br/>features/parallax/run.ts"]
    REc["echo run<br/>features/echo/run.ts"]
  end
  subgraph OTHER["Neither way"]
    SH["useTripwireScan<br/>share dialog"]
    SS["useSoundSearch<br/>search page"]
    EM["embedMachine, search query,<br/>useEmbeddingBackfill"]
  end
  LCa --> CAP["captionImage<br/>caption.ai.ts"]
  RCa --> CAP
  LOc --> OCR["streamOcrPdf<br/>thumbnail-ocr.ts"]
  ROc --> OCR
  OCR --> PAD["paddleOcrPage<br/>paddle-ocr.ai.ts"]
  OCR --> TES["tesseractOcrPage<br/>tesseract-ocr.ai.ts"]
  OCR -.->|"dev switch only"| FLO["ocrImageFlorence<br/>ocr-florence.ai.ts"]
  RTw --> TRI["detectEntities<br/>tripwire.ai.ts"]
  SH --> RTw
  REa --> EAR["indexSounds<br/>earmark.ai.ts"]
  SS --> EQ["embedSoundQuery<br/>earmark-query.ai.ts"]
  RPa --> DEP["estimateDepth<br/>depth.ai.ts"]
  REc --> ECH["readAloud<br/>echo.ai.ts"]
  EM --> EMB["embedTexts<br/>embedding.ai.ts"]
  CAP --> W1["caption.worker.ts"]
  PAD --> W2["paddle-ocr.worker.ts"]
  TES --> W3["tesseract.js worker<br/>CPU, no AI queue"]
  TRI --> W4["tripwire.worker.ts"]
  EAR --> W5["earmark.worker.ts"]
  EQ --> W6["earmark-query.worker.ts<br/>WASM, no AI queue"]
  DEP --> W7["depth.worker.ts"]
  ECH --> W8["echo.worker.ts"]
  EMB --> W9["embedding.worker.ts"]
  FLO --> W10["runs on the page<br/>createModelCache"]
```

The share dialog reaches `runTripwire` without the registry. The embedder serves both ways, because both hand their chunks to `embedMachine`.

### 9.3 Every client and worker

| Model | Client → worker | Runtime and backend | Queue job | Loading | Failure, release | Callers |
|---|---|---|---|---|---|---|
| **Florence-2 base-ft** (captions), task `<MORE_DETAILED_CAPTION>` | [`captionImage`](../app/workers/caption.ai.ts#L127) → [caption.worker.ts](../app/workers/caption.worker.ts) | transformers.js `Florence2ForConditionalGeneration`, WebGPU. fp16 vision side, 4-bit language side, "about 340 MB" ([:86-92](../app/workers/caption.worker.ts#L86)). The image is decoded in the worker, at most 1024 px on its long side. `max_new_tokens` 100, `do_sample: false`. | One per image. Default `background`; the caller may pass `interactive`. Carries a `GpuModel`. | [`withVerifiedFiles(env, CAPTION_MODEL.variants[0])`](../app/workers/caption.worker.ts#L100) at the pinned `FLORENCE` revision | Without `shader-f16` it returns `unavailable` and never starts a worker. Any error ends the worker. Idle release is a `background` queue job, `releaseCaptionModel` ([:104](../app/workers/caption.ai.ts#L104)). | Legacy [`captionImageInBrowser`](../app/machines/indexing/indexing.actors.ts#L167); registry [`runCaption`](../app/ai/features/caption/run.ts) |
| **PaddleOCR PP-OCRv6 small** (detector + recognizer) | [`paddleOcrPage`](../app/workers/paddle-ocr.ai.ts#L226), [`preloadPaddleOcr`](../app/workers/paddle-ocr.ai.ts#L200) → [paddle-ocr.worker.ts](../app/workers/paddle-ocr.worker.ts) | onnxruntime-web directly: execution providers `['webgpu','wasm']`, or `['wasm']`. The two sessions are created one after the other ([:101-104](../app/workers/paddle-ocr.worker.ts#L101)). Recognizer batches of `REC_BATCH_SIZE`. | One per page, `background`, with a `GpuModel`. Once the tab loses the GPU, later pages run on the CPU **outside** the queue, one at a time ([`runOnCpu`](../app/workers/paddle-ocr.ai.ts#L175)). | [`loadModelFile(PADDLE_FILES.det / .rec / .recConfig)`](../app/workers/paddle-ocr.worker.ts#L96) | A device-lost error sets `gpuLost` for the rest of the tab. Any error reply discards the worker. Idle release is a `background` job ([:147](../app/workers/paddle-ocr.ai.ts#L147)). | Only `streamOcrPdf`, which both OCR ways call |
| **Tesseract** `heb`+`eng` (for pages Paddle can't read) | [`tesseractOcrPage`](../app/workers/tesseract-ocr.ai.ts#L157) → tesseract.js `createWorker` (its own worker) | WASM on the CPU, `OEM.LSTM_ONLY`. Worker script and core are our own `?url` assets. | **Not an AI-queue job** ([:12](../app/workers/tesseract-ocr.ai.ts#L12)) | Language data from jsDelivr `@tesseract.js-data/<lang>` `4.0.0_best_int`, kept by tesseract.js in IndexedDB `keyval-store`. **Not in the model cache**, no revision, no SHA-256. 580,576 + 2,952,873 bytes. | A failed start is forgotten. Idle release is a 60 s `setTimeout` ([:143](../app/workers/tesseract-ocr.ai.ts#L143)). | `streamOcrPdf` (Paddle confidence < `PADDLE_FALLBACK_BELOW` 0.89, or engine `tesseract`). The OCR backfill checks `isTesseractDataStored`. |
| **Florence-2** as OCR (dev switch) | [`ocrImageFlorence`](../app/workers/ocr-florence.ai.ts#L201), **on the page**, no worker | transformers.js, WebGPU, task `<OCR>` | One per page | `withVerifiedFiles` on the caption model's files ([:95](../app/workers/ocr-florence.ai.ts#L95)) | `createModelCache` drops the model on device loss | `streamOcrPdf` with `stashly:ocr-engine=florence` |
| **GLiNER-PII edge** (Tripwire) | [`detectEntities`](../app/workers/tripwire.ai.ts#L119) → [tripwire.worker.ts](../app/workers/tripwire.worker.ts) | onnxruntime-web plus the transformers.js tokenizer. [`pickModel`](../app/workers/tripwire.ai.ts#L97) chooses fp32 WebGPU, else quint8 WASM. `MAX_TOKENS` 1024. | One per text, at the caller's priority (default `background`; the share dialog uses `interactive`). A `GpuModel` only on WebGPU. | [`loadModelFile` + `loadModelJson`](../app/workers/tripwire.worker.ts#L82) | If the WebGPU model fails, `webgpuFailed` is set for the life of the tab and the call is retried on WASM ([:142-147](../app/workers/tripwire.ai.ts#L142)). Idle release is a `setTimeout`, not a queue job. | [`runTripwire`](../app/ai/features/tripwire/run.ts#L154) only, reached from the share dialog and from the registry feature |
| **CLAP audio tower** (Earmark indexing) | [`indexSounds`](../app/workers/earmark.ai.ts#L178) → [earmark.worker.ts](../app/workers/earmark.worker.ts) | transformers.js `ClapAudioModelWithProjection`. fp16 on WebGPU with `shader-f16`, else q8 on WASM. The worker reads the file itself (`Blob` or ranged reads of a signed URL), decodes it, and cuts it into windows. | One per batch (about 2 minutes of sound). Default `background`; the feature passes `interactive` for a button press ([earmark/run.ts:68](../app/ai/features/earmark/run.ts#L68)). A `GpuModel` only on the GPU. A stale signed URL is refreshed inside the job. The save runs outside the job. | `withVerifiedFiles` ([earmark.worker.ts:123](../app/workers/earmark.worker.ts#L123)) | Any error ends the worker. The stream is closed in `finally`. Idle release is a `background` job. | [`runEarmark`](../app/ai/features/earmark/run.ts#L46) |
| **CLAP text tower + OPUS-MT he→en** (sound search query) | [`embedSoundQuery`](../app/workers/earmark-query.ai.ts#L87) → earmark-query.worker.ts | WASM | **Not an AI-queue job** ([:7-8](../app/workers/earmark-query.ai.ts#L7)) | model cache | 60 s idle release | `useSoundSearch`. Not a feature run. |
| **Depth Anything V3 Mono Large** q4f16 (Parallax) | [`estimateDepth`](../app/workers/depth.ai.ts#L135) → [depth.worker.ts](../app/workers/depth.worker.ts) | onnxruntime-web, `['webgpu']` only, 252 px input | One per image, with a `GpuModel` | [`loadModelFile(DEPTH_MODEL)`](../app/workers/depth.worker.ts#L88) in `createModelCache` | `unavailable` without `shader-f16`. Idle release is a `background` job. **Its header still says "Depth Anything V2 Small"** ([depth.ai.ts:2](../app/workers/depth.ai.ts#L2)). | Parallax run (`interactive` for a button press, [parallax/run.ts:156](../app/ai/features/parallax/run.ts#L156)) |
| **BlueV3** (4 sessions) + **RenikudPlus** (Echo) | [`readAloud`](../app/workers/echo.ai.ts#L124) → [echo.worker.ts](../app/workers/echo.worker.ts) | ORT. BlueV3's duration predictor, text encoder, vector estimator and vocoder on `['webgpu']` ([:86-91](../app/workers/echo.worker.ts#L86)); RenikudPlus on `['wasm']` ([:118](../app/workers/echo.worker.ts#L118)). | One synthesis job per chunk (default `background`; Echo's run passes none). G2P is sent outside the queue. `busy: pending.size > 0` keeps it from being evicted between sentences ([:40](../app/workers/echo.ai.ts#L40)). | `loadModelFile`, `loadModelJson`, `trackDownload` | Any error ends the worker. 60 s idle. | Echo run ([echo/run.ts](../app/ai/features/echo/run.ts)) |
| **MPNet** `all-mpnet-base-v2` (search vectors) | [`embedTexts`](../app/workers/embedding.ai.ts#L186) → [embedding.worker.ts](../app/workers/embedding.worker.ts) | transformers.js `AutoTokenizer` + `AutoModel`, WebGPU q4 | Batches of `EMBED_BATCH_SIZE` 16, one job each | [`withVerifiedFiles`](../app/workers/embedding.worker.ts#L66) | A device-lost reply ends the worker. 60 s idle. | `embedMachine` (**both ways**), the search query, `useEmbeddingBackfill` |

Also in the tree, outside both ways: `app/workers/stash.ai.ts` with its own `WebGPUDeviceManager` ([:427](../app/workers/stash.ai.ts#L427)), used by `machines/pipeline/pipeline.machine.ts`, `stash.worker.ts` and the AI studio route. The AI skill calls it demo-only. This report only located it with a search and didn't read it.

### 9.4 `streamOcrPdf`: the OCR loop both ways share

[`streamOcrPdf(file, onPage)`](../app/utils/thumbnail-ocr.ts#L75):

1. Reads `getOcrEngine()` and `getOcrMaxPixels()` from `ocr-engine.ts`: `paddle` by default, `tesseract` or `florence` as localStorage dev switches.
2. Preloads PaddleOCR once, so a model that can't load fails the run once rather than on every page.
3. For each page, up to `OCR_MAX_PAGES` (15):
   - renders the page in the compute worker (`pdfPageAt`);
   - transcribes it with Paddle, re-reading pages below 0.89 confidence with Tesseract and keeping the lines Paddle read confidently that Tesseract missed (`linesMissingFrom`);
   - awaits `onPage({ pageNum, text, models })`.
4. A page that fails is logged and skipped. A device-lost error ends the run.
5. It **never throws**: the outer `catch` calls `reportAiFailure('ocr', err, { notice: true })` and returns `complete: false`.
6. Progress goes out as the DOM event `stashly:ocr-progress`.

Both OCR ways pass in their own `onPage`. The legacy one saves once ([indexing.actors.ts:139](../app/machines/indexing/indexing.actors.ts#L139)); the registry one retries the save ([ocr/run.ts](../app/ai/features/ocr/run.ts)). Everything else is this one function.

### 9.5 Loading before 8 Dec, and after

Read from each worker at the commit before `324a5105` (`git show 324a5105^:app/workers/<file>`), against `main`. The two commits that changed it, `324a5105` ("detect the device once and declare every model, pinned") and `9e6bc28f` ("keep every model in one cache, checked by SHA-256"), touch 32 files under `app/workers`, `app/ai` and `app/utils`, with 1,329 insertions and 440 deletions.

| Worker | Before 8 Dec | Since 8 Dec |
|---|---|---|
| caption.worker | `from_pretrained('onnx-community/Florence-2-base-ft')` with **no revision**, so `main`; files in transformers.js's own browser cache (`transformers-cache`); dtypes written inline. `caption.ai.ts` asked `requestAdapter()` itself for `shader-f16` (`CaptionUnavailableReason`: `no-webgpu` / `no-shader-f16`). | Pinned `FLORENCE` revision inside `withVerifiedFiles`; `detectAiDevice` + `modelUnavailableReason` |
| ocr-florence.ai | Same `from_pretrained(MODEL_ID)` with no revision | `withVerifiedFiles` on the caption model's files |
| embedding.worker | `pipeline('feature-extraction', 'Xenova/all-mpnet-base-v2', { device: 'webgpu', dtype: 'q4' })` with no revision | `AutoTokenizer` + `AutoModel` → `FeatureExtractionPipeline` inside `withVerifiedFiles`, because transformers.js 4.3.0's `pipeline()` reads `config.json` from `main` whatever revision it's given |
| paddle-ocr.worker | Its own `fetchCached(url)` into Cache Storage `stashly-paddle-ocr-v6`. The URLs were pinned to commits (`28fe5895…` detector, `b8f84f0b…` recognizer), but there was no size or hash check. | `loadModelFile(PADDLE_FILES.*)` |
| tripwire.worker | Its own `fetchCached` into `stashly-tripwire-gliner-v1`, no check | `loadModelFile` / `loadModelJson` |
| depth.worker | Its own `fetchModel()` into `stashly-depth-da3-mono-v1`, which checked the **length** against `DEPTH_MODEL.bytes` and streamed progress | `loadModelFile` + `trackDownload` |
| echo.worker | Its own `fetchBytes` into `stashly-echo-v1` | `loadModelFile`, `loadModelJson`, `trackDownload` |
| earmark, earmark-query | Didn't exist (added 12 Dec) | `withVerifiedFiles` / model cache |
| Tesseract | IndexedDB through tesseract.js | Unchanged |

```mermaid
flowchart TB
  subgraph BEFORE["Before 8 Dec 2026"]
    direction TB
    b1["caption, Florence OCR, embedding<br/>from_pretrained / pipeline, no revision"] --> bc1[("transformers-cache<br/>files from main")]
    b2["paddle-ocr.worker fetchCached"] --> bc2[("stashly-paddle-ocr-v6")]
    b3["tripwire.worker fetchCached"] --> bc3[("stashly-tripwire-gliner-v1")]
    b4["depth.worker fetchModel<br/>length check"] --> bc4[("stashly-depth-da3-mono-v1")]
    b5["echo.worker fetchBytes"] --> bc5[("stashly-echo-v1")]
  end
  subgraph AFTER["Since 8 Dec 2026"]
    direction TB
    a0["AiModel declarations<br/>repo, 40-char revision, file, bytes, sha256, backend, dtype"] --> a1["loadModelFile / loadModelJson<br/>ONNX Runtime workers"]
    a0 --> a2["withVerifiedFiles<br/>transformers.js workers:<br/>declared files served, others 404"]
    a1 --> ac[("stashly-models-v1<br/>stored only after size and SHA-256 match")]
    a2 --> ac
    ac -.->|"read until first use"| old[("OLD_CACHES<br/>the five buckets of Before 8 Dec")]
  end
```

`OLD_CACHES` ([model-cache.ts:21](../app/ai/model-cache.ts#L21)) lists exactly the five buckets of "Before 8 Dec". Before 8 Dec each worker had its own copy of "open cache, match, fetch, put". The transformers.js models loaded whatever `main` held on Hugging Face.

---

## 10. The design doc against the code

`docs/local-ai-features.md` proposes 20 features. **Built:** the Foundations and features 1–4, Tripwire, Echo, Earmark and Parallax. `app/ai/features/` holds exactly those four plus caption and OCR, which aren't in that doc. Features 5–20 aren't built; the roadmap catalogue marks pieces of them "Planned, not built yet" ([roadmap/features.ts](../app/ai/roadmap/features.ts)). This section compares every claim in those five sections with the code.

The doc admits some of this itself: an 8 Dec box under Foundations, and a "Shipped" line or a box under each feature. Those are marked "(doc says so)". Everything else is drift the doc doesn't mention.

Verdicts: **Same** · **Changed** · **Not built** · **Dropped** (proposed, then designed out) · **Extra** (in the code, not in the doc).

### 10.1 Foundations 1: the feature contract

The doc proposes `interface AIFeature<I, O> { id, accepts, triggers, models, priority, run, sink, fallback? }` ([local-ai-features.md:72-85](local-ai-features.md)). The code has [`AiFeature`](../app/ai/feature.ts#L87).

| Doc | Code | Verdict |
|---|---|---|
| `id: string` | `id`, pattern checked by `defineAiFeature` | Same |
| `accepts: Modality[]` | `appliesTo(target)`, a predicate over `{ itemId, file, needsOcr }` ([feature.ts:22](../app/ai/feature.ts#L22)) | Changed |
| `triggers: ('upload'\|'backfill'\|'on-demand'\|'on-share'\|'idle')[]`, declared | `AiTrigger = 'upload'\|'manual'\|'share'\|'backfill'` ([:37](../app/ai/feature.ts#L37)). There is no `idle` trigger; the backfill runs when the browser is idle instead. Triggers aren't declared as a list: they follow from `gate`, `manualOnly`, `manual`, `share` and `backfill`. | Changed |
| `models: { id, dtype, vramMB, bytes }[]` | `models: AiModel[]`: variants of pinned files `{ repo, revision (40 chars), file, bytes, sha256, backend, dtype }`, with a **measured** `vramMB` per model ([models.ts:99](../app/ai/models.ts#L99)) | Changed (stricter) |
| `priority(ctx)`: on-demand > on-share > upload > backfill > idle | No field. Each run picks a priority from its trigger: caption, parallax and earmark use `interactive` for a button and `background` otherwise; the share dialog uses `interactive`. The queue has three levels. | Dropped |
| `run(input, rt, signal)` | `run({ itemId, file, needsOcr, trigger, signal, emitChunks })` returning an outcome | Same idea |
| `sink(out)`: DB rows, pgvector, facets, S3 | No sink. `run` saves its own results through `/api/items` intents and S3 PUTs, and leaves a `DerivedArtifact` row | Dropped |
| `fallback?: 'wasm'\|'defer'\|'hide'` | No field. WASM variants in `models` (Tripwire, Earmark), `unavailable` answers from the clients (caption, depth), buttons hidden by `appliesTo` | Dropped |
| "the item panel can render its button with no special-case code" | `manualFeatures` + `AiActions` | Same |
| "the queue can schedule it" | `selectFeatures` at upload; the share path has no caller (finding 3) | Partly |
| — | `gate`, `manual { label, input, onlyWithoutDescription }`, `manualOnly`, `share.run`, `backfill { input, models, ready }` | Extra |

### 10.2 Foundations 2: the GPU memory budget

| Doc | Code | Verdict |
|---|---|---|
| Admit a job only if loaded models + its `vramMB` fit; about 3,000 MB on a 4 GB card | `enqueue(fn, priority, model)` makes room first; budget `gpuBudgetMB(chosenGpuMemoryGB())`, 3,000 MB for 4 GB ([ai-queue.ts:149](../app/workers/ai-queue.ts#L149)) | Same |
| Evict least recently used first; eviction must call `dispose()` | `GpuModel.release` ends the worker (`terminate()` frees its device); page caches dispose through `createModelCache` | Same in effect |
| "Wire `device.lost` into the existing `WebGPUDeviceManager` so it re-queues and drops to the next dtype down" | `WebGPUDeviceManager` exists only in the demo `stash.ai.ts`. The clients end their worker on error. Nothing re-queues the failed job. PaddleOCR moves to the CPU for the rest of the tab; Tripwire moves to WASM for the life of the tab; the backfill throws on a lost device. | Not built as proposed |

### 10.3 Foundations 3: the model cache

| Doc | Code | Verdict |
|---|---|---|
| OPFS keyed by `{repo, revision, dtype}` | Cache Storage `stashly-models-v1`, keyed by pinned URL | Changed (doc says so) |
| `navigator.storage.persist()` | [`keepModelsStored`](../app/ai/model-cache.ts#L353), only on an AI button press (via `runFeatureNow`) | Changed timing |
| Verify SHA-256 | A file is stored only after its size and SHA-256 match | Same |
| Transformers.js 4 `ModelRegistry` picks the dtype at runtime | Not used; it appears only in the roadmap's text. Variants are picked by `pickModel` / `runnableFiles`. | Not built |
| Serve from the HF CDN, optional Tigris mirror | HF CDN; no mirror. Tesseract's data comes from jsDelivr and isn't checked. | Partly |

### 10.4 Foundations 4: capability detection

| Doc | Code | Verdict |
|---|---|---|
| `requestAdapter()`, `shader-f16`, `maxBufferSize` | `detectAiDevice()`, once per tab, also the GPU's name | Same |
| Tiers T0 no WebGPU, T1 ≤4 GB, T2 6–8 GB, T3 ≥12 GB | [`aiTier`](../app/ai/capabilities.ts#L93): T0 without WebGPU, T3 at 12 GB or more, T2 at 6 or more, T1 otherwise. The memory is **chosen by the person** (default 4 GB), because WebGPU doesn't report it. | Changed (doc says so) |
| Without WebGPU only models under 100 MB run, on WASM | No such rule. Per model: Tripwire quint8 WASM, Earmark q8 WASM, PaddleOCR WASM, Tesseract CPU. Caption, depth and Echo's BlueV3 have no WASM variant. | Changed |
| Everything else is deferred to a server-side queue that "any signed-in WebGPU desktop picks up" | No server-side queue. The idle backfill asks the server which of the person's files have no `DerivedArtifact`, and runs them in any of their browsers that has the models stored. Covers caption, OCR, Tripwire and Earmark; not Echo or Parallax. | Partly |
| COOP/COEP for multi-threaded WASM | Not set | Dropped (doc says so) |

### 10.5 Foundations 5: `DerivedArtifact`

| Doc field | Code ([derived-artifact.prisma](../prisma/models/derived-artifact.prisma#L6)) | Verdict |
|---|---|---|
| `fileId` | `itemId` | Changed |
| `fileVersionId` | — | Dropped (doc says so) |
| `featureId` | `featureId`. The schema comment lists "caption \| ocr \| tripwire \| parallax \| echo" and **misses `earmark`**, which writes rows ([results.ts:15](../app/ai/results.ts#L15)). | Same, stale comment |
| `modelId`, `modelRev`, `dtype` | `models` JSON: every file that ran, `{ repo, revision, file, dtype, backend }`; `[]` when none ran; null when not recorded | Changed |
| `schemaVersion` | `schemaVersion`, from `AI_RESULT_VERSIONS` | Same |
| `deviceTier` | — | Dropped (doc says so) |
| `s3Key?` | `s3Keys String[]` | Changed |
| `json?` | — (the result stays where it is) | Dropped (doc says so) |
| — | `status`: `complete` \| `partial` \| `unknown`; one row per `(itemId, featureId)` | Extra |
| "Bumping `schemaVersion` triggers a selective backfill" | `backfillWhere` picks rows below the current version | Same |

### 10.6 Foundations 6: the "AI Lab" settings page

| Doc | Code | Verdict |
|---|---|---|
| Per-feature toggles | Settings → AI & privacy, six switches ([ai-settings.tsx:32-63](../app/components/settings/ai-settings.tsx#L32)): Transcribe audio, Transcribe video, Caption images, Read PDFs for search, Scan before sharing, Sound search. Echo and Parallax have no switch; they are buttons. **The two Transcribe switches are stored but nothing runs Whisper on uploads** ([ai-gates.ts:9](../app/machines/indexing/ai-gates.ts#L9)). | Changed; two switches do nothing |
| Per-model disk use with an evict button | Model library: `modelLibrary.download` / `.remove` ([model-library.ts](../app/ai/model-library.ts)) | Same |
| The detected tier | The device card shows the GPU's name, WebGPU on or off, and the memory choice ([ai-device-card.tsx:21](../app/components/settings/ai-device-card.tsx#L21)). A search of the card found no tier label. | Changed |
| A "use larger model" switch per feature | — | Dropped (doc says so: OCR medium was 0.4 pt better for 2.5–3.5× the time) |
| A privacy line, "inference ran on: this device · GPU: …" | The device card names the GPU. A per-result "ran on" line wasn't found by this report's searches. | Partly |
| Anonymous counters for degraded or failed runs | [`reportAiFailure`](../app/utils/report-degraded.ts#L121) → `/api/metrics` + Vinktar `ai_run_failed` | Same |
| The settings copy for "Scan before sharing" | Reads "Flags names, ID numbers and keys **in new uploads**" ([:57](../app/components/settings/ai-settings.tsx#L57)), against the owner's share-time rule | Conflicts with the owner's rule |

### 10.7 Feature 1: Tripwire

Doc lines 108–137 against [features/tripwire](../app/ai/features/tripwire/index.ts), [`useTripwireScan`](../app/hooks/useTripwireScan.ts#L61) and [`tripwire.ai.ts`](../app/workers/tripwire.ai.ts).

| Doc | Code | Verdict |
|---|---|---|
| Runs when the user opens Share or Create link | The share dialog runs `useTripwireScan` ([share-dialog.tsx:513](../app/components/core-components/share-dialog.tsx#L513)) | Same |
| Scans OCR text, transcripts or code, **plus image pixels** | Scans the item's stored search chunks (`intent=sensitive_scan_text`) only. Faces aren't built: the roadmap says "Tripwire reads text only so far". | Partly |
| Exposure manifest before the link exists | The panel shows the findings, masked, and holds sharing back until "Share anyway" (`tripwireHasFindings`) | Same |
| One click opens Blackout (#10) | Blackout isn't built | Not built |
| Models: GLiNER-PII edge, fp32 on WebGPU, quint8 on WASM after a WebGPU failure; exact detectors for cards, Israeli IDs, IBANs, Israeli phones, credentials | Same files and fallback ([tripwire.ai.ts:142](../app/workers/tripwire.ai.ts#L142)); detectors in `sensitive-detectors.ts` | Same (doc's Shipped line) |
| The small model on T2+, the multilingual opt-in, BlazeFace faces | — | Not built (doc says so for small and BlazeFace) |
| Runtime: GLiNER.js (`npm i gliner`) | No `gliner` package in `package.json`. Its own decoder (`app/utils/gliner.ts`) on onnxruntime-web, with the transformers.js tokenizer. | Changed |
| Triggers `['on-share','upload','backfill']` | Share: yes, but **direct**, not through the registry's `share.run` (finding 3). Backfill: yes, when "Scan before sharing" is on. Upload: only with the developer flag. **Owner, 13 Dec: share time only.** | Conflicts with the owner's rule |
| On share, top priority with a **4 s budget** | `interactive` priority, **no time budget**: the scan runs until it finishes or the dialog closes, and saves what it has as `partial` | Changed |
| Line 118: "most files are scanned at upload rather than in the 4 s share budget" | The code doesn't scan uploads by default, and the owner has ruled that it mustn't | Conflicts with the owner's rule |
| `shareMachine` (XState) gains `scanning → reviewed \| timedOut` | No machine. The hook's states are `loading`, `no-text`, `scanning`, `ready`, `error`. | Changed |
| On timeout the UI says "not scanned yet", never a fake "clean" | "There is no 'clean' without a stored scan" ([useTripwireScan.ts:15](../app/hooks/useTripwireScan.ts#L15)) | Same |
| `SensitiveFinding { fileId, kind, detector, confidence, page?, bbox?, charStart?, charEnd?, modelRev }` | `SensitiveScan` per item, plus `SensitiveFinding { scanId, kind, severity, detector, confidence?, pageNum?, charStart, charEnd }`; the model sits on the scan; no `bbox` ([sensitive.prisma](../prisma/models/sensitive.prisma)) | Changed |
| A `sensitivity:high\|medium` facet to filter "files with secrets" | Not found in `app/schemas` or `app/utils/filters.ts` | Not built |
| Results cached per `fileVersionId` | Per item. A scan is dropped whenever its text is rewritten, and a save whose text changed meanwhile gets a 409 (`textVersion`) | Changed |
| A golden corpus of synthetic IDs and keys in CI, precision/recall per detector | `tripwire.feature.test.ts` and the detector tests exist. This report didn't check for a corpus or per-detector precision tracking. | Not checked |

### 10.8 Feature 2: Echo

Doc lines 139–159 against [features/echo](../app/ai/features/echo/run.ts) and [`echo.ai.ts`](../app/workers/echo.ai.ts).

| Doc | Code | Verdict |
|---|---|---|
| Kokoro-82M through `kokoro-js` | BlueV3 v3.0.1 fp32 WebGPU + RenikudPlus int8 WASM + eSpeak NG through `phonemizer`. No `kokoro` package. | Changed (doc's "Shipped instead" box) |
| en, es, fr, hi, it, pt, ja, zh; no Hebrew | Hebrew and English only (`detectEchoLanguage`) | Changed (doc says so) |
| Triggers `['on-demand']`, low priority | `manualOnly`, the "Listen" button. The run passes no priority, so each chunk is a `background` job. | Same |
| Saved as a derived Opus file in the user's bucket | `narration/{itemId}.ogg`, 48 kHz Opus 64 kbps, plus a `.json` sidecar | Same |
| Word-level highlighting from Kokoro's durations, Whisper as fallback | **Sentence-level**: BlueV3 gives one length per chunk | Changed (doc says so) |
| `Rendition { kind: 'narration', s3Key, voice, wordTimings jsonb }` | No table: found by key. A `DerivedArtifact` `echo` row with its `s3Keys` ([echo/run.ts:60](../app/ai/features/echo/run.ts#L60)) | Changed |
| XState `narrationMachine`: `idle → synthesising → encoding → saved` | No machine found (search for `narrationMachine`: none). A store (`echo/store.ts`) and the player card. | Changed |
| On T0 the button reads "Queue for my desktop" | Not found (search: none) | Not built |

### 10.9 Feature 3: Earmark

Doc lines 161–191 against [features/earmark](../app/ai/features/earmark/index.ts) and [`earmark.ai.ts`](../app/workers/earmark.ai.ts).

| Doc | Code | Verdict |
|---|---|---|
| `Xenova/clap-htsat-unfused`, q8 ~160 MB | Same model, pinned `c28f2883`. Audio fp16 on WebGPU (60.4 MB) or q8 on WASM; text q8 on WASM. | Changed (doc's box) |
| Triggers `['upload','backfill','on-demand']` | Button and backfill work. **Upload never runs** (finding 1). The doc's box says "Built on 12 Dec", and the feature's header says it "Runs after uploads". | **Broken** |
| 48 kHz mono, 10 s windows every 5 s | Same (`EARMARK_WINDOW_SECONDS`, `EARMARK_HOP_SECONDS`) | Same |
| Skip silent windows with Silero/energy VAD | Energy only: RMS under −60 dBFS (`SILENCE_RMS`) | Changed |
| `AudioMoment { fileId, tStart, tEnd, emb halfvec(512) }`, HNSW | `AudioMoment { itemId, tStart, tEnd, vector(512) }`: **`vector`, not `halfvec`**; HNSW cosine | Changed |
| `/search?mode=sound` | No page and no prefix: a "Sounds like" group in normal search, moments under 0.28 hidden | Changed (doc's box) |
| Merged with Whisper transcript hits into one "moments" list | No Whisper on uploads; no merge | Not built |
| `pipeline('zero-shot-audio-classification', …)` | `ClapAudioModelWithProjection` inside `withVerifiedFiles`, because `pipeline()` can't pin a revision | Changed |
| — | Hebrew queries translated by OPUS-MT tc-big he→en first | Extra (doc's box) |

### 10.10 Feature 4: Parallax

Doc lines 193–216 against [features/parallax](../app/ai/features/parallax/index.ts) and [`depth.ai.ts`](../app/workers/depth.ai.ts).

| Doc | Code | Verdict |
|---|---|---|
| Depth Anything V2 Small, about 34 MB | V3 Mono Large q4f16, 352,473,291 bytes, 252 px input | Changed (doc's Shipped line). `depth.ai.ts:2` still says V2 Small. |
| Triggers `['upload','backfill','on-demand']`; "every photo gets a depth map" | `manualOnly`: the "Depth map" button only; no upload run, no backfill | Changed |
| Gallery hover becomes a 2.5D parallax | The gallery's always-on sway ([gallery-sway-canvas.tsx](../app/components/gallery/gallery-sway-canvas.tsx)), from a saved map and colour copy; a parallax canvas on the item page | Changed |
| Focus-pull slider (synthetic depth of field) | Not found (search: only in the roadmap catalogue) | Not built |
| One-click subject cutout (MODNet), swin2SR upscale | — ("Planned for cutouts, not built yet" in the roadmap) | Not built |
| Reuses the decoded bitmap on the page, no S3 re-fetch | The button uses the stage's displayed image (`useDisplayedImage`) | Same |
| `DerivedArtifact(kind: 'depth', s3Key)` | `depth/{itemId}.png` + `depth/{itemId}.webp` beside the file, found by key; a `DerivedArtifact` `parallax` row with `s3Keys` ([parallax/run.ts:44](../app/ai/features/parallax/run.ts#L44)) | Changed |
| Thumbnail stage 3 uses mean saliency × (1 − depth) | Stage 3 is the native `FaceDetector`, else a centre crop ([thumbnail.ai.ts:10](../app/workers/thumbnail.ai.ts#L10)) | Not built |
| On T0, WASM is fine at this model size | WebGPU only; `unavailable` without `shader-f16` | Changed |

### 10.11 Summary of the drift

- **Built as the doc says:** the GPU memory budget; SHA-256-checked caching; device detection; the failure counters; Tripwire's models and its "no fake clean" rule; Echo's saved Opus; Earmark's windows; Parallax's reuse of the displayed image.
- **Built differently:** the feature contract (no `accepts`, `priority`, `sink` or `fallback`; triggers implied rather than declared), the cache location, tiers from a chosen memory size, the `DerivedArtifact` columns, Tripwire's runtime and storage, Echo's model and highlighting, Earmark's vector type and search entry, Parallax's model, triggers and storage.
- **In the doc, not in the code:** a `device.lost` re-queue and dtype drop-down, `ModelRegistry`, a server-side deferral queue, a "use larger model" switch, a tier label, the Tripwire face scan, its sensitivity facet and 4 s budget, `shareMachine`, `narrationMachine`, "Queue for my desktop", Whisper merging, focus pull, cutouts, depth-aware thumbnails.
- **In the doc, against the owner's rule:** Tripwire's `upload` and `backfill` triggers and line 118. The code follows the doc on backfill and, with the developer flag, on upload.
- **In the code, against itself:** Earmark's upload trigger doesn't run, and the two Transcribe switches do nothing.

---

## 11. Server side: routes, actions, tables

All AI writes go through `POST /api/items` ([items.ts](../app/routes/api/items.ts)). Every intent below is in `SEARCH_INDEX_INTENTS`, so no loader re-runs.

| Intent | Used by | Server function | Writes | Where |
|---|---|---|---|---|
| `save_media_metadata` | shared metadata step | `saveMediaMetadata` | facets, `Search`, `SearchChunk` (revalidates: not in the set) | [items.ts:468](../app/routes/api/items.ts#L468), [search-actions.ts:127](../app/.server/search-actions.ts#L127) |
| `save_image_caption` | legacy and registry caption | `saveImageCaption` | `Item.description` if empty; "AI description" chunks; drops the Tripwire scan; `DerivedArtifact` caption `complete` | [items.ts:547](../app/routes/api/items.ts#L547), [search-actions.ts:498](../app/.server/search-actions.ts#L498) |
| `save_ocr_page` | legacy and registry OCR | `appendSearchPage` | page chunks; drops the Tripwire scan; `DerivedArtifact` OCR `partial` | [items.ts:481](../app/routes/api/items.ts#L481), [search-actions.ts:364](../app/.server/search-actions.ts#L364) |
| `record_ai_result` | both (`recordResult`) | `recordAiResult` | `DerivedArtifact` `complete`; `track('ai_result_recorded')` | [items.ts:535](../app/routes/api/items.ts#L535), [derived-artifact-actions.ts:82](../app/.server/derived-artifact-actions.ts#L82) |
| `save_search_chunk_embeddings` | shared embedder | `setSearchChunkVectors` | `SearchChunk.vector` | [items.ts:580](../app/routes/api/items.ts#L580) |
| `save_sensitive_scan` | Tripwire | `sensitivity-actions.ts` | `SensitiveScan`, findings, `DerivedArtifact` tripwire | [items.ts:498](../app/routes/api/items.ts#L498) |
| `save_audio_moments` | Earmark | `saveAudioMoments` | `AudioMoment` | [items.ts:564](../app/routes/api/items.ts#L564) |
| `ai_backfill_candidate` (GET) | backfill | `findAiBackfillCandidate` | read only; signed 10-minute GET | [items.ts:137](../app/routes/api/items.ts#L137), [derived-artifact-actions.ts:219](../app/.server/derived-artifact-actions.ts#L219) |

`DerivedArtifact` ([prisma/models/derived-artifact.prisma](../prisma/models/derived-artifact.prisma#L6)) holds one row per item and feature: status, output version, the weight files that ran, the S3 keys. [`artifactUpsert`](../app/.server/derived-artifact-actions.ts#L42) writes it, and [`BACKFILL_WORK`](../app/.server/derived-artifact-actions.ts#L116) says what each backfill feature still needs:

- **caption**: image ≤ 50 MB, no description.
- **ocr**: PDF ≤ 50 MB, no chunks.
- **tripwire**: not media, has chunks.
- **earmark**: audio or video, any size.

On top of those, every candidate is the owner's own, `normal`, a file, older than an hour, and has no current non-partial row.

---

## 12. Findings

Each is a fact with its evidence. None has been changed.

1. **Earmark never runs after an upload.**
   - `earmark` isn't in `DEFAULT_REGISTRY_FEATURES` ([registry-switch.ts:26](../app/ai/registry-switch.ts#L26)), so `deferFollowUps` skips it ([indexing-queue.machine.ts:174](../app/machines/indexing/indexing-queue.machine.ts#L174)). There is no legacy machine to fall back on.
   - Its own header says it "Runs after uploads when Settings → AI & privacy → 'Sound search'" is on ([earmark/index.ts:8](../app/ai/features/earmark/index.ts#L8)).
   - Shown by `tests/e2e/earmark.spec.ts` (uncommitted), run 13 Dec: with Sound search on, two uploads, 240 s, no `earmark` `DerivedArtifact`, and no Hugging Face request in the trace.

2. **Tripwire is built to scan uploads and saved files, against the owner's rule.** Owner, 13 Dec: "tripwire only scan when users want to share, we don't need to scan every uploaded file".
   - The feature declares no `manualOnly` and has an `appliesTo` for uploads ([tripwire/index.ts:31](../app/ai/features/tripwire/index.ts#L31)).
   - Its header describes "Upload runs" ([:12](../app/ai/features/tripwire/index.ts#L12)), and its commit says it "runs at upload" (`c3623304`).
   - `ai-gates.ts` says `shareScan` "gates Tripwire's model scan of new uploads" ([ai-gates.ts](../app/machines/indexing/ai-gates.ts)), and the Settings row reads "Flags names, ID numbers and keys in new uploads" ([ai-settings.tsx:57](../app/components/settings/ai-settings.tsx#L57)).
   - Uploads aren't scanned today only because `tripwire` is missing from the default list.
   - **The backfill does scan saved files** when "Scan before sharing" is on and the GPU model is stored ([tripwire/index.ts:32-39](../app/ai/features/tripwire/index.ts#L32), [`drainBackfill`](../app/ai/backfill.ts#L192), [`BACKFILL_WORK.tripwire`](../app/.server/derived-artifact-actions.ts#L135)).

3. **The registry's share path has no caller.** `shareFeatures` ([registry.ts:90](../app/ai/registry.ts#L90)) and `tripwireFeature.share.run` ([tripwire/index.ts:48](../app/ai/features/tripwire/index.ts#L48)) are referenced nowhere outside their definitions. The share dialog calls `useTripwireScan` ([share-dialog.tsx:513](../app/components/core-components/share-dialog.tsx#L513)), which calls `runTripwire` directly at `interactive` priority, with the model only when `shareScan` is on ([useTripwireScan.ts:99-116](../app/hooks/useTripwireScan.ts#L99)). Share-time runs therefore bypass the feature machine and the deferred lane.

4. **Caption takes two ways for one feature.** At upload it runs the legacy machine (`caption` isn't in the default list). The button and the backfill run the registry feature, since `runFeatureNow` doesn't read the flag. Same model and same save intent. The differences are in §8.

5. **`app/ai/README.md` doesn't exist**, though [feature.ts:10](../app/ai/feature.ts#L10) and [ai-actions.tsx:10](../app/components/core-components/ai-actions.tsx#L10) point to it. The AI skill notes this too.

6. **Legacy OCR drops a page whose save fails on the first try** and still ends `transcribed` ([indexing.actors.ts:139-142](../app/machines/indexing/indexing.actors.ts#L139)). It only runs with the flag set to `-ocr` or `none`.

7. **`ai-gates.ts` is half out of date.** Its header says "Two gate a pipeline today", meaning `index` and `caption` ([ai-gates.ts:7](../app/machines/indexing/ai-gates.ts#L7)). In fact four gate work: `shareScan` and `soundSearch` also gate registry features, through `selectFeatures` and the backfill. The header goes on to describe `shareScan` as gating "Tripwire's model scan of new uploads", which is against the owner's rule (finding 2).

8. **Two Settings switches do nothing.** "Transcribe audio" and "Transcribe video" are on by default ([ai-gates.ts:25-26](../app/machines/indexing/ai-gates.ts#L25)) and show in Settings ([ai-settings.tsx:32-39](../app/components/settings/ai-settings.tsx#L32)), but "Uploads run no Whisper yet" ([ai-gates.ts:9](../app/machines/indexing/ai-gates.ts#L9)). The Data Honesty rule in CLAUDE.md is about values shown to users; a switch that changes nothing is the same kind of claim.

9. **Stale comments in the model code:**
   - [depth.ai.ts:2](../app/workers/depth.ai.ts#L2) says "Depth Anything V2 Small"; the worker runs V3 Mono Large.
   - [ocr-florence.ai.ts](../app/workers/ocr-florence.ai.ts) says it is selectable as `'florence'` or `'compare'`; `compare` was removed and falls back to `paddle`.
   - The `DerivedArtifact.featureId` comment lists five features and misses `earmark` ([derived-artifact.prisma](../prisma/models/derived-artifact.prisma#L10)).

10. **Tesseract's data is the one model download that isn't checked.** It comes from jsDelivr with no revision and no SHA-256, into tesseract.js's own IndexedDB store ([tesseract-ocr.ai.ts:31-41](../app/workers/tesseract-ocr.ai.ts#L31)). Every other model file goes through the checked cache (§9.5).

11. **Some model work runs outside the AI queue on purpose:** Tesseract (CPU), PaddleOCR once the GPU is lost (CPU), the sound-search query worker (WASM), and Echo's G2P (CPU). The single-GPU-job rule still holds, since none of them uses the GPU. They do compete with the page for CPU.

12. **`docs/local-ai-features.md` has drifted from the code** on all four built features and on the Foundations, in ways it doesn't record. Its Tripwire section (line 118, and the `['on-share','upload','backfill']` triggers) contradicts the owner's share-time rule. Full comparison in [section 10](#10-the-design-doc-against-the-code).

---

## 13. Tests

| Area | File |
|---|---|
| Registry list and selection | [registry.test.ts](../app/ai/__tests__/registry.test.ts) |
| Developer switch | [registry-switch.test.ts](../app/ai/__tests__/registry-switch.test.ts) |
| Feature machine | [feature.machine.test.ts](../app/ai/__tests__/feature.machine.test.ts) |
| Button view | [feature-state.test.ts](../app/ai/__tests__/feature-state.test.ts) |
| Backfill | [backfill.test.ts](../app/ai/__tests__/backfill.test.ts) |
| Retry | [retry.test.ts](../app/ai/__tests__/retry.test.ts) |
| Models, cache, library, device | [models.test.ts](../app/ai/__tests__/models.test.ts), [model-cache.test.ts](../app/ai/__tests__/model-cache.test.ts), [model-library.test.ts](../app/ai/__tests__/model-library.test.ts), [capabilities.test.ts](../app/ai/__tests__/capabilities.test.ts), [model-progress.test.ts](../app/ai/__tests__/model-progress.test.ts) |
| Features | [caption.feature.test.ts](../app/ai/features/caption/__tests__/caption.feature.test.ts), [ocr.feature.test.ts](../app/ai/features/ocr/__tests__/ocr.feature.test.ts), [tripwire.feature.test.ts](../app/ai/features/tripwire/__tests__/tripwire.feature.test.ts), [parallax.feature.test.ts](../app/ai/features/parallax/__tests__/parallax.feature.test.ts), [earmark-feature.test.ts](../app/ai/__tests__/earmark-feature.test.ts), [echo-feature.test.ts](../app/ai/__tests__/echo-feature.test.ts) |
| Queue with registry jobs (switch mocked per test) | [indexing-queue.features.test.ts](../app/machines/indexing/__tests__/indexing-queue.features.test.ts) |
| Queue on the legacy path (switch mocked off) | [indexing-queue.machine.test.ts](../app/machines/indexing/__tests__/indexing-queue.machine.test.ts) |
| Legacy machines | [caption.machine.test.ts](../app/machines/indexing/__tests__/caption.machine.test.ts), [ocr.machine.test.ts](../app/machines/indexing/__tests__/ocr.machine.test.ts) |
| Shared machines | [indexing-item.machine.test.ts](../app/machines/indexing/__tests__/indexing-item.machine.test.ts), [embed.machine.test.ts](../app/machines/indexing/__tests__/embed.machine.test.ts), [state-descriptions.test.ts](../app/machines/indexing/__tests__/state-descriptions.test.ts) |
| End to end | `tests/e2e/image-caption.spec.ts` (captions from the save on), `tests/e2e/tripwire.spec.ts` (share dialog), `tests/e2e/earmark.spec.ts` (uncommitted, this session) |

The two queue tests mock `isRegistryFeatureEnabled`, so neither covers the real default list. That gap is how finding 1 passed every unit test.

---

## 14. What this report did not check

What was read in full and what wasn't, so nothing here reads as more checked than it was:

- **Read in full:** `caption.ai.ts`, `caption.worker.ts`, `paddle-ocr.ai.ts`, `paddle-ocr.worker.ts`, `tesseract-ocr.ai.ts`, `tripwire.ai.ts`, `tripwire.worker.ts`, `thumbnail-ocr.ts`; and, in `docs/local-ai-features.md`, the summary, Foundations, "WebGPU reality" and features 1–4.
- **Read in part:**
  - `earmark.ai.ts`: its header and `indexSounds`.
  - `earmark.worker.ts`: its header and its loading code. Not read: its windowing and embedding loop.
  - `earmark-query.ai.ts`: its header. `earmark-query.worker.ts` was not read.
  - `echo.ai.ts`, `echo.worker.ts`, `depth.ai.ts`, `depth.worker.ts`, `embedding.ai.ts`, `embedding.worker.ts`: headers, exports, queue calls and loading code. Not read: the inference code (synthesis, depth decode, pooling).
  - `ocr-florence.ai.ts`: its header and exports.
- **Loading before 8 Dec:** the loading code of each worker at `324a5105^` (`git show`), not the whole files.
- **The design doc's features 5–20**, cost table, risks and sources: not compared, because none of them is built.
- **`app/ai/roadmap/`** and **`app/workers/stash.ai.ts`** (demo, `WebGPUDeviceManager`): only searched, not read.
- **Tripwire's golden corpus and per-detector precision tracking:** not checked.
- **Runtime behaviour:** nothing was measured for this report. The numbers quoted come from the code comments, docs and commits they cite, plus this session's E2E runs.
- **Whether any browser has `stashly:ai-registry` set:** it's per-browser localStorage and can't be seen from the code.
