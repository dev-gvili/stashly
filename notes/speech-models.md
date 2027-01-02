# TinyASR or Whisper: which speech model fits Stashly
Updated: 2026-12-31T19:05Z · [session](https://claude.ai/code/session_014kBKisPjr9URbt2GEeHDHa)
Status: measured twice, recommendation is TinyASR; nothing is built; waiting for the owner's choice
Next: after a choice, measure on a Windows PC with an Intel GPU and on a phone, then plan the "Transcribe" button. Don't start before that
Branch: claude/project-thread-skload (empty again; the test files are in its history up to 0803ca40, bench/speech)

## Done
- Exact Whisper files (large-v3-turbo q4f16, transformers.js 4.3.2) in Chrome on GitHub's computers, on the processor: English 5 min 5.3% words wrong, Hebrew 5 min 66.2%
- Final score on everyday Hebrew videos not used for tuning: TinyASR tuned 14.9%, Whisper tuned 19.3%, Whisper with the plan's settings 20.7%, ivrit.ai's Hebrew turbo (tuned) 15.3%
- English read aloud: TinyASR 7.8%, Whisper 6.2%. English meetings: 20.8% and 20.9%
- TinyASR in Chrome, one thread: 5 minutes of Hebrew in 31 to 36 s; 45 MB download; Apache 2.0 since 29 December 2026
- A weak-computer test for both models, tried on a GitHub Windows computer without a graphics chip

## Left
- Weak computer and phone: not measured
- Real voice messages and phone calls: no free recordings with a transcript were found

## Decided by the owner
- Best possible accuracy, Hebrew first and English too; either model may win (31 Dec)
- Compare with the exact Hugging Face files of large-v3-turbo, not Whisper small (31 Dec)

## Dead ends
- Overlapping 30 s windows (chunk 30, stride 5) for Whisper in Hebrew: the joining drops whole sentences. Cut at quiet moments, 15 to 29 s, and even out the volume
- No gain: a Hebrew prompt, Whisper's time marks, wider search and the recording's title for TinyASR
- TinyASR's default search skips unsure words. What helped: a second greedy pass (beam 1), adding back words where the first pass wrote nothing
- q4f16 on software WebGPU at GitHub: no shader-f16. It runs on wasm
