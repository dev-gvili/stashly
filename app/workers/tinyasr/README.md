# TinyASR's program

Telegram's TinyASR as WebAssembly, unchanged. `runtime.ts` is ours and is the only file that talks to it.

| File | SHA-256 |
|---|---|
| `tinyasr-relaxed.wasm`, for browsers with relaxed SIMD | `02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d` |
| `tinyasr.wasm`, for the others | `feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7` |

- **Source:** [dkaraush/tinyasr](https://github.com/dkaraush/tinyasr), `web/`, commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`.
- **Licence:** Apache-2.0 (`LICENSE`), since 29 Dec 2026. Older versions are GPL-3.0: don't take a file from one.
- **Why a copy:** the project is weeks old, and a model file works only with a program of its version. The model files are downloaded from Hugging Face, pinned in `app/ai/features/transcribe/models.ts`.
- **What it can reach:** its one import is a clock. It has no way to the network, the page or storage.
- **One thread.** The builds with threads need `SharedArrayBuffer`, which needs headers the app doesn't send (`docs/speech-plan.md`).

To update: take both files from one commit, change the table and the model pins together, and run `docs/measurements/tinyasr-bench/bench.mjs`.
