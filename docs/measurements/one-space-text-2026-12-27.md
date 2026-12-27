# One Space: text search on EmbeddingGemma 2 (27 Dec 2026)

Phase 2 of [the plan](../one-space-plan.md), measured on the code that was built.

## Right answers, through the app's own search

`searchItemsHybrid` on a real Postgres with pgvector, exact words included. 372
questions about 488 passages from Belebele, each passage its own file. The
vectors were made on the CPU by the q4 model.

| Search → documents | Old model, first | New, first | Old, first five | New, first five |
|---|---|---|---|---|
| Hebrew → Hebrew | 6.2% | **77.2%** | 11.0% | **87.6%** |
| English → Hebrew | 8.3% | **79.3%** | 13.2% | **92.5%** |
| Hebrew → English | 6.2% | **66.4%** | 8.9% | **85.2%** |
| English → English | 89.2% | **93.8%** | 95.4% | **98.4%** |

A search took 10 ms (median) in the database with either model.

## Lowest score

The new model gives nearly every pair a high score, so one fixed number can't tell
a match from noise:

| Hebrew → Hebrew | Right file, lowest 5% | Right file, median | Wrong files, median | Best wrong file, median |
|---|---|---|---|---|
| Old model | 0.224 | 0.411 | 0.350 | 0.578 |
| New model | 0.680 | 0.766 | 0.604 | 0.717 |

At the old limit of 0.15 the new model would show all 488 files. Instead a file
is shown when it stands out from the other files of the same search, in standard
deviations above their mean. Right files kept, and other files shown with them:

| Files in the drive | By 1 | **By 1.5** | By 2 |
|---|---|---|---|
| 488 | 97–100%, 69–74 others | **97–100%, 32–34 others** | 95–100%, 12–14 others |
| 100 | 97–100%, 11–13 | **96–100%, 4–5** | 94–100%, 2 |
| 30 | 98–100%, 2 | **96–100%, under 1** | 94–100%, 0.1–0.2 |
| 10 | 98–100%, under 1 | **95–100%, 0** | 84–98%, 0 |

- Under 10 files there is nothing to compare with, so a fixed 0.58 is used. At
  least 95% of the right files passed it in every language pair.
- **It doesn't say "nothing found".** A search with no answer in a large drive
  still shows the files that stand out a little. Only drives of 10 files often
  showed none (about 30% of such searches).
- The limits were chosen on the same questions they were scored on.

## Graphics memory with real Hebrew passages

A 1,500-character passage, the app's size, is 690 tokens in Hebrew (median of
121, highest 748) and 316 in English. Peak of all WebGPU buffers, counted in
Chromium on a software driver, 726 tokens a passage:

| Passages at once | Counted | With 7% added |
|---|---|---|
| 1 | 517 MB | 555 MB |
| 4 | 1,392 MB | 1,490 MB |
| 8 | 2,406 MB | 2,575 MB |
| 16 | 3,869 MB | 4,140 MB |

The runs were stopped after their memory had settled, before they finished: the
software driver is slow. The 7% is what the same count missed for the old model
against a real GTX 1650. The [earlier numbers](one-space-memory-2026-12-27.md)
used 512 tokens and are lower.

## In a real browser

The production build in Chromium, software graphics driver, a signed-in throwaway
user with 3 Hebrew files and 1 English one (5 passages, put in the database
without an upload, because there is no file storage here):

- After 30 s without input the app downloaded the pinned model (207 MB) from
  Hugging Face, checked it, read the 5 passages and saved them.
- The 5 vectors match the CPU's: cosine 1.00000 for each.
- Two Hebrew searches each put the right file first. Both files also held one of
  the typed words, so exact words helped.
- With the switch off, the same page made no One Space request.

## Not measured

- Speed on any real graphics card, on Intel graphics or on a phone.
- Memory on a real card.
- Files uploaded by hand and scans read by OCR, from upload to search.
