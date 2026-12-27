# Redline: what changed between two documents

> **Plan, 26 Dec 2026. Nothing is built.** Feature 8 in [local-ai-features.md](local-ai-features.md). It replaces that page's implementation paragraph where the two differ.

Pick two documents and see which paragraphs were added, removed, edited or moved, and which numbers and dates changed. It must work in Hebrew and English and on scanned PDFs, and nothing leaves the browser or the user's own Stashly.

## What the code says today

Checked against the code on 26 Dec 2026.

| Original plan | What is there | So |
|---|---|---|
| Opens "from the Versions panel" | No Versions panel. No component calls `/api/versions`, and `create_version` stores a label and a size, not the file | Start with **any two files**; versions come later |
| Aligns the stored search chunks | Chunks are ~1,500-character windows that overlap by 250, so one edit shifts every chunk after it | Split the full text (`Search.content`) into sentences and paragraphs instead |
| Aligns by the stored embeddings | They come from MPNet, an English model | The first version aligns by words, which works in both languages |
| Works on scans | OCR text is stored, for at most 15 pages (`OCR_MAX_PAGES`) | Say on the page when a document was only partly read |

## The first version

No AI model, no download, no new table, no new dependency.

1. **Choose two files.** "Compare with…" in a file's menu opens a file picker. Both files need read access, checked in the action.
2. **Load the text.** One action returns both texts, their page starts and whether each is complete. A file with no text says so and offers nothing else.
3. **Split.** Paragraphs where the text has line breaks (Markdown, text, OCR). Sentences where it has none: a PDF's text layer is stored without them.
4. **Match.** Identical blocks first, then the most similar remaining pairs by shared words. A matched block out of order is **moved**; a similar one is **edited**; the rest are **added** or **removed**.
5. **Flag values.** In an edited pair, list each number, amount, percentage and date that differs. A date that could be read two ways (04/05/2027) is shown as written, never guessed.
6. **Show it.** Two columns on a desktop, one list on a phone. Each change opens its place in the file. Filters: all, values, edited, added, removed, moved.

The matching runs in a Web Worker, so a long contract doesn't freeze the page.

## What it must not do

- Say "no changes" when a text is missing or cut short. It says what it could not compare.
- Present OCR mistakes as edits. If either side is a scan, the page says small differences may be reading errors.
- Show a similarity percentage as if it were a fact about the document.

## Phases, one commit each

| # | What | Checked by |
|---|---|---|
| 1 | `app/utils/redline.ts`: split, match, classify, compare values | Unit tests on the text of real Hebrew and English documents, each with a known list of edits |
| 2 | `redline-actions.ts` and its API route, read-only | Tests on a real Postgres, including a file the user can't read |
| 3 | The worker and the compare page | Playwright with real uploaded PDFs, Markdown and a scan; light and dark; 375, 390 and 1440 px |
| 4 | "Compare with…" in the file menu | Playwright, from the menu to the result |

**Done when** a real contract and its edited copy, in Hebrew and in English, show every planted change and no false ones, and the same contract as a scan shows every changed amount and date.

Later, each needing its own decision:

- **Meaning-based matching** for rewritten paragraphs, once the search model reads Hebrew.
- **A written summary**, which needs a local language model.
- **Real versions**: storing the old file when a new one replaces it. This needs storage, quota and schema decisions.
- **Saving results**: a `VersionDiff` table. Only if comparing again proves slow.

## For the owner to decide

1. Start with any two files, not versions? Recommended: versions don't store the old file today.
2. A page of its own at `/:me/stash/compare`, or a dialog? Recommended: a page, because it can be linked and has room for two columns.
