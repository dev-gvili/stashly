# Search after an upload, with One Space's model
Updated: 2026-12-31T17:33Z · [session](https://claude.ai/code/session_014kBKiwjU7XujR8Azc6DB6V)
Status: paused; draft PR #91 is not to be merged and waits for the plan on reading files while a huge upload runs
Next: once the owner approves that plan, decide whether #91 is changed to fit it or closed. Build nothing here before that
Branch: claude/fix-search-delay-after-upload-4f9ck5
PR: #91

## Done
- #91 is back to its 30 Dec fix (reads new files only when idle) plus a merge of main; the temporary timing spec was added and reverted (`53eaf7bd`, `8ff06f73`).
- Today's behaviour measured once in CI, software graphics: 100 small files plus one of 120 MB, last row at 50.6 s, 80 of 100 metadata saves by then, 0 vector saves during the upload, the first at 208 s.

## Left
- An unpushed experiment ran vectors during the upload, one job at a time. Types and unit tests pass; never run in a browser, and its effect on upload speed was not measured.

## Decided by the owner
- Text is extracted first and read for search by meaning during the upload, in parallel, not after the last file and not in idle time. Idle time is for older files. (31 Dec)
- One design for every kind of file, with 10,000 large files as the test case and upload speed first, planned before anything is built. (31 Dec)
- The pause of 31 Oct (tech-debt item 53) was a mistake. (31 Dec)
