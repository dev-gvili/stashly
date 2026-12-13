# Two tabs, one GPU: does the per-tab AI budget matter? (13 Dec 2026)

**Question.** The loaded-model list and the 3,000 MB budget in `app/workers/ai-queue.ts` are module state, so every tab has its own. So does the queue's `running` flag, which means GPU jobs from two tabs can also run at the same moment. Does that cause real harm: out-of-memory errors, lost devices, failed or slower AI work?

**Answer: no measurable harm.** Two tabs doing GPU work at once pushed the GPU process past what one tab's budget allows (up to 4,037 MB committed against 2,475 MB for one tab). About 0.5 GB of that spilled into shared system memory. Nothing failed: no out-of-memory, no device lost, every page read, every chunk embedded, identical text. Each job ran 1.5–1.8× slower while the other tab worked, but the two tabs together got through the work as fast as one tab doing it all in a row. **Recommendation: decline the cross-tab registry and keep the per-tab budget.**

## Machine and method

- **Machine:** Windows 11, NVIDIA GeForce GTX 1650 (4 GB), Edge 159 (the browser the Claude extension drives), dev server on `:80`, signed in as `dev-gvili`. Before any Stashly work, other programs already held 2.0–2.8 GB of the card's dedicated memory (desktop compositor, other apps).
- **Memory:** Windows' "GPU Process Memory" counters for Edge's GPU process (one process serves every tab and worker), plus "GPU Adapter Memory" for the card. Sampled every ~3 s; a short peak between two samples can be missed.
- **Work:** all real files and the app's own flows.
  - **OCR:** the real 12-page scan `Stashly upload load audit.pdf` (2,592,675 B, no text layer), downloaded from the stash and uploaded again through the home page's drop handler (a drop event carrying the real file). That runs PaddleOCR, then the MPNet embeddings.
  - **Echo:** the Listen button on `main-toolbar-spec.md` (299 sentences, voice Adam), BlueV3 on WebGPU.
- **Timing:** OCR page times come from the app's own `[ocr] paddle page N/12 in … ms` log. Echo progress was read every 100 ms from the button's "Reading sentence N of 299" hint. Each tab's `loadedGpuModels()` and `aiQueueDepth()` were polled every 50 ms.
- **Errors:** console `warn`/`error` and unhandled rejections captured in both tabs.

## GPU memory

| Phase | Models declared (`vramMB`) | Committed peak | Process dedicated peak | Process shared peak | Card dedicated peak |
|---|---|---|---|---|---|
| Both tabs open, no models | 0 | 664–735 MB | 475 MB | 49 MB | 2,031 MB |
| Echo alone | 570 | 1,496 MB | 1,084 MB | 96 MB | 2,737 MB |
| OCR alone | 2,740 | 2,475 MB | 2,100 MB | 212 MB | 3,536 MB |
| Echo in one tab, OCR in the other (runs 2, 3, 5) | 3,310 | 3,113–3,124 MB | 2,098 MB | 331 MB | 3,686 MB |
| OCR in both tabs at once | 5,480 | **4,037 MB** | 2,268 MB | 493 MB | 3,687 MB |

The card's dedicated memory stops at about 3.69 GB. Past that, the driver puts the extra in shared system memory, as the 8 Dec budget measurement also saw. With OCR in both tabs, each tab's queue counted 2,740 MB, 5,480 MB in all, against a 3,000 MB budget in a single tab. The process committed 3,300 MB above idle, not 5,480: the declared figures are peaks, and the two tabs don't reach their peaks at the same moment.

## Speed

**OCR, 12 pages:**

| Run | Other tab | Sum of page times | First log to "streaming done" |
|---|---|---|---|
| 4 | idle | 14.3 s | 22 s |
| 2 | reading aloud (Echo) | 26.4 s | 40 s |
| 3 | reading aloud (Echo) | 25.6 s | 38 s |
| 5 | reading aloud (Echo) | 21.2 s | 31 s |
| 6 (tab B) | running the same OCR | 28.6 s | 42 s |
| 6 (tab A) | running the same OCR | — | 43 s |

**Echo, 299 sentences:** 246.9 s alone. With OCR running in the other tab for about 31 s of the run, 268.4 s. Over the sentences read during the OCR (41–65), it took 30.4 s against 20.0 s alone (1.52×).

**Throughput didn't fall.** Two scans OCR'd at once in two tabs finished in 43 s. One tab doing them in a row would take about 2 × 22 = 44 s. The GPU is shared in time: each job runs slower while the other tab's job runs, and the total work stays the same.

## Errors and results

- No error, warning or rejection mentioning the GPU, memory or a lost device in either tab. The only warnings were Echo's own "worker ended after: idle".
- All 7 test uploads have a `complete` OCR `DerivedArtifact`, 16 search chunks and 0 without a vector. Every run read the same 15,389 characters.

## Why a cross-tab registry wouldn't pay

- **Models can't be shared between tabs.** Each worker has its own WebGPU device. A registry could only make one tab end its models to make room for another's. The next page would then reload them, which takes 3.1–3.35 s against 0.55–0.63 s for embeddings kept loaded (8 Dec). Spilling 0.5 GB into shared memory cost nothing measurable here.
- **Serializing across tabs wouldn't speed anything up.** The slowdown is the GPU being shared. One job at a time across tabs would give the same total time in a different order.
- **It wouldn't cover the case that held the most memory.** Edge put one background test tab to sleep about a minute after it finished an OCR run. The GPU process fell from 2,751 to 682 MB committed only when that tab was closed. A sleeping page doesn't run its 60 s idle-release timer, and it probably wouldn't answer a `BroadcastChannel` request to release either (not tested).

## What wasn't covered

- One machine and one browser: a GTX 1650 in Edge 159. Not tested: an integrated GPU (where "dedicated" is system RAM), a 2 GB card, or Chrome.
- Two tabs only, and only OCR + embeddings and Echo. Florence-2 captions, depth maps and Tripwire were not combined.
- Uploads were started by a drop event carrying the real file, not by a hand dragging it. Listen was started with `click()`.

## A side finding: requests hang with several Stashly tabs open

The first two-tab attempt stalled for about 2.5 minutes. The upload didn't start and Echo sat on "Working…". The cause wasn't the GPU. Every request from the page to `localhost` hung (`/api/auth/get-session` timed out after 8 s), while the same request to `127.0.0.1` answered in 99 ms, and closing one tab released everything at once. On HTTP/1.1, Chromium keeps at most 6 connections per host, and each Stashly tab holds one open for the notification `EventSource`. A probe found 4 of those 6 already held by Stashly tabs before the test. This was measured on the dev server (plain HTTP/1.1). Whether production is served over HTTP/2, which removes the limit, wasn't checked.
