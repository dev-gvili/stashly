# Tripwire spike: GLiNER-PII in the browser (2 Dec 2026)

> **Record of 2 Dec 2026; the decision below was taken and Tripwire shipped.** It runs the edge model in fp32 on WebGPU, with quint8 on WASM as the fallback. It scans only when a file is shared: the idle backfill mentioned below was removed on 19 Dec 2026. Current behaviour: feature 1 in [local-ai-features.md](local-ai-features.md).

Phase 1 of the Tripwire build (feature 1 in `docs/local-ai-features.md`). Questions: are the models licensed for us, how big are they, and how do we run them.

## Models (checked on the Hub, 2 Dec 2026)

| Repo | Licence | ONNX quint8 | fp16 | Encoder | Card F1* |
|---|---|---|---|---|---|
| `knowledgator/gliner-pii-edge-v1.0` | Apache-2.0 | 45.8 MB | 90.8 MB | ModernBERT `jhu-clsp/ettin-encoder-32m`, token-level | 75.5% |
| `knowledgator/gliner-pii-small-v1.0` | Apache-2.0 | 82.7 MB | 163.9 MB | token-level | 76.8% |
| `urchade/gliner_multi_pii-v1` (ONNX: `onnx-community/…`) | Apache-2.0 (base card; the ONNX repo carries no licence tag) | n/a | n/a | multilingual, en/fr/de/es/pt/it on the card, **Hebrew not listed** | 76.9% |

\* From the knowledgator card, measured by them on `synthetic-multi-pii-ner-v1`. Not reproduced here.

Edge is the default (plus 3.6 MB `tokenizer.json`). Small adds about 1 point for 1.8× the download. Hebrew isn't covered by any of the three, so the deterministic detectors carry Hebrew documents (the Teudat Zehut check digit works in any language) until a Hebrew-capable model is benchmarked.

## Runtime: our own decoder, not the `gliner` npm package

`gliner` 0.0.19 (last published March 2025) depends on `onnxruntime-web` **1.19.2** and `@xenova/transformers` **2.17.2**. We ship `onnxruntime-web` ^1.30 and `@huggingface/transformers` 4.3, so that package would add a second, older ORT (its own WASM and WebGPU EP) to the bundle. **No new dependency is needed.** The model runs on what we already have, the same way `paddle-ocr.ts` runs PaddleOCR:

- **Tokenizer**: `PreTrainedTokenizer` from `@huggingface/transformers` built from the repo's `tokenizer.json` + `tokenizer_config.json` (byte-level BPE, `add_prefix_space: true`). `<<ENT>>` = 50368, `<<SEP>>` = 50369, `[CLS]` = 50281, `[SEP]` = 50282.
- **Words**: GLiNER's whitespace splitter, `/\w+(?:[-_]\w+)*|\S/gu`, with character offsets kept.
- **Inputs** (all int64, batch first): `input_ids` = `[CLS]` + (`<<ENT>>` label)… + `<<SEP>>` + each word tokenised on its own + `[SEP]`; `attention_mask` all 1; `words_mask` = 1-based word index on each word's first sub-token, 0 elsewhere; `text_lengths` = `[[wordCount]]`.
- **Output**: `logits` shaped **`[batch, words, labels, 3]`** (start, end, inside). The ONNX metadata names the axes `[position, batch_size, sequence_length, 3]`, which is misleading. Read the real dims.
- **Decode**: sigmoid. For each label, a span `st..ed` (at most 12 words) qualifies when start(st), end(ed) and inside(every word in it) all clear the threshold. Score = mean inside. Overlaps still need GLiNER's greedy flat-NER pass (keep the best score) before use.

## Measured (2 Dec 2026)

Chrome on the dev machine, NVIDIA Turing (GTX 1650, `shader-f16`, 2 GiB max buffer), `onnxruntime-web` 1.30 from the CDN, page not cross-origin isolated so WASM is **1 thread** (16 cores available). Edge model, 7 labels. "Short" is an 84-token invoice line; "long" is a 450-token page-sized chunk. Warm figures are medians of 5 (short) and 4 (long) runs.

| File | EP | Session create | Short, warm | Long, warm | Download |
|---|---|---|---|---|---|
| `model.onnx` (fp32) | WebGPU | 601 ms | **110 ms** | **850 ms** | 181 MB |
| `model_quint8.onnx` | WASM | 434 ms | 130 ms | 1,130 ms | 46 MB |
| `model_quint8.onnx` | WebGPU | 1,142 ms | 316 ms | 1,210 ms | 46 MB |
| `model.onnx` (fp32) | WASM | 468 ms | 267 ms | 2,280 ms | 181 MB |
| `model_fp16.onnx` | any | **fails to load** | | | 91 MB |

Node 22 on the Linux VM (WASM, 1 thread) matched the browser's quint8 WASM figure: 129–137 ms warm on the short chunk.

- **fp16 is broken in the published file**: session creation throws a type mismatch at `layers.0/attn/rotary_emb/Cast_1` (float16 output where the graph expects another type). It's an export bug, not a WebGPU one.
- **quint8 gains nothing from WebGPU** (316 ms vs 130 ms on WASM). Its quantized ops fall back to the CPU and pay a GPU round-trip each time. One earlier quint8 WebGPU run never finished in more than 4 minutes. Not reproduced, but a reason not to ship that pairing.
- **fp32 on WebGPU is fastest and finds more**: name 0.92, ID 0.87, IBAN 0.69, card 0.84, email 0.71 (missed by quint8), address 0.83. It also emits low-score cross-label spans (0.33–0.37, e.g. the IBAN as `national id number`) that the flat-NER pass and a threshold around 0.5 remove.
- Long chunks cost about 8× short ones on every path. A 15-page OCR'd PDF (~60 page-sized chunks) is about 50 s on fp32 WebGPU and about 70 s on quint8 WASM. So long files are scanned at upload time and cached, and the share dialog reads the cache. Only short or unscanned files are scanned live inside the 4 s budget.
  - *Superseded 13 Dec 2026 (owner): Tripwire scans when a file is shared, never after an upload, and the share-time scan has no time budget. It stops when the dialog closes. Files saved earlier are scanned by the idle backfill. See feature 1 in `docs/local-ai-features.md`.*

**Still not measured**: real documents. The run on `X:\pdfs` was blocked because that folder wasn't connected to this session.

## Decision needed

- **A. quint8 on WASM in its own worker (46 MB).** It runs everywhere, including phones and machines without WebGPU, and never takes the GPU from OCR, captions or embeddings, because it doesn't go through `ai-queue`. About 25% slower and misses some entities fp32 finds.
- **B. fp32 on WebGPU (181 MB)** through `ai-queue`, with A as the fallback where there's no WebGPU. Faster and more accurate, but a 4× download, and it waits behind GPU jobs.
