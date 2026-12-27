# One Space: one search over a mixed drive (26 Dec 2026)

Does one search bring back the right photos, videos, sounds and documents together, with EmbeddingGemma 2 (q4) as the base and Earmark's CLAP (q8) for sound? Follows `one-space-model-test-2026-12-26.md`, which picked the model.

**Not covered:** speed and memory on a graphics card (everything ran on a cloud CPU), speech (Whisper wasn't run), handwriting, new phone or paper scans, and the owner's own files. Nothing in the app was changed.

## The test drive

1,296 real files. A file counts as right by its human-written captions or label, not by our judgement.

| Type | Files | Source |
|---|---|---|
| Photos | 463 | Flickr30k test, Crossmodal-3600 |
| Videos with sound | 168 | MSR-VTT test (20 captions each); two frames per video, best frame counts |
| Sounds | 376 | AudioCaps test, VocalSound (laughs with the speaker's age group) |
| Hebrew articles | 289 | Hebrew Wikipedia, first 1,500 characters |

20 everyday searches ("a dog", "people laughing", "a grandfather"), each in Hebrew and English. "Both" means the Hebrew as typed plus its English translation (OPUS-MT, the translator Earmark already uses), with the scores averaged.

## One list from four types

Hebrew, "both":

| How the list is made | Right in the first 12 | File types found, of those that exist |
|---|---|---|
| Gemma alone, one raw score | 74% | 73% |
| Gemma alone, scores balanced per type | 71% | 76% |
| **Gemma + Earmark, balanced per type** | **75%** | 82% |
| Gemma + Earmark, types take turns | 65% | **96%** |

Raw scores can't be compared across types: with Hebrew typed only, one raw list is right 58% of the time, and with English it holds almost no documents (0.2 of 12). "Balanced" measures each score against the usual score of its type for that search. The app would need to compute that per search.

## Each type on its own (right in the first 5)

| | Hebrew typed | Hebrew both | English |
|---|---|---|---|
| Photos | 61% | 69% | 76% |
| Videos (picture) | 71% | 84% | 80% |
| Articles | 82% | 87% | 86% |
| Sounds, Gemma | 36% | 31% | 30% |
| Sounds, Earmark | 70% (always translated) | 70% | 62% |

## Earmark on harder clips

- The earlier 14 of 14 came from 16 clear clips. On 376 real clips it is 62–70%.
- Laughter: with the 0.28 cutoff, "people laughing" finds 90% of 60 people's laughs and wrongly shows 1.8% of the other clips.
- Baby or adult laugh: told apart every time, but there were only 5 baby clips.
- Older or younger adult: 44%, where 50% is guessing. It can't. Man or woman: 89%.
- A video's soundtrack is weak evidence for what the video shows: 26–30%.
- The wording of the translation moves results a lot ("People laugh" against "people laughing").

## Hebrew scans and mixed documents

89 pages: 15 real scans of old prints with proofread text, and 74 pages of real Hebrew PDFs (journals, government forms) drawn at 150 dpi, 19 of them mixing Hebrew and English. The PDF pages are clean pictures, not paper scans. 57 searches, worded differently from the page. They were written for this test after reading the pages, so compare the rows, not the absolute numbers.

**OCR mistakes** (Tesseract `heb`+`eng` with its default downloaded data; the app's own pinned data and Paddle step weren't run):

| | Words read correctly |
|---|---|
| Hebrew PDF pages | 94% |
| Mixed pages | 96% (Hebrew words 95%, English words 97%) |
| Old prints | 73% |

**Finding the page** (Hebrew both, right page first / in the first 5):

| What is indexed | All 57 | Hebrew | Mixed | Old prints |
|---|---|---|---|---|
| Perfect text | 53% / 91% | 50% / 88% | 50% / 94% | 60% / 93% |
| OCR text | 54% / 89% | 54% / 88% | 62% / 88% | 47% / 93% |
| Page picture | 14% / 44% | 8% / 23% | 38% / 62% | 0% / 60% |
| OCR text + picture, equal | 39% / 75% | 31% / 69% | 44% / 81% | 47% / 80% |
| English translation of the OCR text only | 65% / 93% | 69% / 96% | 50% / 94% | 73% / 87% |
| **OCR text and its English translation** | **72% / 95%** | 69% / 96% | 69% / 94% | 80% / 93% |

- OCR mistakes cost almost nothing on clean pages. The limit is how well Gemma matches Hebrew to Hebrew.
- The page picture makes text pages worse. Index the text; keep pictures for photos.
- The last row scores three pairs: typed on Hebrew, translated on Hebrew, translated on English.

## Storing an English translation

The 372 Hebrew searches over 488 passages from the first test, right passage first:

| Stored | Hebrew search | English search |
|---|---|---|
| Hebrew only | 84.4% | 79.6% |
| English translation only | 90.1% | **91.9%** |
| **Hebrew and English** | **91.7%** | 89.0% |

These passages were translated from English in the first place, which favours translating them back. The real Hebrew pages above show the same gain, so it isn't only that. On those 57 searches the gain is 10 more pages found first.

English only would lose exact-word search, names and quoting the match, so the Hebrew text stays either way.

**Cost:** two vectors per Hebrew passage instead of one, and the translation itself: about 9 s per 1,200 characters on one CPU thread here, roughly 25 s a page. Measured in a browser the next day: 55 s as it runs today, 10 s at best ([translation test](one-space-translation-2026-12-27.md)).
