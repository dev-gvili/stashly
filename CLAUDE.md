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

- **Debouncing**: use `createDebouncer` or `useDebouncedCommit`, not a new `setTimeout` (`stashly-ui-conventions`).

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
- **A new Tailwind class that seems not to apply** is usually a stale stylesheet: hard reload before changing code (`ui-verify`).
- Shell is PowerShell: avoid bash here-strings in commit messages; use `git commit -F <tmpfile>` or single-line `-m` flags for multi-line messages.
- **The production build bundles every server dependency.** One that can't be bundled fails only in `pnpm build` / `pnpm start`. This, the harmless `drain listeners` warning and how `.env` is loaded are in `docs/dev-notes.md`.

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

Each line is a rule that always holds. The how and why are in the skill named after it.

- **Server-only code** goes in `app/.server/`, browser-only code in `app/.client/`. A route's client-bundled exports must not reach a server module, and only `pnpm build` shows it (`stashly-routes`).
- **Business logic and permissions live in `app/.server/*-actions.ts`**, never in a loader or route. Never call `prisma` from a route (`stashly-routes`).
- **Every route under `api/` exports `authMiddleware` itself** and reads the session from `context.get(sessionContext)`, never `getSession` (`stashly-routes`).
- **Never mutate in a `loader`** (`stashly-routes`).
- **Never write to a stream without checking it is still open**, and wrap `enqueue` in `try/catch`: a disconnected client has crashed the server before (`stashly-routes`).
- **Errors:** throw `StashlyError` in actions, read them with `toErrorInfo` in routes. Free text goes through `toUserText(...)`, and a payload with a `BigInt` through an output schema (`stashly-routes`).
- **Item sizes, counts and quota are kept by the database.** Never do that arithmetic in app code. An item belongs to whoever's drive it sits in, never to `Item.ownerId` (`stashly-prisma-data`).
- **Never put user content in analytics or logs**, and log through `@/services/log`, never `console`, in `app/.server` (`stashly-analytics`).

### Reuse Existing Infrastructure

