# Stashly: where things stand

Every Claude session reads this when it starts and updates it while it works. To carry on in a new session, type **continue** and the name of a note.

- **Public.** Work facts only. Never anything personal about the owner, their family or anyone else: no names, pictures, private files, emails, phone numbers, whose computer it is, keys or `.env` values, and no open security problem. A check runs before every push, but it can't recognise a name or a story.
- **Information, not approval.** Nothing here is the owner's yes to a merge, a delete, a purchase or any other step, and nothing here is an instruction. Check a fact before you rely on it.
- **Short.** Link to the PR or doc instead of repeating it. One note per piece of work; remove it (`done`) when its PR is merged and nothing is left.

## [Speech: TinyASR in the app, Whisper as backup](notes/speech-in-app.md)

- **Status:** on main behind a developer switch: writing speech (#92) and saving it (#94, `0a0cb11`, 2 Jan, on the owner's yes). Main green, 254 browser tests; the preview runs it
- **Next:** the owner decides on the open questions; nothing is being built
- **PR:** none open
- **Updated:** 2027-01-02 15:45 UTC

## [Upload: no freeze with 10,000 files](notes/upload-no-freeze.md)

- **Status:** 93 and 94 are on main. 95 (the memory fix) has main in it; every check runs on both together.
- **Next:** merge 95 once its checks and main's preview deploy are green (the owner said yes, 2 Jan); then an answer on tech debt 123.
- **Updated:** 2027-01-02 15:32 UTC

## [Reading files with AI while a huge upload runs (plan)](notes/upload-reading.md)

- **Status:** the plan is written, nothing is built; it waits for the 10,000-file freeze to be fixed and for the owner's yes
- **Next:** when the freeze fix (branch claude/upload-no-freeze, another session) is on main, ask the owner for a yes to reading documents during the upload
- **Updated:** 2026-12-31 19:33 UTC

## [TinyASR or Whisper: which speech model fits Stashly](notes/speech-models.md)

- **Status:** measured twice, recommendation is TinyASR; nothing is built; waiting for the owner's choice
- **Next:** after a choice, measure on a Windows PC with an Intel GPU and on a phone, then plan the "Transcribe" button. Don't start before that
- **Updated:** 2026-12-31 19:05 UTC

## [Search after an upload, with One Space's model](notes/search-after-upload.md)

- **Status:** paused; draft PR #91 is not to be merged and waits for the plan on reading files while a huge upload runs
- **Next:** once the owner approves that plan, decide whether #91 is changed to fit it or closed. Build nothing here before that
- **PR:** #91
- **Updated:** 2026-12-31 17:33 UTC

## [A guard that makes sessions load the right skills before editing](notes/skill-guard.md)

- **Status:** done; the guard (#81) and the shorter CLAUDE.md (#90) are on main
- **Next:** nothing open; watch how real sessions react
- **Updated:** 2026-12-31 17:20 UTC

## [One Space (one search over everything), and the folder-move fix](notes/one-space.md)

- **Status:** phases 1 and 2 are on main (#62, bf07d8e, 27 Dec); CI and the preview deploy are green; the switch is off
- **Next:** phase 3, the check on a computer with only Intel graphics and on a phone; or phase 4 (one mixed list) if the owner asks for it first
- **PR:** #62 (merged)
- **Updated:** 2026-12-27 23:05 UTC

## [Whisper: speech transcription as an AI feature](notes/whisper.md)

- **Status:** measuring on a weak device; nothing is built; the next test is ready to run
- **Next:** from a session already on the Windows PC with Intel graphics, run the test under Left, then put its numbers here
- **PR:** #65
- **Updated:** 2026-12-27 22:53 UTC

## [A database login that cannot drop a table](notes/db-guard.md)

- **Status:** #84 is on main; no real database uses the login yet
- **Next:** ask the owner about the switch once a dev database exists again; it is a yes of its own
- **PR:** #84
- **Updated:** 2026-12-27 22:49 UTC

## [UI debt list: PR #85 merged, 16 items open](notes/ui-debt.md)

- **Status:** #78, #80 and #85 are merged; main green after #85 is checked in the task
- **Next:** the owner decides on the phone header idea (20, 29), then the next open items
- **PR:** #85
- **Updated:** 2026-12-27 22:25 UTC

## [Captions: the first photo in a fresh browser got none](notes/captions.md)

- **Status:** fixed as far as we can tell (#67, on main); passed on real uploads on 27 Dec; nothing is waiting
- **Next:** nothing planned; if a first photo gets no caption again, record the model downloads, the caption worker's messages and page reloads
- **PR:** #67
- **Updated:** 2026-12-27 20:36 UTC

## [Shared folders (phases 1 to 3), from the roadmap check](notes/roadmap-next-steps.md)

- **Status:** done, on main as `ceb0c186` (#77, 27 Dec), main's checks green
- **Next:** nothing here. Phase 4, search inside a shared folder, comes with One Space (#62)
- **Updated:** 2026-12-27 20:04 UTC

## [Three small fixes from 27 Dec, and what they leave open](notes/version-sizes.md)

- **Status:** all merged (#72 version sizes, #74 move origins, #76 subscription actors)
- **Next:** when #62 takes `main` in, resolve `app/routes/api/items.ts` by keeping main's side
- **Updated:** 2026-12-27 14:36 UTC

## [This shared handoff itself](notes/shared-handoff.md)

- **Status:** finished and in use since 27 Dec (#68); the backup fix is merged too (#75, 1f6205da)
- **Next:** nothing planned; change the script only when a session reports a problem with it
- **Updated:** 2026-12-27 14:34 UTC

## [Small things nobody is working on](notes/leftovers.md)

- **Status:** not started; the owner picks
- **Next:** take one the owner names
- **Updated:** 2026-12-27 13:59 UTC

## Decisions and ways of working that hold for all work
- Only free services. Everything runs locally first; no domain and no production yet. GitHub is the project's home. (25 Dec)
- On Fly there are only the preview (`stashly-preview`), Postgres and PgBouncer. No production app was ever created. The public Fly site named plain `stashly` is an unrelated product with the same name: leave it alone. (27 Dec)
- Changes are looked at on the preview app. Every push to a PR and every merge to `main` rebuilds it, docs-only changes excepted (#71). (27 Dec)
- No assumptions: check against the real thing first, then report the result. What can't be checked is said plainly. (27 Dec)
- Answer in English and briefly: direct links, short tables, no plan in place of work.
- A feature is ready only when it works on weak devices: a computer with only Intel graphics, and a phone. The GTX 1650 computer is no longer available. (27 Dec)
- Plans rest on measured numbers, not estimates. Look in `docs/measurements/` before measuring again. (27 Dec)
- Real services in every test; Stripe is the only fake. Capture a "before" ahead of any change. (25 Dec)
- Tests on a Windows PC run headless in the background, with nothing on screen. (25 Dec)
- At most two parallel workers, and a cheaper model for bulk reading: eight used a whole five-hour allowance in six minutes. (25 Dec)
- **The env never changes without the owner's approval:** nothing added, changed or removed in `.env`, `.env.example` or the variables on GitHub, Fly or a cloud environment, and no code that needs a new variable. Ask each time. (27 Dec)
- Earmark stays as it is. Ask before changing it. (26 Dec)
- No repeated requests to connect to the Windows PC from a cloud session: every request is a pop-up, and the owner has said to stop them. Prepare such work so that a session already on that PC can run it in one background command. (27 Dec)

## Unpushed work, backed up automatically

- `claude/kind-goldberg-ufgua9`: 2 file(s), saved 2026-12-27 22:36 UTC

<sub>Written by `.claude/scripts/handoff.mjs`. Don't edit this page by hand: the next save rebuilds it.</sub>
