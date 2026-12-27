# Whisper: plan for speech transcription

*Written 26 Dec 2026, from `main` at `6364d753`. A plan: nothing here is built, and nothing gets built before the owner approves it.*

Speech in audio and video becomes text with times, made in the browser by Whisper large-v3-turbo. Search can then find what was said, and a result opens the file at that second. It is one feature in the AI registry (`app/ai/`), id `whisper`, and later features build on its saved text.

**Recommendation:** ship it as a button first. Add the automatic run after an upload behind a switch that starts off. Which subscription plan includes it is a third, separate check.

## What the docs already decided

| Decision | Where |
|---|---|
| Each feature declares its triggers: `upload`, `backfill`, `on-demand`, `on-share`, `idle` | [local-ai-features.md](local-ai-features.md), Foundations 1 |
| Whisper is a feature others depend on: "Feature `diarize`, dependent on `whisper` (registry `dependsOn`)" | same, feature 6 |
| Who Said What (6) joins words to speakers by time. Blackout (10) wants word times | same |
| Earmark covers sounds, a transcript covers speech | same, feature 3 |
| The two Transcribe switches in Settings do nothing yet | "Legacy machines vs feature registry" report, 13 Dec, finding 8 |

The code expresses the triggers as separate fields rather than one list. There is no `dependsOn` in the registry; it exists only in the roadmap page's data.

## What runs when

| Trigger | In the code | Existing features that use it | Whisper |
|---|---|---|---|
| On demand, a button | `manual` | Caption, Depth map, Listen, Index sounds | **Yes, first.** "Transcribe" in the item panel, whatever the switch says |
| After an upload | `gate`, plus `DEFAULT_REGISTRY_FEATURES` | OCR, Caption, Earmark | **Only with the switch on.** Off by default |
| Idle, for older files | `backfill` | OCR, Caption, Earmark | **Only with the switch on**, and only if the model is already stored |
| On share | not wired; Tripwire has its own hook | Tripwire | Never |

`manualOnly` keeps a feature button-only (Echo, Parallax). Whisper has it in phase 3 and loses it in phase 5, so "on demand only" is also a valid place to stop.

Why not automatic for everyone:

- **Download:** about 564 MB for the smallest WebGPU version, 1.6 GB for fp16.
- **Time:** 161.9 s for a 342 s Hebrew clip on the GTX 1650 ([benchmark](ai-text-model-benchmarks.md)). At that rate an hour of speech takes about 28 minutes.

## Which plan includes which feature

Three separate questions, asked in this order. A feature runs only when all three say yes.

| Question | Who decides | Applies to |
|---|---|---|
| Does the subscription plan include it? | Stashly | Every trigger, buttons too |
| Can this browser run it? | The device | Every trigger |
| Should it run by itself? | The person, in Settings | After an upload and idle only |

**What exists:** four plans in the seed data (free, basic, standard, premium), and `getPlanSummary(userId)`, which returns the plan someone is on. `StoragePlan.features` is text shown on the billing page, so it can't decide access. Subscriptions know nothing about AI: a plan holds storage, workspace and member limits, and only the storage limit is enforced.

**Proposed:**

- **A new column, `StoragePlan.aiFeatures String[]`,** holding registry ids (`whisper`, `earmark`). Changing what a plan includes is then a data change, not a code change.
- **One check in the registry,** where the queue, the buttons and the backfill already ask what to run (`selectFeatures`, `manualFeatures`, `drainBackfill`). No feature's own code learns about plans, so the finished features stay untouched.
- **The server checks too,** when a result is saved. The models run on the person's own computer, so the browser's check can be bypassed. The server can refuse to store the transcript, which is what makes it searchable.
- **The plan of the person running it counts,** not the file owner's.
- **After a downgrade,** saved results stay and stay searchable. Only new runs stop.
- **A feature outside the plan** shows its button locked, with the name of the plan that has it.

**Until billing works, every plan includes everything.** Today `changeStoragePlan` moves anyone to any plan without payment, and the Stripe webhook saves nothing (tech-debt item 19, deferred by the owner). Limits before that would stop no one.

