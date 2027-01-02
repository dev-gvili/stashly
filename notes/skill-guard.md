# A guard that makes sessions load the right skills before editing
Updated: 2026-12-31T17:20Z · [session](https://claude.ai/code/session_014kBKiw3bzfb4SG6hmWFpw5)
Status: done; the guard (#81) and the shorter CLAUDE.md (#90) are on main
Next: nothing open; watch how real sessions react
Branch: main

## Done
- `skill-guard.mjs` refuses a code edit until skills are loaded, and checks later edits and the commit by the code itself — 32 tests, and a run of the real Claude Code with scripted replies.
- 12 skill descriptions rewritten; seven skills opened to sessions.
- Measurements, gaps and a proposal for a shorter CLAUDE.md: `docs/skill-guard.md` on the branch.

## Left
- It does not run in tasks started from a project or chat; the doc says what would help.
- Six subagents that skills call are missing from `.claude/agents` (listed in the doc).

## Decided by the owner
- Which skill an edit needs is decided by the code that changes, never by a file's name or folder. (27 Dec)
- No review agent and no recorded pass: plain scripts, few tokens. (27 Dec)
- new-migration, ui-port, ui-phase-commit, ui-checkpoint and docs-sync stay locked to the owner. (27 Dec)
