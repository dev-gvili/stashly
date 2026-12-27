# One Space: one search over everything

> **Plan, 27 Dec 2026. Nothing is built.** Feature 5 in [local-ai-features.md](local-ai-features.md). No code or schema change starts before the owner approves it.

You type once, in Hebrew or English, and get one list: photos, videos, sounds and documents about it. Search "סבא צוחק" and the photo, the video, the recording and the letter come up together. Every model runs in the browser.

**The idea in one line:** each model does the job it is good at, and One Space joins their answers. One file can be found in several ways, and shows once.

## Decided

| Decision | Why |
|---|---|
| EmbeddingGemma 2 for text, photos and video frames (owner, 26 Dec) | Reads Hebrew by itself, one model for all three, Apache-2.0 |
| Earmark stays as it is and does the sounds (owner) | Gemma finds 31% of sounds, Earmark 70% |
| Keep the original Hebrew text | Exact words, names and showing the match need it |
| Speech goes through Whisper large-v3-turbo, later | Has its own plan (PR #65) |

The numbers in this page come from [the model test](measurements/one-space-model-test-2026-12-26.md) and [the mixed drive test](measurements/one-space-mixed-drive-test-2026-12-26.md).

## When a file comes in

| File | What reads it | What One Space stores |
|---|---|---|
| Document with text | Gemma | One vector per passage |
| Scan | OCR (today's), then Gemma | The same. Not a vector of the page's picture: that made results worse |
| Hebrew document or scan | The translator Earmark already uses, then Gemma | A second vector per passage, from its English translation |
| Photo | Gemma | One vector |
| Video | Gemma on frames, Earmark on the sound track | One vector per frame with its second, plus Earmark's own rows |
| Sound | Earmark | Earmark's own rows, unchanged |
| Speech, later | Whisper, then Gemma | The same as a document, with times |

## When someone searches

1. A Hebrew search is translated to English, and both versions are used. An English search is used as typed.
2. Three searches run side by side: exact words (today's), Gemma, and Earmark.
3. The answers are joined into one list, each file once.
4. Each card says why it is there: the words, the picture, "sound at 0:12", "frame at 1:40".

### Joining the answers

Raw scores can't be compared: Gemma scores text and pictures on different scales, and Earmark has its own. So each file is scored by **how far it stands out from the usual score of its own type, for this search**.

| How the list is made (Hebrew) | Right in the first 12 |
|---|---|
| Types take turns | 65% |
| Gemma alone, raw scores | 74% |
| **Gemma + Earmark, by how much a file stands out** | **75%** |

The gain over raw scores is small when the search is translated, and larger when it isn't (58% → 70%). The bigger gain is variety: 82% of the file types that had an answer showed up, against 73%.

Still to solve while building it, on real drives:

- **Small drives.** With three photos there is no "usual score". Below a minimum count, use fixed values measured in advance.
- **No good answer.** Something always stands out a little, so each type also needs a lowest score. Below it, show nothing.
- **Exact matches come first.** A file whose name or text holds the typed words stays above matches by meaning, as today.

## What changes in the code

| Part today | What happens |
|---|---|
| MPNet (`app/ai/embedding-model.ts`, `embedding.worker.ts`) | Replaced by Gemma. MPNet can't read Hebrew: 6% right first, against 84% |
| `SearchChunk` passages, OCR, exact-word ranking | Stay |
| Earmark: model, table, indexing | Untouched. Its search results join the list |
| `rankByVector`, `rankSearchResults` (`search-actions.ts`) | Extended with the new table and the joining step |
| `EARMARK_MIN_SCORE`, `SEMANTIC_SIMILARITY_FLOOR`, query-expansion limits | The last two were set for MPNet and must be measured again |
| The search page's groups | One mixed list after the exact matches; the type filter stays |

One thing to check on the way: Earmark's search raises `hnsw.ef_search`, because by its own note the index returns at most 40 rows otherwise. `rankByVector` asks for 400 and doesn't raise it. Not measured, so not called a bug here.

## Database (needs approval)

One new table and one new column. Nothing existing is changed or removed until phase 8.

**New table `SpaceVector`**: one row for each thing Gemma read.

| Column | Type | What it holds |
|---|---|---|
| `id` | text | The row's id |
| `itemId` | text, link to `Item` | The file. Deleting the file deletes its rows |
| `kind` | `text`, `text_en`, `photo` or `frame` | What was read: a passage, its English translation, a photo, a moment of a video |
| `ord` | number | Which passage or frame, in order |
| `chunkId` | text, optional, link to `SearchChunk` | The passage, for `text` and `text_en` |
| `tStart` | number, optional | The second in the video, for `frame` |
| `model` | text | Which model and version made it |
| `vector` | `vector(768)` | What the search compares |
| `createdAt` | date | When it was made |

Unique on `itemId` + `kind` + `ord`, so running again replaces instead of duplicating. One cosine index per `kind`, written by hand in the migration, because each kind is searched and scored separately.

**New column on `SearchChunk`:**

| Column | Type | What it holds |
|---|---|---|
| `contentEn` | text, optional | The passage's English translation. `content` keeps the original Hebrew |

**Existing tables:** `Search` (full text) stays. `AudioMoment` (Earmark) stays. `SearchChunk.vector` (MPNet) stays until phase 8, then goes.

- **Why a table and not more columns:** old and new vectors sit side by side during the switch, and photos and frames have no passage to hang on.
- **Why save the translation:** a newer model can be applied without translating again. It is never shown as a quote from the file.
- **Size:** about 3 KB per vector, plus its index. A Hebrew passage takes two.

## Moving existing files

Every file already in Stashly has to be read once by the new model.

- It runs while the app is idle, through the backfill that OCR, captions and Earmark use.
- A drive keeps the old search until **all** its text has new vectors, then switches. So a search loads one text model, never two, and is never half empty.
- Photos, video and translations join as they become ready.
- A tab closed halfway continues later.

## Weak devices are the baseline

Owner's rule, 27 Dec: a feature is ready only when it works on the weak devices. They are the same two as in the Whisper plan: **a computer with only Intel graphics, and the owner's phone.** The GTX 1650 computer is no longer available.

"Works" means, on both devices (proposed limits):

| Check | Limit |
|---|---|
| The model loads | No crash, no lost graphics device, 5 times out of 5 |
| Answers are right | The same top result as the cloud test on at least 95% of searches |
| A search | Under 2 s once the model is loaded; exact-word results still show if it fails |
| Indexing | The page stays usable while it runs |

Every phase that runs a model repeats these checks. Passing them says a stronger device has enough speed and memory. It doesn't rule out a bug in one browser or graphics driver, so the browser checks stay.

## What it costs the user

| Download, once | Size |
|---|---|
| Gemma, text and photos | 316 MB (q4) or 288 MB (q4f16), tokenizer included |
| MPNet, no longer needed | −150 MB |
| Translator, only for Hebrew | 365 MB; people who search sounds in Hebrew have it |
| Earmark, only with Sound search on | 187 MB, as today |

Translating documents is the slow part: about 25 s a page on one CPU thread of the cloud machine. So it runs only when idle, only for Hebrew text, and search works before it finishes.

**Not known yet:** Gemma's speed and memory on a graphics card, on integrated graphics and on a phone. This can still change the plan, which is why it is phase 1.

## Phases, one at a time

| # | What | Done when |
|---|---|---|
| 1 | **Measure on the two weak devices.** A small test page, no change to Stashly: Gemma's speed, memory and correctness for text and photos, and the translator's speed | A page in `docs/measurements/`, the limits above met, and a decision to go on or stop |
| 2 | **The table** and the actions that save and search it | Tests on a real Postgres, including a file the user can't read |
| 3 | **Text on Gemma**, with the move of existing files | Real Hebrew documents found in the app; English no worse than today |
| 4 | **Photos** | A Hebrew search finds the right photo in a real drive |
| 5 | **One list**, with Earmark's results joined | "סבא צוחק" brings several file types on one page; the mixed drive test repeated through the app |
| 6 | **Video frames** | A video opens at the right second |
| 7 | **English translation of Hebrew documents** | The gain from the test (54% → 72% right page first) shows in the app |
| 8 | **Remove MPNet** and its vectors | No drive uses them |

After phase 3 Hebrew search by meaning already works, so it is worth having even if we stop there. Phases 4 to 6 change what people see, so each gets its component list and a browser check in light and dark, phone and desktop.

**If phase 1 fails**, the plan stops and comes back to the owner. The fallback to test then is the small text half of Gemma alone (about 206 MB with its tokenizer) on weak devices, which search what stronger ones have indexed.

## Later, on top of it

- **Whisper:** its text becomes passages, and enters phases 3 and 7 with no extra work here.
- **Kin** ("my grandpa Moshe"): vectors know "an older man", not *who*. Kin adds people by face, voice and name, and a search for a person filters this same list. It keeps its own data, so nothing here is built for it now.

## Not in this plan

- Changes to Earmark, Tripwire, Echo or Parallax.
- Gemma's audio half: weaker than Earmark, and 189 MB more.
- Searching files other people shared with you. Search by meaning covers your own files today, and that stays.
- New packages. None are needed.

## For the owner to decide

1. **The new table and the `contentEn` column?** Recommended: yes.
2. **One mixed list, with exact matches first?** Recommended: yes. The alternative is today's separate groups.
3. **A switch for photos and videos, "Search what's in pictures", on by default?** Recommended: yes. It adds 109 MB to the text download.
4. **Translation of documents: automatic when idle, or a switch that starts off?** Recommended: a switch, off by default, because of the 365 MB and the time.
5. **The baseline limits above?** Recommended: start with them and correct them after phase 1.
