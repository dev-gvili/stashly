# UI debt list: PR #85 merged, 16 items open
Updated: 2026-12-27T22:25Z · [session](https://claude.ai/code/session_014kBKiuKnGzRSDe7Raf7Vnx)
Status: #78, #80 and #85 are merged; main green after #85 is checked in the task
Next: the owner decides on the phone header idea (20, 29), then the next open items
Branch: main
PR: #85

## Done
- #85 (a4b9bdc0): items 14, 19, 25, 27, 41. Refusals shown beside the control, failed upload's reason, 44px presses, contrast, page headings.

## Decided by the owner
- Hide what isn't connected yet, but keep its code (see "Hidden until connected" in docs/ui-debt.md).
- Nothing merges without the owner's word on that PR.
- The phone header is an idea only; nothing on it was approved.

## Left
- 16 open items. Not covered by 19: Storage's "Empty bucket", duplicates page, notifications panel.
- 18 and 23 need new visual.spec.ts baselines. A change of one text colour can be calculated: new = bg + (old - bg) / old alpha, with bg read from the 22px dot pattern in the same row; it passed CI in #85.
- The next AI feature waits for an empty list.

## Open questions
- 41: does a failed upload get a retry button?
- 35: what "Can edit" on a link should say.
- 22: which single notice Search shows without a usable graphics chip (#62 changes the same check).

## Dead ends
- Leftover e2e folders in the local test account push seeded files off the first page, and favorites, pinned and list-view tests then fail. Clean them before trusting a red.
