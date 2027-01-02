# Whisper: speech transcription as an AI feature
Updated: 2026-12-27T22:53Z · [session](https://claude.ai/code/session_014kBKiwb5LiVtte88EJvUwA)
Status: measuring on a weak device; nothing is built; the next test is ready to run
Next: from a session already on the Windows PC with Intel graphics, run the test under Left, then put its numbers here
Branch: claude/elegant-goldberg-poouvr
PR: #65

## Done
- `docs/whisper-plan.md` and a speed test in `docs/measurements/whisper-bench/`.
- First run on an Intel i3-1315U, 27 Dec: large-v3-turbo about as fast as small (first text 6.0 against 5.1 s in Hebrew, 9.6 against 8.8 s in English), 3.6 to 3.9 GB less free memory with either. Its accuracy numbers are invalid: the clips' volume was uneven, now fixed.
- Evening out the volume cut wrong Hebrew words from 53.6% to 27.5% (turbo on a server CPU, not in the browser).
- Latest `main` merged in on 27 Dec.

## Left
- The test (about 20 to 30 min, estimated; hidden Chrome, about 700 MB downloaded to temp and deleted). In Git Bash in the checkout, as one background command:
  `B=$(mktemp -d); R=.claude/evidence/whisper-bench; mkdir -p $R; git fetch -q origin claude/elegant-goldberg-poouvr && git archive FETCH_HEAD docs/measurements/whisper-bench | tar -x -C $B && for p in turbo long clean; do node $B/docs/measurements/whisper-bench/bench.mjs . --part=$p > $R/2-$p.json 2> $R/2-$p.log; done`
  Then save here, per language: `wordErrorPercent`, `firstWindowS`, `fullS` (turbo) and the same for the three ways (long).
- A phone: not measured.
- #65 conflicts with `main` since #62 merged, in `tests/e2e/earmark.spec.ts` only: keep the version on `main`. The merge was tried and works; the commit waits for the owner because the bug-fix commit check refuses it in this session.
- The two `recordItemActivities` problems found here are fixed in draft PR #87, which waits for the owner.

## Decided by the owner
- Use large-v3-turbo, not a smaller Whisper: far more accurate, above all in Hebrew. (27 Dec)
- Long audio is cut into 60 s pieces, 30 s windows inside, 5 s overlap. (27 Dec)
- The database part isn't approved; first check it against other sessions' work. #62 changes the same search table. (27 Dec)

## Open questions
- Button only at first, with the automatic run off?
- A transcript table, with the unused switch set to off for everyone?
- One "Transcribe speech" switch for audio and video?
- Add the plan check now, open to all until billing works?
- Settings in two groups: runs by itself, runs when asked?
