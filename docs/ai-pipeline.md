# AI in the browser

Every model in Stashly runs in the browser, most of them on WebGPU and some on
the CPU through WebAssembly (WASM). There is no server-side
inference: the `/api/ai/*` routes are registered in `app/routes.ts`, but
`app/routes/api/ai.ts` answers every request with
`501 AI API not implemented yet`. The working rules are in the
`stashly-ai-inference` skill.

## What runs, and where it is used

| Use | Model | Code | Used by |
|---|---|---|---|
| Search embeddings | `Xenova/all-mpnet-base-v2` (q4, 768-dim) | `app/workers/embedding.worker.ts`, client `embedding.ai.ts` | indexing and every semantic query ([semantic-search.md](semantic-search.md)) |
| PDF OCR, default | PaddleOCR PP-OCRv6 small (`PaddlePaddle/PP-OCRv6_small_det_onnx` + `_rec_onnx`), on `onnxruntime-web` | `app/workers/paddle-ocr.worker.ts`, client `paddle-ocr.ai.ts`, pure half `app/utils/paddle-ocr.ts` | indexing of PDFs with no text layer |
| PDF OCR, fallback | Tesseract.js, Hebrew + English, on the CPU | `app/workers/tesseract-ocr.ai.ts` | pages PaddleOCR reads with low confidence (Hebrew) |
| PDF OCR, selectable | `onnx-community/Florence-2-base-ft` | `app/workers/ocr-florence.ai.ts` | only with the `stashly:ocr-engine` dev switch |
| Image captions | `onnx-community/Florence-2-base-ft` | `app/workers/caption.worker.ts`, client `caption.ai.ts` | indexing of images: an empty description is filled and becomes searchable |
| Tripwire (sensitive data) | `knowledgator/gliner-pii-edge-v1.0` (WebGPU, or WASM), after exact detectors that need no model | `app/workers/tripwire.worker.ts`, client `tripwire.ai.ts` | the share dialog |
| Echo (read aloud) | `notmax123/BlueV3-onnx` (WebGPU), `notmax123/RenikudPlus` for Hebrew and eSpeak NG for English (CPU) | `app/workers/echo.worker.ts`, client `echo.ai.ts` | the Listen button |
| Earmark (sound search) | `Xenova/clap-htsat-unfused` (audio side on WebGPU or WASM, text side on WASM), `sivelsguy/opus-mt-tc-big-he-en-onnx` for Hebrew queries | `app/workers/earmark.worker.ts`, `earmark-query.worker.ts` | indexing of audio and video, and the search page |
| Transcribe (speech to text), behind the `stashly:speech` dev switch | TinyASR, a pack per language (WebAssembly, on the CPU) | `app/workers/speech.worker.ts`, client `speech.ai.ts` | the Transcribe button; saved as search passages with their seconds ([speech-plan.md](speech-plan.md)) |
| Parallax (depth map) | `Jens-Duttke/Depth-Anything-3-MONO-ONNX` | `app/workers/depth.worker.ts`, client `depth.ai.ts` | the Depth map button |
| Thumbnail salient crop | no model: the browser's `FaceDetector` when present, otherwise a centre crop | `app/workers/thumbnail.ai.ts` | stage 3 of image thumbnails ([thumbnail-pipeline.md](thumbnail-pipeline.md)) |
| Audio pipeline | `Xenova/mms-lid-126` (language), `onnx-community/whisper-large-v3-turbo` (transcription), `onnx-community/gemma-3-1b-it-ONNX` (correction, summary, tags), `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (keywords) | `app/workers/stash.worker.ts`, `stash.ai.ts`, `app/machines/pipeline/` | only the `/:me/stash/demo` page |

Captions, OCR, Tripwire, Parallax, Echo, Earmark and Transcribe are **features**, listed in
`app/ai/registry.ts`; `app/ai/README.md` explains the registry. Captions and OCR
are on by default and Tripwire's model and Earmark are off, each with its switch
in Settings → AI & privacy. Parallax, Echo and Transcribe run only from their buttons.

`stash.ai.ts` also lists tiny-aya, ViT, Qwen and Phi models in its dtype table,
but no live code loads them. Nothing uses `app/.client/stashly-ai.ts` any more:
`stash.ai.ts` imports its `transcribe()` and calls it only from commented-out
code. `/:me/stash/ai/studio` is a static design page that runs no model.

## The shared queue

`app/workers/ai-queue.ts`: one WebGPU job at a time, because concurrent
inference loses the device. Every consumer calls
`enqueue(fn, priority, model?)`:

| Priority | For |
|---|---|
| `interactive` | someone is waiting (a search query being embedded) |
| `default` | upload-time work |
| `background` | backfills and OCR |

A running job can't be interrupted, so long work is queued in small pieces:
OCR one page per job, embeddings `EMBED_BATCH_SIZE` (16) texts per job. The
batch size also bounds GPU memory. The embedding model and PaddleOCR run in
their own workers; each queue job waits for the worker's answer, so the
one-job rule still holds.

Loaded GPU models share a memory budget, per tab: the third argument says how
much memory the model takes, and the queue first ends the least recently used
models until the new one fits. The budget (`aiBudgetMB` in
`app/ai/capabilities.ts`) is the card's memory less 1 GB. The memory is worked
out from the card's name in WebGL (`estimateGpuMemoryGB`), and a name that tells
nothing counts as 4 GB (3,000 MB). An integrated GPU gets a quarter of the
device's memory, at most 3,000 MB, and a phone at most 1,000 MB. A size chosen
in Settings wins over all of it. When a job stalls with more loaded than ever ran
well, the queue lowers the budget and this browser remembers it (`noteRun` in
`ai-queue.ts`). Workers are also
ended after 60 s without use (`EMBEDDING_IDLE_RELEASE_MS` for embeddings).

When Windows resets the GPU mid-job, every WebGPU device on it is lost.
`isDeviceLostError` is the shared check: the queue ends every loaded model and
runs the job once more. A second loss turns WebGPU off for the tab until it is
reloaded (`markGpuLost`). PaddleOCR and Tripwire then continue on the CPU; the
features without a CPU version report themselves unavailable.

## PDF OCR

Runs only when a PDF's text layer comes back empty. The `ocr` feature
(`app/ai/features/ocr/`, in the indexing queue's deferred lane; the older
`ocr.machine.ts` only runs behind the `stashly:ai-registry` dev switch) calls
`streamOcrPdf` (`app/utils/thumbnail-ocr.ts`),
which for each of up to 15 pages renders the page in the compute worker, reads
it with PaddleOCR, re-reads it with Tesseract if the page confidence is below
0.89, saves it with `save_ocr_page`, and drops the bitmap before the next page.
Lines PaddleOCR was sure of and Tesseract missed are added to Tesseract's text.
Tesseract loads only when a page falls back.
Failures are reported to `/api/metrics` under the `ocr` stage and leave the
file indexed by name.

Dev switches in `localStorage` (`app/utils/ocr-engine.ts`):
`stashly:ocr-engine` = `paddle` (default) | `tesseract` | `florence`,
and `stashly:ocr-max-pixels`. Measurements behind the engine choice are in
tech-debt item 54.

## Embedding backfill

Chunk text is written on the server before the browser embeds it, so an
interrupted run leaves chunks without vectors. `useEmbeddingBackfill`
(`app/hooks/useEmbeddingBackfill.ts`, policy in
`app/utils/embedding-backfill.ts`) fetches the user's unembedded chunks on a
later visit and embeds them at `background` priority, once per tab and in one
tab at a time (a Web Lock). Status: `app/components/core-components/embedding-backfill-status.tsx`.

## AI backfill

`useAiBackfill` (in the app layout, policy in `app/ai/backfill.ts`) runs
captions, OCR and Earmark on files saved earlier that have no result yet, one
file at a time while the app is idle, and only with models the browser has
already stored. Tripwire, Parallax and Echo have no backfill.

## Degraded stages

When an optional stage can't run (no WebGPU, a model that won't load, a PDF
that won't render), the browser reports it to `POST /api/metrics`, counted as
`stashly_client_degraded_total{stage,reason}` (`app/utils/report-degraded.ts`).
Both labels are fixed lists. A failed AI feature is reported the same way, under
its feature id (`reportAiFailure`).

## Tests

`app/utils/__tests__/`: `ai-queue`, `embedding-backfill`, `paddle-ocr`,
`ocr-lines`. `app/ai/__tests__/`: the feature machine, the backfill, Echo and
Earmark. `app/workers/__tests__/`: the pipeline actors and flow, the PaddleOCR
client and the embedding worker (a fake one, since Vitest can't run a real
`Worker`).