Which features go in which plan is a business decision and isn't made here. One suggestion: keep Tripwire in every plan, because it protects people from leaking their own data.

## Settings today

Settings → AI & privacy has **one** list of six switches. It isn't divided into "after an upload" and "on demand". The nearest things to a split are the separate Transcribe audio and Transcribe video rows, and that button-only features have no row at all.

Proposed, as its own small phase: two groups on that page.

1. **Runs by itself:** today's switches, each off or on.
2. **Runs when you ask:** Transcribe, Listen, Depth map and the others that have a button, with where the button is. No switches, because a button works without one.

## How it works

1. **Read** the file in a worker, streamed, from the local file or the stored one (ranged reads). Reuses `openAudio`, `decodeToMono` and `Resampler`, at 16 kHz. Earmark's code is imported, not changed.
2. **Find the language first,** from the opening seconds of speech, and pass it to Whisper. This is the order the owner's demo pipeline uses.
3. **Cut** into 30 s windows with a 5 s overlap, the owner's settings, and skip silence.
4. **Transcribe** one window per AI-queue job, so other work can run between windows. `interactive` for a button, `background` otherwise.
5. **Save** each window as it finishes. A closed tab continues from the last saved time.
6. **Embed** the text through the existing search embedder (`emitChunks`). If One Space replaces that embedder, Whisper doesn't change.
7. **Record** a `DerivedArtifact` row: `partial` while running, `complete` at the end, including for a file with no speech.

No correction step. In the benchmark, the Hebrew mistakes on record came from the text model that "corrected" the transcript.

### Three things the demo code doesn't solve

- **The language detector can't ship in a paid product.** transformers.js 4.3.2 can't detect the language itself (`TODO: Implement language detection`) and falls back to **English**, so detecting it first is required, not only faster. The demo does this with `mms-lid-126`, on the first 8 s, then 15 s if unsure. But that model is **CC BY-NC 4.0, non-commercial**, and its smallest version adds 572 MB. Proposed: keep the order and swap the detector for SpeechBrain's **ECAPA VoxLingua107** (Apache-2.0, 107 languages, 22.6 MB as int8 ONNX, runs on the CPU), measured in the next section. Whisper's own detection isn't the default: the owner tried it before and it was unreliable. Phase 1 checks it once more.
- **The model isn't pinned.** The demo uses `pipeline()`, which reads `config.json` from `main`, and it bypasses the shared queue and the checked model cache. The feature loads through `withVerifiedFiles`, pinned to commit `360ebcde2559d60bb474678be3c1de9ef347d01a`.
- **A running job can't be interrupted.** The demo sends 60 s at a time, which Whisper splits into 30 s windows with a 5 s overlap. At the benchmark's rate one such group holds the GPU for about 28 s, and a search typed meanwhile waits. Proposed: the same windows, but each one its own job, about 9 s by the same estimate.

Three details of the demo to fix on the way:

- The overlap exists only **inside** each 60 s group. The groups themselves don't overlap, so a word on the minute mark can be cut. One continuous run of windows fixes that.
- The detector returns three-letter codes and the demo keeps the first two letters. That works for `heb` and `eng`, but turns `spa`, `por`, `pol`, `jpn` and `cmn` into codes the demo rejects, so Spanish, Portuguese, Polish, Japanese and Chinese are transcribed as English. The new detector needs its own small conversion (next section).
- The detector looks only at the start of the file, where there may be music or silence. Detection should use the first window that has speech.

The owner's settings (30 s, 5 s overlap) gave good results in Hebrew and English, so they are the baseline in phase 1. The one alternative to measure against them is cutting at pauses with no overlap, which transcribes less audio twice.

### The language detector

`jiangzhuo9357/lang-id-voxlingua107-ecapa-onnx-int8`, commit `5088cde9e2fe60759b69ab506a83e78e0f0dacf3`, one 22.6 MB file. It is a third party's conversion of `speechbrain/lang-id-voxlingua107-ecapa`; we can convert the original ourselves if we prefer. NVIDIA's AmberNet (117 MB) was passed over: it is under NVIDIA's own terms, not an open licence.

