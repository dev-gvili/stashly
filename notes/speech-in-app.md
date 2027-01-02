# Speech: TinyASR in the app, Whisper as backup
Updated: 2027-01-02T15:45Z · [session](https://claude.ai/code/session_014kBKitN7tXutCqsVVRjXFt)
Status: on main behind a developer switch: writing speech (#92) and saving it (#94, `0a0cb11`, 2 Jan, on the owner's yes). Main green, 254 browser tests; the preview runs it
Next: the owner decides on the open questions; nothing is being built
Branch: none
PR: none open

## Done
- `transcribe` feature behind localStorage `stashly:speech` = `on`, all in a worker.
- Text saved a bite at a time as `SearchChunk` rows with `tStart` / `tEnd` (`app/.server/speech-actions.ts`), resumed after a closed tab, found by search at its second.
- Migration `20261231230000_search_chunk_time` on the preview since 31 Dec: no drift, all 66 tables the same before and after.
- `rankByVector` sets `hnsw.ef_search`: without it PostgreSQL 16 found 1 file in 10 on a very large drive.
- Measurements: `docs/speech-plan.md`.
- 2 Jan: main's first deploy couldn't reach the preview's database for a few seconds, and in the same seconds one browser test couldn't reach storage. Both passed on one re-run. Likely the network, not proven.

## Left
- The signed-in preview is not checked: it has no test account. Scans weren't tried in a browser. Preview rows weren't compared after the merge.
- A home computer with Intel graphics, and a phone: not measured.
- `speech_saved` has no description in Vinktar.

## Decided by the owner
- 31 Dec: TinyASR is Stashly's speech model; Whisper large-v3-turbo stays as the backup.
- 31 Dec: no needless tables. Speech text goes in the search passages, with two optional fields.

## Open questions
- The button for everyone. The word search fix (tech debt 125). The two Transcribe settings as off. Dropping `SearchChunk_itemId_idx` and `OcrLine_itemId_idx`. Our own copy of the model files.
