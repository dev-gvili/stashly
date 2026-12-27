# Whisper speed test for weak devices

Phase 1 of [the Whisper plan](../../whisper-plan.md). It runs large-v3-turbo (q4f16) and the smaller Whisper small (q4) in a hidden Chrome window on the computer's own graphics chip, plus the ECAPA language detector on the processor. It isn't part of the app and changes nothing in the checkout.

```bash
node docs/measurements/whisper-bench/bench.mjs <checkout with node_modules>
```

- **Prints** one JSON result: load time, time to the first 30 s of text, time for the whole clip, word errors, the lowest free memory during each run, and both detectors' answers.
- **Downloads** about 950 MB into `stashly-whisper-bench` in the system's temp folder and deletes that folder at the end.
- **Refuses to run** with under 4 GB of free disk, under 2.5 GB of free memory, a processor more than 50% busy, or no real graphics adapter. One model run stops after 12 minutes.
- `--part=detector`, `small`, `turbo` or `clean` does one piece per command, for a machine where a command can't run long. Run each model part twice (the second run shows a repeat start), and always finish with `clean`, which deletes the downloads. A part stops after 7 minutes, not counting its download.
- `--part=long` compares three ways to cut 5 minutes of speech into pieces of about 60 s, with large-v3-turbo only: `asBefore` (the demo's way, nothing shared between pieces), `share5s` (5 s shared, repeated words removed) and `quietCut` (cut at the quietest moment in the last 10 s of a piece). It reports word errors, time to the first piece's text and total time, and stops after 25 minutes.
- `--smoke` checks the script itself with a tiny model on the processor. Its numbers mean nothing.

**Clips:** `he.ogg` and `en.ogg` are recordings of people reading sentences from [FLEURS](https://huggingface.co/datasets/google/fleurs) (Google, CC BY 4.0), dev split, joined and re-encoded as Opus. The reference text is in `clips.json`. Every sentence is brought to the same volume: the originals differ by up to 48 dB, and in the first version of these clips Whisper skipped the quiet ones. Clean read speech is the easy case: noise, phone calls and mixed Hebrew and English still need real recordings.

**Long clips:** `he-long.ogg` (40 sentences, 304.5 s) and `en-long.ogg` (33 sentences, 301.5 s) are made the same way. Their sentences are joined with their own short silences, so a quiet moment is easier to find than in ordinary talk or music.

**Overlap:** `stride_length_s: 5` in transformers.js means 5 s on each side of a window, so neighbouring 30 s windows share 10 s. This is the demo's setting, kept as the baseline.
