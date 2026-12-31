# Engineering status

What is built, what is only half built, and what is missing, checked against
the code on 2026-12-27. The product roadmap is [`Roadmap.md`](../Roadmap.md)
at the repo root; open engineering problems with their evidence are in
[tech-debt.md](tech-debt.md).

## Built

| Area | What works | Docs |
|---|---|---|
| Accounts | better-auth with GitHub, Google and Microsoft; onboarding creates the bucket, subscription, drive, quota and root folder (`app/machines/onboard/`) | |
| Upload | multipart straight to S3, folder drops keep their structure, one-statement row creation with the quota charge, new rows appear without a reload | [upload-multipart.md](upload-multipart.md) |
| Files and folders | browse, rename, move, copy, trash, restore, permanent delete; trash view with folders inside it | `stashly-item-lifecycle` skill |
| Quota | per-drive quota charged on the server; changing the plan in Settings changes the limit | [quota-and-machines.md](quota-and-machines.md) |
| Collections, favorites, pins | pages under `/:me/stash/`, pins ordered by position | |
| Item page | viewers for images, video, audio, PDF, Markdown, text and code; Monaco code viewer with hover types, outline, Go to Definition across uploaded files, Format Document | [code-viewer.md](code-viewer.md), [markdown-reader.md](markdown-reader.md) |
| Thumbnails | made in the browser for visible cards, stored privately and signed on read | [thumbnail-pipeline.md](thumbnail-pipeline.md) |
| Search | keyword plus semantic ranking fused with RRF; PDFs, Markdown and text formats indexed, scanned PDFs read by OCR; unembedded chunks healed on a later visit | [search.md](search.md), [semantic-search.md](semantic-search.md) |
| Gallery | one page at `/:me/stash/images` for photos and videos, 50 at a time, with grid, river and waterfall layouts | `stashly-gallery-views` skill |
| On-device AI | image captions, spoken narration (Echo), depth maps (Parallax), a check for sensitive data before sharing (Tripwire), sound search (Earmark); switches in Settings → AI & privacy | [`app/ai/README.md`](../app/ai/README.md), [ai-pipeline.md](ai-pipeline.md) |
| Invitations | item and workspace invitations inside the app (no email is sent), multi-recipient, accept / reject / undo / cancel, received and sent views. For a folder, see "Folders shared with a person" below | [sharing-and-invitations.md](sharing-and-invitations.md) |
| Share links | `/s/:linkId` opens a file or folder to look at and download, after checking the link, its audience, its end date and its password; the share window sets all of them | [sharing-and-invitations.md](sharing-and-invitations.md) |
| Shared with me | `/:me/stash/shares` lists items shared with the user (`getItemsSharedWithUser`) | |
| Notifications | live feed over SSE from Postgres `LISTEN`/`NOTIFY` | [notifications-sse.md](notifications-sse.md) |
| Storage | storage overview and the duplicates triage page | |
| Lost connection | a request that gets no reply keeps the page open and offers "Try again" (`app/utils/lost-reply.ts`, `ConnectionNotice`) | |
| Observability | Vinktar analytics and errors (server and browser), structured logs through `log`, Prometheus metrics at `/api/metrics` | CLAUDE.md → Integrations |
| CI | `check` (typecheck gate, lint, unit tests against Postgres with pgvector, build), `e2e` (Playwright on the production build), `e2e-buckets` (deletes the run's test buckets), the published E2E report, `docker` (image build and smoke test); pull requests deploy to a preview site | `.github/workflows/ci.yml`, `preview.yml` |

## Half built

- **Share links that do more than show.** `embed` and `upload` links, and links
  to a collection, answer "can't be opened yet", though the share window offers
  "Can upload" on a folder. An `edit` link opens like a `view` link.
- **Billing.** Prices are read from Stripe, but nothing opens a checkout:
  `changeStoragePlan` switches the plan at once, unpaid. The webhook at
  `/api/stripe` verifies events and saves nothing (tech-debt item 19).
- **Folders shared with a person.** Sharing a folder opens everything inside it:
  guests view or edit, and what they add belongs to the drive it sits in. Still
  open: searching inside a folder shared with you, which waits for One Space.
  Rule and plan: [shared-folders-plan.md](shared-folders-plan.md).
- **Workspaces.** The sidebar's add button creates one (`CreateWorkspaceDialog`)
  and invited people can join, but nothing can be put in it: a workspace has no
  root folder, and neither `createFolder` nor `insertUploadedItem` sets
  `workspaceId`. Routes are registered under `/:me/workspaces/:workspaceId/*`.
  The workspace page (`workspace.tsx`) shows three layout proposals of the
  overview side by side on a design canvas, with every member marked offline and
  a 50 GB limit when the workspace has no plan. The folder and gallery routes
  reuse the stash ones. Index, file, collections, collection, members, settings,
  shares, favorites, recent and trash are placeholders, and the View, Share,
  Settings and Delete entries of a workspace's sidebar menu do nothing.
  `deleteWorkspace` refuses while the workspace has members, its owner included,
  so one that was created can't be deleted. `workspaces/create.tsx` is an
  unregistered placeholder. The API checks the member's role.
- **Comments.** `comment-actions.ts` / `/api/comments` add, edit, delete and list
  comments with access checks; no component calls them. Each person can leave one
  comment per item (`@@unique([itemId, ownerId])`), there are no replies, the
  list doesn't say who wrote what beyond an id, and nobody is notified.
- **Versions.** `version-actions.ts` / `/api/versions` store a label and a size,
  never the file, and `restoreVersion` only updates `updatedAt`; no component
  calls them. Nothing in the app replaces a file's contents either, so there is
  no moment at which an old version would be kept. Real versions also need the
  permanent delete and the orphan sweep to know the old objects: both treat an
  object that no `File` row names as unused.
- **Audio pipeline.** Language detection, transcription, correction, summary,
  keywords and tags run in a worker, but only the `/:me/stash/demo` page uses
  it. `/:me/stash/ai/studio` is a static mock-up. `/api/ai/*` answers 501.
- **Notification settings.** Nothing reads a preference when a notification is
  made, so the page shows its four switches off, marked "Not built yet".

## Known gaps

- Search covers only the user's own items, not items shared with them.
- A rename doesn't rebuild an item's search chunks. Keyword search reads the new
  name at once. Chunks whose owner never returns stay without vectors.
- Flat API routes are still registered next to the nested `items/:itemId/…`
  ones for shares, favorites, versions, invitations and comments
  (`app/routes.ts`); see tech-debt item 17.
- `pnpm typecheck` has a baseline of known errors in `.claude/tsc-baseline.json`;
  CI fails only on new ones.
- Nothing empties Trash by itself.
- A folder can't be downloaded: `getDownloadUrls` answers for files only.
- The repository has no licence file, so nobody may reuse the code yet
  ([`README.md`](../README.md#licence)).
- No production deploy is recorded in git (tech-debt item 2).

## Not started

Desktop and mobile clients, third-party integrations, a public API, SSO, and
organisation-level admin and audit features.

## Next features and ideas

Features somebody asked for or a design already shows, with what each one waits
on. They are listed in [`TASKS.md`](../TASKS.md) with the open debt. When one is
built, move it to the table at the top and take its number out here.

### F1. Echo highlights each word as it is read

*Added 7 Dec 2026. The owner: "per word must be done sometime somehow".*

Echo ships with one highlight per sentence, because BlueV3's duration predictor
gives one length per chunk, not per word (`app/workers/echo.worker.ts`). Options
to measure, cheapest first:

- **Split each sentence's time by the phonemes in each word.** No model.
  Approximate, and it can drift within a long sentence.
- **Align the generated audio with the IPA that BlueV3 read**, with a small
  phoneme CTC model in the worker. Exact, but the model has to be chosen on
  numbers.
- **Whisper word timestamps on the generated audio.** A large download, and
  Hebrew timestamps are unverified.

Store the word timings in the narration's sidecar (`NarrationMeta`, with its
`version` raised) so that saved narrations get them too. Load
`stashly-ai-inference` first.

### F2. Transcribe audio and video from Home

*Added 6 Nov 2026.*

Home's "Searchable" list shows the audio and video files that search can't see
yet, but `/api/ai/transcribe` answers 501, so its button reads "Unavailable".
It becomes text in the browser with TinyASR (owner, 31 Dec 2026), which is built
behind a developer switch, saves its text and is found by search. Next: the
button for everyone in [speech-plan.md](speech-plan.md), on the owner's yes, then
pass `onProcess` to `SearchablePill` (`home-status-pills.tsx`).

### F3. Comments and shares in Home's "Needs you"

*Added 6 Nov 2026. Needs a schema change, so the owner's approval.*

The list shows invitations only. The design also has rows for comments and
shares, but a `Notification` holds no item and no person, and nothing records
whether a comment was read, so there is nothing real to show yet.

### F4. One table for short addresses

*An idea, sketched 16 May 2026.*

A central `Url` table for short links, their analytics and their expiry. `Url`
holds a nullable foreign key to each kind of resource (the facet pattern `Item`
uses), one address per resource with `@unique` columns for now. Several addresses
for one workspace wait. The prefixes come from `StashlyPrefixMap` (`/ws/:slug`,
`/sl/:slug`, `/inv/:slug`), and each kind of resource gets its own redirect route.
