# One Space model test: Hebrew and English, 26 Dec 2026

Which model finds the right document or photo from a Hebrew or English query. This is feature 5 in [local-ai-features.md](../local-ai-features.md). Nothing is built, and the owner has not picked a model yet.

**Result:** today's search model, MPNet, does not read Hebrew. EmbeddingGemma 2 and WeMM-Omni 0.9B both do for documents. When each search is made twice, as typed and translated to English, the two are about equal on documents and photos, and only WeMM is also good at sounds. A browser build of WeMM now exists and keeps most of that quality ([below](#wemm-in-the-browser)); its speed and memory on a real graphics card are not measured yet.

## Method

- **Where:** a cloud container, CPU only, transformers.js 4.3.2 on Node, except WeMM, which ran in Python from Tencent's own weights and code. Quality only: speed and memory on a GPU were not measured.
- **Documents:** Belebele (CC BY-SA 4.0), the same passages and questions in both languages. 488 passages and 372 questions, after dropping questions that mention "following" or "passage".
- **Photos:** the first 240 photos of `floschne/xm3600_1k` (Crossmodal-3600, CC BY 4.0), each searched by one caption a person wrote. The Hebrew and English captions were written separately, so they are not translations of each other.
- **Score:** how often the right item ranks first among all of them, and in the first five.
- **Translated:** the Hebrew query turned into English by Earmark's translator (OPUS-MT tc-big, q8), about 0.3 s each.
- **Limits:** public data, not Stashly files. No scans, screenshots, PDF pages or video.

| Model | Files | Input |
|---|---|---|
| MPNet base v2 (search today) | q4, 149 MB, `e086c5e0` | 512 tokens |
| Multilingual E5 small | q8, 118 MB, `main` on the day | 512 tokens, `query:` / `passage:` |
| EmbeddingGemma 2 | q4, 174 MB text + 109 MB vision, `daa72c51` | 1,024 tokens, its search prefixes, 768 numbers |
| WeMM-Omni 0.9B | full weights, 1,921 MB, `027287f5`; 32-bit for text and photos, 16-bit for sounds | no prefix, 1,024 numbers |
| SigLIP 2 base 224 | q8, 283 MB text + 95 MB vision, `dedd1e35` | 64 tokens |

## Documents: right passage first (in the first five)

| Query → passage | MPNet | E5 small | EmbeddingGemma 2 | WeMM-Omni |
|---|---|---|---|---|
| Hebrew → Hebrew | 6.2% (11.3%) | 83.3% (93.0%) | 77.4% (87.6%) | 74.7% (88.2%) |
| Hebrew → English | 6.2% (8.9%) | 51.6% (77.2%) | 66.7% (85.2%) | 48.7% (71.2%) |
| English → Hebrew | 8.3% (13.4%) | 66.9% (87.4%) | 79.6% (92.5%) | 75.5% (89.8%) |
| English → English | 89.5% (95.4%) | 93.3% (98.1%) | 94.1% (98.4%) | 95.2% (99.2%) |
| Translated → Hebrew | 8.3% (15.3%) | not run | 77.2% (91.4%) | 70.4% (88.4%) |
| Translated → English | 83.1% (93.0%) | not run | 89.5% (96.5%) | 91.1% (96.8%) |
| Both → Hebrew | not run | not run | 84.4% (93.5%) | 84.9% (93.5%) |
| Both → English | not run | not run | 86.8% (95.7%) | 89.8% (95.7%) |

"Both" adds the score of the query as typed to the score of its translation. Only queries were translated, never the documents.

## Photos: right photo first (in the first five)

| Query | SigLIP 2 | EmbeddingGemma 2 | WeMM-Omni |
|---|---|---|---|
| Hebrew | 25.8% (50.8%) | 78.3% (94.6%) | 46.2% (67.5%) |
| English | 66.2% (88.3%) | 83.8% (97.1%) | 86.2% (97.9%) |
| Translated | 74.2% (91.7%) | 92.1% (100.0%) | 92.9% (99.2%) |
| Both | not run | 89.6% (100.0%) | 93.3% (99.6%) |

## Sounds: right clip first

The 16 real clips in `tests/e2e/earmark/clips`, cut into 10 s windows every 5 s, silent ones dropped (100 windows). 14 queries per language, written for this test, so the counts can't be compared one to one with the 11 Dec record.

