# Skills before code

Sessions were told in `CLAUDE.md` that loading skills is mandatory, and still wrote code without them until the owner said so. `.claude/hooks/skill-guard.mjs` makes it a condition: no skills, no edit. It is a plain script; no model runs.

## What it does

1. **Before the first code edit** the session has to load every skill that fits its task. The edit is refused until it has loaded at least one that covers code. If none fits, it says why (`skill-guard.mjs none "<why>"`); that holds until the next message, and the commit lists it.
2. **Before every later edit** it reads the lines about to change, and everything not committed yet. If they show an area whose skill isn't loaded, the edit is refused with one line that names the skill. This is what catches a new task in the same session, and a choice that missed something.
3. **At `git commit`** it reads the whole staged change the same way, so code written through the shell counts too. Files it recognised nothing in are listed, with a line for the pull request.

A subagent has its own context, so it loads for itself. After a compaction or `/clear` the skills' text is gone or cut, so they are loaded again.

What a change needs is decided by its code, never by its file name or folder. Each skill names its own clues in its `SKILL.md`, under `metadata`, so there is no separate map. The notation is explained above `readClues` in `skill-detect.mjs`. The clues, the scripts and `.claude/settings.json` change only with the owner's approval (`protect-paths.mjs`).

## Numbers (27 Dec 2026)

| | |
|---|---|
| Sessions asked to choose before starting, 24 real past tasks needing 31 skills | 29 of 31 chosen with the old descriptions, 30 with the new ones, none that didn't belong |
| The same with the old descriptions and the table in `CLAUDE.md` | 30 of 31: the table adds nothing the descriptions don't say |
| The same with names only, as when a long skill list gets cut | 26 of 31, and 3 that didn't belong |
| The code clues alone, 53 past changes they weren't tuned on | 35 of 43 needed skills caught (81%), 0 wrong demands in 43 |
| The clues on 90 more demands from other commits | 5 wrong (6%), from two patterns fixed since |
| Clues taken from the descriptions alone | 7 to 12% caught, over half of the demands wrong: too loose, hence `metadata` |
| Looking at the code around a change, or the file's imports, when the change says nothing | 10 of 21 extra demands were wrong, 4 needed skills gained: left out |
| Time per edit | 0.12 s in all, 0.14 s with 60 changed files; it runs beside a hook that takes 0.04 s |
| Tokens per task for the skills themselves | about 7,000 on average; a refusal is 60 to 130 |

The needed skills were labelled by hand, by one session, before the guard's answers were seen. Size of each skill in tokens: ai-inference 11,400, upload-xstate 5,600, e2e-testing 5,600, thumbnail-pipeline 5,100, ui-conventions 4,000, gallery-views 3,900, item-lifecycle 3,900, search 3,400, prisma-data 3,000, design-tokens 2,100, activity-recording 1,700.

## Where it doesn't work

- **Tasks started from a Claude project or chat.** Claude Code runs none of a repository's hooks there, and a task that adds the repository itself starts without `CLAUDE.md` and without the skill list. Two things would help: attaching the repository to the project, which gives every task both from the start, and installing this guard as a plugin on the owner's Claude account, because account plugins' hooks do run there.
- **Cloud sessions opened with more than one repository.** The same, by Claude Code's own documentation.
- It runs in cloud sessions opened on this repository alone, in sessions on a computer, through Remote Control, and in their subagents.
- **A check on GitHub can't close the gap.** It sees which skills a change needs, not which were loaded. A git hook has the same limit: in those tasks nothing on disk says what a session loaded.

## What still gets through

- It proves a skill was loaded, not that it was followed.
- Code whose lines show nothing (about one change in five that needed a skill). The first gate is there for those.
- A session that loads one unrelated skill to pass the first gate, until its code shows what it is.
- Code written through the shell when no edit and no commit follows, or committed other than by `git commit` (a rebase, a merge, GitHub's API).
- After a late load, nothing forces the earlier lines to be rewritten; the refusal only says which.

If the script can't read its input or keep notes, the edit goes through and the session says the guard couldn't check.

## Findings about the skills

- **No skill covers sharing, permissions and workspaces, or billing and plans.** Their rules sit in `docs/`.
- `web-preview` has no `SKILL.md`, so it never loads.
- `devstart`, `devstop` and `devrestart` have no description, only a title.
- `rootcause`, `repro-first`, `verify` and `stashly-bug-fixer` all answer to "a bug". The last one covers the other three.
- `stashly-ai-inference` is twice the size of the next one. Splitting it by feature (OCR, captions, Echo, Earmark, Tripwire) would save the most tokens.
- Six subagents that skills call are not in the repository: `ui-verifier`, `mockup-diff-auditor`, `convention-reviewer`, `migration-reviewer`, `tech-debt-publisher`, `ui-port-planner`. `ui-verify`, `preflight` and `tech-debt-item` can't do that step until they are back.
- Of the seven skills opened to sessions, `sql-verify` carries the most risk: it runs SQL on the dev database, in a transaction it rolls back. Since #82 (`docs/database-safety.md`) a script that writes waits for the owner's approval; one that only reads runs. `db-call-count` edits `app/.server/db.ts` for a while, and a session cut off midway leaves that behind.
- With only the project's skills, every description reaches the session in full (15,000 characters, Claude Code 2.1.358). With many account plugins the list is cut to names, which cost 5 of 31 choices above.

## A shorter CLAUDE.md

29 KB instead of 53 (29 Dec 2026), about 7,300 tokens a session instead of 13,200. The text that only some tasks need moved word for word; a one-line rule stays behind wherever the rule always holds. The owner's rules, scope, Git, migrations and the seven working rules of 28 Dec are untouched.

| Part | Where it went |
|---|---|
| Routes, loaders, actions, sessions, API errors, streaming, the new-feature checklist | a new skill, `stashly-routes` |
| Analytics, error capture, server logs | a new skill, `stashly-analytics` |
| Sizes, counts, quota, raw SQL traps | `stashly-prisma-data` |
| Inserting an uploaded row without a reload | `stashly-upload-xstate` |
| Which model runs where | `stashly-ai-inference` |
| Debouncing | `stashly-ui-conventions` |
| Checking and measuring in the browser | `ui-verify` |
| Production build, `.env` loading, what Vitest can't do, tests that need a database | `docs/dev-notes.md` |
| The skills table | a short list in four groups; it stays because a long skill list can be cut to names |

The first estimate was 23 KB. It counted on rewriting what stays, which would have changed the owner's own wording.

Clues for the two new skills, on the last 150 commits: each would be asked for in 13 of the 117 that changed code, always for code of that kind.

Rules that could be checks instead of text, in `convention-check.mjs` beside the ones already there: no `rounded-full`; no write inside a `loader`; every free-text field through `toUserText`; no Stripe module in a test unless it is mocked; a new dependency in `package.json` asks the owner; no `git add -A`.