Before writing a new hook, provider, secret, query or file, grep for an existing one and use it. Known examples: use `SelectionProvider` (`app/components/stash/selection.tsx`, read with `useSelection`) for multi-select (never a custom selection hook), use `SESSION_SECRET` (via `cookieSecret()` in `app/.server/env.ts`) for signing (no new COOKIE_SECRET), and note that the app has NO ThemeProvider (don't mount components like Toaster that need one). If your plan says 'reuse existing code', it must not add new files or queries.

### Path Aliases

Defined in `tsconfig.json` under `compilerOptions.paths` — read it there. Note
`@/services/*` maps to `app/.server/`, which is not guessable from the name.

### Integrations

Auth is `better-auth` (`app/.server/auth.ts`). Search is trigram plus pgvector (`docs/search.md`, `docs/semantic-search.md`). All AI runs **in the browser**, through the queue in `app/workers/ai-queue.ts` (`app/ai/README.md`). Payments are Stripe, with webhooks at `/api/stripe`. Files are in S3-compatible storage (Tigris on Fly.io, `app/.server/s3.ts`). Analytics and errors go to Vinktar.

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

Each skill's description says when to load it. The ones that hold Stashly's own rules:

- **Server:** `stashly-routes` (routes, loaders, actions, sessions, errors), `stashly-prisma-data` (queries, schema, SQL, sizes and quota), `stashly-analytics` (events, errors, logs), `stashly-activity-recording` (activity, pins, favorites), `stashly-item-lifecycle` (trash, restore, delete)
- **Files:** `stashly-upload-xstate` (uploads), `stashly-thumbnail-pipeline` (thumbnails, previews), `stashly-file-viewer-stage` (a viewer for a new file type), `stashly-search`, `stashly-ai-inference` (AI in the browser)
- **UI:** `stashly-ui-conventions` (any component), `stashly-design-tokens` (colour, radius, type, shadow), `stashly-gallery-views` (gallery layouts)
- **Work:** `stashly-e2e-testing` (Playwright), `stashly-bug-fixer` (any bug), `stashly-ship` (commit and push), `ui-verify`, `sql-verify`

## Development Workflow

Apply for **significant changes** (new features, routes/services, behaviour changes, schema migrations). **Skip for small changes** (renaming a class, tweaking layout, fixing a type, adjusting a label) — those go straight to a single commit on main, unless a design round is open.

1. **Tests** — Unit tests (Vitest) beside the code they cover, in that directory's `__tests__/`; E2E tests (Playwright, `tests/e2e/`) for user-facing flows/routes.
2. **Docs** — Update `CLAUDE.md`/`README.md`/relevant subsystem skill if the change affects architecture, commands, conventions, or E2E setup.
3. **Ship** — Commit with a conventional-prefix message explaining the *why*, and push to `main` (see Git Workflow; `/stashly-ship` does the whole flow). A PR is the exception, not the default — open one only for work you want reviewed before it lands.

A new feature, with its own actions file and route, follows the checklist in `stashly-routes`, in order.

## Verification & Commits

- Before reporting a CI result, wait for `status == completed` with **one background command**, not repeated polling turns: `bash .claude/scripts/wait-for-ci.sh` via Bash `run_in_background` right after the push. It finds the run by commit SHA, exits 0/1/2 (success / other conclusion / no run), and the session is woken once when it exits. On success it fast-forwards the main checkout (`X:\stashly`, the first worktree) to that commit, so local `main` follows green CI; workers in `.worktrees/` must run it after every push to `main`. Don't use `gh run watch`: it once returned while the docker job was still building, and a follow-up push then cancelled that run (`cancel-in-progress`), so a job never ran.
- **E2E guard** (details in `stashly-e2e-testing`): a Stop hook runs the specs affected by the session's edits and refuses to finish if they fail; before `git commit` the **staged** tree is typechecked, so run `git add` and `git commit` as separate commands. A red CI E2E run goes to the `e2e-medic` agent. Visual baselines are CI's Linux images.
- **Bug fixes run through `stashly-bug-fixer`** (reproduce on the real dev services → proven cause → red test → fix → before/after probe → ship). In a session that ran it, `.claude/hooks/bugfix-commit-gate.mjs` refuses a commit staging `app/`, `server/`, `prisma/` or `tests/` unless a test in the commit went red then green in the session and `.claude/evidence/bugfix/<slug>/probe-before.*` / `probe-after.*` were written in it. Other sessions and docs-only commits pass. Hooks load at session start, so a change to the gate applies from the next session.
- Fix type errors additively — do not delete or weaken existing types to make errors disappear.
- For UI changes, verify in the browser before declaring done. `ui-verify` says how: without a session, on the right account, and measured.
- Only run typecheck at the END of a task, not mid-edit, unless explicitly asked — and skip it entirely for className/copy-only edits, which touch no type surface.
- `$queryRaw` SQL is invisible to `tsc`: run it (`sql-verify`).
- `pnpm typecheck` has **10** pre-existing, unrelated errors across 8 files (baseline since `445b2d2`, 2026-11-01; checked 2026-11-22), exactly the entries in `.claude/tsc-baseline.json`. Don't expect a clean run. To check a change, run `node .claude/hooks/check-staged-types.mjs --all`, the same gate CI uses. It fails on any file above its baseline, and also when the baseline has **slack**, meaning an error you fixed is still allowed by it. After fixing errors, run `--update-baseline` and commit the new baseline with the fix.
- `npx prettier --write <file>` reflows *pre-existing* long lines, so a 10-line edit can land as a 47-line diff. Format only files you created; on a file you edited, check `git diff` afterwards and revert the hunks you didn't cause.
- Vitest has no DOM and collects only `.test.ts`, so a component or hook can't be rendered in a test: keep hooks thin over a pure function and test that (`docs/dev-notes.md`).
- `pnpm test` is **1479 tests in 120 files**, green in CI on 2026-11-22 (`6c79562`). `docs/dev-notes.md` lists the files that need a live database; CI runs every file. A failing test must be fixed, not excluded, skipped or marked `it.fails`.
- **Never hide test output.** Vitest switches to its `minimal` reporter under an AI agent (`CLAUDECODE=1`), which drops console output and errors from passing tests. `vitest.config.ts` pins `default` so you see what a terminal or CI sees. Don't mute logs, and don't use `--silent`.

## Debugging Rules

- Measure before optimizing and re-measure after. Never claim a performance improvement (e.g. "14 requests → 1") without pasting the actual before/after numbers from the browser console, network panel, or a timing log.
- Fix root causes, not symptoms. Deferring/debouncing a bad call is not a fix if the call shouldn't happen at all — say so explicitly if you're proposing a workaround.
- If the user says "still not working" after a fix, assume your diagnosis was wrong and re-derive from evidence rather than patching the same theory.
