# One Space (one search over everything), and the folder-move fix
Updated: 2026-12-27T23:05Z · [session](https://claude.ai/code/session_014kBKisF4SkexGQm84Z4pUX)
Status: phases 1 and 2 are on main (#62, bf07d8e, 27 Dec); CI and the preview deploy are green; the switch is off
Next: phase 3, the check on a computer with only Intel graphics and on a phone; or phase 4 (one mixed list) if the owner asks for it first
Branch: claude/kind-goldberg-ufgua9
PR: #62 (merged)

## Done
- The move fix (item 112) is on `main` through #74.
- Phase 1: the `SpaceVector` table and `app/.server/space-actions.ts` (547a64bd). CI green on 27 Dec.
- Plan and measurements: `docs/one-space-plan.md`, `docs/measurements/one-space-*.md`.
- Measured 27 Dec on real Hebrew passages (about 700 tokens each): 1 passage takes 517 MB of graphics memory, 4 take 1,392, 8 take 2,406, 16 take 3,869. The plan's lower numbers were for 512 tokens.
- Gemma scores nearly every pair 0.5 to 0.8, so MPNet's 0.15 cutoff doesn't work for it.

- Phase 2: reading while idle, search with the new model, `docs/measurements/one-space-text-2026-12-27.md`. 372 real questions through the app's search: Hebrew to Hebrew right first 6.2% before, 77.2% now; English 89.2% before, 93.8% now. 2,738 unit tests pass locally.

- The four unused `SpaceVector` indexes are dropped (`20261227203000`): a save of 32 passages 37 ms before, 18 ms after. Its queries go by the drive, not the uploader. 3,044 unit tests pass.

## Left
- Not One Space's: main's first CI run after the merge failed because restoring 22,000 items took 49 s (`item-trash-access`), and tests queued behind its lock. The same test failed at 20:37 on a branch without this code (c5c0b8c). One rerun passed. The cause of the slow run is not proven.
- The computer test is ready, not run on a real chip: `npx tsx scripts/weak-device-test/run.ts`, from a session already connected to the Windows PC.
- Phase 3 needs a weak device with real graphics (Intel only, or a phone). The switch stays off until then.
- A new file puts a drive back on the old search until its text is read, up to 15 minutes. Fix before the switch goes on.

## Decided by the owner
- EmbeddingGemma 2 for text, photos and video frames; Earmark keeps the sounds. (26 Dec)
- The `SpaceVector` table is approved. (27 Dec)
- One mixed list of results: yes. A switch for pictures and videos: yes. (27 Dec)
- Hebrew search finds Hebrew documents from the first version, tested on real Hebrew files; background translation comes next, only for people with Hebrew files. (27 Dec)
- Drop the four unused indexes: yes. (27 Dec)
- Merge #62 after #84: yes. (27 Dec)
- No more access requests for the Windows PC from this session. (27 Dec)

## Dead ends
- Searching the cosine index that all drives share: it returned 0 of a small drive's 60 passages. The search reads only the owner's own vectors.
