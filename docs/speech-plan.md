# Speech to text: TinyASR, with Whisper as the backup

*31 Dec 2026. Replaces the Whisper plan in draft [#65](https://github.com/dev-gvili/stashly/pull/65); what still holds from it is here. The feature is built but **off**: only a browser with the developer switch shows its button, and nothing it writes is saved.*

What is said in audio and video becomes text with times, on the person's own computer. Search can then find it, and a result opens the file at that second.

## The decision

Owner, 31 Dec 2026: **TinyASR is Stashly's speech model, and Whisper large-v3-turbo is kept as the backup.** TinyASR did better on 10 of 12 everyday Hebrew recordings.

| Words wrong in 100 | TinyASR | Whisper, tuned |
|---|---|---|
| Everyday Hebrew, 12 videos | **14.9** | 19.3 |
| Hebrew over a noisy phone line, 5 minutes | **8.3** | 12.9 |
| English read aloud | 7.8 | **6.2** |
| English work meetings | 20.8 | 20.9 |
| Download for one language | **44 MB** | 564 MB |
| Needs a graphics chip | **No** | Yes |

The set is small (about 1,900 words of everyday Hebrew), so a point or two can be chance, and any of these models may have learned from the same public recordings.

## What "backup" means

- **TinyASR is what runs.** Whisper is not in the app: no code, no download, no row in Settings.
- **Both fit one plug.** `transcribeSpeech` in `app/workers/speech.ai.ts` takes a file and hands back words with times, a bite at a time. The feature, the saving, search and the button know only that call. Whisper would answer it from a worker of its own.
- **Its files are downloaded only by someone who switches to it.**

**Switch, or offer it beside TinyASR, when one of these is true:**

1. TinyASR's project is withdrawn, or its licence changes in a way our fixed copy doesn't cover.
2. It does clearly worse than Whisper on people's own recordings, not only on public ones.
3. A language people need has no TinyASR pack, or a poor one.
4. Someone with a strong graphics chip prefers Whisper's English.

**What building it takes** (not built; it needs a computer with a graphics chip to test on):

- Files: `onnx-community/whisper-large-v3-turbo`, commit `360ebcde2559d60bb474678be3c1de9ef347d01a`, q4f16, 564 MB, MIT, loaded through `withVerifiedFiles`. WebGPU with `shader-f16` only, one piece per job on the AI queue, with its memory measured first.
- **Cut at quiet moments, 15 to 29 s apart, with no overlap.** The first plan's overlapping windows lost whole Hebrew sentences: 66 words wrong in 100 on five minutes of Hebrew.
- The same even volume (`VolumeLeveler`) and the same language detector as TinyASR. Whisper then needs no detector of its own.
- When a piece repeats itself, run it again with repeats forbidden (`no_repeat_ngram_size: 4`).
- It writes words into silence and noise (16 of 16 recordings), so pieces without speech are skipped.

## How it works

Everything below runs in one worker (`app/workers/speech.worker.ts`). The page only receives words.

1. **Read** the file a piece at a time, from the file itself or the stored one. The readers are Earmark's, imported and unchanged.
2. **Even out the volume**, for a quiet speaker beside a loud one (`VolumeLeveler`). It holds back the first minute to learn how loud the recording is.
3. **Find the language** (`language-vote.ts`), 8 s of speech at a time. A clear recording decides on the first 8 s. A noisy one is judged by the average, for up to a minute of speech, and if that is still unsure it is taken for Hebrew or English, whichever is likelier. Sound with no speech is dropped at once.
4. **Listen twice** and join the two (`TwoPassMerger`): a careful pass, and a quick one that puts back the words the careful one skipped. This gave the biggest gain, 28.3 to 23.8 on the tuning videos, and costs twice the time.
5. **Hand over a bite**, the words of 30 s of sound. Between bites a run can be stopped, or saved.

Not used, because they gave no steady gain: a wider search per word, slowing the sound, the recording's title as a hint.

**It stays off the AI queue**, like Tesseract. It never touches the graphics chip, and on the queue a search typed meanwhile would wait for a bite.

### Files and licences

| What | From | Licence |
|---|---|---|
| The program, 0.9 MB | Our own copy, `app/workers/tinyasr/`, from `dkaraush/tinyasr` at `c2e03f26` | Apache-2.0 |
| Language packs, 33 to 38 MB each, and the language detector, 3.9 MB | Hugging Face, `TelegramMessenger/TinyASR` at `0b8ad96c`, checked by size and SHA-256 | Apache-2.0 |
| Speech detector (Silero), 1.9 MB | the same place | MIT |

- Both pins are from after 29 Dec 2026. Before that the project was GPL-3.0.
- The model files at that commit are byte for byte the ones that were scored.
- **Open risk:** if the Hugging Face page disappears, new browsers can't download the packs. Our own copy closes that: a release on our GitHub repository is free and holds files this size. It would be public, so it waits for the owner.

### One processor thread

The app's pages don't allow threads (`SharedArrayBuffer`): that needs two headers, `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy`, on **every** page. Then each picture, video and script from another address (storage, Stripe, analytics) has to agree to be shown, or it breaks. TinyASR's authors give about 90 times real time with four threads against 65 with one, so 1.4 times faster. **Recommendation: leave it.** Nothing was changed.

## Measured in the app's own code

31 Dec 2026, the app's own worker in Chromium 153 on a 4-core cloud server, one processor core per run, no graphics chip. The page's own processor was slowed 4 times, as a stand-in for a weak computer (not in the noisy runs); the worker wasn't. `docs/measurements/tinyasr-bench/bench.mjs` repeats it.

| Recording | Words wrong in 100 | The comparison's own run | Speed |
|---|---|---|---|
| Hebrew, 1 minute | 19.6 | 20.3 | 4.0× real time |
| Hebrew, 5 minutes | 19.5 | 20.0 | 4.2× |
| English, 1 minute | 7.1 | 6.4 | 5.9× |
| English, 5 minutes | 6.2 | 6.2 | 7.1× |
| **Hebrew, 1 hour** (the 5 minutes, 12 times) | 19.9 | | 3.8× |
| Hebrew, noisy phone line, 1 minute: rain, a dog, a siren, a clock | 23.6 | 22.1 | 3.6× |
| English, the same | 13.3 | | 6.3× |

- **The page never stalled.** Its longest gap between two frames was 17 ms, and an idle page has the same. No task over 50 ms in any run, the hour included.
- **First words after about 9 s** in clear Hebrew, up to 23 s on a noisy line. In the hour, the longest wait for a bite was 14 s.
- **Memory:** the program itself takes 103 to 117 MB; the whole page with its workers peaked at 297 MB in the hour and at 496 MB in any run. It doesn't grow with length.
- **Sound without speech writes nothing:** applause, a clock, a siren, bells, a chainsaw, a rooster, sheep, a dog and rain all ended as "no speech".
- **Nothing else got slower:** nobody without the switch downloads the program, the worker or a model, uploads and search don't start it, and it holds neither the graphics chip nor the AI queue.
- **The language was right in all of these.** It wasn't at first: five minutes of Hebrew under heavy noise were taken for Russian, because one stretch was 73% sure. That recording stays hard: 67.7 words wrong in 100, and 63.1 when told it is Hebrew.

The noisy lines are clear recordings with real noise added 10 dB below the voice and the narrow sound of a call; the comparison's number there is its method run on the same files.

Not measured: an ordinary home computer with only Intel graphics, and a phone.

## The most extreme case

- **Hours of sound:** memory doesn't grow with length, because sound is read, written and dropped piece by piece. Only the words add up, and with saving they leave too.
- **Thousands of files:** at about 4 times real time, 10,000 voice notes of a minute are some 40 hours of one processor core. So speech must wait its turn behind uploads and search text, in small bites, and the person must be able to see and stop it. The queue holds only file names; one file is open at a time.
- **Beside a huge upload:** speech is one more kind of reading in the cycle planned for that (documents, scans, photos, sounds, then speech). A bite here is 30 s of sound. That cycle and the indexing queue belong to that work and weren't touched.
- **On a phone:** the same code runs. Speed and battery there are not measured.

## Where the text is saved (needs the owner's yes)

**A database change. Nothing is written, no migration exists.**

A new table, one row per bite, and two optional columns on the search passages.

```prisma
/// What is said in about half a minute of an audio or video item.
model TranscriptPart {
  id        String   @id
  itemId    String
  item      Item     @relation(fields: [itemId], references: [id], onDelete: Cascade)
  /// Position in the recording, from 0.
  ord       Int
  /// Seconds from the start of the recording.
  tStart    Float
  tEnd      Float
  /// `he`, `en`, …
  language  String
  text      String   @db.Text
  /// Start and end of each word, in milliseconds from `tStart`, in pairs.
  wordTimes Int[]
  createdAt DateTime @default(now())

  /// A bite sent twice is stored once.
  @@unique([itemId, ord])
}

// SearchChunk gains, both empty for every passage that isn't speech:
//   tStart Float?
//   tEnd   Float?

// UserPreference: aiTranscribe and aiTranscribeVideo start as false, not true.
```

**Why a row per bite and not per sentence**, as the Whisper plan had it: it is smaller, and it can say when each word was spoken. A thousand hours of real Hebrew text, indexes included, took **180 MB** in 120,000 rows with every word's times, against 210 MB in 570,000 rows for sentences without them (PostgreSQL 16, a throwaway database). An hour is about 0.2 MB, and reading a whole hour back took 2 ms. A bite is also exactly what is saved at once, so a closed tab goes on from the last row. Subtitles and sentences are cut from the words when they are shown. Speaker names later are one more optional column.

| Need | What answers it |
|---|---|
| A search result opens at the second | `SearchChunk.tStart` |
| Subtitles, a transcript beside the player | `TranscriptPart` in order |
| Go on after a closed tab | the last `tEnd` |
| Which file is done, and by which model | the `DerivedArtifact` row every AI result has already |
| Bleeping a word, or who said it | `wordTimes` |

**What the change does to the data that is there:**

- The table is new and empty. The two columns are added empty, which rewrites no row.
- The two Transcribe switches are on for everyone today and do nothing. Left on, the day the feature goes live it would start by itself for people who never chose it. So the change sets them to off for everyone. **That one line rewrites existing settings.** No working setting is lost.
- Nothing is dropped.

**Rules for the code that saves:**

- `write` access is checked in the action, as for every index write.
- The item's sensitive-data scan and its `DerivedArtifact` row go in the same transaction, so the next share also checks what is said.
- The new intent goes in `SEARCH_INDEX_INTENTS`, so saving a bite reloads nothing.
- The item's whole search text (`Search.content`) is written once, at the end. Adding to it every bite would index an hours-long text again each time.

## The button (needs the owner's yes)

Nothing visible was designed. For the first version, what exists is reused, and one part is new:

| Part | Reused |
|---|---|
| "Transcribe" in the file's panel, with its progress line | `ManualFeatureButton` in `ai-actions.tsx`; no new component |
| A search result that opens at the second | `EvidenceCard`, `?t=` and `useLinkedTime`, as sound search does |
| The models in Settings, with size and delete | `ai-models-card.tsx`, by removing `preview` from the feature |
| Choosing the language by hand when it was heard wrong | a menu beside the button; it isn't built |
| The two Transcribe switches | become one, "Transcribe speech", since both run the same model |

A transcript beside the player, and subtitles, have no design yet.

## Steps

| # | Step | State |
|---|---|---|
| 1 | The feature behind a developer switch, in a worker, tested in a real browser | **Done** |
| 2 | Measure on a computer with only Intel graphics, and on a phone | Test ready, not run |
| 3 | The database change, and saving bite by bite | Waits for the owner |
| 4 | The button for everyone, search, and opening at the second | Waits for 3 and a yes to the button |
| 5 | After an upload and when idle, as a kind of reading in the upload cycle; the switch starts off | Waits for that cycle |
| 6 | A transcript beside the player, subtitles | Needs a design |

## Try it

```js
localStorage.setItem('stashly:speech', 'on') // then reload; "Transcribe" is in an audio or video file's panel
localStorage.removeItem('stashly:speech')    // off again
```

## Limits

- **One language per recording.** English words inside Hebrew are written in English letters; a recording that changes language halfway isn't handled.
- **Hebrew and English only are scored.** Russian and Ukrainian come in the English pack. The project has packs for about 70 more languages, each one entry in `models.ts`.
- **Noisy Russian or Ukrainian** can be taken for Hebrew or English, the price of the rule that keeps noisy Hebrew from being taken for them.
- **Telephone WAV files** (μ-law) aren't read, as in sound search: both use the same reader.
- **Subscription plans** (which plan includes what) were part of the Whisper plan and don't depend on the model. They stay in #65 until billing works.
