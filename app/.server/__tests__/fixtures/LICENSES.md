# Test data in this folder

`space-text.json`: 32 passages (16 Hebrew, 16 English) and the questions about
them, from [Belebele](https://huggingface.co/datasets/facebook/belebele) (Meta),
whose passages come from FLORES-200. Licence: CC BY-SA 4.0. The texts are
unchanged. The vectors beside them were made by us on 27 Dec 2026 with
EmbeddingGemma 2 (`onnx-community/embeddinggemma-2-ONNX`, commit `daa72c51`, q4,
on the CPU), with the prompts in `app/utils/space.ts`. They are float32,
little-endian, in base64.
