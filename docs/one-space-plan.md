# One Space: one search over everything

> **Plan, 27 Dec 2026, corrected the same day with measured memory. Phases 1 and 2 are built: the table, and text search on the new model, behind a switch that is off.** Feature 5 in [local-ai-features.md](local-ai-features.md). Each later phase waits for the owner's approval.

You type once, in Hebrew or English, and get one list: photos, videos, sounds and documents about it. Search "סבא צוחק" and the photo, the video, the recording and the letter come up together. Every model runs in the browser.

**The idea in one line:** each model does the job it is good at, and One Space joins their answers. One file can be found in several ways, and shows once.

## Decided

| Decision | Why |
|---|---|
| EmbeddingGemma 2 for text, photos and video frames (owner, 26 Dec) | Reads Hebrew by itself, one model for all three, Apache-2.0 |
| Earmark stays as it is and does the sounds (owner) | Gemma finds 31% of sounds, Earmark 70% |
| Keep the original Hebrew text | Exact words, names and showing the match need it |
| One mixed list of results, exact word matches first (owner, 27 Dec) | One search, one answer |
| A switch for pictures and videos, on by default (owner, 27 Dec) | It adds 109 MB to the download |
| Hebrew search finds Hebrew documents from the first version, tested on real Hebrew files before it counts as done (owner, 27 Dec) | A requirement, not an extra |
| Translating Hebrew documents in the background is the second step (owner, 27 Dec) | It improves the results while the tab is idle. Only people with Hebrew files download or run it |
| Speech goes through Whisper large-v3-turbo, later | Has its own plan (PR #65) |

The numbers in this page come from [the model test](measurements/one-space-model-test-2026-12-26.md), [the mixed drive test](measurements/one-space-mixed-drive-test-2026-12-26.md), [the memory test](measurements/one-space-memory-2026-12-27.md) and [the translation test](measurements/one-space-translation-2026-12-27.md) and [the text search test](measurements/one-space-text-2026-12-27.md).

## When a file comes in

| File | What reads it | What One Space stores |
|---|---|---|
| Document with text | Gemma | One vector per passage |
| Scan | OCR (today's), then Gemma | The same. Not a vector of the page's picture: that made results worse |
| Hebrew document or scan, **second step** | Gemma at once; later a translator in the background, then Gemma | A second vector per passage, from its English translation |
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

- **Small drives.** Solved for text in phase 2 (`spaceMinScore`). With three photos there is no "usual score". Below a minimum count, use fixed values measured in advance.
- **No good answer.** Something always stands out a little, so each type also needs a lowest score. Below it, show nothing.
- **Exact matches come first.** A file whose name or text holds the typed words stays above matches by meaning, as today.

## What changes in the code

| Part today | What happens |
|---|---|
| MPNet (`app/ai/embedding-model.ts`, `embedding.worker.ts`) | Replaced by Gemma. MPNet can't read Hebrew: 6% right first, against 77% for Gemma (84% with the English version of the search too) |
| `SearchChunk` passages, OCR, exact-word ranking | Stay |
| Earmark: model, table, indexing | Untouched. Its search results join the list |
| `rankByVector`, `rankSearchResults` (`search-actions.ts`) | Extended with the new table and the joining step |
| `EARMARK_MIN_SCORE`, `SEMANTIC_SIMILARITY_FLOOR`, query-expansion limits | The last two were set for MPNet. Phase 2 measured a new lowest score for Gemma's text; the extra highlighted words are off for Gemma until their limit is measured too |
| The search page's groups | One mixed list after the exact matches; the type filter stays |

One thing to check on the way: Earmark's search raises `hnsw.ef_search`, because by its own note the index returns at most 40 rows otherwise. `rankByVector` asks for 400 and doesn't raise it. Not measured, so not called a bug here.

## Database (the table was approved and built 27 Dec)

One new table. Nothing existing is changed or removed until phase 8.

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

Unique on `itemId` + `kind` + `ord`, so running again replaces instead of duplicating. No index on the vectors, see below.

**New column on `SearchChunk`, with phase 7. Not approved yet:**

| Column | Type | What it holds |
|---|---|---|
| `contentEn` | text, optional | The passage's English translation. `content` keeps the original Hebrew |

**Existing tables:** `Search` (full text) stays. `AudioMoment` (Earmark) stays. `SearchChunk.vector` (MPNet) stays until phase 8, then goes.

- **Why a table and not more columns:** old and new vectors sit side by side during the switch, and photos and frames have no passage to hang on.
- **Why save the translation:** a newer model can be applied without translating again. It is never shown as a quote from the file.
- **No cosine index.** Phase 1 made four, one per kind, and they were dropped the same day (owner, 27 Dec). An index holds all drives together and the owner is checked afterwards, so other people's files push a small drive's out. Measured on 21 made-up drives with 20,060 vectors, reading 400 rows. Postgres was told to use the index here; at this size it chose to skip it by itself, but that isn't something to rely on as the table grows:

| Drive | Its passages | Found through the shared index | Found by reading only its own |
|---|---|---|---|
| Small | 60 | **0** | 60 |
| Bigger | 1,000 | 16 of the 400 asked | 400 |

  Reading only the drive's own vectors took about 55 ms for 10,000 and 210 to 470 ms for 50,000 (4 processors, Postgres 16). Today's MPNet and Earmark searches can also be answered from an index shared by all drives. Whether they lose results that way isn't checked.
- **Size:** about 3 KB per vector. A Hebrew passage takes two.

## Moving existing files

Every file already in Stashly has to be read once by the new model.

- It runs while the app is idle, through the backfill that OCR, captions and Earmark use.
- A drive keeps the old search until **all** its text has new vectors, then switches. So a search loads one text model, never two, and is never half empty.
- After that switch, a new file doesn't send the drive back. Until the new model has read it, it is found by its exact words and not by meaning. The old search returns only if more files wait than have been read.
- Photos, video and translations join as they become ready.
- A tab closed halfway continues later.

## Does it fit in memory

The app's rule stays: on a 4 GB card the models get **3,000 MB** and 1 GB is left for the browser. With Intel graphics they get a quarter of the computer's memory: 2,000 MB on an 8 GB computer.

**Searching fits.** 180 MB on the card.

**Indexing: one model after the other.** OCR and Gemma never work at the same moment, so they don't have to be loaded together either (owner, 27 Dec). OCR reads the whole document first, then Gemma embeds all of it. The app does it page by page today, which is why both stay loaded.

| Step | Needs | 4 GB card (3,000) | Intel, 8 GB computer (2,000) |
|---|---|---|---|
| 1. OCR, every page | 1,410 MB | Yes | Yes |
| 2. Gemma, 16 passages at once | 4,140 MB | No, needs a 6 GB card | No |
| 2. Gemma, 8 passages at once | 2,575 MB | **Yes** | No |
| 2. Gemma, 4 passages at once | 1,490 MB | Yes | **Yes** |
| 2. Gemma, 1 passage (a phone, 1,000 MB) | 555 MB | Yes | Yes |
| Gemma, a photo | 497 MB | Yes | Yes |
| Earmark listening to a file | 77 MB | Yes | Yes |

- Each page's text is still saved as soon as it is read, so exact words find it at once and a closed tab loses nothing.
- Models swap once per document instead of once per page. With MPNet a reload took 3.1 to 3.35 s on the GTX 1650.
- The passage rows were counted again in phase 2 with real Hebrew passages (726 tokens each), and 7% was added, the gap MPNet's count had. The earlier rows were for 512 tokens, which is less than a full Hebrew passage.
- The number of passages at once follows the memory the device has. Whether more at once is really faster isn't measured, and a search typed meanwhile waits for the running batch.

Gemma's numbers were counted in a browser on a software graphics driver. The same count for MPNet came out 7% below the real GTX 1650 measurement, so the photo's real figure will be a little higher.

## Strong graphics cards

**The memory is found automatically (owner, 27 Dec). Built 27 Dec** in `app/ai/capabilities.ts` and `app/workers/ai-queue.ts`. Nobody has to choose it. The first line that gives an answer wins:

| # | How | Gives |
|---|---|---|
| 1 | The size chosen in Settings, if someone did | Stays as an optional override |
| 2 | WebGPU's `memoryHeaps` | The exact size, but Chrome shows it only with a developer flag on |
| 3 | A formula over WebGL's card name: generation, class, laptop or desktop, Ti or SUPER | The real size for 9 cards in 10 |
| 4 | Graphics inside the processor (Intel, Apple) | A quarter of the computer's memory, at most 3,000 MB |
| | A phone or a tablet | The same quarter, at most 1,000 MB |
| 5 | Nothing recognised | 4 GB |

- **No list of cards** (owner, 27 Dec): one short formula. `RTX 4070 Laptop GPU` reads as generation 4, class 70, laptop. In most cases a laptop card has the memory of the desktop card one class below it, so it gets the 4060's 8 GB, which is right.
- **Checked against two public sets of real cards**, used only for the check:

| Set | Exact | Lower than real | Higher than real | No answer |
|---|---|---|---|---|
| First, 102 cards, seen while writing the formula | 98 | 4 | 0 | 0 |
| Second, 171 cards, scored once | **154 (90%)** | 11 | 4 | 2 |

- **When it is wrong:** the four too high are two 2 GB GTX 1050s (counted as 4, as today), a 6 GB laptop RTX 3060 variant (8) and a China-only RTX 5090 D V2 (32 for 24). A card with two sizes and one name gets the smaller one, or the size when the name states it.
- **The app corrects itself.** It times the jobs that run anyway. When one takes 8 times the model's slowest normal run and at least 5 s, with more models loaded than ever ran well, it lowers the number to what did run well and remembers it for that card in that browser. On the GTX 1650, going past the real memory showed as one step of 10.3 s against 0.4 to 1 s. Tested with a clock moved by hand, **not on a real card that ran out of memory**. A model's first run isn't judged, because it includes loading, so a stall that happens only there is missed.
- Shared memory (Intel, Apple, phones, NVIDIA Spark) isn't on the card, so it is read from the computer's memory. Chrome reports that up to 32 GB, so 128 GB reads as 32. Safari and Firefox don't report it.
- The formula runs once per tab, on a name the app already reads.
- **Phones have their own limit, 1,000 MB.** An iPhone gives neither its name nor its memory, and before this it was treated as an 8 GB computer and allowed 2,000 MB. The number is a choice, not a measurement: it needs a real phone. It stops two models staying loaded together, but a single model bigger than it (OCR, 1,410 MB) still runs.
- **Checked in real browsers** on Windows, Linux, macOS and an Android emulator: [what each one gives](measurements/gpu-memory-signals-2026-12-13.md#what-each-browser-gives-a-page-27-dec-2026). Brave reports a false computer memory.
- **Firefox hides the real card:** it reports an RTX card as "GeForce GTX 980, or similar". The formula ignores that name, so it gets line 5.
- **NVIDIA Spark:** the name a browser gives on one isn't checked.
- Details: [what the browser tells us about GPU memory](measurements/gpu-memory-signals-2026-12-13.md#correction-27-dec-2026).

| | Today | In this plan |
|---|---|---|
| Models kept loaded | Everything measured so far adds up to about 7,000 MB, so on a 12 GB card nothing is ever unloaded | The same. An RTX 4090 counts as 24 GB, an RTX 5090 as 32 |
| Passages at once | Always 16 | By memory: 1, 4, 8 or 16, and more on a strong card once measured |
| Knowing the card's memory | Automatic since 27 Dec, as above | The same |
| Two models working at the same moment | Never: the queue runs one, because overlapping jobs crashed | Stays off until it is tested on a real strong card. None is available now |

## Streaming

The upload isn't what takes the time. The file is already on the person's computer, and after an upload the models read it from there, not from storage. What helps is not waiting for a whole step to end:

| Where | Today | Change |
|---|---|---|
| OCR | Saves page by page | Stays |
| Earmark | Reads a stored file in pieces and saves about two minutes of sound at a time | Stays |
| Whisper, later | Its plan already works in short windows | Text saved and searchable window by window |
| Processor and graphics card | Take turns | Can work at the same moment: translate page 1 on the processor while OCR reads page 2 on the card |

Starting the models **during** the upload is possible, since the file is local. The app holds them back on purpose until uploads are idle for 2 s, so that is worth trying only with a before-and-after measurement of the upload.

## Weak devices are the baseline

Owner's rule, 27 Dec: a feature is ready only when it works on the weak devices.

- The check needs a computer with only Intel graphics, and a phone. None is available now, so nothing here depends on a date.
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

**Translating documents is the second step, not part of the first version** (owner, 27 Dec). It is slow: one page takes 55 s in a browser as the translator runs now, 22 s with 8 sentences together, and 10 s with 4 threads as well. A hundred pages are therefore about 17 to 90 minutes of processor work, so it runs in the background while the tab is idle, and search improves as it goes.

- Search works without it: Gemma reads Hebrew directly, right page first 54%, in the first five 89%. Translation raises that to 72% and 93–95%.
- Before building it, two measurements: how much it gains on more Hebrew files, and what it costs an ordinary computer in time and battery.
- Also to try: the same translator on the graphics card, in batches. An fp16 version exists (728 MB).
- **Whisper can't do it.** It translates only from sound, never from text, and its `turbo` model isn't trained to translate: OpenAI says it returns the original language.

**Not known:** how long Gemma takes on a graphics card, on Intel graphics or on a phone.

## Phases, one at a time

| # | What | Where it can be checked |
|---|---|---|
| 1 | **The table** and the actions that save and search it. **Built 27 Dec**, `app/.server/space-actions.ts` | Cloud: a real Postgres. Done |
| 2 | **Text on Gemma**, after OCR ends, batch size by memory, behind a switch that is off. **Built 27 Dec**, see below | Cloud: a real Postgres and a real Chromium. Done |
| 3 | **Check on weak devices** (Intel graphics, a phone): speed, memory and answers | **When one is available.** Text search is switched on after this |
| 4 | **One list**: words, Gemma's text and Earmark's sounds together | Cloud: the mixed drive test again, through the app |
| 5 | **Photos** join the list | With the "pictures and videos" switch. Cloud for the code; a weak device before it is switched on |
| 6 | **Video frames** join the list | As phase 5 |
| 7 | **English translation of Hebrew documents** in the background, for people with Hebrew files. The gain, the time and the battery cost are measured first | A weak device |
| 8 | **Remove MPNet** and its vectors | When no drive uses them |

After phase 3, Hebrew search by meaning already works, so it is worth having even if we stop there. Phases 4 to 6 change what people see, so each gets its component list and a browser check in light and dark, phone and desktop.

**The computer half of phase 3** is one command, `npx tsx scripts/weak-device-test/run.ts`. It runs in a hidden browser, downloads the model (207 MB) into a temporary folder it deletes, and saves times and graphics memory to `.claude/evidence/weak-device/`. Its memory reading works on Windows only. A phone needs its own check.

**If phase 3 fails**, the switch stays off, search stays as it is today, and the plan comes back to the owner.

### What phase 2 built

- **Off for everyone.** A developer switch in one browser turns it on: `localStorage.setItem('stashly:one-space', 'on')`, then reload. No setting and no environment variable.
- **Reading:** when nobody has used the app for 30 s and OCR, captions and uploads are done, the browser reads up to 32 passages of one file, saves them and asks for the next (`app/ai/space-backfill.ts`). One tab at a time, and not on battery power.
- **Searching:** the new model answers once it has read all the text the drive had when it started. Until then the old search does.
- **New files (30 Dec):** they don't send the drive back to the old search, and the browser reads them at the first idle moment after the upload is indexed, not at the next 15-minute pass.
- **Lowest score:** Gemma gives nearly every pair 0.5 to 0.8, so MPNet's 0.15 would show the whole drive. A file is shown when it stands out from the others by 1.5 standard deviations.
- **Known limits, for before it is switched on:**
  - A file that was in the trash while the drive was first read, and is restored later, still puts the drive back on the old search until it is read.
  - The percentage on a result card is the raw score, so nearly every card would say 60 to 80%. Phase 4 decides what a card says.

## Later, on top of it

- **Whisper:** its text becomes passages, and enters phases 2 and 7 with no extra work here.
- **Kin** ("my grandpa Moshe"): vectors know "an older man", not *who*. Kin adds people by face, voice and name, and a search for a person filters this same list. It keeps its own data, so nothing here is built for it now.

## Not in this plan

- Changes to Earmark, Tripwire, Echo or Parallax.
- Gemma's audio half: weaker than Earmark, and 189 MB more.
- Searching files other people shared with you. Search by meaning covers your own files today, and that stays.
- New packages. None are needed.

## For the owner to decide

Nothing now. Decided 27 Dec: the `SpaceVector` table, one mixed list, the switch for pictures and videos, translation as the second step, and dropping the four unused indexes. The `contentEn` column is asked about with phase 7.
