# How fast can a Hebrew page be translated? (27 Dec 2026)

**Question (owner).** 25 s a page is far too slow. Can it take a few seconds?

**Answer.** Not on the processor in a browser. Batching and several threads take a page from 55 s to 10 s, with search quality unchanged. A few seconds would need the graphics card, which isn't measured.

Same translator throughout: OPUS-MT tc-big Hebrew→English, q8, real PDF pages read by OCR. The machine is a 4-vCPU cloud computer without a graphics card.

## One real page (2,726 characters), in Chromium

| How | Time |
|---|---|
| One sentence at a time, one thread | 55.4 s |
| **8 sentences together**, one thread | 22.1 s |
| 8 together, one thread, the smaller WASM build | 21.0 s |
| **8 together, 4 threads** | **10.1 s** |

- Several threads need the page to be cross-origin isolated (two response headers). Stashly isn't today, and the headers affect images and files loaded from storage, so that is a change of its own.
- A second page (2,772 characters) took 24.5 s with 8 together and one thread.
- The same work in Node, outside a browser, took 4.8 s per 3,000 characters with 8 together and 14.9 s one at a time. The "25 s a page" in [the mixed drive test](one-space-mixed-drive-test-2026-12-26.md) was Node with other work running, so it was never a browser figure.

## Does batching hurt the search?

All 235 passages of the 57 pages, translated again with 8 together and a length limit, embedded again with Gemma, same 57 Hebrew searches:

| What is indexed | One at a time: first / first 5 | 8 together: first / first 5 |
|---|---|---|
| Hebrew only | 54% / 89% | the same vectors |
| Hebrew and English | 72% / 95% | **72% / 93%** |

A batch sometimes adds stray characters such as `[.] [.]` to a short line.

## Not measured

The translator on a graphics card. An fp16 version of the same model exists (`client-onnx-hub/opus-mt-tc-big-he-en`, 728 MB, CC BY 4.0). The owner's computer.
