---
name: task-management
description: Use before adding, changing, closing or listing anything that is open in Stashly — a task, bug, debt item, UI problem, idea, follow-up or "later" — and whenever TASKS.md, docs/tech-debt.md, docs/ui-debt.md or the features in docs/roadmap.md change. Says which file holds the item and how TASKS.md follows it.
---

# Tasks and the debt registers

**The register decides. `TASKS.md` is a list that points to it.** What, where,
when and why go in the register; `TASKS.md` gets one short line with a link. Both
change in the same commit.

| What it is | Where it lives |
|---|---|
| A bug, cleanup, server, data, test or tooling work | [docs/tech-debt.md](../../../docs/tech-debt.md) |
| Anything wrong or missing on a screen | [docs/ui-debt.md](../../../docs/ui-debt.md) |
| A feature or an idea | [docs/roadmap.md](../../../docs/roadmap.md), "Next features and ideas" (`F1`, `F2`, …) |

Search all three first: the item is often there already, and then you add to it.

## Add

1. Take the next free number on the newest `main`. Never reuse or renumber one.
2. Write the entry like its neighbours: the evidence and how it is known, the fix,
   the date, the owner's words. Don't write what you didn't check.
   - **Tech Debt** has four places per item; read `.claude/skills/tech-debt-item/SKILL.md` for them.
   - **UI Debt** has two: the row in *Register* and the `### <n>.` entry. Update the count in *Summary*.
   - **Roadmap** has one: the `### F<n>.` entry.
3. Add the line to `TASKS.md`:
   `- [ ] **<what is wrong, in plain words>** — <what it waits on, if anything> · [Tech Debt <n>](docs/tech-debt.md#<heading>)`

| Section | Holds |
|---|---|
| Active | Can be started now, most important first |
| Waiting On | Needs the owner's yes, an answer or an outside step first |
| Someday | Put off by the owner, or not worth it yet |

## Change

Change the register entry and add a dated status line. Touch `TASKS.md` only when
the title, the section or what it waits on changed.

## Close

Only for a result you saw. In the register: strike the title and write
`Resolved` in Tech Debt, `Fixed` in UI Debt, with the date, the commit and how it
was checked; a built feature moves to *Built* in the roadmap and its `F` entry
goes. Then delete the line from `TASKS.md`. There is no Done list there.

An item that says "only when the owner asks" or waits on the owner stays open
until they say so. Partly done is still open.

## "What's open?"

Answer from `TASKS.md`. Open the register entry before you start an item or
say how it stands.

A tick on `dashboard.html` changes `TASKS.md` alone: close the item in its
register too. Don't add tasks nobody asked for; offer them.

## Before you commit

`node .claude/scripts/check-tasks.mjs` reads the four files and says what doesn't
match. It writes nothing. CI runs it too.
