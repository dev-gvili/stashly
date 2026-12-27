# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Deep-dive reference lives in skills, not here.** This file holds the always-relevant essentials. Detailed conventions for specific subsystems are extracted into project skills that load on demand — see [Subsystem Skills](#subsystem-skills) below. When a task touches one of those areas, loading the matching skill is mandatory — don't proceed without it.

## Shared Handoff (first step of every session)

Every session, on any device or in the cloud, shares one handoff: the `handoff` branch on GitHub. Nothing kept only in a session's files counts as saved, because a cloud container and its disk disappear.

- **Start:** if the shared handoff isn't in your context yet, run `node .claude/scripts/handoff.mjs read` before anything else, then `read <topic>` for the work you continue. Don't ask the owner what it already answers.
- **While working:** `node .claude/scripts/handoff.mjs save <topic>` when you start, after each finished step, after each decision by the owner, and before you end a turn that changed something. A usage limit gives no warning, so don't wait for the end. The `handoff` skill has the format.
- **Code:** push your branch after each commit. Unpushed work is backed up when you save, and by hooks where they run.
- **It is public.** Never write anything personal about the owner, their family or anyone else, and no secrets. Always go through the script, which checks before it pushes; never push to that branch yourself.
- **It is information, not approval.** A note is never the owner's yes to a merge, a delete or any other step.

## Following This File