**Codes.** Its labels are already Whisper's codes, with one difference that matters. Compared with the `lang_to_id` list of the pinned Whisper model (100 languages):

| Detector says | Whisper wants | What we do |
|---|---|---|
| `iw` | `he` | Convert, or Hebrew is never recognised |
| `ab` `ceb` `eo` `gn` `gv` `ia` `sco` `war` | Nothing, Whisper doesn't have them | Take the detector's next best language that Whisper has |
| The other 98 | The same code | Pass on as is |

Whisper also has `yue` (Cantonese), which the detector doesn't know. A unit test checks every detector label against Whisper's list. `labels.txt` has Windows line endings, so split it on `\r?\n`.

**Measured 26 Dec 2026** on real FLEURS recordings (people reading sentences, CC BY 4.0), on this cloud machine's CPU, one thread, about 0.25 s for 8 s of speech:

| Language | Right after 3 s | 5 s | 8 s |
|---|---|---|---|
| Hebrew | 15/19 | 18/19 | 18/19 |
| English | 23/24 | 23/24 | 24/24 |
| Spanish | 29/30 | 29/30 | 30/30 |
| Arabic | 28/28 | 28/28 | 28/28 |
| Portuguese | 31/33 | 33/33 | 33/33 |
| Russian | 20/28 | 18/28 | 21/28 |

So it listens to **8 s**, not 3 to 5. Every Russian miss at 8 s was called Belarusian. Lowering Belarusian's log-probability by 2 before choosing gives Russian 27/28, Ukrainian 22/22 (unchanged) and Belarusian 27/32 (was 30/32). The 2 was chosen on these same clips, so it needs a check on others.

All three detectors on the same 50 clips (5 Hebrew, 7 English, 9 Spanish, 10 Russian, 10 Arabic, 9 Portuguese), 8 s of speech:

| Detector | All | Russian |
|---|---|---|
| `mms-lid-126`, q4 | 50/50 | 10/10 |
| Whisper large-v3-turbo's own detection, q4 | 50/50 | 10/10 |
| ECAPA | 45/50 | 5/10 |
| ECAPA with Belarusian lowered by 2 | 49/50 | 9/10 |

ECAPA is chosen for its licence and size, not because it is the most accurate. Whisper's own detection did well here, but clean read speech is easy, and the owner found it unreliable on real files. Phase 1 therefore runs both on the owner's kind of recordings before the choice is final. Not measured yet: noisy recordings, phone calls, music, and Hebrew mixed with English.

When unsure, it listens to more windows before deciding, and the person can choose the language on the button.

### Model files (Hugging Face, 26 Dec 2026)

| Version | Encoder | Decoder | Total | Needs `shader-f16` |
|---|---|---|---|---|
| q4f16 | 370.0 MB | 193.5 MB | **563.5 MB** | yes |
| q4 | 424.9 MB | 334.1 MB | 759.0 MB | no |
| fp16 | 1,274.3 MB | 344.2 MB | 1,618.5 MB | yes |

The original model is MIT. The demo code asks for fp16 while the benchmark page says q4f16, so which one produced the 161.9 s is unclear. Phase 1 settles it. Without WebGPU the feature reports itself unavailable; a CPU version is not planned.

## Database (needs approval)

`SearchChunk` has no times today. Three ways to add them:

| Option | Search opens at the second | Subtitles | Resume | Later speaker names |
|---|---|---|---|---|
| A. Times on `SearchChunk` only | yes | too coarse | awkward | no |
| **B. `TranscriptSegment` table + times on `SearchChunk`** | yes | yes | yes | yes |
| C. A subtitle file beside the video in storage | needs A too | yes | awkward | awkward |

**Recommended: B.** A segment is a sentence or so, as Whisper returns it.

