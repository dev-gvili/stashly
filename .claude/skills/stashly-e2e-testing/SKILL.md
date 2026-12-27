---
name: stashly-e2e-testing
description: 'Load when writing, running or fixing Stashly''s browser tests (Playwright, tests/e2e): seeded users and sign-in, fixtures, teardown and test buckets, visual snapshots, and a red or flaky E2E run in CI.'
metadata:
  clues: >-
    @playwright/test page.{goto,getBy,locator,waitFor,setViewportSize,evaluate,route,on,request,reload,keyboard,mouse}*
    test.{describe,beforeAll,beforeEach,afterAll,step,skip,slow} toBeVisible( toHaveURL( toHaveCount( .evaluate( .evaluateAll(
    E2E_* 'e2e-*@ TEST_USER_ID global{Setup,Teardown}
---

# Stashly E2E Tests (Playwright)

Tests live in `tests/e2e/`. Run against `http://localhost` — **port 80, not 3000** (`baseURL` in `playwright.config.ts`). The dev server is auto-started via `webServer`, which runs `pnpm dev` with `reuseExistingServer: true`, so an already-running dev server is reused rather than replaced.

**One seeded user per worker, one worker by default** (`E2E_WORKERS`, default 1, read by `playwright.config.ts` and `constants.ts`). `constants.ts` derives every id from the worker index (`e2eIds(i)`: worker 0 keeps the original ids, worker `i` swaps the last character for the digit `i`, 9 workers at most), and the named exports (`TEST_USER_ID`, `E2E_ITEM_A_ID`, ...) are the ids of the worker that imports them — Playwright sets `TEST_PARALLEL_INDEX` before it loads a spec, so specs keep importing constants and need no change. `global-setup.ts` seeds one user, drive, quota, session (`session.json` for worker 0, `session-<i>.json` otherwise), bucket and item set per worker, plus the one shared "other" user whose three items per worker are shared with that worker's user only; `fixtures.ts` signs in with `testInfo.parallelIndex`; the teardown deletes all nine possible users and their buckets. **A new spec must take its ids from `constants.ts` and never hardcode one**, and a test title must not contain an id (the runner process lists tests with index 0). Playwright hands whole spec *files* to workers, so a spec file is the unit of parallelism.

**CI runs two workers; the runner size decides.** The private repo got a 2-vCPU `ubuntu-latest`, where two workers plus the dev server saturated it (run 43349413318: 7.3 min test step against 5.4–8.6 on one worker, every test 2–3x slower, five `navigation.spec.ts` tests failed on the 5 s hydration timeout). The public repo gets 4 vCPU / 16 GB (the job logs `nproc`): with `E2E_WORKERS=2` two runs of 93 tests passed in 2.3 and 3.8 min against 4.1–5.4 on one worker (run 43361536353, 13 Nov). Don't raise the count without checking `nproc` and a few runs. Locally `E2E_WORKERS=2` ran all 93 in 3.2 min. Older measurement with one *shared* user: 8 workers → 37 passed, 9 failed (2026-10-23).

**Caching the search-indexing model downloads was tried and reverted** (13 Nov). Each test's fresh context downloads the 149 MB embedding model and the onnxruntime wasm, which cost 10–11 s per thumbnail test on a slow home link. Serving them from disk (a 302 to a local file server; `route.fulfill` of 149 MB killed the tab) saved 23 s of 110 s locally, but in CI the e2e step took 4.1 min without it, 4.4 cold and 5.1 warm: the runner downloads fast and run noise (±1 min) hides any gain. Not worth the files and the CI cache step.

Commands: `pnpm test:e2e` (requires dev server) and `pnpm test:e2e:ui` (Playwright UI).

## Visual snapshots (`visual.spec.ts`)

Ten targets (Home, Search, the Ctrl+K dialog, Gallery, Viewer, the Favorites/Pinned/Shares empty states, the toolbar, the header's upload counts) at 375, 390 and 1440 px, light and dark: 30 tests, 60 images, `threshold` 0.05 (`playwright.config.ts`).

- **Two users of its own** (`helpers/visual-seed.ts`): one with fixed ids, names and dates, one empty. Other specs change the worker users' pages. Don't add data to these two from another spec.
- **Nothing leaves localhost**: storage images are answered with one flat PNG, model downloads and analytics are aborted. The upload counts are held still by refusing one request and never answering the others.
- **Anything that moves with the calendar is made invisible** (Home's greeting line, the file panel's Modified and Last opened rows), not masked: a mask is as wide as the text. Everything else is dated in January 2025, and `openedAt`/`updatedAt` are reset before each load.
- **Baselines are CI's Linux images** (`*-chromium-linux.png`, tracked). To accept an intended change, copy the `actual` image from the failed run's report over the baseline, after looking at it. A Windows machine can't make them.
- **Local before/after**: on unchanged code run `pnpm test:e2e visual --update-snapshots` (the `*-win32.png` files are git-ignored), change, run `pnpm test:e2e visual`.
- A new or renamed target has no Linux baseline: the CI run fails, writes it into the `playwright-report` artifact under `tests/e2e/visual.spec.ts-snapshots/`, and you commit it from there.

## When a run is red: `e2e-medic`

The `.claude/agents/e2e-medic.md` agent takes a CI run id, reads the report (Pages for runs on main, the artifact for pull requests) with `node .claude/scripts/e2e-report.mjs <dir|URL> <out>`, and classifies each failure as REAL REGRESSION, INTENDED UI CHANGE or FLAKE. **There is no quarantine**: a failure that can't be fixed stays failing and gets a task.

## The Stop hook

`.claude/hooks/e2e-affected-gate.mjs` runs, when Claude finishes, the specs affected by the files that session edited (the path rules are at the top of the file: extend them with a new area), and refuses to finish if they fail. It blocks once, runs specs only in the main checkout against the server already on :80, takes a lock, and compares visual snapshots only where local baselines exist. It writes to the dev DB and Tigris like any E2E run. `.claude/hooks/staged-build-check.mjs` typechecks **the index** (exported beside the repo, about 40 s; `--now --build` also builds it, 10 min here, so CI covers the build) before `git commit`, so `git add … && git commit` in one command is refused: stage, then commit. Hooks load at session start.

## In CI

The `e2e` job in `.github/workflows/ci.yml` runs every spec on every push (tech-debt item 20): the **production build** (`pnpm build`, then `pnpm start` on port 80; `playwright.config.ts` picks it when `CI` is set, and the runner allows port 80 with `ip_unprivileged_port_start=80`), its own throwaway pgvector Postgres with `migrate deploy` plus one `free` storage-plan row, Chromium, two workers (`E2E_WORKERS: 2`). Storage is **real Tigris**, with the keys in the repository secrets `AWS_ACCESS_KEY` / `AWS_SECRET_KEY`: `createUserBucket` calls Tigris's own bucket-settings API, so MinIO or another S3 stand-in can't replace it. The HTML report and failed tests' traces are uploaded as the `playwright-report` artifact, pass or fail. 65 passed in 4.1–6.3 min on 1 Nov. Why prod: a page load is 64 requests / 0.6 MB instead of the dev server's 287 / 26.5 MB, and the e2e step took 1.8 min twice against 2.7 and 3.4 (13 Nov, same branch, 94 tests incl. a temporary measure spec); the build adds 18–23 s. Median `goto` (DOMContentLoaded) is not faster on prod (~300–440 ms vs ~170–250); the gain is 4x fewer requests per fresh context. Local runs keep the dev server. A spec that needs a new environment variable needs it in that job too.

**Opening the report from the run summary (14 Nov).** The e2e job writes pass/fail counts to the summary (json reporter, `PLAYWRIGHT_JSON_OUTPUT_FILE`). A separate `e2e-report` job (pushes to main only, so the write token never reaches test code) downloads the artifact and commits it to **GitHub Pages**: one orphan commit on `gh-pages` holding `e2e/<run_id>/` for the last 14 days (lease-guarded retry against parallel runs), served by the `e2e-report-deploy` job, which deploys the branch's current tree with `actions/deploy-pages` because Pages is set to deploy from Actions. The branch root also holds a copy of the newest report, because a Pages site with nothing at its root answers 404: that is what broke the run page's environment link in the first subfolder layout, and from 15 Nov to 1 Dec reports were published to the root only, so older runs' reports were lost. The run's own link (`/e2e/<run_id>/`) is written by the deploy job, and set as its environment URL, only after it answers 200. A private Tigris bucket with presigned links was tried and dropped by the owner (a presigned link signs only `index.html`, so a failed run's traces beside it wouldn't load). Pages is public: the reports hold seeded data, but a failure trace also records the CI user's session cookie (throwaway database) and the 2-hour presigned thumbnail URLs it loaded.

## Structure

| File | Purpose |
|------|---------|
| `global-setup.ts` | Seeds the users and sessions into the DB, writes `tests/e2e/.auth/session.json` (`session-<i>.json` for further workers) |
| `global-teardown.ts` | Cleanup after all tests |
| `fixtures.ts` | Exports an authenticated `test` fixture (loads session cookie from `.auth/`) |
| `pages/*.page.ts` | Page Object Models: `auth`, `layout`, `stash`, `upload` |
| `helpers/` | Shared spec helpers: `quota.ts`, `thumbnail-machine.ts`, `visual-seed.ts`, `session.ts` (writes a signed-in browser state) |
| `e2e-bucket.ts` | Gives the seeded E2E user a real S3 bucket on first run (`createUserBucket`, same as onboarding); later runs just `HeadBucket` it. Also `deleteTestBucket`, the one way tests delete a bucket |
| `constants.ts` | Shared test constants |
| `auth.spec.ts` | Unauthenticated flows (sign-in, redirects) |
| `navigation.spec.ts` | Authenticated navigation flows |
| `upload.spec.ts` | Upload flow: filing, a row that lands after the reload debounce, server-side quota charge, read-only `/api/quota` |
| `favorites.spec.ts` | Favorites: menu toggle on/off, list, duplicate rows, double favorite, bulk, not-favorited no-op, access control (shared / unshared / revoked / unknown id), 400 on malformed input, signed-out redirect (plus `favorites-debug.spec.ts`, a debugging scratch spec) |
| `pinned.spec.ts` | Pinned items flow |
| `search.spec.ts` | Search flow |
| `image-caption.spec.ts` | Image captions from the save on (headless Chromium has no WebGPU, so the caption is posted as `caption.machine` posts it): description written once and never replaced, keyword search shows "§ AI description", the file page shows it. `global-setup.ts` clears the gallery images' description and index every run |
| `thumbnail-machine.spec.ts` | Thumbnail stages for uploaded files (14 pass) |
| `bucket-repair.spec.ts` | Sign-in bucket repair against real Tigris: a deleted bucket recreated with its rows moved, a losing race drops its duplicate bucket, the real OAuth after-hook (called with a `/callback/github` context) rewrites the session cookie with the new bucket and skips a brand-new account, and a browser PUT lands in the new bucket (CORS). Uses throwaway users and buckets, cleaned in `afterAll` |
| `gallery-sway.spec.ts` | The Gallery page's (`/stash/images`) depth sway: puts a real `depth/{id}.png` + `depth/{id}.webp` (made in the browser) in the E2E bucket for one gallery image, then checks only that tile gets a sway canvas, it fades in from one sway worker and its pixels move; reduced motion makes no canvas and no worker. Removes the two objects in `afterAll`. Headless Chromium draws it (software WebGL in the worker). A third test uploads a real picture byte for byte through the New panel (`UploadPage.dropFilesFromDisk`), saves its depth map through `/api/depth-map/:id?intent=presign` and checks it sways. Its fixtures in `tests/e2e/assets/parallax/` are vector scenes drawn for the test (`.svg` source, `.jpg` render) with the depth map and colour copy Depth Anything V3 made from each on a WebGPU machine (6 Dec 2026): CI has no WebGPU to run the model |
| `echo-player.spec.ts` | Echo's player card on Markdown and PDF: minimize with the audio playing on, one card height, off the stage toolbar, the document's end readable, reachable on a short screen, open again on the next file. Real uploads; the narration is silent Opus plus metadata PUT through `/api/narration/:itemId?intent=presign`, because CI has no WebGPU |
| `video-mobile.spec.ts` | A video's page used by touch at 390x844, 375x667 and 844x390: every control at least 44 px, on screen and uncovered; seek, mute, repeat, fullscreen, the details-panel button last in the bar; a tap on the picture never pauses; Details opens only when asked; Trash leaves for the folder. Makes its own touch context (the shared fixture has none). Clips and their licence: `tests/e2e/assets/video/` |
| `header-responsive.spec.ts` | The app header at 375/768/1024/1280px: no sideways scroll, no header control off screen or overlapping another (clipped controls measured as clipped), on a phone the search field opens filter and sort, and the layout switch stays in the header. Sets the viewport per test with `page.setViewportSize` |
| `gallery.spec.ts` | The Gallery page: layouts, date groups, gap, selection and its header actions, download, trash, search |
| `gallery-many-files.spec.ts` | The gallery with 1,000 photos and videos: 50 at a time, thumbnails only for tiles near the screen |
| `search-permalink.spec.ts` | A search result opens the file at the hit it shows (code and Markdown) |
| `settings.spec.ts` | The six settings sections, and the AI & privacy page |
| `earmark.spec.ts` | Sound search with the real model on real clips |
| `tripwire.spec.ts`, `tripwire-rescan.spec.ts` | The sensitive-data check in the share dialog, and when it scans again |
| `move-origins.spec.ts` | One move from three folders records the folder each file left: real uploads (PDF, JPEG, WebM), read back from `/api/activities` |
| `lost-connection.spec.ts` | A request that gets no reply keeps the page and offers "Try again" (the connection is really cut) |
| `empty-state-shift.spec.ts` | An empty page's title doesn't move on hydration |
| `ui-debt.spec.ts` | Controls that looked finished and weren't: list view in a folder, Favorites and Pinned; card and row controls and the side margins on a touch phone; Move and Add to collection on the file page; a PDF thumbnail showing the top of its page; a card menu's Preview and Download; the parts hidden until they are connected; a plan and its usage in the same units; Markdown, notifications, Move and Invitations fitting a 390 px phone |
| `share-link.spec.ts` | Opening a share link as a visitor with no session: a real folder with eight file kinds shown and downloaded, nothing outside it, the password form, and sign-in that comes back to the link |
| `shared-folder.spec.ts` | A folder shared between two accounts, the guest a new account made per test: invite and accept, open and upload, what an editor and a viewer are offered, removal, leaving with a copy |
| `ai-roadmap.spec.ts` | The `/stash/ai/roadmap` page |

## Prerequisites

- `.env` must have `DATABASE_URL` and `BETTER_AUTH_SECRET`
- A `free` storage plan must exist in the DB. **Never run `prisma db seed` for it on a database with data: it empties every table first.** Add that one row the way CI does (`Seed the free storage plan` in `ci.yml`)

## Seeded users

`global-setup.ts` seeds one E2E user per worker and one shared **second user** (`OTHER_USER_*` in `constants.ts`) who owns three items per worker: one never shared, one shared with that worker's user for reading, and one shared and then revoked (a `Permission` with `deletedAt`). Use them for access-control cases; `global-teardown.ts` deletes every seeded user, the two visual ones included, which cascades to their items and grants.

## Auth approach

`global-setup.ts` creates a real DB session and writes a signed `better-auth.session_token` cookie to `tests/e2e/.auth/session.json`. Authenticated specs import `test` from `fixtures.ts`; unauthenticated specs import directly from `@playwright/test`.

The `.auth/` directory and Playwright output dirs (`playwright-report/`, `test-results/`) are git-ignored.

## Gotchas

From `bcb227d`, where `thumbnail-machine.spec.ts` had been red for three reasons, none of them the pipeline. Suspect setup before product code:

- **Uploads failing with `NoSuchBucket` at `createMultipartUpload`** mean the E2E user has no real bucket — the seeded user never goes through onboarding. `e2e-bucket.ts` fixes it; don't reintroduce a hardcoded bucket name.
- **Thumbnails are made only for cards on screen.** Uploading into the stash home page doesn't guarantee the new card is visible, so the thumbnail never starts. Give each upload test its own empty folder.
- **Don't assert `?v=N` suffixes.** Signed thumbnail URLs carry the stage in the signed response filename (`<id>-s2.webp`, `thumbnail-actions.ts`), not a query suffix.
- **Stage 3 needs no WebGPU.** It is native face detection, else a geometric centre crop to 512×512 (`app/workers/thumbnail.ai.ts`; the ViT pass is commented out), so it runs for every image in headless Chromium too. Headless Chromium exposes `navigator.gpu` but `requestAdapter()` returns null — don't gate on either.
- **Stage 3 overwrites the stage-2 object under the same key.** Reading `stage === 2` and then fetching the object races it. Call `waitForIdle` before comparing a reported size to the fetched bytes.
- **Seeded state is reset once per run, not per test.** Specs that toggle a seeded item (favorite, pin) need a separate untouched item for their list test (`E2E_ITEM_C`, `E2E_PIN_ITEM_C`), and `--repeat-each` is meaningless for them — repeat with separate runs.
- **Menu lookups need `exact: true`.** `getByRole('menuitem', { name: 'Favorite' })` also matches *Unfavorite* (and `Pin` matches *Unpin*), which silently does the opposite action.
- **Don't type or click before hydration.** `fill()` on a server-rendered controlled input is undone when React hydrates (it resets to the URL's state), and a click on a server-rendered Radix control does nothing. It only bites when the dev server is slow, so it looks flaky. Retry the action until its effect is observable — `search.spec.ts`'s `typeQuery` fills until `?query=` reaches the URL; the semantic toggle clicks until the radio is checked.
- **With the upload panel open, file names are inside `<main>`.** `dropFiles` opens the panel, and `expectCardInGrid` matches any text in `<main>`, so before a reload it passes on the panel's list alone. It proves a filed row only after a reload (which empties the panel). To assert the grid without one, locate `[data-slot="item-card"]` filtered by the name, as `upload.spec.ts`'s late-rows test does. Its first version passed against the bug it was written for.
- **Hold a request with `page.route`** to reproduce a timing bug: `upload.spec.ts` delays every `create_upload_item` (`request.postData()` carries the intent) past the runner's 700 ms debounce.
- **A metadata save doesn't prove indexing ran.** Since `51ca00d` (tech-debt item 40) a file with nothing to save (a `.bin`, a zip) ends in `indexed` without posting `save_media_metadata`. Read the run's final state from the probe's `indexingLastState` (`helpers/thumbnail-machine.ts`), which follows each run from the queue's `running` map.
- **A page that rewrites its own URL races your click.** `LayoutMenu` writes `?layout=grid` into a clean URL in an effect after hydration, as a navigation of its own. A sidebar click before that is replaced by it, and the page stays on `/stash?layout=grid` (1–3 of `navigation.spec.ts`'s tests failed per full run until 1 Nov; the trace showed no request for the clicked page at all). Wait for the rewrite first: `navigation.spec.ts`'s `gotoStashHome` does `toHaveURL(/[?&]layout=grid/)`, or open the URL with `?layout=grid` already in it.
- **The teardown deletes the bucket of every user it deletes** (`e2eBuckets` and `deleteE2eUsers` in `global-teardown.ts` share one email list), never the placeholder `default-bucket`. The visual users are seeded without a bucket, but the server makes them a real one when their page opens (`withOnboardingFields` runs onboarding again). Until 25 Dec 2026 the teardown deleted their rows and not their buckets: two left behind per full run, about 237 in 24 days. A new seeded user goes in that list.
- **A row goes only after its bucket.** The row is the only thing that names the bucket, so a user whose bucket couldn't be deleted is kept for the next run. `deleteTestBucket` (`e2e-bucket.ts`) retries up to 5 times: Tigris can answer `BucketNotEmpty` right after the bucket was emptied. It logs a failure and never throws. Only a 404 means "no bucket": a 403 from a rotated key was once read that way and two buckets were lost (run 43670405259).
- **CI's buckets are named after their run**: `stashlyci-r{run id}a{attempt}-{user}-{random}`, from the e2e job's `BUCKET_PREFIX` (`bucketPrefix` in `app/utils/ci-buckets.ts`). The server inherits it, so buckets that onboarding makes carry it too. Every other bucket, a local run's included, starts with `stashly-`. The variable is ignored where `CI` isn't set; never set it for the preview or production.
- **A cancelled run never reaches the teardown** (25 of 25 from 1 Nov to 24 Dec 2026). CI's `e2e-buckets` job runs after `e2e` whatever became of it (`scripts/sweep-ci-buckets.ts`): it deletes the run's buckets, every attempt's, and fails with a count when one is still there. It first makes a bucket of its own and waits until the listing shows it, so "0 left" means something. What it may delete is decided in `app/utils/ci-buckets.ts`: only names with the CI prefix, never one containing `gvili`, `poshil` or `contrib`. Read the log line `[ci-buckets] run <id>: the tests left N, M still there after the sweep`: on a finished run N should be 0, or the teardown missed one.
- **The scheduled sweep only lists** (`.github/workflows/sweep-ci-buckets.yml`, every 6 hours, main only): CI buckets over 6 hours old, which only a lost runner or a failed `e2e-buckets` leaves. It deletes nothing and turns red when it finds any, until the owner sets the repository variable `SWEEP_CI_BUCKETS` to `apply`. It never matches a `stashly-` bucket, so older leftovers and local runs' are not its job.
- **Search has no input of its own.** It searches through the header's search-and-refine dialog (`getByRole('dialog', { name: 'Search' })`, its `searchbox` named "Search"), which writes the `query` URL param, not `q`; open it from the header button named `/^Search/` and retry until it shows (`search.spec.ts`'s `openSearch`). Find the dialog **by name**: on a phone the sidebar sheet is a `dialog` too. Results are `FileCardDetail` cards (`[data-slot="item-card"]`) that open on click; they have no link role, and they paint behind the dialog, so press Escape before clicking one.
