# What the browser tells us about GPU memory (13 Dec 2026)

**Question.** The AI queue's GPU budget is `gpuBudgetMB(chosenGpuMemoryGB())` in `app/ai/capabilities.ts`: (GB − 1) × 1000, where GB is the size chosen in Settings → AI & privacy (default 4). `aiTier()` uses the same number. Can the browser tell us a better number without a new dependency?

> **Note, 25 Dec 2026:** Option A has been built. `aiBudgetMB` in `app/ai/capabilities.ts` now sets the budget and gives an integrated GPU a quarter of the device's memory. The text below describes the code of 13 Dec.

**Decision (13 Dec):** pending the owner. See [Options](#options) for the recommendation.

## Correction, 27 Dec 2026

Option B (look the card up by name) was rejected below because many names come in two sizes. **That reason doesn't hold in Chrome and Edge on Windows:** the WebGL string also carries the card's PCI ID, as in the table below (`0x00001F91`), and different sizes usually have different IDs. From the public [PCI ID list](https://github.com/pciutils/pciids) of 27 Dec 2026:

| Name | IDs |
|---|---|
| RTX 4060 Ti | `2803`; the 16 GB version is `2805` |
| RTX 3060 | `2503`, `2504`; the 8 GB version is `24c7` |
| RTX 3050 | 8 GB `2582`, 4 GB `2583`, 6 GB `2584` |
| GTX 1060 | 3 GB `1c02`, 6 GB `1c03` |
| RTX 3080 laptop | `249c` and `24dc` are both listed as "8GB/16GB", so the ID isn't always enough |

How the test sites do it, read from their code and pages:

- [webgpureport.org](https://webgpureport.org) prints `memoryHeaps`. Chrome's source still marks it `WebGPUDeveloperFeatures`, so it appears only with that flag on.
- [inspectmypc.com](https://inspectmypc.com/gpu-detector/) matches the name to a card database and shows "the card's published memory size".

**Chosen instead of a list (owner, 27 Dec): a formula over the card's name.** Scored against Hugging Face's [hardware list](https://github.com/huggingface/huggingface.js/tree/main/packages/tasks/src) (102 consumer cards, seen while writing it: 98 exact, 4 low, 0 high) and the `dbgpu` 2025.12 dataset (171, scored once: 154 exact, 11 low, 4 high, 2 without an answer). "Exact" means it equals a size that card is sold in. The two sets share many cards, so the second isn't fully independent.

```js
// Estimated card memory (GB) from what the browser gives: WebGL name, WebGPU architecture, reported RAM.
const TIERS=[50,60,70,80,90]
const RTX={2:[4,6,8,8,24],3:[4,8,8,10,24],4:[6,8,12,16,24],5:[8,8,12,16,32]}      // desktop, by generation
const RX={5:{5:4,6:6,7:8},6:{4:4,5:4,6:8,7:10,8:16,9:16},7:{6:8,7:12,8:16,9:16}}
export function estimate(name){
  if(!name||/or similar/.test(name)) return null
  const said=/\b(\d{1,3}) ?GB\b/.exec(name); if(said) return +said[1]
  const laptop=/Laptop|Mobile|Max-Q/i.test(name), ti=/\d ?Ti\b/i.test(name), sup=/SUPER/i.test(name)
  let m=/RTX (\d)0(\d)0(?!\d)/.exec(name)
  if(m){
    const g=RTX[m[1]]??RTX[5]; let i=TIERS.indexOf(+m[2]*10); if(i<0) return null
    if(!laptop){ let v=g[i]; if(+m[1]>=4&&i===2&&ti&&(sup||+m[1]>=5)) v=16; if(+m[1]===3&&i===3&&ti) v=12; if(+m[1]===2&&i===3&&ti) v=11; if(+m[1]===2&&i===1&&sup) v=8; return v }
    if(+m[1]===3) return [4,6,8,8,16][i]
    if(+m[1]===2) return g[i]
    if(+m[1]>=5&&i===2&&ti) return 12
    if(+m[1]>=5&&i>=3) return i===3?16:24
    return i<=1?g[i]:g[i-1]                                                       // a laptop card has the memory of the desktop card one step down
  }
  m=/GTX (1[06])(\d)0(?!\d)/.exec(name)
  if(m) return m[1]==='16'?(m[2]==='6'?6:4):m[2]==='8'&&ti?11:({7:8,8:8,6:3}[m[2]]??4)
  m=/RX 90(\d)0/.exec(name); if(m) return +m[1]>=7?(/GRE/.test(name)?12:16):8
  m=/RX (\d)(\d)\d0(M|S)?/.exec(name)
  if(m){const g=RX[m[1]]; if(!g) return null; const step=m[3]&&!(m[1]==='7'&&m[2]==='9'); let k=+m[2]; if(step&&g[k-1]) k--; return (m[1]==='7'&&m[2]==='9'&&!m[3])?(/XTX/.test(name)?24:/XT/.test(name)?20:16):g[k]??null}
  m=/Arc(?:\(TM\))? ([AB])(\d)(\d)0M?\b/.exec(name)
  if(m) return m[1]==='B'?(+m[3]>=8?12:10):+m[2]>=5?8:4
  return null
}
```

No limit the browser reports can replace the name. In Chrome's source `maxBufferSize` on Windows is a constant (`kAssumedMaxBufferSize`), and on Mac and Linux it is the driver's limit for one buffer, not the card's memory. `chrome://gpu` can't be fetched, framed or opened by a website (tried in Chromium).

Limits: the looked-up number is what the card is sold with, not what is free. Firefox replaces the name on purpose (an RTX card becomes "GeForce GTX 980, or similar", `SanitizeRenderer.cpp`). `navigator.deviceMemory` now stops at 32 GB in Chrome, 8 on Android.

## What each browser gives a page (27 Dec 2026)

One page, opened in each real browser. The test machines have no real graphics card, so this shows what a browser gives or hides, not real card names.

| Browser | Card name (WebGL) | Computer's memory |
|---|---|---|
| Chrome 159, Edge 159 (Windows), Edge 159, Opera 142 (Linux) | Given; with the ID on Windows | Given |
| Brave 1.101 (Linux) | Given | **False:** 8 on a 16 GB machine |
| Firefox 162 (Windows, Linux) | "…, or similar" | Not given |
| Safari 27.2 (macOS 26.7) | Always "Apple GPU" | Not given |
| Chrome 109 and 113 (Android emulator) | Given | Given |
| Firefox 162 (Android emulator) | **Hidden**, "Generic Renderer" | Not given |

- `requestAdapter()` gave no adapter on any of them, so WebGPU's vendor and architecture weren't seen here.
- **iPhone and iPad weren't run.** WebKit's source returns the fixed text "Apple GPU" with no platform condition, and on [web3dsurvey.com](https://web3dsurvey.com/webgpu/vendors/apple) 99.83% of iOS reports that name a GPU say `apple`.
- Not run: Chrome, Edge, Firefox and Opera on a Mac (they didn't answer on the test Mac), Opera and Samsung Internet on Android.
- **A phone got too large a budget.** An iPhone counts as integrated and reports no memory, so `aiBudgetMB` assumed 8 GB and allowed 2,000 MB. Since 27 Dec a phone gets at most 1,000 MB (`PHONE_BUDGET_MB`). Neither number was tried on a real phone.

## Machine and method

One desktop, two GPUs:

| | Intel UHD Graphics 630 | NVIDIA GeForce GTX 1650 |
|---|---|---|
| Dedicated memory (Windows driver) | 0 (registry `MemorySize` 64 bytes, WMI `AdapterRAM` 1 GiB placeholder) | 4,294,967,296 B |
| System RAM | 23.7 GB visible, **2.9 GB free** at the time of the run | same |

Browsers: Chrome 158.0.8127.108, Edge 159.0.4402.55, Playwright Chromium (build 1243). Each was launched by a Playwright script (headed, `--enable-unsafe-webgpu`) on an `https://` page, and asked `requestAdapter()` with no preference, `low-power` and `high-performance`. It read `adapter.info`, `adapter.limits`, `adapter.features`, `navigator.deviceMemory` and the WebGL `UNMASKED_RENDERER_WEBGL` string.

Reaching the Intel adapter: every browser got the NVIDIA card, whatever `powerPreference` said. Chrome has a Windows per-app preference for the high-performance GPU, and Edge and Chromium followed the same card without one. `--use-webgpu-power-preference=force-low-power` gave **no adapter at all**. The Intel numbers come from Playwright Chromium with a per-app Windows preference for the power-saving GPU (`HKCU\Software\Microsoft\DirectX\UserGpuPreferences`, removed right after the run).

## What each signal said

| Signal | GTX 1650 | Intel UHD 630 | Predicts usable GPU memory? |
|---|---|---|---|
| `limits.maxBufferSize` | 2,147,483,648 | 2,147,483,648 | **No.** Identical on both |
| `limits.maxStorageBufferBindingSize` | 2,147,483,644 | 2,147,483,644 | **No.** Identical on both |
| `info.vendor` / `info.architecture` | `nvidia` / `turing` | `intel` / `gen-9` | Only the **kind** of GPU: Intel gen-9 is integrated, so its memory is system RAM. Says nothing about a discrete card's size |
| `info.description`, `info.device` | `""`, `""` | `""`, `""` | No: empty without the developer flag |
| `info.memoryHeaps` (only with `--enable-webgpu-developer-features`) | 4,126,146,560 B device-local + 12,701,079,552 B shared | one 12,701,079,552 B heap (device-local and host-visible) | **Yes, exactly**, but no user has the flag on, so it can't be used |
| `navigator.deviceMemory` | 16 | 16 | System RAM, rounded down (23.7 GB → 16). Bounds an integrated GPU; says nothing about a discrete card or about free RAM |
| `shader-f16` | yes | yes | No |
| WebGL `UNMASKED_RENDERER_WEBGL` | `ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F91) Direct3D11 …)` | `ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00009BC5) Direct3D11 …)` | The model name, without a flag. Size would need a name-to-memory table, and many names come in two sizes |

`powerPreference` changed nothing in any browser: all three requests got the same adapter. The WebGL renderer always named the same GPU as the WebGPU adapter (4 of 4 configurations).

`app/ai/capabilities.ts` builds `gpuName` from `description || vendor + architecture`. With `description` empty, Settings shows "nvidia turing" and "intel gen-9".

## Allocation probe (GTX 1650)

Chrome, 256 MiB storage buffers, each written with `queue.writeBuffer` and awaited, inside an `out-of-memory` error scope, capped at 4.5 GB:

- **4,608 MB allocated on a 4 GB card, no out-of-memory error, no lost device.** Windows moved the overflow into shared system memory.
- Each 256 MiB step took 421–969 ms, except one: **10,322 ms** for the step from 3,072 to 3,328 MB, when Windows evicted to make room.

So going over the card's memory doesn't fail. It stalls, and it takes system RAM. The usable dedicated memory on this 4 GB card, with a desktop running, is about 3 GB, which is what today's `gpuBudgetMB(4)` = 3,000 MB assumes.

The Intel adapter wasn't probed this way. Its heap is system RAM, and only 2.9 GB was free, so the probe would have pushed the machine into paging.

## Findings

1. **No signal available to a page tells a discrete card's memory size.** The limits are the same 2 GiB caps on both GPUs. `memoryHeaps` would answer it but is behind a developer flag.
2. **The kind of GPU can be told.** `adapter.info.vendor` and `architecture` say integrated or not for Intel (`gen-9`), Apple, ARM and Qualcomm. AMD can't be told apart: its APUs report the same RDNA architectures as its cards.
3. **On an integrated GPU the limit is system RAM**, and `navigator.deviceMemory` is the only bound a page can read. It reports installed RAM, not free RAM: 16 here, with 2.9 GB free.
4. **A probe can't measure usable memory without hurting the machine.** Over-allocating doesn't fail. It stalls for seconds (10.3 s here) and takes system RAM.
5. **Today's default holds on the GTX 1650.** 3,000 MB is where the eviction stall began.

## Options

**A. A default from the kind of GPU** (recommended). Only when nothing was chosen in Settings:

- Integrated (vendor `intel` with an integrated architecture, `apple`, `arm`, `qualcomm`): budget `min(3000, deviceMemory × 250)` MB, a quarter of reported RAM. That's 3,000 MB at 16 GB or more, 2,000 at 8, 1,000 at 4. Tier T1 whatever size is chosen, because speed limits these GPUs, not memory.
- Everything else: unchanged (4 GB card, 3,000 MB).
- Settings → AI & privacy, memory row: on an integrated GPU, say it shares system memory and how much the models may take, instead of "Browsers don't report it". The size picker stays as an override.
- Tests in `app/ai/__tests__/capabilities.test.ts`: the classification and the budget at deviceMemory 4, 8, 16 and missing.
- On this machine it changes nothing: deviceMemory 16 gives 3,000 MB. It lowers the budget on 8 GB and 4 GB laptops, where 3 GB of models is 37–75% of RAM.
- Unverified: the architecture names Chrome reports for Intel's discrete Arc cards. Without a real Arc card to check, an Arc owner would get the integrated default until they choose a size.

**B. A name-based guess** from the WebGL renderer string ("RTX 4070" → 12 GB). Rejected: the table needs upkeep, and many names come in two sizes (RTX 3060 8/12 GB, RTX 4060 Ti 8/16 GB). A smaller part of it is worth keeping: show the WebGL name ("NVIDIA GeForce GTX 1650") in Settings instead of "nvidia turing".

**C. Measure with an allocation probe.** Rejected: see finding 4.

**D. Keep the manual setting as it is.** Defensible: the default is right on the measured discrete card. The cost is the integrated case on low-RAM machines, and a 12 GB card reloading models until its owner finds the setting.
