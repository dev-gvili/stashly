---
name: tech-debt-artifact
description: Use when docs/tech-debt.md has changed and the published "Stashly Tech Debt" artifact must match it — "/tech-debt-artifact", "sync the tech-debt artifact", "publish the tech debt page", "update the tech-debt artifact". Stashly repo.
---

# Tech-debt artifact

Publish `docs/tech-debt.md` as the pinned **Stashly Tech Debt** artifact:
https://claude.ai/artifact/1dAJBVU7hSk6gueAyzgFDt (slug `050c8135-5a77-4f65-b174-1475925edd4b`)

**Core principle: the markdown is the source; the page is built from it and is never edited by hand (owner, 13 Dec).** A hand edit is how the two drifted before (25 Oct: the page was a one-off conversion that had fallen two days and two items behind the doc). Because nothing else writes the page, there is nothing on it to read before replacing it.

## Files

| File | What it holds |
|------|---------------|
| `build.mjs` | Renders the doc with `marked` (GFM) and adds the page's own touches: the header chips, heading anchors, status pills, grey rows for struck-through items, `Done:` wording in *What's left* |
| `page-head.html` | The page's fonts link and stylesheet, including the dark-mode tokens |

`marked` isn't a direct dependency. The script picks the newest copy pnpm already installed under `node_modules/.pnpm`. Don't add it to `package.json` to make this work; if none is found, stop and ask (Scope Discipline: no new dependencies without asking).

## Status pills

The register's **Status** column is the one place an item's status is written. `build.mjs` pills its head (the status word and an optional `13 Dec`) and leaves the rest as text (`Closed 13 Dec`, then `, split into 105–111`). The *What's left* table shows the same pill beside each item, read from the register, so the two tables can't disagree.

| Status starts with | Pill |
|--------------------|------|
| `Resolved` | green (`g`) |
| `New` (and a stray `Open`) | red (`c`) |
| `Partly done`, `Resolved in code` | yellow (`m`) |
| `Declined` | grey (`x`) |
| `Closed` | blue (`b`) |

A resolved, declined or closed item has its title struck through (`~~…~~`) in the register **and** in *What's left*; that greys the row. A status that starts with anything else is a build failure (`unstyled statuses`), so add it to `STATUS_HEAD`/`PILL` in `build.mjs` rather than writing around it in the doc.

## Steps

1. **The doc is final.** Finish and commit the `docs/tech-debt.md` change first; the page should never show text `main` doesn't have. Before committing, check the numbers agree: each priority is (I + R) × (6 − E) with ≥25 High, 16–24 Medium, ≤15 Low; the latest **Status at** line's counts match the register; the item and category counts match; the register, *What's left* and Details give each item the same title, scores and dates.
2. **Build** into the scratchpad, never into the repo:
   ```sh
   node .claude/skills/tech-debt-artifact/build.mjs "<scratchpad>/tech-debt.html"
   ```
   It prints the item count, the item-anchor count, any leftover `~~` and any status it couldn't pill, and exits 2 on any of those. That's a rendering bug: fix `build.mjs`, not the doc.
   The "Updated" chip comes from the doc's `**Now (<date>):**` line; the script refuses to build without one. Move that date (and bring the paragraph under it up to date) whenever the doc changes.
3. **Look at it** in light and dark, at desktop and phone width, before publishing a change to `build.mjs` or `page-head.html` (Playwright from the repo's `@playwright/test`, `colorScheme: 'dark'`). A doc-only change needs no screenshots.
4. **Publish** with the `claude-artifacts` MCP tools, no full read of the live page:
   - `get_artifact` with the slug for the live `version`.
   - `list_files` with the slug (the publish tool asks for it once per conversation; the artifact holds `index.html` alone).
   - `publish_files` with `slug`, `base_version` = that version, `files: [{ "as": "index.html", "path": "<scratchpad>/tech-debt.html" }]` and a short `label` (e.g. "Sync with docs/tech-debt.md b316720b"). No `title`, no `icon`, no `shared_live` while `read` is `owner`.
   - A conflict means someone published in between: `get_artifact` again and retry with the new version. Nothing on the page needs keeping, since it is built.
   The artifact stays pinned and private. The publish warns that the page is wrapped in a base style; that's expected (every version has it) and the page's own styles override it.
5. **Report** the new version id and what changed.

## Changing how the page looks

Edit `build.mjs` (structure, pills, chips) or `page-head.html` (styles), rebuild, check (step 3), publish, and commit those files. When `page-head.html` changes, keep its colours as tokens on `:root` with the dark-mode overrides in both places they already appear.

## Common mistakes

| Mistake | Instead |
|---------|---------|
| Editing the published HTML for a quick fix | Fix the markdown (content) or `build.mjs` (presentation), then rebuild |
| Reading the live page before publishing | It's built output; `get_artifact` for the version is all a publish needs |
| `publish_files` without `slug` | That creates a second artifact. Always pass the slug above |
| Building into the repo | Build into the scratchpad. The built page is an output, not a tracked file |
| Treating exit code 2 as a doc problem | It means the renderer missed something; the doc is fine |
| A status written two ways (`Open` in one table, `New` in another) | Write it once in the register; *What's left* reads it from there |