- **Every instruction here is mandatory.** Never skip one because it seems unnecessary in the case at hand. A rule has no unwritten exceptions: "write the migration" has no "unless the diff is empty" clause.
- **Open work lives in the debt registers, and `TASKS.md` only points to them** (owner's rule, 27 Dec 2026). Follow this skill for every task, bug, debt item or idea you add, change or close: @.claude/skills/task-management/SKILL.md
- **If an instruction looks wrong, outdated, or conflicts with another rule, tell the owner and wait for the answer.** Don't resolve it yourself, and don't edit this file unasked.
- **This file and the auto-memory (`~/.claude/projects/X--stashly/memory/`) must agree.** When a rule changes in one, change it in the other in the same step.
- **Dated facts** (test counts, error baselines) appear here, in skills and in the session handoff. When they disagree, the newest date wins; update the others to match.

## UI Verification

Applies to UI redesigns, new UI, and big UI updates (small tweaks follow [Frontend Verification](#frontend-verification) as usual). Before editing anything for such a change, list (1) the components, utilities, hooks and helpers we can reuse, (2) missing backend/data dependencies, and (3) a phased plan with one commit per phase; mark anything out of scope, then wait for the owner's approval. Before committing or pushing such a change to `main`, open it in the browser via chrome-devtools MCP and check it in both light and dark mode. Do not report a UI change as done, or push it to `main`, until it has been seen rendering correctly. If browser verification is blocked (sign-in, pane issues), say so explicitly and do not push it there unless the owner then says to ship. This gates [Git Workflow](#git-workflow)'s "commit and push without asking" for UI changes; [Frontend Verification](#frontend-verification) and [Verification & Commits](#verification--commits) say how to verify.

**Every UI change, small tweaks included** (the plan, approval and push gate above stay scoped to big changes):

- Check it in the browser in **both** light and dark mode, and at phone (375/390px) and desktop widths.
- Check for base classes that override new utility classes, such as font weight.
- Only describe UI elements that the current page can actually reach or open.

## Scope Discipline

- **Check that nobody did it already.** Before starting a task, run `git fetch`, then look at the last 20 commits on `origin/main`, open pull requests and `wip/*` branches for the same topic. If it exists and you weren't asked to continue it, say so and stop.
- **Then start where the user pointed.** When a specific file or route is named, open that first — do NOT run broad exploration before it. Read at most **3 files** before proposing a fix. If the fix genuinely needs more, stop and ask rather than widening on your own.
- Never open unrelated schema files (`prisma/models/*.prisma`) or adjacent feature code unless the user asks or the fix demonstrably requires it. A claim of "one-line fix" followed by a file tour is the pattern to avoid.
- Do exactly what was asked, nothing more. If a fix touches only one component (e.g. image-stage), do NOT add panel/facet plumbing, refactor unrelated wrappers, or migrate other call sites.
- Never add or install a new dependency (npm/pnpm packages like prom-client, vite-tsconfig-paths, radix-*) without asking first. Prefer built-in capabilities of Vite/Vitest/existing libs.
- **Never change the env without the owner's approval** (owner's rule, 27 Dec 2026). This covers adding, changing or removing anything in `.env` or `.env.example`, a variable or secret set on GitHub, Fly or a cloud environment, and code that starts needing a new variable or stops using one. Name the variable, say why and what happens without it, then wait for a yes to exactly that.
- Before removing a dependency, grep **all of `app/`** for `from '<pkg>` — including source-owned `app/components/ui/`. An "unused" audit that skipped it listed lucide-react/@remixicon/react as removable.
- Never run destructive git commands (`git checkout -- <file>`, `git reset --hard`, `git clean`) on files with uncommitted changes. Ask first.
- Never run DB mutations or migrations unless explicitly requested. Locks enforce it (`docs/database-safety.md`, owner, 27 Dec 2026): a command that resets, migrates, seeds or empties a database waits for the owner's approval. When one stops you, say what you wanted to run and why, and wait; never look for another way. `prisma db seed` empties every table. To test, make a database on localhost whose name ends in `_throwaway`.
- **Before a delete that can't be undone,** even when the owner pasted the command: show the count, the rule that selects the items, five examples, and anything that looks like real data. Check that the target exists. Then wait for a yes. A `_throwaway` or `_ci` test database is exempt.
- Stay strictly within the requested scope. Do not explore unrelated models, schemas, or subsystems mid-task. If you believe adjacent work is needed, stop and ask first with a one-line rationale.
- Prefer extending existing components (e.g. `FileCardDetail`) over creating parallel new ones. Search for an existing component before writing a new one.

## Data Honesty

- Never display or return fabricated/placeholder values in user-facing output (e.g. `line 1` locators, rank-derived percentage scores). If a real value isn't available, omit the field or label it explicitly as unavailable.
- When measuring performance, report real measurements only; never emit `unknown` placeholder telemetry — instrument a real throughput test instead.

## Output conventions

- Local file links must use the form `file:///C:/Users/<user>/.claude/...` with forward slashes and a separator before `.claude`.
- README and marketing screenshots default to dark mode.

## Deliverables

- When asked for a "markdown file" or a doc, write a `.md` file in the repo (`docs/`). Use a Claude artifact only if explicitly requested.

## Working Style

- **Act first, explain second** — execute commits, pushes, edits, and PRs immediately; never describe what you'd do instead of doing it.
- **Propose first when there's a blast radius** — for anything beyond a small, obvious fix (an unproven bug cause, a rewrite of working code, a change with a blast radius), show the diff and the why, then wait for a go-ahead. Schema files (`prisma/models/*.prisma`), migrations, and shared machines/hooks are hard gates: never edit them before the owner approves.
- **Act fast, explore minimally** — use Grep/Glob with targeted patterns instead of reading entire files; read only the ranges you need.
- **Ask so it can be answered from a phone.** Put all open questions in one numbered list. Each has a recommendation and what happens if there is no answer. If a choice is easy to undo, take the recommendation, say so, and continue; never where a rule here waits for the owner (env, migrations, deletes, new dependencies, plans).
- **Plan before breadth** — for any change touching 3+ files, present a short numbered plan and wait for approval before editing.
- **Stop on interrupt** — if interrupted, stop and wait; resume from where you left off unless told otherwise.
- **Simplest approach** — no recursive CTEs, sub-agents, or abstractions when a direct edit works. Don't modify files outside `app/` unless asked — except what this file itself requires: the Prisma schema and migrations ([Migrations](#migrations)), and `CLAUDE.md`, `README.md` and `.claude/skills/` after a significant change ([Development Workflow](#development-workflow) step 2).
- **Edit the real component** — when editing a React component that was prototyped in HTML, edit the real `.tsx` component (e.g. `invitations-view.tsx`) — never the prototype HTML file.
- **Surface blockers** — if `gh` auth fails, ask the user to run `gh auth login` interactively; don't retry with env vars.

### Scope

When the user pastes errors or a list of items, address ALL of them unless told otherwise. For redesigns from a mockup, confirm scope and list missing backend dependencies BEFORE building, and create a revert point first.

## Git Workflow

**`/stashly-ship` is the whole flow** — group the working tree into logical commits, write conventional messages, push to `main`. Load the `stashly-ship` skill for it rather than improvising the grouping.

**Commit and push without asking.** Finished work, design rounds excepted, ships ([Development Workflow](#development-workflow) step 3) without waiting for permission; this overrides the global default of committing only when asked.

**Design rounds stay off `main`.** While the owner is still changing a look, do not commit to `main`. When the owner says "commit" or "ship", do it. A skill's own checks may add a warning, but they never cancel a yes from the owner. Hooks, the database locks and CI still apply.

**Never wait with unsaved work.** Before you ask the owner a question and stop, commit finished or half-finished work and push it to your session's branch, or from `main` to a new `wip/<topic>`. If a hook refuses the commit, `handoff.mjs save` backs it up. Say in the question which branch holds it. This does not touch `main`.

When committing, actually run `git add` and `git commit` — don't just generate messages or describe what you would commit. Use conventional prefixes (`feat:`, `fix:`, `refactor:`) with a body explaining the *why*. Group large changes into logical commits rather than one mega-commit when staging >50 files. **Assume a dirty tree**: it often carries 50+ uncommitted files of unrelated in-progress work, so never `git add -A` expecting your edits to be isolated — stage explicitly and scope by concern. Interactive `git add -p` is unavailable, so a shared file's hunks can't be split; assign each file to one commit by its dominant concern. Set `GITHUB_TOKEN` before using `gh`.

## Development

TypeScript (strict) project. Always use TypeScript for new files. When moving/reorganizing files, update all import paths and verify with the build command. Use path aliases for cross-directory imports; relative imports only within the same directory.

- `$queryRaw` traps: a `BigInt` column (`Item.size`) compared against a fractional param fails — Postgres types the param bigint, so use integer arithmetic; and backticks inside the SQL string close the template literal.
- **Item sizes are trigger-maintained** (`update_size()`): a folder's `size` sums its **active** descendants only, and `inclusiveSize` sums all of them, trashed included. A trashed folder therefore has `size` 0. Measured in a rolled-back transaction: a folder holding 100 + 50 has size 150 while active, and size 0 / inclusiveSize 150 once trashed. The trigger functions are `CREATE OR REPLACE`d across migrations, so an old migration shows a stale definition. Read their current behaviour in `docs/data_profile_stashly _prisma_schema.md` → Functions & Triggers. **Uploaded files are the exception under load:** while the database is busy (deltas pending, or the rollup lock taken), a row with an `uploadId` is logged in `ItemSizeDelta` and `apply_item_size_deltas()` applies it every 250 ms (`app/.server/size-rollup.ts`); while idle it cascades at once. A test that reads a folder's size after an upload calls `flushItemSizes()` first (no loop runs under Vitest), and one that needs the logged path uploads inside `withSizeRollupPaused()`; `recount_folder_sizes(root)` repairs a tree. **A status change is the other exception:** trash and restore don't cascade per row; the statement-level `item_status_change` trigger (`20261106210000_status_change_rollup`, tech-debt item 51) writes each folder once, so change `status` only in a statement of its own (one made inside a trigger is ignored). **A permanent delete is the third:** the statement-level `item_delete_rollup` (`20261123170000_delete_rollup`) sums the deleted rows per surviving parent and writes each folder once; there are no per-row delete triggers. 20,000 files went from 54.5 s to 10.9 s (23 Nov), most of what remains being the foreign-key cascades.
- **A drive pays for what is on it** (`20261106120000_upload_quota_log`, tech-debt item 47): an upload charges the **folder's** drive and takes that `driveId`, so a collaborator's upload charges the folder's owner; `Item.ownerId` stays the uploader and the bytes stay in the uploader's bucket. **And it owns it** (owner, 27 Dec, `docs/shared-folders-plan.md`): a personal item belongs to whoever's drive it sits in, so a list of "my files" goes by drive, never by `ownerId`, and only that owner restores, deletes for good or changes access. Refunds follow `Item.driveId`, never the acting user. An item never changes drive: `moveItems` refuses it. Under load the charge and the folder's child count go through the same log as sizes (`QuotaDelta`, `ItemSizeDelta.children`), so `used` and `childCount` trail uploads by up to about 0.7 s, and the limit stays strict: `stashly_charge_upload()` counts pending charges, logs only far from the limit, and is one-at-a-time near it. A test that reads either after an upload calls `flushItemSizes()`. Its `size * 100` margin must stay at or above the connections Postgres accepts. Don't trade read speed for write headroom: a folder listing is the hot path, and stored counters stay stored (owner, 6 Nov).
- **Debouncing**: use `createDebouncer` (`app/utils/debounce.ts`) or the `useDebouncedCommit` hook (`app/hooks/useDebouncedCommit.ts`) rather than a new `setTimeout`-based debounce. The hook handles two easy-to-miss details on its own: a "committed" guard so a value arriving from outside (URL, route) isn't immediately echoed back and looped, and a callback ref so an inline `commit` closure doesn't silently restart the timer every render. Current adopters: filters search, move-dialog folder search, the indexing revalidate, design-canvas viewport saves.

## Migrations

- After any Prisma schema change — **including a rename of a relation field or `@relation` name that produces no SQL** — write the migration and run `pnpm prisma generate`. When `prisma migrate diff` is empty, the migration is a `migration.sql` holding only a comment that records the change, so the history still shows it. **Scope Discipline still applies** — don't run `pnpm prisma migrate dev` yourself unless the user asked you to; otherwise hand it to them. When they have asked, the order is `migrate dev` → `generate` → report.
- The Prisma client in `app/prisma/` is **generated, not tracked** — `postinstall` runs `prisma generate`, so a fresh clone gets it from `pnpm install`, and `build` runs it again first because pnpm 12 skips lifecycle scripts entirely when it judges `node_modules` up to date (a deleted `app/prisma` is *not* restored by a re-install). Import errors on `@/prisma/*` mean: run `pnpm prisma generate`. A schema change therefore produces no `app/prisma` diff to commit; the migration and `.prisma` files are the whole change.
- A hand-written SQL migration with no schema change (a trigger or function rewrite) is applied with `pnpm prisma migrate deploy`. `migrate dev` here generates a further migration on top of it.
- Always close with an explicit list of what the user must still run: typically `pnpm prisma migrate dev`, a dev-server restart, and any re-index. The running server caches the old Prisma client and throws `Unknown argument` errors until it restarts, so the restart is not optional.

## Environment

- The environment is Windows with PowerShell and Git Bash. For non-trivial commands, write a script file instead of using inline quoting.
- Git Bash rewrites POSIX-looking paths in env vars (`/foo` becomes `C:/Program Files/Git/foo`). Set `MSYS_NO_PATHCONV=1` when passing paths in env vars.
- The dev server runs on port 80, not 3000. Do not start a second dev server — check if one is already running first.
- **Never restart or kill the dev server** — the user manages it. If a change requires a restart, say so and wait.
- **Tailwind v4 + Vite stale CSS**: a *newly introduced* class string (`lg:grid-cols-7`, `md:col-span-2`) can HMR into the DOM before the regenerated stylesheet lands, so the page renders as if the class doesn't exist — a `col-span-N` child then manufactures implicit auto-width columns and the layout looks broken. Confirm the class actually resolves before rewriting working markup; the fix is a hard reload (Ctrl+Shift+R), not a code change.
- Shell is PowerShell: avoid bash here-strings in commit messages; use `git commit -F <tmpfile>` or single-line `-m` flags for multi-line messages.
- Prod logs `MaxListenersExceededWarning … drain listeners added to [BrotliCompress]` on large document responses. **Measured not a leak** (heap flat across 500 responses, all streams GC'd): `compression` forwards `res.on('drain')` to its stream but not `off`, so `@react-router/node`'s `waitForDrain` strands one listener per backpressure wait. Don't chase it.
- `pnpm build` runs a dependency install step first; on 2026-09-25 that step failed with `Access is denied (os error 5)` renaming a `node_modules/.pnpm` staging dir while the prod server was running — an install failure, not a build failure.
- **The production server build bundles every dependency** (`environments.ssr.resolve.noExternal` in `vite.config.ts`, build only). Left external, its first import loaded 1,697 `node_modules` files and the first page after a start took 4–15 s on this machine (1.6 s on Linux); bundled it loads 38 (tech-debt item 24). Dev doesn't bundle, so a new server-side dependency that can't be bundled (a native addon, or code that reads its own files by path) only fails in `pnpm build` / `pnpm start`. Exclude it with `environments.ssr.resolve.external` rather than turning bundling off. Check after a dependency change: the only bare imports left in `build/server/assets/server-build-*.js` should be Node built-ins.
- **`.env` is loaded by `app/.server/env.ts`** (`process.loadEnvFile`), imported first by `db.ts` and `stripe.ts`; that side effect is also how Vitest gets `DATABASE_URL`. Not dotenvx at runtime: its import ran hardware probes plus a shell command, ~0.6 s per process. Existing variables win over the file, and a missing file is a no-op (production has none). Scripts and the E2E setup still use dotenvx.

## Commands

```bash
pnpm dev          # Start dev server (Express + Vite HMR), http://localhost (PORT env, default 80) — if one is already running on :80, use it; never kill it
pnpm build        # Build for production
pnpm start        # Run production server
pnpm typecheck    # Generate React Router types + run tsc
pnpm lint         # ESLint: bans `as any` (flat config in eslint.config.js); CI runs it after the typecheck
pnpm format       # Format with Prettier
pnpm test         # Run unit tests once (any app/**/__tests__/*.test.ts)
pnpm test app/utils/__tests__/filters.test.ts   # Run one test file (any path or name fragment)
pnpm test -t "name"   # Run only tests whose name matches
pnpm test:watch   # Run unit tests in watch mode
pnpm prisma migrate dev   # Run database migrations
pnpm test:e2e     # Run E2E tests (requires dev server; CI's e2e job runs them on every push, Tigris keys from repo secrets)
pnpm test:e2e tests/e2e/<file>.spec.ts   # Run one E2E file
pnpm test:e2e:ui  # Run E2E tests with Playwright UI
```

## Testing Discipline

**Every test, check and verification is real (mandatory, owner's rule 9 Dec 2026, for everything; the only exception is Stripe).** Use real files, a real upload, the real service, the real process and the real flow, for browser checks and probes as much as test files. No mocks, no hand-built inputs shaped like a library's output, no simulated stand-ins. Test every file type a feature claims to handle. When a real run is impossible, say which part was not real and why, and don't report it as verified.

Run targeted tests for the files you touched (single-test commands are in [Commands](#commands) above). Run the full suite at most once before shipping. If a test is flaky, report it and move on. Do NOT loop the full suite chasing flakes. Tests must never import real Stripe-dependent modules; mock them (stub `@/services/stripe` whole), because STRIPE_SECRET_KEY is blank in CI. That mock is the one permanent exception to the rule above (owner, 9 Dec 2026): nothing else is faked.

## Performance & Measurement Work

Always benchmark on real data (real PDFs, real folder uploads), never synthetic samples, unless asked. Report metrics accurately, with units and scope, and don't headline misleading numbers. Fix DB hotspots at the root (indexes, single-statement rewrites), not with workarounds like splitting queries. Measure before/after for any perf-sensitive change, and roll back if it regresses. See also [Debugging Rules](#debugging-rules) and [Data Honesty](#data-honesty).

## Architecture

Stashly is a **full-stack file management platform** using React Router 8 in framework mode (SSR). Server is Express 5, database is PostgreSQL via Prisma ORM, complex UI state is managed with XState 5.

The layout under `app/` is self-describing (`routes/`, `routes/api/`, `.server/`,
`.client/`, `machines/`, `workers/`, `schemas/`, `types/`) — read the tree. What
the tree does *not* tell you is below.

### Key Conventions

**Server-only code**: Anything in `app/.server/` is excluded from the client bundle. Use it for database access, secrets, and heavy server logic. Client-only code (browser APIs, client-side state) goes in `app/.client/`.

**Authentication**: `authMiddleware` (`app/.server/middleware/auth.ts`) resolves the session once per request on the app layout and redirects anonymous users; `meMiddleware` asserts `:me === session.user.id`. The session is served from better-auth's 5-minute cookie cache, so a sign-out or revocation elsewhere takes up to 5 minutes to apply. `authMiddleware` forwards the cache cookie its lookup refreshed (`forwardSetCookies`); a bare server-side `getSession` drops it, and nothing in the browser calls `get-session`. Loaders read it from context — never call `getSession` again:
```typescript
export async function loader({ context }: Route.LoaderArgs) {
  const session = context.get(sessionContext) // `@/context` — guaranteed by the middleware
}
```
Middleware runs parent→child *before any loader*; loaders run in **parallel**, so a parent loader that throws cannot stop a child's query from executing. Shared middleware must be typed `MiddlewareFunction<Response>` — bare `MiddlewareFunction` defaults `Result` to `unknown` and isn't assignable to the route's type. **The boundary is `layout.tsx`**: routes under `api/` and `auth/` sit outside it and don't inherit this middleware. Every API route exports `middleware: Route.MiddlewareFunction[] = [authMiddleware]` itself and reads `context.get(sessionContext)`; none calls `getSession`. A bare `getSession` drops the refreshed cache cookie, so a long upload fell back to a database lookup on every call once the cookie expired (measured 25 Oct: 14 of 30 for 100 MB). `app/.server/__tests__/auth-middleware.test.ts` fails for any `api/*.ts` that doesn't, unless it is in `WITHOUT_AUTH_MIDDLEWARE` with its reason (`metrics` beacon, `auth`, `health`, `stripe` webhook, the preference-cookie routes, two stubs). A route test calling a handler directly sets `sessionContext` on the context it passes.

**Actions pattern**: Business logic lives in `app/.server/*-actions.ts` files. These export plain functions (no classes; pass context as params) that call Prisma directly and enforce permissions inline. Route loaders/actions call these functions — **never call `prisma` directly from routes**.
```typescript
import { getCollectionForUser } from '@/services/collection-actions'
const collection = await getCollectionForUser(session.user.id, collectionId)
```

**Authorization lives in actions, never in loaders.** A loader forwards `userId` (and `workspaceId` when present) and the action throws — `assertItemAccess(userId, itemId, { workspaceId, role })` from `permission-actions.ts` composes the item-permission and workspace-membership checks. A grant on a folder covers everything inside it (`itemAccessSql`, the one place that holds the rule); where the query is Prisma's, `accessibleItemIds` returns the ids it covers. A loader that forgets the check fails *open*; an action that owns it can't be bypassed by a new caller.

**Never mutate in a `loader`**: mutations belong in `action` functions, submitted via `fetcher.submit(..., { method: 'POST' })`. A `GET` `loader` that writes data breaks caching/prefetching assumptions. **One accepted exception:** `updateItemOpenedAt`, called inside `getFolder`/`getFileItem`/`getCollectionForUser` — a separate submit just to stamp a timestamp isn't worth it. Don't flag it; don't add others without asking.

**Don't revalidate on background index writes**: React Router re-runs every active loader after any fetcher submission. Submissions that only feed the search index (OCR pages, chunk embeddings) can't change a pixel, and a 15-page OCR submits ~30 times. Routes compose `isSearchIndexSubmission` from `app/utils/revalidation.ts` into their `shouldRevalidate`. Add a new background-only intent to `SEARCH_INDEX_INTENTS` there — but *not* one that also writes displayable facets (`save_media_metadata` writes page count/dimensions/EXIF, so it must still revalidate).

**An upload never reloads the folder for its rows**: `create_upload_item` answers with the new item's listing row (`getCardItems`, the same `folderCardSelect` as `getFolderContent`) and the page inserts it (`useCreatedItems` → `usePagination.insertItems` → `showCreatedRows` in `app/utils/pagination.ts`). A page reports the rows it showed for certain; `upload-thumbnail-runner.tsx` reloads it once when the batch ends only if a row is missing (a filter, a row past the loaded page, another route). A new field in a folder card's select goes in `folderCardSelect`, and a new BigInt in it in `cardItemOutput`, or the inserted card and the next load differ (tech-debt item 45).

**Stream large/slow loader payloads**: return an *unawaited* promise from the `loader` and consume it with React Router's `<Suspense>` + `<Await>` so the shell paints while data streams (canonical example: the Markdown body read server-side in `routes/stash/file.tsx` → `MarkdownStage`).

**SSE / stream safety**: Never write to a stream controller without first checking it's still open (closed/aborted guard), and always wrap `enqueue` in `try/catch`. A disconnected client must not be able to take the server down — this has crashed the dev server before. Applies to heartbeats and keep-alives too, which fire on a timer after the client is long gone.

**API errors**: Use `StashlyError` and `StashlyErrorCode` from `app/utils/api.errors.ts` in action files. Two error shapes reach routes and disagree on the field name — `StashlyError` sets `status`, `throwGuardError` in `workspace-actions.ts` sets `statusCode` — so route handlers normalise with `toErrorInfo` from the same module: `const err = toErrorInfo(e)` then `err.status ?? 500`. Never duck-type one field directly; that silently turns typed 403/404s into 500s. `parseFormData` / `parseSearchParams` throw `INVALID_INPUT` on a schema mismatch, which escapes a handler as a 500. Every route turns it into a 400 the same way, inside a `try` or not: `await parseFormData(...).catch(rethrowAsResponse)`, and `parseOrRespond(() => parseSearchParams(...))` for the synchronous one (both in `api.errors.ts`; page loaders pass `'text'` so the error boundary shows the message). The one exception is `api/metrics.ts`, a beacon that answers 204 to everything.

**A request that gets no reply keeps the page open** (`app/utils/lost-reply.ts`, 25 Dec 2026): the root route's `clientMiddleware` turns a lost fetcher request (no network, or a 502/503/504 while the server is replaced) into data, because React Router shows the nearest error screen for any fetcher that throws. An action answers `{ success: false, error }`, the shape a refusal has; `ConnectionNotice` says so and offers "Try again". Reading is retried by itself, **an action never is**: it may have gone through. `ConnectionNotice` also loads the `/api/…` routes' browser files ahead, since React Router reloads the page and drops the action when one can't be fetched. Not covered: raw `fetch` calls, and a fetcher that loads a page route.

**Dot-server plugin**: React Router's build rejects a route whose *client-bundled* exports can reach a server module. It strips server code from `loader`, `action`, `middleware` and `headers` only — so a `.server/` import is fine when just those touch it, and fails the build when anything else does (`app/routes/settings/billing.tsx` uses `@/services/*` in five places and builds clean). It reads the **import graph, not usage**: an import nothing references still fails — so removing the last *use* of a `@/services/*` import breaks the build until you delete the import too. A **re-export** from a route (`export { x } from '@/.server/…'`) also fails: a re-export is an ordinary route export, not one of the four stripped ones. Dev never surfaces this — Vite serves modules per request with no tree-shaking, so the server/client split is only attempted at build time, and `pnpm build` is the only check.

### Reuse Existing Infrastructure

Before writing a new hook, provider, secret, query or file, grep for an existing one and use it. Known examples: use `SelectionProvider` (`app/components/stash/selection.tsx`, read with `useSelection`) for multi-select (never a custom selection hook), use `SESSION_SECRET` (via `cookieSecret()` in `app/.server/env.ts`) for signing (no new COOKIE_SECRET), and note that the app has NO ThemeProvider (don't mount components like Toaster that need one). If your plan says 'reuse existing code', it must not add new files or queries.

### Routing Structure

Routes are defined centrally in `app/routes.ts` using `prefix`, `layout`, and `route` helpers. The main layout (`app/routes/layout.tsx`) wraps all authenticated app routes. URL pattern: `/:me/stash/*` for personal stash, `/:me/workspaces/:workspaceId/*` for collaborative workspaces.

### Schemas and Types

- `app/schemas/` — Zod schemas for API payloads (`api.schemas.ts`), XState events (`machine.schemas.ts`), repository filters (`filters.schemas.ts`). Import with `@/schemas/*`.
- `app/types/` — Shared TS types for API contracts (`api.types.ts`), machine payloads (`machine.types.ts`, `upload-actors.types.ts`), global augmentations (`react.d.ts`). Import with `@/types/*`.
- Keep Zod schemas and derived types co-located — don't scatter them across feature files.
- **A resource route parses a payload holding a `BigInt` column through an output schema before sending it** (`quotaApiRouteOutput`, `collectionsLoaderOutput`, `subscriptionLoaderOutput`, with `z.coerce.number()` for bytes). An API route's `data()` goes out as JSON, which has no BigInt, so a bare `size` or `storageLimit` answers 500 (tech-debt item 63).
- **Wrap free-text request fields in `toUserText(...)`** (`@/utils/converters`). The form and search-param decoders turn `"42"`, `"true"`, `"false"` and `"null"` into values, so a bare `z.string()` rejected a file renamed to "2024" or a search for "true". The decoders keep a number only when it writes back as the same text (`"007"` stays a string).
- `buildFiltersFactory` applies a param only when `key in filters` (`app/utils/filters.ts`). A schema key with no filter, or a filter whose key drifted from the schema, contributes **no constraint** — no error, and the query returns *more* rows than intended. `app/utils/__tests__/item-filters-coverage.test.ts` fails the build if the two key sets diverge; extend that pattern rather than trusting a read.

### Path Aliases

Defined in `tsconfig.json` under `compilerOptions.paths` — read it there. Note
`@/services/*` maps to `app/.server/`, which is not guessable from the name.

### Integrations

- **Auth**: `better-auth` in `app/.server/auth.ts`, OAuth via GitHub/Google/Microsoft. Its `hooks.after` writes the `last-account` cookie on each `/callback/:id` (`app/.server/remembered-account.ts`), which the sign-in page reads for "Continue as …". It outlives sign-out by design and grants nothing: the card re-runs that provider's OAuth. The same hook checks the user's bucket (`ensureUserBucket`, `storage-actions.ts`): one `HeadBucket` per sign-in (76 ms p50, skipped for an account under 60 s old); on a 404 it creates a new bucket, moves every `File`/`Thumbnail` row naming the old one plus the user row and drive name in one statement (`repointUserBucket`), and rewrites the session cookie cache, because uploads read `session.user.bucket`. Shares, links and invitations name items, never buckets. Any S3 failure is logged and never blocks sign-in
- **Search**: hybrid sparse (trigram) + dense (pgvector) retrieval fused with RRF (`app/.server/search-actions.ts`); passages live in `SearchChunk`. Deep dive: `docs/search.md`, `docs/semantic-search.md`
- **AI features**: all inference runs **in the browser, on WebGPU** where the model needs it (Hugging Face transformers, ONNX Runtime; Earmark and Tripwire fall back to the CPU) — query/chunk embeddings, PDF OCR (PaddleOCR PP-OCRv6 on `onnxruntime-web` in a worker, Tesseract.js Hebrew+English on the CPU for low-confidence pages), image captions (Florence-2 `<MORE_DETAILED_CAPTION>` in `caption.worker.ts`, saved to `Item.description` only when empty), spoken narration (Echo), depth maps (Parallax), sound search (Earmark), the sensitive-data check before sharing (Tripwire), and Whisper on the demo page only. Captions, OCR and those four are features in `app/ai/registry.ts` (`app/ai/README.md`). Thumbnail crops run no model: the browser's face detector, else the centre. Everything on the GPU funnels through the priority queue in `app/workers/ai-queue.ts`; a cached model must drop itself on `isDeviceLostError` (a Windows GPU reset otherwise fails every later job in the tab)
- **Payments**: Stripe, webhooks at `/api/stripe`
- **Storage**: AWS S3-compatible (Tigris on Fly.io), configured in `app/.server/s3.ts`
- **Analytics + errors**: Vinktar. Server `app/.server/vinktar.ts` (off under Vitest; Express middleware in `server/app.ts`), browser `app/.client/vinktar.ts` (key and release handed over by the root loader at runtime). Browser source maps are built `hidden` in production, uploaded in the Dockerfile's build stage with the `VINKTAR_CLI_KEY` build secret, then deleted from the image; deploy with the `fly deploy` line in `.env.example`. Events are sent server-side where they happen: every user-facing mutation in the `*-actions.ts` files, the upload route's phases (`upload_started` → `upload_transfer_completed` → `file_uploaded`, or `upload_refused` / `upload_aborted` / `upload_item_refused`), and the indexing writes (`media_metadata_saved`, `ocr_page_saved`, `search_chunks_embedded`, `thumbnail_stage_saved`). Three exceptions sit outside the actions: pageviews come from the browser, once per pathname change, named by route id and pattern (`useRouteViews` in `root.tsx`; the SDK's own URL pageviews are off), and `requestTimingMiddleware` on the root sends `route_request_slow` (over 1 s) / `route_request_failed` (5xx or a throw) per route pattern, outliers only; and `request_unanswered` comes from the browser (`lostReplyMiddleware`), because a request that got no reply never reached the server. It carries closed values only (kind, reason, status, route pattern, a known `intent`): a new API intent goes in `ACTION_INTENTS` (`app/utils/request-unanswered.ts`), or a test fails. Errors are captured at the two entries, never in an error screen: `app/entry.client.tsx` for what the router catches in the browser, `handleError` in `app/entry.server.tsx` for what a loader, action or render throws. `app/utils/report-privacy.ts` (browser) and `app/.server/error-privacy.ts` (Prisma's error text) remove user content before anything is sent; extend them when capture widens. Send the events **after** the write commits, so a refused or rolled-back action is never counted. Properties describe shape (counts, bytes, ids, kinds, roles, extensions, durations), **never user content**: no file names, S3 keys, search text, emails, comment bodies or extracted metadata values. Adding a `track()` call means calling `define_event` in the same step; see `AGENTS.md`. **Server logs go through `log` from `@/services/log`, never `console`** in `app/.server`: a fixed-text message with identifiers as fields. Each line is JSON on stdout (the full stream, kept by Fly), a Vinktar breadcrumb on the request's scope, and for `warn`/`error` a Vinktar issue (an `error` field that is an `Error` is captured as that exception). `requestIdMiddleware` tags every request's lines and errors with `request_id`. Fields named in `PRIVATE_FIELDS` (`key`, `bucket`, `name`, …) reach stdout only

### UI Components

shadcn/ui (source-owned, in `app/components/ui/`) built on Radix UI, styled with TailwindCSS 4. Use `cn()` from `@/utils/styles` for conditional classNames. **Before writing or editing any component, load the `stashly-ui-conventions` skill** — it holds the full icon/ItemCard/DataTable/dialog/card/layering/styling rules. When the work touches colour, radius, type, shadow or surface tokens, or adds one, load `stashly-design-tokens` too; the token values are in `docs/Stashly Design System.md`.

## Frontend Verification

- After any CSS/Tailwind/layout change, hard-refresh and verify against the live DOM (chrome-devtools MCP) before declaring done — stale Tailwind stylesheets have caused false negatives. (Data Honesty and the extend-don't-duplicate rule apply here too — see above.)

## Frontend / Design

- **Load the required design/UI skills before touching a component** ([Subsystem Skills](#subsystem-skills)).
- **Use `font-stashly`, the stashly type scale (`text-xs` is the smallest) and the design tokens.** Never use raw font classes (`font-sans`, `font-mono`) — a mockup's font classes are translated, not copied.
- **Don't add UI controls (pickers, toggles) that aren't in the spec.**
- **After two rejected looks, stop guessing.** Show three clearly different options side by side in the real page, each with its size, fill and radius written under it, and ask the owner to pick one or give a number.
- **Never fully rounded corners (mandatory, owner's rule 13 Nov).** No `rounded-full`, and no radius that turns a short element into a pill. A pill is a corner of half the height or more: with `--radius` at 12px, `rounded-lg` (12px) is a pill on anything 24px tall. A badge is the `Badge` component as it stands (24px tall, `rounded-sm` 8px, the collection header's look, owner's reference 13 Nov); don't override its shape. A checkbox is the `Checkbox` component as it stands (24px, `rounded-sm` 8px, foreground fill and accent ring when checked, the file card's look, owner's reference 14 Nov); don't override its size, colour or corner. Smaller chips, keys and counts (20px or less) take `rounded-[4px]`. Switches in new UI use `shape="square"`. Squarish everywhere. When a mockup or design file shows round avatars, pills or circles, translate them to the app's square shapes. Only the owner can approve a round shape, in words.
## Subsystem Skills

Detailed conventions for these areas live in on-demand project skills (`.claude/skills/`). Loading the matching skill is **mandatory** before touching the area — reading, planning, or editing. Don't proceed until every skill the task needs is loaded; a task spanning two areas loads both (a schema rename that also edits a component loads `stashly-prisma-data` **and** `stashly-ui-conventions`).

| Skill | Load when working on… |
|-------|-----------------------|
| `stashly-ui-conventions` | Any `app/components` UI — icons, ItemCard, DataTable, dialogs, dropdowns, cards, filters, pagination, surface/z-index layering, Tailwind styling |
| `stashly-design-tokens` | Colour, radius, type, shadow, surface, background and motion tokens in `app/styles/globals.css`; adding or changing a token; translating a mockup's values; light/dark checks |
| `stashly-prisma-data` | Prisma queries, migrations, schema changes, `orderBy`/relation filters, ItemCard select shapes, Zod schemas, SQL |
| `stashly-upload-xstate` | The upload flow — upload/file machines, S3 multipart, item-creation gate, `parentId` derivation, AI machines |
| `stashly-thumbnail-pipeline` | Thumbnails/previews — the XState scheduler in `app/machines/thumbnail/` (made only for cards on screen), `useThumbnailWhenVisible`, held upload files, compute worker, PDF.js, presign/PUT/PATCH, gallery thumbnail queries, Web Workers |
| `stashly-search` | Search — hybrid ranking, `SearchChunk`, the keyword→semantic client flow, query expansion, evidence cards, reindex intents |
| `stashly-ai-inference` | Browser AI — the WebGPU `ai-queue` and its priorities, PDF OCR engines, the search-embedding backfill, Earmark sound search |
| `stashly-gallery-views` | Gallery layouts (grid/river/waterfall), view transitions into the item page, scroll restoration, theme blocks |
| `stashly-activity-recording` | Activity tracking, new action kinds, pins/favorites, `openedAt`, `StashlyPrefixMap` |
| `stashly-item-lifecycle` | Trash, restore, permanent delete — quota refunds, size triggers, S3 object cleanup, the Trash page, the orphan sweep |
| `new-stage` (`stashly-file-viewer-stage`) | Adding a viewer stage for a new file type |
| `stashly-e2e-testing` | Writing/debugging Playwright E2E tests in `tests/e2e/` |

## Development Workflow

Apply for **significant changes** (new features, routes/services, behaviour changes, schema migrations). **Skip for small changes** (renaming a class, tweaking layout, fixing a type, adjusting a label) — those go straight to a single commit on main, unless a design round is open.

1. **Tests** — Unit tests (Vitest) beside the code they cover, in that directory's `__tests__/`; E2E tests (Playwright, `tests/e2e/`) for user-facing flows/routes.
2. **Docs** — Update `CLAUDE.md`/`README.md`/relevant subsystem skill if the change affects architecture, commands, conventions, or E2E setup.
3. **Ship** — Commit with a conventional-prefix message explaining the *why*, and push to `main` (see Git Workflow; `/stashly-ship` does the whole flow). A PR is the exception, not the default — open one only for work you want reviewed before it lands.

### New Feature Checklist (mandatory, in order)

1. **Actions file** — `app/.server/[feature]-actions.ts` with all business logic. Plain exported functions, no classes, pass context as params.
2. **API route** — `app/routes/api/[feature].ts` using `parseFormData` / `parseSearchParams` for all request parsing. Never access `request` fields manually.
3. **Zod schemas** — Add request/response schemas to `app/schemas/api.schemas.ts`. Use discriminated unions on `intent` for action routes.
4. **UI placement** — Reusable components in `app/components/core-components/`; route-level views in `app/components/views/`. Never scatter feature UI into ad-hoc locations.
5. **Types** — Add shared types to `app/types/stash.types.ts`. Infer from Zod schemas where possible.
6. **Custom hooks** — Name `use[Feature][Noun]` (e.g. `useShareLinks`). Place in `app/hooks/`.
7. **Tests** — E2E tests in `tests/e2e/` for user-facing flows; unit tests in the `__tests__/` beside the module under test.

Notes: use `usePagination<T>(limit)` for any list route; no arbitrary Tailwind sizes (`text-sm` not `text-[10px]`); check `app/utils/` before creating new utilities; use the `shadcn-ui-component-builder` skill when building new UI.

## Verification & Commits

- Before reporting a CI result, wait for `status == completed` with **one background command**, not repeated polling turns: `bash .claude/scripts/wait-for-ci.sh` via Bash `run_in_background` right after the push. It finds the run by commit SHA, exits 0/1/2 (success / other conclusion / no run), and the session is woken once when it exits. On success it fast-forwards the main checkout (`X:\stashly`, the first worktree) to that commit, so local `main` follows green CI; workers in `.worktrees/` must run it after every push to `main`. Don't use `gh run watch`: it once returned while the docker job was still building, and a follow-up push then cancelled that run (`cancel-in-progress`), so a job never ran.
- **E2E guard** (details in `stashly-e2e-testing`): a Stop hook runs the specs affected by the session's edits and refuses to finish if they fail; before `git commit` the **staged** tree is typechecked, so run `git add` and `git commit` as separate commands. A red CI E2E run goes to the `e2e-medic` agent. Visual baselines are CI's Linux images.
- **Bug fixes run through `stashly-bug-fixer`** (reproduce on the real dev services → proven cause → red test → fix → before/after probe → ship). In a session that ran it, `.claude/hooks/bugfix-commit-gate.mjs` refuses a commit staging `app/`, `server/`, `prisma/` or `tests/` unless a test in the commit went red then green in the session and `.claude/evidence/bugfix/<slug>/probe-before.*` / `probe-after.*` were written in it. Other sessions and docs-only commits pass. Hooks load at session start, so a change to the gate applies from the next session.
- Fix type errors additively — do not delete or weaken existing types to make errors disappear.
- For UI changes, verify in the browser via the chrome-devtools MCP (or playwright MCP) before declaring done — both require Chrome installed.
- Browser verification doesn't need a session: chrome-devtools MCP opens a fresh unauthenticated Chrome, but `http://localhost/auth/sign-in` loads the same stylesheet. Append a throwaway `div` with the classes and read `getComputedStyle` to prove a Tailwind class resolves, or inject a mock grid there to measure geometry (column widths, row count, card sizes) before and after a layout change. **To verify a real authenticated page, ask the user to sign in to the MCP Chrome** — they can, and it turns inference into measurement.
- Measuring in the browser: `performance.getEntriesByType('resource')` caps at **250 entries** and drops the rest with no warning — call `performance.setResourceTimingBufferSize()` in `navigate_page`'s `initScript` first. To count Web Worker boots, patch `window.Worker` there too; counting network requests is inference, counting constructions is fact.
- MCP Chrome may be signed in as a **different account** than the URL's `:me` — `meMiddleware` then answers 403, which looks like a bug. Check `fetch('/api/auth/get-session')` → `user.id` before debugging a 403.
- Detecting a hung tab: in `initScript`, write `Date.now()` to `localStorage` every 250 ms (plus a rolling log of long tasks/errors); read it from a **second same-origin tab** — a stale heartbeat is a frozen main thread. Note the second tab arms its own once-per-tab background work (embedding backfill).
- Only run typecheck at the END of a task, not mid-edit, unless explicitly asked — and skip it entirely for className/copy-only edits, which touch no type surface.
- `$queryRaw` SQL is invisible to `tsc` — verify by running the action against the dev DB: `npx tsx --env-file=.env <script.ts>`. The script must sit **in the repo root** (from a temp dir, module resolution fails), use absolute imports, and no top-level await. Import the client as `import { prisma } from '@/services/db'` — `new PrismaClient()` throws under Prisma 7 without an adapter.
- `pnpm typecheck` has **10** pre-existing, unrelated errors across 8 files (baseline since `445b2d2`, 2026-11-01; checked 2026-11-22), exactly the entries in `.claude/tsc-baseline.json`. Don't expect a clean run. To check a change, run `node .claude/hooks/check-staged-types.mjs --all`, the same gate CI uses. It fails on any file above its baseline, and also when the baseline has **slack**, meaning an error you fixed is still allowed by it. After fixing errors, run `--update-baseline` and commit the new baseline with the fix.
- `npx prettier --write <file>` reflows *pre-existing* long lines, so a 10-line edit can land as a 47-line diff. Format only files you created; on a file you edited, check `git diff` afterwards and revert the hunks you didn't cause.
- A JSDoc block ending `**a**/**b**` contains `*/` and closes the comment early; `tsc` then bails on a parse error and the total error count **drops**. A falling `error TS` count is not automatically good news — check that your touched files are clean, not just that the number went down.
- Vitest runs `environment: 'node'` and only collects **`.test.ts`** (not `.tsx`); there is no jsdom and no `@testing-library/react`. A React component or hook therefore **cannot be rendered in a test** without new dependencies — which Scope Discipline forbids adding unasked. Keep hooks as thin glue over a pure function and test the function (`useItemUrl` → `itemUrlFor`, `breadcrumbs` → `trimBreadcrumbs`).
- `pnpm test` is **1479 tests in 120 files**, green in CI on 2026-11-22 (`6c79562`); the E2E job ran 97 tests in 11 specs on the same commit. A local full run on 2026-11-12 failed 38 while another session was reproducing deadlocks on the shared dev database; the one failure shown passed alone. The rollup start test imports the whole server module and has a 20 s timeout for it (tech-debt item 81: up to 2,490 ms under CPU load, 5,047 ms once). Some tests need a live database: `activity-feed`, `collection-actions`, `pin-actions`, `favorite-actions`, `health-actions`, `item-delete-objects`, `item-trash-access`, `search-index-access`, `upload-activity`, `upload-folder-tree`, `item-size-trigger`, `empty-user-bucket`, `user-bucket-repair` and `onboard.machine`. CI runs **every** file against a `pgvector/pgvector:pg17` service with migrations applied, and excludes nothing. A failing test must be fixed, not excluded, skipped or marked `it.fails`.
- **Never hide test output.** Vitest switches to its `minimal` reporter under an AI agent (`CLAUDECODE=1`), which drops console output and errors from passing tests. `vitest.config.ts` pins `default` so you see what a terminal or CI sees. Don't mute logs, and don't use `--silent`.

## Debugging Rules

- Measure before optimizing and re-measure after. Never claim a performance improvement (e.g. "14 requests → 1") without pasting the actual before/after numbers from the browser console, network panel, or a timing log.
- Fix root causes, not symptoms. Deferring/debouncing a bad call is not a fix if the call shouldn't happen at all — say so explicitly if you're proposing a workaround.
- If the user says "still not working" after a fix, assume your diagnosis was wrong and re-derive from evidence rather than patching the same theory.