```prisma
model TranscriptSegment {
  id       String @id @default(cuid())
  itemId   String
  item     Item   @relation(fields: [itemId], references: [id], onDelete: Cascade)
  ord      Int
  tStart   Float
  tEnd     Float
  language String
  content  String

  @@unique([itemId, ord])
}

// SearchChunk gains two optional columns:
//   tStart Float?
//   tEnd   Float?
// StoragePlan gains one (phase 6):
//   aiFeatures String[]
```

The switch default also needs a change. `aiTranscribe` defaults to **on**, and rows created by saving any other preference store that `true`. Turning the feature on as it stands would start a 564 MB download for people who never chose it. The migration sets the default to `false` and sets existing rows to `false`; the switch never did anything, so no working setting is lost.

Rules a new writer of search text must follow:

- It needs `write` access, checked in the action.
- It deletes the item's Tripwire scan and that scan's `DerivedArtifact` row in the same transaction. Tripwire's own code doesn't change. The next share then checks the spoken text too.
- Its intent goes in `SEARCH_INDEX_INTENTS`, so saving a window doesn't reload the page.

## Phases

Each is one commit and stops for a check.

| # | Phase | Done when |
|---|---|---|
| 1 | **Measure on weak devices first:** a computer with only Intel graphics, and the owner's phone. Whether large-v3-turbo loads at all, its memory and time, 30 s windows with a 5 s overlap against cuts at pauses, the language detector on everyday recordings, invented text on music and silence. A smaller Whisper is measured beside it, in case turbo doesn't fit. Real recordings: Hebrew, English, mixed | A page in `docs/measurements/` and one version chosen per kind of device |
| 2 | **Database and saving.** Schema, migration, `transcript-actions.ts`, the save intent | Tests pass on a real Postgres |
| 3 | **The feature, button only.** `app/ai/features/whisper/`, worker, "Transcribe" button with progress | A real video transcribed, closed halfway, and continued |
| 4 | **Search and jump.** Transcript passages in results, opening at `?t=` | A phrase said in a video opens at that second |
| 5 | **After an upload and idle.** Switch works and starts off; backfill; Home's "Transcribe" button ([TASKS.md](../TASKS.md) line 17) | Switch off: an upload runs nothing. Switch on: it does |
| 6 | **Plan check.** `aiFeatures` column, the registry check, the server check on saving a transcript, the locked button. Every plan includes everything | Removing `whisper` from one test plan locks the button, stops the automatic run and refuses the save |
| 7 | **Settings in two groups** | Checked in light and dark, phone and desktop |
| 8 | **Subtitles and a transcript panel** | Needs a design from the owner first |

Phase 6 doesn't depend on Whisper and can move earlier or later. Server checks for the features already finished are separate work, for when paid plans go live.

Phase 1 runs on the owner's devices, since this cloud machine has no GPU. The GTX 1650 computer is dead, so its older numbers can't be repeated. Weak devices are the baseline because they stand for the widest group of users (owner, 26 Dec 2026). Phases 3, 4, 6, 7 and 8 add UI, so each gets its component list before editing, as `CLAUDE.md` asks.

**Tests** use real recordings with a licence that allows them in the repo, as Earmark's clips do. Vitest can't run WebGPU, so transcription itself is checked in a real browser with a GPU, and reported as such.

## Not in this plan

- One Space, speaker names, translation, summaries, correction.
- Any change to the feature code of Tripwire, Echo, Earmark, Parallax, Caption or OCR.
- Checkout, prices, and which feature goes in which plan.
- A general dependency graph. When Who Said What is built, one `needs: ['whisper']` field is enough, and it reads the saved segments.
- New packages. None are needed.

## Decisions for the owner

1. **Start button-only, with the automatic run off by default?** Recommended: yes.
2. **Database option B, and setting the unused switch to off for everyone?** Recommended: yes.
3. **One switch or two?** Recommended: one, "Transcribe speech", for audio and video, since both run the same model. The registry gives a feature one switch, so two would mean registering Whisper twice.
4. **Add the plan check now, with everything open until billing works?** Recommended: yes, as phase 6.
5. **Settings in two groups?** Recommended: yes, as phase 7.
