# One Space: one search over everything

> **Plan, 27 Dec 2026, corrected the same day with measured memory. Nothing is built.** Feature 5 in [local-ai-features.md](local-ai-features.md). No code or schema change starts before the owner approves it.

You type once, in Hebrew or English, and get one list: photos, videos, sounds and documents about it. Search "סבא צוחק" and the photo, the video, the recording and the letter come up together. Every model runs in the browser.

**The idea in one line:** each model does the job it is good at, and One Space joins their answers. One file can be found in several ways, and shows once.

## Decided

| Decision | Why |
|---|---|
| EmbeddingGemma 2 for text, photos and video frames (owner, 26 Dec) | Reads Hebrew by itself, one model for all three, Apache-2.0 |
| Earmark stays as it is and does the sounds (owner) | Gemma finds 31% of sounds, Earmark 70% |
| Keep the original Hebrew text | Exact words, names and showing the match need it |
| Speech goes through Whisper large-v3-turbo, later | Has its own plan (PR #65) |

The numbers in this page come from [the model test](measurements/one-space-model-test-2026-12-26.md), [the mixed drive test](measurements/one-space-mixed-drive-test-2026-12-26.md) and [the memory test](measurements/one-space-memory-2026-12-27.md).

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

Only **one** model uses the graphics card. The rest runs elsewhere:

| Part of the search | Runs on | Memory |
|---|---|---|
| Exact words | Our server, in the database | None on the user's device |
| Gemma, text side only | Graphics card | 180 MB |
| Hebrew translator, if Sound search is on | Processor | 660 MB of ordinary memory |
| Earmark's text side, if Sound search is on | Processor | 258 MB of ordinary memory |

1. Exact words and Gemma start together. Gemma reads the Hebrew as typed, so a search works without the translator.
2. With Sound search on, the translator runs first and Earmark after it, one after the other, as today. The English version also goes to Gemma, which improves photos from 61% to 69% right in the first five.
3. The answers are joined into one list, each file once.
4. Each card says why it is there: the words, the picture, "sound at 0:12", "frame at 1:40".

If Gemma can't run on a device, the exact-word results still show, as today.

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
| MPNet (`app/ai/embedding-model.ts`, `embedding.worker.ts`) | Replaced by Gemma. MPNet can't read Hebrew: 6% right first, against 77% for Gemma (84% with the English version of the search too) |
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

## Does it fit in memory

The app's rule stays: on a 4 GB card the models get **3,000 MB** and 1 GB is left for the browser. With Intel graphics they get a quarter of the computer's memory: 2,000 MB on an 8 GB computer.

**Searching fits.** 180 MB on the card.

**Indexing doesn't fit the way it works today.** The app embeds 16 passages at once. For Gemma that is 2,497 MB, and OCR needs 1,410 MB. So Gemma gets **4 passages at once**:

| Working together | Needs | 4 GB card (3,000) | Intel, 8 GB computer (2,000) |
|---|---|---|---|
| Gemma, 16 passages + OCR | 3,907 MB | No | No |
| **Gemma, 4 passages + OCR** | **2,340 MB** | **Yes** | No: they take turns |
| Gemma, 4 passages, alone | 930 MB | Yes | Yes |
| Gemma, a photo | 497 MB | Yes | Yes |
| Earmark listening to a file | 77 MB | Yes | Yes |

Taking turns already works: the queue in `ai-queue.ts` runs one graphics job at a time and unloads the model used longest ago when the next one doesn't fit. MPNet and OCR already take turns on such a computer today, because they need 2,740 MB. A search typed during indexing waits for the running job only, and 4 passages make that wait shorter than 16.

Gemma's numbers were counted in a browser on a software graphics driver. The same count for MPNet came out 7% below the real GTX 1650 measurement, so the real figures will be a little higher.

## Weak devices are the baseline

Owner's rule, 27 Dec: a feature is ready only when it works on the weak devices.

- The check runs remotely, on the owner's computer, **when it is online**. It is offline now, so nothing here depends on a date.
- It answers what the cloud can't: Gemma's speed, whether its answers match the cloud test, and its real memory.
- No speed limits are set in advance. They are decided from the results.
- **Until it passes, One Space stays off for users.** The code can be written and tested before that, but not switched on.

## What it costs the user

| Download, once | Size |
|---|---|
| Gemma, text and photos | 316 MB (q4) or 288 MB (q4f16), tokenizer included |
| MPNet, no longer needed | −150 MB |
| Translator, only for Hebrew | 365 MB; people who search sounds in Hebrew have it |
| Earmark, only with Sound search on | 187 MB, as today |

Translating documents is the slow part: about 25 s a page on one CPU thread of the cloud machine. So it runs only when idle, only for Hebrew text, and search works before it finishes.

**Not known:** how long Gemma takes on a graphics card, on Intel graphics or on a phone.

## Phases, one at a time

| # | What | Where it can be checked |
|---|---|---|
| 1 | **The table** and the actions that save and search it | Cloud: a real Postgres |
| 2 | **Text on Gemma**, 4 passages at once, behind a switch that is off | Cloud: memory, and the answers on the CPU |
| 3 | **Check on the owner's computer**, remotely: speed, memory, answers | **Only when it is online.** Text search is switched on after this |
| 4 | **Photos** | Cloud for the code; the owner's computer before it is switched on |
| 5 | **One list**, with Earmark's results joined | Cloud: the mixed drive test again, through the app |
| 6 | **Video frames** | As phase 4 |
| 7 | **English translation of Hebrew documents** | Cloud for the gain (54% → 72% right page first); the owner's computer for the time |
| 8 | **Remove MPNet** and its vectors | When no drive uses them |

After phase 3, Hebrew search by meaning already works, so it is worth having even if we stop there. Phases 4 to 6 change what people see, so each gets its component list and a browser check in light and dark, phone and desktop.

**If phase 3 fails**, the switch stays off, search stays as it is today, and the plan comes back to the owner.

## Later, on top of it

- **Whisper:** its text becomes passages, and enters phases 2 and 7 with no extra work here.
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
