# Stashly docs

How the code works, one page per subsystem. Day-to-day conventions are in
[`CLAUDE.md`](../CLAUDE.md) and the skills in `.claude/skills/`. Pages were
last checked against `main` on 2026-12-25.

## Start here

| Page | What it covers |
|---|---|
| [project-overview.md](project-overview.md) | The stack, how a request flows, the layout of `app/`, the data model, access, the API surface, and links to every subsystem |
| [roadmap.md](roadmap.md) | What is built, half built and missing, and the next features and ideas |

## Subsystems

| Page | What it covers |
|---|---|
| [upload-multipart.md](upload-multipart.md) | Multipart upload to S3, the file and db machines, row creation, folder drops, the `itemCreated` gate |
| [quota-and-machines.md](quota-and-machines.md) | Per-drive quota: status, where it is charged and refunded, `/api/quota`, the client actors |
| [thumbnail-pipeline.md](thumbnail-pipeline.md) | Thumbnails made for visible cards, the scheduler lanes, stages, the compute worker, private storage and signing |
| [search.md](search.md) | The search feature (two-pass query, rankers, RRF, match kinds, view) and the `searchFactory` list queries and filters |
| [semantic-search.md](semantic-search.md) | The search index: text sources, chunking, embeddings, OCR, recovery, tunable parameters |
| [ai-pipeline.md](ai-pipeline.md) | Every model that runs in the browser and where it is used, the WebGPU queue, OCR engines, embedding backfill |
| [notebooks/webgpu-ai-check.ipynb](notebooks/webgpu-ai-check.ipynb) | Colab notebook that runs the app's embeddings, OCR and captions in headless Chrome on a free NVIDIA T4. Not yet run on a real GPU (25 Dec 2026) |
| [notifications-sse.md](notifications-sse.md) | Live notifications: Postgres `NOTIFY` → `LISTEN` bridge → SSE → client reducer; metrics and pooling |
| [sharing-and-invitations.md](sharing-and-invitations.md) | Share links, the page they open, and invitations |
| [shared-folders-plan.md](shared-folders-plan.md) | Access to what is inside a shared folder: the rule, what is built, and search inside one, which is not |
| [video-metadata-and-thumbnails.md](video-metadata-and-thumbnails.md) | How a video's size, length and preview frame are read in the browser (`app/utils/video.ts`), with measurements of 16 Nov 2026 |
| [code-viewer.md](code-viewer.md) | The Monaco code viewer: language services, hover, outline, Go to Definition, Format Document, embedded SQL |
| [markdown-reader.md](markdown-reader.md) | The Markdown stage: streaming, sanitising, links, Monaco-coloured code blocks, Mermaid |
| [routing-and-ui.md](routing-and-ui.md) | Route handles, the multi-sidebar provider, `usePagination` and the server pagination helpers |
| [dev-notes.md](dev-notes.md) | Item and its facets, trigger-kept counters, typing patterns |

## Reference

| Page | What it covers |
|---|---|
| [data_profile_stashly _prisma_schema.md](data_profile_stashly%20_prisma_schema.md) | Every model and enum, indexes, and the current definition of each database function and trigger |
| [prisma-models.md](prisma-models.md) | Every model and enum block copied from `prisma/models/*.prisma` |
| [Stashly Design System.md](Stashly%20Design%20System.md) | The design system: colour tokens with light and dark values, type, shape, surfaces, components and icons, and the rules of thumb. The `stashly-design-tokens` skill holds the working rules |
| [database-safety.md](database-safety.md) | What keeps a session from wiping a database, what still gets through, and what needs the owner |
| [tech-debt.md](tech-debt.md) | The tech-debt register: each item with its evidence, fix and measurements |
| [ui-debt.md](ui-debt.md) | The UI debt register: what is wrong on screen, page by page, ranked, with evidence and a fix |
| [local-ai-features.md](local-ai-features.md) | The plan for 20 on-device AI features; the app's `/:me/stash/ai/roadmap` page shows the same list. What is built is in [ai-pipeline.md](ai-pipeline.md) |
| [whisper-plan.md](whisper-plan.md) | Plan for speech transcription as a registry feature: what runs on a button, after an upload and when idle, and which plan includes it. Not built |

## Records

Dated documents kept because other pages cite them. They describe the code as
it was on their date.

| Page | What it is |
|---|---|
| [code-viewer-cross-file-options.md](code-viewer-cross-file-options.md) | Why cross-file type resolution was built the way it was |
| [upload-call-audit.md](upload-call-audit.md) | Every call one upload made on 10 Oct 2026, re-measured 31 Oct; source of tech-debt items 31–44 |
| [Stashly upload load audit.pdf](Stashly%20upload%20load%20audit.pdf) | Upload load audit cited by tech-debt.md; also the scanned PDF the OCR engines were measured on |
| [tasks-done.md](tasks-done.md) | The finished tasks of `TASKS.md` until 27 Dec 2026, before it became a list that points to the registers |
| [project-analysis-2026-10-04.md](project-analysis-2026-10-04.md) | Read-only project analysis of 4 Oct 2026, cited by tech-debt.md |
| [superpowers/plans/2026-10-30-size-rollup-delta-log.md](superpowers/plans/2026-10-30-size-rollup-delta-log.md) | Plan and outcome of the upload size log (tech-debt item 42) |
| [design-critique/stash-browser-critique.md](design-critique/stash-browser-critique.md), [design-critique/item-page-critique.md](design-critique/item-page-critique.md) | UI reviews of 24 Sep 2026, cited by tech-debt.md |
| [design/main-toolbar-spec.md](design/main-toolbar-spec.md) | Every control of the header and folder toolbar before the header's filter and sort controls became one search field (13 Nov 2026), with screenshots |
| [ai-text-model-benchmarks.md](ai-text-model-benchmarks.md) | Text models measured in the browser on 1–2 Dec 2026 |
| [tripwire-spike.md](tripwire-spike.md) | Choosing the model for Tripwire, 2 Dec 2026 |
| [Future Local-AI Features for Stashly 12 On-Device Ideas, Easy to Moonshot.md](Future%20Local-AI%20Features%20for%20Stashly%2012%20On-Device%20Ideas%2C%20Easy%20to%20Moonshot.md) | The first version (2 Dec 2026) of local-ai-features.md, which replaced it |
| [measurements/grid-trace-2026-11-14.md](measurements/grid-trace-2026-11-14.md) | Trace of the grid page and its workers on a production build |
| [measurements/upload-pdfs-2026-11-14.md](measurements/upload-pdfs-2026-11-14.md) | One real upload of 37 PDFs, measured until everything was indexed |
| [measurements/earmark-model-test-2026-12-11.md](measurements/earmark-model-test-2026-12-11.md) | Choosing the sound-search model |
| [measurements/gpu-memory-signals-2026-12-13.md](measurements/gpu-memory-signals-2026-12-13.md) | What the browser reports about GPU memory |
| [measurements/ai-queue-cross-tab-2026-12-13.md](measurements/ai-queue-cross-tab-2026-12-13.md) | Two tabs using one GPU at once |
