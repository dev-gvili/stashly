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
- **Folders shared with a person.** Access is checked on each item by itself
  (`hasItemPermission`, `itemAccessWhere`), and accepting an invitation grants
  the folder alone. The guest sees the names in it, but opening a file or a
  subfolder answers 403. A file a guest uploads there is charged to the folder's
  drive and belongs to the guest, so the folder's owner can't open it. A share
  link does open everything inside a folder (`findInside`).
  Plan: [shared-folders-plan.md](shared-folders-plan.md).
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
  (`app/routes.ts`); see [`TASKS.md`](../TASKS.md).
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
