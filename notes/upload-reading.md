# Reading files with AI while a huge upload runs (plan)
Updated: 2026-12-31T19:33Z · [session](https://claude.ai/code/session_014kBKivjGg8BTW53ppsJjAH)
Status: the plan is written, nothing is built; it waits for the 10,000-file freeze to be fixed and for the owner's yes
Next: when the freeze fix (branch claude/upload-no-freeze, another session) is on main, ask the owner for a yes to reading documents during the upload
Branch: claude/project-thread-6h1ey3 (measuring code only, never to be merged, no PR on purpose)

## Done
- Real Chrome, built app, real MPNet on the processor: at 100 Mbit/s reading costs nothing (12.48 MB/s with and without), 48 of 60 documents found by meaning during the upload, today 0
- Very fast line: nonstop reading costs 12 to 14%, a pace that compares reading and resting blocks 0 to 3% (bench/pace3.mjs, simulation beside it)
- Dropping 10,000 files freezes the page 42 s before the first byte. Profile: XState copies its children on every spawn (one machine per file, up front), and useUpload.ts hooks walk the whole list per event
- 10,000 small files: only about 5% of texts saved when the last file is up, same cause
- rankByVector asks for 400 passages but hnsw.ef_search is 40, so a large drive gets at most 40
- The processor file (q8) and the graphics file (q4) of MPNet can't be mixed: 0.87 likeness for the same text

## Left
- A run on a computer with Intel graphics: the script works on Windows (31 Dec, no graphics chip there); its graphics parts are untried

## Decided by the owner
- 31 Dec: the freeze is fixed first, files are prepared in batches; the page never freezes, stutters or lags, and all that can leave the main thread leaves it

## Open questions
- How much may reading cost (3% suggested)? Show progress in the upload panel? Phone rules?

## Dead ends
- Only removing the pause: whole files in upload order found 4 of 28 documents where first bites found 26
