# Preview, permissions, README and UI debt — 2026-12-25

## Shipped
- `7e742fc7` `fix(api): use the existing access rules on every resource route` (#57): every resource route checks access before it answers.
- `ce4b00f4` `fix(errors): keep the app usable while the database can't be reached` (#56).

## Open pull requests
- **README and docs** (`claude/readme-and-docs`): the README rewrite with new pictures, `docs/ui-debt.md`, the Colab notebook and this note.
- **Error messages** (`claude/error-messages`): typed codes and readable messages for refusals that answered 500. Built on #57: the access check runs first, so an item that is gone and one that isn't yours both answer 403.

Read the two pull requests for their CI state. Merge order doesn't matter; they share no file.

## Not done
- **UI debt**: 31 items in `docs/ui-debt.md`, none fixed. The worst: share links open nothing, phone file cards have no menu or checkbox, list view is blank in three places, two "More" actions on the file page do nothing. The owner picks the order.
- **Colab notebook**: never run on a real GPU. Needs one run by the owner (Runtime, T4 GPU, Run all). If Colab itself gets in the way, drop it.
- **29 smaller error-message suggestions** from the review: refusals that cards, toolbar and dialogs don't show (`docs/ui-debt.md`, "A refused action says nothing").
- **Preview app**: it updates for pull requests, not for pushes to `main`. Proposed, not decided.
- **Old test buckets**: about 126 are left. Delete none until the owner approves exact names, then set the repository variable `SWEEP_CI_BUCKETS=apply`.
- **Handoffs on the owner's other computer** (Echo, 8 Dec): not copied. Ask for the folder; the computer must have Claude open.

## Waiting for the owner
1. Licence: there is no licence file. MIT was suggested.
2. A proposed change to share links was stopped by the owner. Don't touch it without a clear yes.
3. `CLAUDE.md`: no change is approved.
4. Remove the unused Prisma Accelerate extension and its package?
5. Delete outdated docs: `docs/prisma-models.md`, the "Future Local-AI Features" page, three Copilot files in `.github/`?

## You must run
Nothing for these pull requests: no migration and no new dependency.

## Known-broken
- An empty `STRIPE_SECRET_KEY` makes every request answer 500, and `.env.example` doesn't say so.
- Restoring a version answers 500 (a BigInt in the answer).
- The client calls `/api/subscriptions`; the route is `/api/subscription`.
- Stale facts in `Roadmap.md`, `TASKS.md` and the AI section of `CLAUDE.md`.
- Tech-debt item 112 has no score yet.

## Context worth keeping
- **No money**: only free services, everything local first, no domain and no production yet. GitHub is the project's main home.
- The owner reads on a phone: direct links, short tables, English. No windows or popups on the shared computer.
- Eight parallel workers used a whole five-hour allowance in about six minutes. Two at most, a cheaper model for bulk reading, urgent small tasks first.
- Real services in every test; Stripe is the only fake. Capture a "before" ahead of any change.
