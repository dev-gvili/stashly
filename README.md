<div align="center">

<img src="docs/images/stashly-logo.svg" alt="Stashly logo" width="96" height="96">

# Stashly

**File storage you run yourself, with search and AI that work in your browser.**

[![CI](https://github.com/dev-gvili/stashly/actions/workflows/ci.yml/badge.svg)](https://github.com/dev-gvili/stashly/actions/workflows/ci.yml)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![React Router 8](https://img.shields.io/badge/React_Router-8-CA4245?logo=reactrouter&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)

[Features](#features) · [AI in the browser](#ai-in-the-browser) · [How it works](#how-it-works) · [Getting started](#getting-started) · [Tests](#tests-and-ci) · [Docs](#documentation)

</div>

Stashly is a web app for storing, viewing, finding and sharing files, built as an alternative to Google Drive, OneDrive and Dropbox. What makes it different:

- **The AI runs on your device.** Reading scanned PDFs, describing photos and searching by meaning all use models that run in the browser. No file is sent to an AI service.
- **It opens your files.** Photos, video, audio, PDFs, Markdown and code each have their own viewer.
- **File contents skip the app server.** Uploads go from the browser straight to object storage.

> [!NOTE]
> Stashly is in active development and has no hosted version. To try it, [run it yourself](#getting-started). The personal stash is the main, working part; see [what isn't finished](#not-finished-yet).

<img src="docs/images/stashly-folder.webp" alt="A folder in Stashly: two subfolders, a Markdown plan, a PDF, a video and landscape photos shown as cards, with the menu on the left" width="100%">

## Features

### Upload and organise

- Drop files or whole folders; folders keep their structure.
- Each file appears in the open folder as soon as it is stored, and gets a preview made in the browser.
- Rename, move, download, favorite and pin. Trash keeps deleted files until you restore them or delete them for good.
- Group files in collections without moving them. One file can be in several.
- See what takes up space, and go through likely duplicates (same name and size) one group at a time.

<img src="docs/images/stashly-upload.webp" alt="Six photos uploading into a photo folder, five finished, with the upload list open over the folder" width="100%">

### Browse photos and videos

One Gallery page holds every photo and video, grouped by date, in a grid, river or waterfall layout.

<img src="docs/images/stashly-gallery.webp" alt="The Gallery page in the river layout, with rows of coast photos under Today" width="100%">

### Open files

- **Photos, video and audio** with zoom, playback controls and file details.
- **PDF and Markdown**, including tables, task lists and Mermaid diagrams.
- **Code** in a read-only Monaco viewer (the editor inside VS Code), with an outline and Go to Definition across your uploaded files.

<img src="docs/images/stashly-viewer.webp" alt="A mountain lake photo open in the viewer, with its details, dates and collection in a side panel" width="100%">

<img src="docs/images/stashly-markdown.webp" alt="A Markdown trip plan open in Stashly, with headings, a table, a task list and a diagram" width="100%">

### Find things

Search looks at file names, at the text inside documents and at meaning, so a related passage can match without sharing your words. Results are grouped by why they matched and show the matching passage.

<img src="docs/images/stashly-search.webp" alt="Search results for lighthouse: a photo matched by name, then a Markdown file and a PDF matched by their contents, with the matching text highlighted" width="100%">

### Share with people

- Invite people to a file or folder by email address, each with their own role. Invitations and shared items appear inside the app; no email is sent.
- Or send a link that opens a file or folder to look at and download. Choose who can open it, and add an end date or a password.
- Before you share, a check called Tripwire warns about sensitive data in the file, such as bank account numbers.
- Notifications arrive live, without reloading the page.

<p align="center"><img src="docs/images/stashly-tripwire.webp" alt="The share dialog for a bank statement, warning that Tripwire found a bank account number (IBAN) in the file" width="600"></p>

### On a phone

The same app adapts to small screens, in dark and light themes.

<p align="center">
<img src="docs/images/stashly-phone-gallery.webp" alt="The Gallery on a phone" width="31%">
<img src="docs/images/stashly-phone-markdown.webp" alt="A Markdown file on a phone" width="31%">
<img src="docs/images/stashly-phone-video.webp" alt="The video player on a phone" width="31%">
</p>

## AI in the browser

Models are downloaded to the browser and run there, most of them on the graphics card through WebGPU. The server stores the results, such as the text read from a scan, so search can use them.

- **Search by meaning:** turns passages and queries into vectors that can be compared.
- **Read scanned PDFs:** PaddleOCR, with Tesseract as a second reader for pages it is unsure about (Hebrew and English).
- **Describe photos:** Florence-2 writes a description you can search.
- **Tripwire:** exact checks always run before sharing. An optional model also looks for names and addresses.
- **Echo:** reads a document aloud in Hebrew or English.
- **Sound search:** finds audio and video by how they sound, like rain or a dog barking. Off by default.
- **Depth map:** estimates the depth in a photo to give it a 3D effect.

Photo descriptions, scanned PDFs, Tripwire's model and sound search each have a switch in Settings → AI & privacy. Echo and depth maps run only when you press their button. Without WebGPU, files still work and search falls back to matching words.

The models and how they share the graphics card are described in [docs/ai-pipeline.md](docs/ai-pipeline.md).

## How it works

```mermaid
flowchart TD
  UI["Browser: React app"]
  W["Browser: workers<br/>previews and AI models"]
  S["Server: Express and React Router"]
  DB[("PostgreSQL<br/>data and search index")]
  O[("Object storage<br/>file contents")]

  UI <--> W
  UI <-->|"pages, data, live updates"| S
  UI <-->|"files, through signed links"| O
  S <--> DB
  S -->|"manages uploads"| O
```

- **Files go straight to storage.** The server signs short-lived links; the browser uploads and downloads with them.
- **Access checks live in one layer.** Pages and API routes call functions in `app/.server/*-actions.ts`, which check permissions before they query.
- **The database keeps the totals.** Triggers maintain folder sizes, item counts and storage use.
- **Search combines two rankings.** Matching text (trigrams) and matching meaning (pgvector) are merged into one list.
- **Live updates come from Postgres.** `LISTEN`/`NOTIFY` feeds a Server-Sent Events stream.

**Built with** React 19, React Router 8, Express 5, TypeScript, PostgreSQL with Prisma 7, Tailwind CSS 4, shadcn/ui, XState 5, Transformers.js, ONNX Runtime Web, PDF.js and Monaco.

## Getting started

You need:

- **Node.js 24** and **pnpm 12** (CI uses 12.4.1)
- **PostgreSQL 17** with the **pgvector** extension
- A **[Tigris](https://www.tigrisdata.com/) access key** that may create buckets. Each account gets its own bucket. Other S3-compatible stores aren't supported yet.
- An **OAuth app** at GitHub, Google or Microsoft, for signing in

**1. Get the code**

```bash
git clone https://github.com/dev-gvili/stashly.git
cd stashly
pnpm install
```

**2. Start a database**, if you don't have one. This is the image CI uses:

```bash
docker run -d --name stashly-db -p 5432:5432 \
  -e POSTGRES_USER=user -e POSTGRES_PASSWORD=password \
  -e POSTGRES_DB=stashly pgvector/pgvector:pg17
```

**3. Create the OAuth app** with this callback address (change `github` to `google` or `microsoft` if you use those):

```text
http://localhost/api/auth/callback/github
```

**4. Configure**

```bash
cp .env.example .env
```

Fill in these values. [`.env.example`](.env.example) explains the rest, which can stay empty.

```ini
DATABASE_URL=postgresql://user:password@localhost:5432/stashly
BETTER_AUTH_SECRET=   # any long random string
SESSION_SECRET=       # another one
GITHUB_CLIENT_ID=     # or the Google or Microsoft pair
GITHUB_CLIENT_SECRET=
AWS_ACCESS_KEY=       # your Tigris key
AWS_SECRET_KEY=
AWS_REGION=auto
AWS_ENDPOINT_URL=https://fly.storage.tigris.dev
STRIPE_SECRET_KEY=sk_test_placeholder
```

The Stripe value can be this placeholder, but it can't be empty: the server won't answer without one.

**5. Create the tables and the storage plans**

```bash
pnpm prisma migrate deploy
pnpm prisma db seed
```

New accounts start on the free plan (a storage limit, not a payment), so sign-up fails without the seed. Run the seed on a new database only: **it deletes everything in the tables first.** Commands that change a real database ask first; [docs/database-safety.md](docs/database-safety.md) says how.

**6. Run it**

```bash
pnpm dev
```

Open <http://localhost> and sign in. The server uses port 80; if that is taken or not allowed, set `PORT` in the shell (`PORT=3000 pnpm dev`) and use the same port in the callback address.

### Commands

- `pnpm dev`: development server with hot reload
- `pnpm build` and `pnpm start`: build and run for production
- `pnpm typecheck` and `pnpm lint`: check types and code
- `pnpm test`: unit tests (some need the database)
- `pnpm test:e2e`: browser tests
- `pnpm prisma migrate dev`: create and apply a migration after a schema change

### Deployment

The [`Dockerfile`](Dockerfile) builds a production image. The setup in this repo targets Fly.io and runs database migrations before each release; [deploy/README.md](deploy/README.md) has the steps.

## Tests and CI

- **Unit tests** (Vitest) sit in `__tests__/` folders beside the code. The database ones run against a real Postgres.
- **Browser tests** (Playwright) in [`tests/e2e/`](tests/e2e/) use the real app and real Tigris storage. To run them, finish the setup above, then `pnpm exec playwright install chromium`.

[CI](.github/workflows/ci.yml) runs on every pull request and every push to `main`:

- **Check:** types, lint, migrations, unit tests and the production build
- **Browser tests:** against the production build, with the [latest report from `main`](https://dev-gvili.github.io/stashly/) published
- **Docker:** builds the image and checks that it starts and reports its health correctly

The type check allows a fixed list of known errors and fails on any new one.

## Not finished yet

- **Workspaces** for teams: you can create one and open its page, but members, settings and several other pages are placeholders.
- **Some share links:** `embed` and `upload` links, and links to a collection, can't be opened yet.
- **Transcribing audio and video** isn't part of the app yet.
- **Comments and version history** exist on the server only.
- **Payments:** there are no paid plans.
- **Search** covers your own files, not files shared with you.

More detail is in the [engineering status](docs/roadmap.md).

## Project structure

```text
app/
  routes/       pages and API routes (listed in routes.ts)
  .server/      server code: business logic, access checks
  .client/      browser-only code
  ai/           the AI features
  workers/      web workers and model runners
  machines/     XState machines: uploads, previews, indexing
  components/   UI
  hooks/  schemas/  types/  utils/
prisma/         database schema, migrations, seed
server/         the Express app
tests/e2e/      browser tests
deploy/         database and connection pooler setup
docs/           how each part works
```

## Documentation

- [Project overview](docs/project-overview.md): start here
- [Uploads](docs/upload-multipart.md) and [previews](docs/thumbnail-pipeline.md)
- [Search](docs/search.md) and [the search index](docs/semantic-search.md)
- [AI in the browser](docs/ai-pipeline.md) and [adding an AI feature](app/ai/README.md)
- [Sharing and invitations](docs/sharing-and-invitations.md)
- [Tech debt](docs/tech-debt.md): known problems, with evidence
- [All docs](docs/README.md)

Coding conventions are in [CLAUDE.md](CLAUDE.md).

## Licence

This repository has no licence file yet. The code is public to read, but no permission to reuse it has been granted. Until that changes, [open an issue](https://github.com/dev-gvili/stashly/issues) to ask.

The photos in the screenshots come from [Unsplash](https://unsplash.com/license), through [Lorem Picsum](https://picsum.photos/).
