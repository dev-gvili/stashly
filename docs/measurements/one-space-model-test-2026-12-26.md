# One Space model test: Hebrew and English, 26 Dec 2026

Which model finds the right document or photo from a Hebrew or English query. This is feature 5 in [local-ai-features.md](../local-ai-features.md). Nothing is built, and the owner has not picked a model yet.

**Result:** EmbeddingGemma 2 reads Hebrew for documents and photos. Today's search model, MPNet, does not.

## Method

- **Where:** a cloud container, CPU only, transformers.js 4.3.2 on Node. Quality only: speed and memory on a GPU were not measured.
- **Documents:** Belebele (CC BY-SA 4.0), the same passages and questions in both languages. 488 passages and 372 questions, after dropping questions that mention "following" or "passage".
- **Photos:** the first 240 photos of `floschne/xm3600_1k` (Crossmodal-3600, CC BY 4.0), each searched by one caption a person wrote. The Hebrew and English captions were written separately, so they are not translations of each other.
- **Score:** how often the right item ranks first among all of them, and in the first five.
- **Translated:** the Hebrew query turned into English by Earmark's translator (OPUS-MT tc-big, q8), about 0.3 s each.
- **Limits:** public data, not Stashly files. No scans, screenshots, PDF pages or video. Audio was not tested again.

| Model | Files | Input |
|---|---|---|
| MPNet base v2 (search today) | q4, 149 MB, `e086c5e0` | 512 tokens |
| Multilingual E5 small | q8, 118 MB, `main` on the day | 512 tokens, `query:` / `passage:` |
| EmbeddingGemma 2 | q4, 174 MB text + 109 MB vision, `daa72c51` | 1,024 tokens, its search prefixes, 768 numbers |
| SigLIP 2 base 224 | q8, 283 MB text + 95 MB vision, `dedd1e35` | 64 tokens |

## Documents: right passage first (in the first five)

| Query → passage | MPNet | E5 small | EmbeddingGemma 2 |
|---|---|---|---|
| Hebrew → Hebrew | 6.2% (11.3%) | 83.3% (93.0%) | 77.4% (87.6%) |
| Hebrew → English | 6.2% (8.9%) | 51.6% (77.2%) | 66.7% (85.2%) |
| English → Hebrew | 8.3% (13.4%) | 66.9% (87.4%) | 79.6% (92.5%) |
| English → English | 89.5% (95.4%) | 93.3% (98.1%) | 94.1% (98.4%) |
| Translated → English | 83.1% (93.0%) | not run | 89.5% (96.5%) |
| Translated → Hebrew | 8.3% (15.3%) | not run | 77.2% (91.4%) |

## Photos: right photo first (in the first five)

| Query | SigLIP 2 | EmbeddingGemma 2 |
|---|---|---|
| Hebrew | 25.8% (50.8%) | 78.3% (94.6%) |
| English | 66.2% (88.3%) | 83.8% (97.1%) |
| Translated | 74.2% (91.7%) | 92.1% (100.0%) |

## What it means

1. **Search by meaning does not work in Hebrew today.** Translating the query does not fix it, because MPNet can't read the Hebrew documents either.
2. **EmbeddingGemma 2 is the best single model tested.** Only E5 beat it, in Hebrew → Hebrew, and E5 reads text only.
3. **Translating the query helps EmbeddingGemma 2** on photos and English documents, not on Hebrew documents. It costs a 365 MB download, so it is an option, not a need.
4. **Sounds are different.** On 11 Dec it found 2 of 13 sounds in Hebrew and 7 of 13 in English, against CLAP's 12 (translated) and 13 ([record](earmark-model-test-2026-12-11.md)).

Other models looked at: Jina v5 omni nano is CC BY-NC, so not for commercial use. WeMM-Embedding-Omni 0.9B is Apache-2.0, but the one ONNX build found has no audio or video and is 867 MB. It was not run.

## Before it can replace MPNet

- **GPU check** on the owner's GTX 1650: speed, peak memory, and that q4 gives the same vectors as here.
- **The owner's own files:** a set of real Hebrew and English searches with known answers.
- **Every stored vector is made again.** Both models give 768 numbers, so the column fits, but their vectors can't be compared. Search needs to know which model made each vector during the move, which is a schema decision.