| Query | CLAP (sound search today, q8) | EmbeddingGemma 2 (q4) | WeMM-Omni |
|---|---|---|---|
| English | 14/14 | 8/14 | 13/14 |
| Hebrew | 0/14 | 5/14 | 6/14 |
| Translated | 14/14 | 8/14 | 12/14 |

## What it means

1. **Search by meaning does not work in Hebrew today.** Translating the query does not fix it, because MPNet can't read the Hebrew documents either.
2. **WeMM-Omni is the only model tested that is good at documents, photos and sounds.** It needs the translator: typed Hebrew finds 46.2% of photos and 6 of 14 sounds.
3. **EmbeddingGemma 2 is better at Hebrew as typed**, and needs no translator for documents and photos. It is weak at sounds in every language, as on 11 Dec ([record](earmark-model-test-2026-12-11.md)).
4. **The translator is already in the app** (Earmark's, a 365 MB download, about 0.3 s a query here). A search made both ways works for Hebrew and English files.

## WeMM in the browser

The one ONNX build found (`Rihong/WeMM-Embedding-Omni-0.9B-ONNX-INT8`, unofficial, 867 MB) has no sound, and exports WeMM's attention as a step-by-step loop: 72 s here for 8 Hebrew passages. So we made our own the same day, outside the app.

- **How:** Tencent's weights placed in the graph of `onnx-community/Qwen3.5-0.8B-ONNX-OPT` (`9a4c21d8`, Apache-2.0), the same architecture with that loop as one fused operation. The sound part is exported from Tencent's code.
- **Size:** 762 MB in half precision, 804 MB in full, against 1,921 MB. Weights are 4-bit, and 8-bit where 4 bits hurt (the text layers' output matrices, photos, sounds). The 163 MB word table stays in ordinary memory.
- **No new dependency:** `onnxruntime-web` 1.30.0, already in the app, has WebGPU code for the fused operations.
- **WeMM stores its normalisation weights as an offset from 1.** Copied as they are, the graph runs and gives wrong vectors (0.36 cosine to the original).

Right item first, all on CPU with the full-precision files:

| | Original | Browser build |
|---|---|---|
| Hebrew → Hebrew | 74.7% | 73.1% |
| Hebrew → English | 48.7% | 42.2% |
| English → Hebrew | 75.5% | 71.8% |
| English → English | 95.2% | 95.2% |
| Translated → Hebrew / English | 70.4% / 91.1% | 68.3% / 91.7% |
| Both → Hebrew / English | 84.9% / 89.8% | 80.9% / 89.2% |
| Photos: Hebrew / English | 46.2% / 86.2% | 42.9% / 85.0% |
| Photos: translated / both | 92.9% / 93.3% | 92.9% / 93.3% |
| Sounds: English / Hebrew / translated | 13 / 6 / 12 of 14 | 13 / 6 / 13 of 14 |

Mean cosine to the original's vectors: 0.985 English and 0.968 Hebrew passages, 0.990 photos, 0.985 sounds.

Checked in headless Chromium with one item of each kind, on the CPU and through WebGPU on a software driver (which says nothing about speed). Cosine to the original:

| | CPU | WebGPU |
|---|---|---|
| Hebrew / English search | 0.978 / 0.990 | 0.978 / 0.990 |
| Hebrew passage | 0.971 | 0.962 |
| Sound | 0.982 | 0.978 |
| Photo | 0.990 | 0.936 |

**Open:** WebGPU gives less exact vectors for the longer inputs, most of all the photo. The cause isn't known, and it may be the software driver. The scores above are CPU scores, so they don't cover it.
 **Not checked:** the half-precision files (that driver has no `shader-f16`), and speed and memory on the GTX 1650.

WeMM gives 1,024 or 512 numbers, not 768, so the vector column would change too.

Not run: Jina v5 omni nano, because CC BY-NC does not allow commercial use.

## Before either can replace MPNet

- **GPU check** on the owner's GTX 1650: speed, peak memory, and that the graphics card gives the same results as here.
- **The owner's own files:** a set of real Hebrew and English searches with known answers.
- **Every stored vector is made again.** Vectors from two models can't be compared. Search needs to know which model made each vector during the move, which is a schema decision.
