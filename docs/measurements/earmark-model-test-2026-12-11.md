# Earmark model test (phase 0), 11 Dec 2026

> **Record of 11 Dec 2026.** Earmark shipped on 12 Dec with CLAP A and the tc-big Hebrew translator. Its vectors are stored as `vector(512)`, so the `halfvec` question under "Not settled here" no longer applies. How it works now: the `stashly-ai-inference` skill, under Earmark.

Which model finds sounds from a typed description, in English and Hebrew, on the owner's desktop. Measured with the dev-only page `/dev/earmark-bench` (branch `earmark`, removed after the pick). The raw exports, the scoring script and every check are in the evidence folder (`.claude/evidence/earmark/phase0/`, git-ignored; a copy is in the project files at `earmark/evidence/phase0/`).

- **Machine:** Windows, Edge 158, NVIDIA GTX 1650 (WebGPU adapter "nvidia · turing", `shader-f16`).
- **Clips:** 15 real recordings: 4 CC0 from Freesound (applause, glass breaking, doorbell, heavy rain) and 11 public domain from Wikimedia Commons (PDSounds), so a CLAP that saw Freesound in training gets no free pass. The church-bells clip had no query in this run (its file name didn't match) and only competed as a wrong answer. Licences are in the evidence's `licences.md`. Lengths 0.8 s to 81.7 s, 514 s in all. None is in the repo.
- **Method:** each clip is cut into 10 s windows with a 5 s hop; a query's score against a clip is its best window's cosine. A query is a hit when its best clip is one it describes. 13 distinct queries per language (two applause clips share one).
- **Speed:** audio seconds embedded per wall-clock second, after one warm-up window.
- **GPU memory:** browsers don't report it, so the worker counted the WebGPU buffers it created and destroyed. It is the model's own peak, not the driver's total.
- **Files:** every file was fetched at a pinned commit and matched its SHA-256 (weights) or Git blob id (small files) before loading.

## Run 5 (final)

| Model | English | Hebrew as typed | Hebrew via tc-big | Hebrew via mul-en | × real time | GPU buffers peak |
|---|---|---|---|---|---|---|
| CLAP A, fp16 audio on GPU | 13/13 | 1/13 | 12/13 | 3/13 | 178× | 77 MB |
| CLAP B, fp16 audio on GPU | 12/13 | 1/13 | 13/13 | 5/13 | 140× | 155 MB |
| CLAP A, q8 audio on CPU | 13/13 | 1/13 | 12/13 | 3/13 | 27× | CPU only |
| CLAP B, q8 audio on CPU | 12/13 | 1/13 | 13/13 | 5/13 | 14× | CPU only |
| EmbeddingGemma 2, q4f16 | 7/13 | 2/13 | 7/13 | 2/13 | 52× | 376 MB |
| EmbeddingGemma 2, fp16 | 7/13 | 2/13 | 6/13 | 2/13 | 43× | 1141 MB |
| EmbeddingGemma 2, q8 audio + q4f16 text | 6/13 | 2/13 | 4/13 | 3/13 | 33× | 594 MB |
| EmbeddingGemma 2, q8 audio + q4 text | 6/13 | 2/13 | 4/13 | 3/13 | 28× | 638 MB |

Misses for CLAP A fp16: none in English; through tc-big, "Washing machine" ranked the chainsaw clip first.

## What decided it

1. **CLAP A beat EmbeddingGemma 2 clearly on sounds**: 13 of 13 against 7 of 13 in English, at about 3.4× the speed and a fifth of the GPU memory. Plan v2's rule was "EmbeddingGemma 2 wins unless CLAP finds clearly more of the right moments". fp16 and q4 variants didn't close the gap, so precision isn't the cause.
2. **Neither model reads Hebrew** (1 and 2 of 13 as typed). A Hebrew→English translator on the CPU first fixes it for CLAP: 12 of 13 with OPUS-MT tc-big (150–400 ms per query, warm). The many-to-English OPUS model produced nonsense.
3. **CLAP A over CLAP B**: equal accuracy (13/12 against 12/13), faster (178× against 140×) and half the GPU memory (77 against 155 MB) and download.
4. **q8 on the CPU** keeps the same accuracy for browsers without WebGPU, at 27× real time.

Earlier runs (one clip, then six Freesound clips with and without translators) pointed the same way; all five are in the evidence's `scores.md`.

## Not settled here

- **The translator.** tc-big is Hebrew only. Earmark needs a many-to-many (at least many-to-English) translator; see `docs/local-ai-features.md`, feature 3.
- **The multilingual CLAP** (`northlight-ai/clap-htsat-multilingual-onnx`) was added to the page but never run.
- **Production pgvector** must be 0.7 or later for `halfvec(512)`; not checked yet.
