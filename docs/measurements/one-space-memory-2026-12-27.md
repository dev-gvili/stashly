# One Space: do the models fit? (27 Dec 2026)

**Question (owner).** A search uses several models. On a 4 GB card we take 3 GB and leave 1 GB for the browser. Do they fit together?

**Answer.** For a search, yes: only one model uses the graphics card, and it takes 180 MB. For indexing, not as the app works today: Gemma with today's batch of 16 passages takes 2,497 MB, which doesn't fit beside OCR. Loaded one after the other, each fits (owner, 27 Dec): see [the plan](../one-space-plan.md#does-it-fit-in-memory).

## Method

- **Graphics memory:** real Chromium with WebGPU on a software graphics driver (SwiftShader), in the cloud. The page counted every WebGPU buffer the model created and destroyed, the same method as the [Earmark test](earmark-model-test-2026-12-11.md). Files: q4, `daa72c51` for Gemma and `e086c5e0` for MPNet. Passages of 512 tokens.
- **Check of the method:** MPNet with 16 passages counts 1,235 MB here. On the GTX 1650 it measured 1,330 MB as real process memory (8 Dec). So the count is close, and slightly low.
- **Ordinary memory:** a Node process running each model on the CPU, growth over an empty process.
- **Limits:** the driver is software, so the speeds mean nothing and aren't given. The runs with 4 or more passages and the photo were stopped before the calculation ended; memory is requested in the first seconds and didn't grow for the rest of the 80 s or more that was watched. The runs that finished (a search, and one passage) also peaked in the first seconds.

## Graphics card

| Work | Gemma | MPNet (today) |
|---|---|---|
| One search | **180 MB** | 149 MB |
| Indexing 1 passage | 361 MB | 222 MB |
| 4 passages at once | **930 MB** | 473 MB |
| 8 passages | 1,304 MB | 775 MB |
| 16 passages (the app today) | **2,497 MB** | 1,235 MB |
| One photo | 497 MB | – |

Already measured on the GTX 1650: OCR 1,410 MB, Earmark listening to a file 77 MB.

## Ordinary memory during a search

Earmark's search and its translator run on the CPU by design (`earmark-query.worker.ts`), so they take none of the 3 GB.

| Model | Peak |
|---|---|
| Earmark, text side | 258 MB |
| Hebrew translator | 660 MB |
| Both | 736 MB |

Four short Hebrew searches took 51–79 ms each with both loaded, on this machine's CPU. On the GTX 1650 computer's own CPU the translator took 150–400 ms (11 Dec).

## Not measured

Gemma's speed and answers on a real graphics card, on Intel graphics or on a phone. Ordinary memory inside a browser.
