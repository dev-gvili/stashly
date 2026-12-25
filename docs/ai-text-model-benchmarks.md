# AI text-model benchmarks (WebGPU, 1–2 Dec 2026)

> **Record of 1–2 Dec 2026.** This pipeline runs only on the `/:me/stash/demo` page. On 25 Dec 2026 its text model in the code is still gemma-3-1b-it, whose Hebrew problems are in section 4. What the app runs now: [ai-pipeline.md](ai-pipeline.md).

What was measured while choosing the text model for `correctTranscript`, `summarizeText` and tags in `app/workers/stash.ai.ts`, and why decoding is slow. Every number here was measured; where something was not, it says so.

**Setup.** GTX 1650 (Turing, 4 GB, `shader-f16` supported), Edge 158 and Chrome, transformers.js + onnxruntime-web on WebGPU, `dtype: 'q4f16'` for every model. Test clip: a 342 s Hebrew recording (re-encoded to 16 kHz mono m4a, 2.0 MB). Raw timing rows were written to `.claude/evidence/ai-timing/<date>.jsonl` (gitignored, local only).

## 1. Edge was slow because of an Edge setting, not the pipeline

Worker JavaScript ran roughly 4–38× slower in Edge than in Chrome (a 1e8-iteration integer loop and a 5e7 float32 loop, run in the worker). After the owner changed one Edge setting, Edge matched Chrome. I did not see which setting; Enhanced Security / JIT restriction is the suspect. The pipeline on the clip went from about 810 s to about 250 s.

Users on the restrictive setting will see the slow path. If a bug report says "AI is very slow in Edge", check this first.

Baseline in the fixed Edge, Gemma as the text model:

| Stage | Total | Of which model load |
|---|---|---|
| `detectLanguage` (mms-lid-126) | 5.8 s | 4.5 s |
| `transcribeAudio` (whisper-large-v3-turbo) | 161.9 s | 3.5 s |
| `correctTranscript` (10 chunks) | 82.5 s | chunks about 10 s each, one took 22 s |

## 2. Decode cost follows ORT kernel count, not parameter count

Per generated token, onnxruntime-web WebGPU issues one `writeBuffer` and one `createBindGroup` per kernel, plus a number of queue submits and one readback. The CPU-side cost of those calls is what shows up as ms/token.

| Model | ms/token | Kernels/token | Notes |
|---|---|---|---|
| Qwen3-0.6B | n/a (not re-benched) | about 11 per layer | mixes languages on Hebrew |
| gemma-3-1b-it | 31–40 | 867 (about 33 per layer; the export is unfused) | about 24–58 submits and 1 readback per token |
| Qwen3.5-2B | 63–65 (15.3–15.8 tok/s) | 1,934 | 250 submits and 35 readbacks per token; first token 14.9–18.1 s on every call, even for a prompt of about 100 tokens |

A raw WebGPU submit-and-wait round trip is about 3 ms in every browser, so the GPU itself is not the bottleneck.

Ruled out as causes of slow decoding: ORT profiling on or off (the `ondata` callback never fired, so that comparison was inconclusive rather than negative), the repetition penalty, adapter choice (default, high-performance and low-power are the same GTX 1650), tab throttling, and memory spill.

Consequence: a model with a fused export (fewer kernels) will beat a smaller model with an unfused one. Parameter count is a poor predictor here.

## 3. Loading

- `onnx-community/Qwen3-1.7B-ONNX` (q4f16, one 1.4 GB file with embedded weights) fails with `Can't create a session ... std::bad_alloc`, probably the WASM heap limit during session creation.
- Models shipped with external data (Qwen3.5-2B, Gemma, tiny-aya at 2.4 GB) load.
- Qwen3-4B-Instruct-2507 (2.9 GB): never measured. The attempt was cut off by an unrelated dev-server error.
- `tiny-aya-global-ONNX` was dropped from the comparison: its license is cc-by-nc-4.0 (non-commercial).

## 4. Hebrew correction quality (the open problem)

Judged by the owner reading the corrected text against the raw Whisper text:

- gemma-3-1b-it: drops chunks of text and hallucinates.
- Qwen3-0.6B: mixes English, Hebrew and Japanese.
- Qwen3-1.7B: cannot load (section 3).
- Qwen3.5-2B: **no verdict.** Both full-clip runs were interrupted by page reloads (chunk 1 of 10 took 80 s including the model load). Speed numbers are in section 2.
- Qwen3-4B-Instruct-2507: not measured.

No reference transcript exists, so no WER was computed. Comparisons are by reading.

## 5. Not measured

- Whisper cost in Chrome (only Edge was timed end to end).
- Whisper preprocessing or setting changes (dtype stays `q4f16`); no WER baseline exists to judge them against.
- Correction quality of any model larger than 1B on Hebrew.

## 6. Testing notes for next time

- Two tabs on the same origin share BroadcastChannels. A second tab selecting a text model switches the other tab's worker too, and timing rows from both tabs land in the same file. Run one tab at a time.
- The tab reloaded several times mid-run during the Qwen3.5-2B attempts with no file changes in `app/`, `server/` or `prisma/` in that window. Cause not established (another tab, or an Edge renderer recovery).
- A Vite "Failed to load url ./models" error can persist after the file exists; it needs the dev server restarted or the importing file saved.
