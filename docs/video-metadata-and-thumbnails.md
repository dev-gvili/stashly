# Video metadata and thumbnails: `getVideoMetadata` and `generateVideoThumbnail`

Both functions live in `app/utils/video.ts`. Each loads the video into a hidden `<video>` element on the **main thread** (a `<video>` can't exist in a worker) and reads one thing from it: the first returns width, height and duration, the second returns a JPEG frame.

Written 16 Nov 2026 while investigating "MKV uploads have no metadata and some have no thumbnail". Measurements are from the dev database and the owner's 31 MKV files. [The MKV investigation](#the-mkv-investigation-measured) is a record of that day; the rest describes the current code (checked 25 Dec 2026).

## Table of contents

1. [Summary](#summary)
2. [Where they are used](#where-they-are-used)
3. [End-to-end flow](#end-to-end-flow)
4. [`getVideoMetadata` step by step](#getvideometadata-step-by-step)
5. [`generateVideoThumbnail` step by step](#generatevideothumbnail-step-by-step)
6. [From file to stored facet](#from-file-to-stored-facet)
7. [Where the original comes from, and the 16 MiB cap](#where-the-original-comes-from-and-the-16-mib-cap)
8. [Known issues](#known-issues)
9. [The MKV investigation, measured](#the-mkv-investigation-measured)
10. [File map](#file-map)

---

## Summary

| | `getVideoMetadata(file)` | `generateVideoThumbnail(file \| url)` |
|---|---|---|
| Input | a `File` | a `File`, or a URL string (legacy gallery) |
| Output | `{ width, height, duration } \| null` | a JPEG data URL (quality 0.7) `\| null` |
| Used by | `extractMediaMetadata` (indexing, after an upload) and the metadata backfill | the `video` thumbnail producer (stage 1), and `Gallery.tsx`'s `VideoItem` |
| Settles when | `loadedmetadata` or `error` | a non-black frame was drawn, every candidate time was tried, 60 polls found no frame, or `error` |
| Timeout | **none** (the backfill wraps it in 20 s) | **none** |
| Cleans up | revokes its object URL on success or error | revokes its object URL when it finishes |

Neither reads a codec, bit rate, frame rate or container: a `<video>` element does not expose them. Since 16 Nov `app/utils/video-container.ts` reads those from the container header and `extractMediaMetadata` merges both (see [Container header](#container-header-and-the-metadata-backfill)).

---

## Where they are used

```mermaid
flowchart TB
    subgraph meta["Metadata path (indexing, runs for every upload)"]
        U1["upload-thumbnail-runner.tsx<br/>status = itemCreated"] --> EQ["enqueueIndexing(id, file)"]
        EQ --> IQ["indexing-queue.machine<br/>2 slots, oldest first"]
        IQ --> IM["indexing-item.machine<br/>readingMetadata"]
        IM --> EX["extractMediaMetadata(file)<br/>media-metadata.ts<br/>file.type startsWith 'video/'"]
        EX --> GVM["getVideoMetadata(file)"]
    end

    subgraph thumb["Thumbnail path (only when the card is on screen)"]
        V1["useThumbnailWhenVisible<br/>IntersectionObserver"] --> TM["thumbnail-manager.machine<br/>memory lane / download lane"]
        TM --> TI["thumbnail-item.machine"]
        TI --> S1["generateStage1Preview(file)"]
        S1 --> VP["videoProducer.preview<br/>thumbnail-stages/video.ts"]
        VP --> GVT["generateVideoThumbnail(file)"]
    end

    subgraph legacy["Legacy gallery (/stash/videos, workspaces; both unlinked)"]
        G1["Gallery.tsx VideoItem<br/>useEffect on src"] --> GVT2["generateVideoThumbnail(src: string)"]
    end
```

Callers, from a grep of `app/`:

| Caller | Function | Why |
|---|---|---|
| `app/utils/media-metadata.ts` (`extractMediaMetadata`) | `getVideoMetadata` | the video's size and length as the browser plays it |
| `app/utils/metadata-backfill.ts` | `getVideoMetadata`, on the first 3 MB | the same, for a video whose upload-time step never ran |
| `app/utils/thumbnail-stages/video.ts` (`videoProducer.preview`) | `generateVideoThumbnail` | a video thumbnail is a frame, and stage 2 resizes that frame as an image |
| `app/components/Gallery.tsx` (`VideoItem`) | `generateVideoThumbnail` with a URL | poster frame on `/stash/videos`, served by the old gallery. The Gallery page (`/stash/images`) shows videos too, but through `components/gallery/` and the normal thumbnail path |

---

## End-to-end flow

An uploaded video goes down two independent paths. They share nothing but the `File`.

```mermaid
sequenceDiagram
    autonumber
    participant UP as upload.machine
    participant RUN as upload-thumbnail-runner
    participant IDX as indexing queue
    participant META as extractMediaMetadata
    participant VID as video.ts
    participant API as POST /api/items
    participant DB as Postgres (Video)
    participant CARD as ItemCard (on screen)
    participant TM as thumbnail manager
    participant S3 as S3 (Tigris)

    UP->>RUN: status = itemCreated (row exists)
    RUN->>IDX: enqueueIndexing(id, file)
    RUN->>TM: holdUploadedFile(id, file)

    Note over IDX,DB: Metadata path: always, even for cards nobody sees
    IDX->>META: readingMetadata (file)
    META->>VID: getVideoMetadata(file)
    VID-->>META: { width, height, duration } or null
    META->>META: readVideoContainer(file), mergeVideoMetadata
    META-->>IDX: MediaMetadata { size, length, codec, frame rate, audio, … }
    IDX->>API: save_media_metadata
    API->>DB: upsertVideoFacet(itemId, fields)

    Note over CARD,S3: Thumbnail path: only when the card is visible
    CARD->>TM: requestThumbnail (IntersectionObserver)
    TM->>VID: stage 1: generateVideoThumbnail(file)
    VID-->>TM: JPEG data URL
    TM->>TM: stage 2: resizeImage(frame) in compute worker, 512px WebP
    TM->>API: GET ?intent=presign
    TM->>S3: PUT thumbnails/{itemId}.webp
    TM->>API: PATCH stage 2
```

---

## `getVideoMetadata` step by step

`app/utils/video.ts`

```mermaid
flowchart TD
    A(["getVideoMetadata(file)"]) --> B["video = document.createElement('video')<br/>url = URL.createObjectURL(file)<br/>video.src = url, muted, preload = 'metadata'"]
    B --> C["add once-listeners:<br/>loadedmetadata, error"]
    C --> D["video.load()"]
    D --> E{"first event"}
    E -->|loadedmetadata| F["URL.revokeObjectURL(url)<br/>resolve({ width: videoWidth,<br/>height: videoHeight, duration })"]
    E -->|error| G["URL.revokeObjectURL(url)<br/>resolve(null)"]
    E -->|"neither ever fires"| H["promise never settles<br/>(no timeout)"]
    style H fill:#7f1d1d,color:#fff
```

- **Input:** a `File`. Its `type` matters only for the caller's `startsWith('video/')` check; Chrome sniffs the container from the bytes.
- **Output:** `{ width, height, duration }` in pixels and seconds (`duration` is a float, `Infinity` for a recording with no length), or `null`.
- **Caller** (`extractMediaMetadata`): merges the three values with the container header through `mergeVideoMetadata`; on a `null` the header's own values are used.
- **Decoding:** `preload='metadata'` reads the container header, not frames. In the owner's Chrome 31 of 31 MKVs (24 AV1, 7 H.264) settled in 3-7 ms.

---

## `generateVideoThumbnail` step by step

`app/utils/video.ts`. It has two overloads, `File` and `string`. A `File` becomes an object URL (revoked when done); a string is used as is, with `crossOrigin='anonymous'`, so a URL needs CORS to be drawn to a canvas.

```mermaid
flowchart TD
    A(["generateVideoThumbnail(source)"]) --> B["video element<br/>muted, playsInline, crossOrigin = anonymous<br/>src = objectURL(file) or the URL"]
    B --> C["canvas + 2d context<br/>willReadFrequently"]
    C --> D["video.load()"]
    D --> E{"event"}
    E -->|error| ZNULL(["cleanup, resolve(null)"])
    E -->|loadedmetadata| F["d = duration, or 20 if not finite<br/>candidates = videoFrameTimes(d, covered)<br/>whole file: min(1, 0.1d), 0.1d, 0.25d, 0.5d<br/>drop times within 0.5 s of an earlier one"]
    F --> G["video.currentTime = candidates[0]"]
    G --> H(["seeked"])
    H --> I["waitForFrame(60)"]
    I --> J["measure(): draw frame, mean luminance<br/>of every 997th pixel, skipping alpha 0"]
    J --> K{"luminance"}
    K -->|"null: canvas still blank"| L{"tries left?"}
    L -->|yes| M["wait 50 ms, retry"] --> I
    L -->|"no (60 polls = 3 s)"| FIN
    K -->|number| N["keep it if brighter than best<br/>(JPEG data URL, quality 0.7)"]
    N --> O{"best >= 12 (not black)<br/>or no candidates left?"}
    O -->|yes| FIN(["cleanup, resolve(best dataUrl or null)"])
    O -->|no| P["video.currentTime = next candidate"] --> H
```

- **Output:** a JPEG data URL, or `null` (decode error, or no frame drawn). The thumbnail machine turns it into a `Blob` with `dataUrlToBlob`, and stage 2 resizes it to a 512 px WebP in the compute worker.
- **Why the retries:** `seeked` fires when the seek completes, not when its frame can be drawn (`fdf36f9`, 13 Nov). Drawing at once left a transparent canvas, which JPEG writes as solid black and which was then stored for good. `measure()` returns `null` for a blank canvas so the code waits instead.
- **Why the candidate times:** a video's first seconds are often a black intro (`56d9229`, 13 Nov). The best frame so far is kept; if every candidate is dark, the brightest one is returned rather than nothing.
- **It never reaches stage 3.** Salient crop is for images only.

---

## From file to stored facet

```mermaid
flowchart LR
    F["File<br/>(held in memory after an upload)"] --> E["extractMediaMetadata"]
    E -->|"file.type startsWith 'video/'"| G["getVideoMetadata + readVideoContainer<br/>mergeVideoMetadata"]
    G --> M["MediaMetadata<br/>videoWidth, videoHeight, duration,<br/>videoCodec, frameRate, …"]
    M --> H{"hasMetadataToSave"}
    H -->|no| X["indexed, nothing saved"]
    H -->|yes| B["buildMediaMetadataFormData"]
    B --> P["POST /api/items<br/>intent = save_media_metadata<br/>(zod: videoWidth, videoHeight int; duration number)"]
    P --> S["saveMediaMetadata<br/>search-actions.ts"]
    S -->|"videoWidth, videoHeight or videoCodec"| U["upsertVideoFacet<br/>INSERT ... ON CONFLICT (itemId)"]
    U --> T[("Video row<br/>width, height, duration, frameRate, codec, …")]
    T --> UI["item-panel.tsx VideoDetails<br/>Duration, Resolution, Frame rate, Codec, Container, Bitrate"]
```

The facet is created only when a width, a height or a codec arrived. A video the browser can't open still gets a row if its container header is readable; one with neither gets no row, and only the backfill remembers it as tried, for that tab.

The `mkv` or `mp4` extension plays no part anywhere: every `video/*` file takes the same branch.

---

## Where the original comes from, and the 16 MiB cap

A thumbnail needs the video bytes. They come from one of two places:

| Source | When | Size limit |
|---|---|---|
| **Memory** (`fromMemory`) | the file was uploaded in this tab and is still in `held-files.ts` | none |
| **Download** (`fromDownload`) | any other time: a reload, another device, a shared item | **16 MiB** (`BACKFILL_MAX_BYTES`); a larger video is read by its first 3 MiB, plus the `moov` tail of an MP4 that needs it |

`useThumbnailWhenVisible` (`app/machines/thumbnail/hooks.ts`) decides per card: held file, then `canThumbnailFromMemory`; otherwise `canBackfillThumbnail`, which refuses a file over `BACKFILL_MAX_BYTES` unless it is a video (`thumbnailSourceRange`, `app/utils/thumbnail-backfill.ts`). The server repeats the check in `getThumbnailSource`, so `GET /api/thumbnails/:id?intent=source` answers `unsupported` for a larger file that isn't a video.

**Where the number comes from.** Commit `2662f56` (30 Jul 2026, "generate missing thumbnails on demand, lazily"). That commit added the whole download backfill, with the reasoning "that costs a full download", so it limited the cost: a viewport gate, two jobs at a time, LIFO order, idle callbacks, a pause during uploads, Data Saver opt-out, and "16 MB cap and a type gate". The server-side copy exists "so a stale tab can't talk the server into presigning a 4 GB video". 16 was a round guess for "a reasonable thumbnail source", not a measurement, and it was set when most backfilled files were images, PDFs and text.

**Why the whole file (until 18 Nov).** The producers take a `File`. `generateVideoThumbnail` puts it into `<video src=blob>`, and the backfill downloaded the object with one `fetch(...).blob()`, with no HTTP `Range` request. Since 18 Nov a video over the cap is read by its head instead (Known issue 8), and since 30 Nov an MP4 with `moov` at the end also fetches its tail (below).

**Measured 16 Nov on the owner's 31 MKVs (24 AV1, 7 H.264):** the first 3,000,000 bytes were enough for `getVideoMetadata` (31 of 31) and for `generateVideoThumbnail` (31 of 31 produced a frame, 30 of 31 byte-identical to the full file). That holds for these files because the Matroska header, index and first clusters sit at the start.

**It does not hold for every container.** An MP4 written without "faststart" keeps its `moov` box (the index, durations, sample tables) **at the end** of the file; a head-only blob of such a file does not open. A head-based backfill therefore needs a second ranged read of the tail to find `moov`.

**Fixed 30 Nov (`dc01d99`) with the tail read.** Measured on the dev database, active videos over 16 MiB:

| Container | Files | `moov` in the first 3 MiB | `moov` at the end | With a thumbnail before the fix |
|---|---|---|---|---|
| MP4 | 66 | 19 | 47 (71%) | 9 of the 19, **0 of the 47** |
| Matroska | 29 | (no `moov`) | | 14 |

The 47 are phone recordings (`2024…_…mp4`, `VID-…-WA….mp4`): `ftyp`, then `mdat`, then `moov` of 1.6–104 KB in the last bytes. Now `acquireSourceActor` walks the top-level box sizes in the head (`trailingMoovRange`, `video-container.ts`): the box that runs past the head is `mdat`, and `moov` starts where it ends. It fetches only that tail (refused over 16 MiB), and `faststartHead` writes `ftyp`, `moov`, then the head's part of `mdat`, moving every `stco`/`co64` chunk offset by the distance the payload moved. Chunks past the head point beyond the end and are never read for a thumbnail.

A second fault hid behind the first. `generateVideoThumbnail` seeks to 1 s, then 10/25/50% of the length. On `20240913_162946.mp4` (1920x1440, 45 MB, 15.6 s) the rebuilt head decoded frames up to 0.9 s and none at 1 s, so the first seek already fell past the bytes and the job never settled. `videoFrameTimes` (`thumbnail-backfill.ts`) now keeps every seek of a ranged head under 80% of the span its bytes cover at an even bitrate, and tries the first frame last; the acquire actor records that share per `File` in `partialVideoCoverage`.

**Bytes per large video, measured 30 Nov in the browser** (fetch wrapper, folder "Google Photos Large Files 15.8.25"):

| | Before | After |
|---|---|---|
| Requests to S3 | 1 (`Range: bytes=0-3145727`) | 2 (head, then the `moov` tail) |
| Bytes | 3,145,728 | 3,145,728 + 5,451 to 13,236 |
| Thumbnail | none | yes (`20240913_162841.mp4` 26 MB, `20240913_162946.mp4` 45 MB, `20240805_062235.mp4` 39 MB, …) |
| Whole-file downloads | 0 | 0 |

After the fix, 16 of the 47 had a thumbnail: the ones scrolled past in that folder. The rest get theirs when their card comes on screen.

---

## Container header and the metadata backfill

Added 16 Nov, after the MKV investigation.

**`app/utils/video-container.ts`** reads what a `<video>` can't tell: codec, FourCC (MP4), frame rate, container, and the first audio track's format, channels, sample rate. Matroska/WebM (`Info` and `Tracks`, which precede the first `Cluster`) and MP4/QuickTime (`moov`). `readVideoContainer(source)` takes a `ByteSource` (a `File`, or ranged reads of a stored object); for an MP4 it walks the top-level box sizes to the `moov` wherever it sits, so a file without faststart costs one ranged read of the `moov`, not the whole file. A field the header does not carry is left out; the nominal sample size of lossy audio (Matroska writes 32 for Opus) is not kept. Verified against Chrome: durations and sizes of the owner's MKVs matched to the millisecond.

`extractMediaMetadata` runs it next to `getVideoMetadata` and merges them with `mergeVideoMetadata`: the browser wins on size and length (what plays), the header fills in when the browser can't decode a file, and the bit rate is the file's overall average (size / length), since headers rarely state one. Every `video/*` file takes this path; the extension is never looked at. The fields travel through `save_media_metadata` (`videoCodec`, `videoContainer`, `videoFourCC`, `videoBitrate`, `videoAudio*`, `frameRate`) into `upsertVideoFacet`.

**Backfill.** `useMetadataBackfill` (mounted in `routes/layout.tsx`) gives metadata to files whose upload-time step never ran:

```mermaid
sequenceDiagram
    autonumber
    participant HOOK as useMetadataBackfill
    participant API as GET /api/items
    participant DB as Postgres
    participant S3 as S3 (Range reads)
    participant SAVE as POST save_media_metadata

    Note over HOOK: once per tab, idle frame, one tab (Web Lock), not on a slow connection
    HOOK->>API: intent=metadata_backfill_candidates&limit=20&after=id
    API->>DB: own files, category video/audio, no Video/Audio row
    DB-->>API: ids, sizes, mime types
    API-->>HOOK: candidates + 10-minute signed GET each
    loop one candidate at a time
        alt video
            HOOK->>S3: Range 0-3 MB
            HOOK->>HOOK: getVideoMetadata(head) + readVideoContainer
            opt MP4 with moov at the end
                HOOK->>S3: Range moov only
            end
        else audio (at most 16 MiB)
            HOOK->>S3: whole file
            HOOK->>HOOK: extractMediaMetadata
        end
        HOOK->>SAVE: facet fields
    end
    HOOK->>HOOK: revalidate once if anything was saved
```

Audio is read whole because its length and bit rate depend on all of it; video is read from its header and has no size cap. A file that yields nothing is not asked for again in the tab (`sessionStorage`). At most 5 batches of 20 per page load; the rest continues on the next visit.

## Known issues

1. **No timeout in either function.** If the element fires neither `loadedmetadata` nor `error`, both promises never settle. In the metadata path that holds one of the indexing queue's two slots for good (`indexing-queue.machine.ts` has no timeout either). I could not make any of the 31 files hang in isolation, so this is a risk, not a diagnosed cause.
2. **No cleanup of the element.** Neither function clears `video.src` or calls `load()` afterwards; they only revoke the object URL. The element is left for garbage collection.
3. **`getVideoMetadata` can return `duration = Infinity`** for a recording with no length. It is never saved: `mergeVideoMetadata` keeps only a finite, positive duration and otherwise takes the container header's.
4. ~~The `Video` table has columns nothing fills.~~ Fixed 16 Nov: codec, container, FourCC, frame rate, bit rate (overall average) and the audio fields are read from the header. Existing videos get them from the backfill. Still unfilled: `audioBitsPerSample` for lossy audio (by design).
5. ~~No retry for metadata.~~ Fixed 16 Nov by `useMetadataBackfill`. This is why 63 of the 69 files of the 15 Nov 20:42 batch (35 mp3, 31 MKV, 2 mp4, 1 other) had no facet.
6. **The in-tab queue is lost on reload.** The queue and held files are module state. The backfill recovers the metadata; thumbnails have their own backfill (and the 16 MiB cap above).
7. **Black first frame:** fixed 13 Nov (`fdf36f9`, `56d9229`). It did not run for a video that never got a thumbnail job, the 16 MiB case above.
8. **Big videos (18 Nov):** a video over the cap is no longer refused. `thumbnailSourceRange` (`thumbnail-backfill.ts`, used by client and server) makes the job read only the first 3 MiB (`rangeBytes` in the `intent=source` answer, a `Range` request in `acquireSourceActor`); a frame decodes from the head of a Matroska/WebM or fast-start MP4. Checked 18 Nov on real MKVs (36 MB and 25 MB): 206, 3 MiB, 512x288 frame. Images and PDFs keep the cap. ~~A non-fast-start MP4 whose `moov` sits at the end can't decode from its head; that job fails and is skipped for the session.~~ Fixed 30 Nov (`dc01d99`): the tail holding `moov` is fetched and the head rebuilt faststart, and frame seeks stay inside the head (see the 16 MiB section).
9. **The URL overload needs CORS** (`crossOrigin='anonymous'`), and the old `Gallery.tsx` calls it for every `VideoItem` when its `src` changes, with no queue or cap. That `src` is the item's stored WebP thumbnail (`toGalleryImage`), not the video, so the element has no video to open.

---

## The MKV investigation, measured

| Question | Result |
|---|---|
| Does the format matter? | No. On 16 Nov nothing in `app/` mentioned `matroska` or `mkv`; `file.type.startsWith('video/')` covers them. |
| Does Chrome decode them? | Yes, 31 of 31: 24 `V_AV1`, 7 `V_MPEG4/ISO/AVC`; audio AAC or Opus. Every file carries a Duration element. |
| Why do 14 have no thumbnail? | They are the 14 MKVs larger than 16 MiB (smallest 18.9 MB). The 17 at or under 16.1 MB all have one. |
| Why do 27 have no metadata? | The in-tab metadata queue stopped after 6 saves (Vinktar: `media_metadata_saved` ×6, all within 20:42:08 to 20:42:13, for 69 uploads). The same batch's mp3s: 1 of 35 has a facet. Cause of the stall not proven (see issue 1). |
| Did the 13 Nov black-frame fix regress? | No evidence. It applies only when a thumbnail job runs, and none ran for these files. |

---

## File map

| File | Role |
|---|---|
| `app/utils/video.ts` | `getVideoMetadata`, `generateVideoThumbnail` |
| `app/utils/media-metadata.ts` | `extractMediaMetadata` (video branch), `mergeVideoMetadata`, `buildMediaMetadataFormData`, `hasMetadataToSave` |
| `app/utils/video-container.ts` | `readVideoContainer`, `parseMatroska`, `parseMoov`: codec, frame rate, audio from the header; `trailingMoovRange`, `faststartHead`: a decodable head for an MP4 with `moov` at the end |
| `app/utils/metadata-backfill.ts`, `app/hooks/useMetadataBackfill.ts` | ranged reads and the backfill runner |
| `app/.server/search-actions.ts` | `findMetadataBackfillCandidates` |
| `app/utils/thumbnail-stages/video.ts` | `videoProducer` (`preview` = frame, `resize` = 512 px WebP) |
| `app/utils/thumbnail-backfill.ts` | `BACKFILL_MAX_BYTES`, `thumbnailSourceRange`, `canBackfillThumbnail`, `canThumbnailFromMemory`, `videoFrameTimes`, `partialVideoCoverage` |
| `app/machines/thumbnail/` | manager, per-item machine, `hooks.ts` (`useThumbnailWhenVisible`), `held-files.ts`, `attempt-store.ts` |
| `app/machines/indexing/` | queue (2 slots), `indexing-item.machine.ts`, `indexing.actors.ts` |
| `app/.server/search-actions.ts` | `saveMediaMetadata`, video branch |
| `app/.server/item-actions.ts` | `upsertVideoFacet` |
| `app/.server/thumbnail-actions.ts` | `getThumbnailSource`, the server copy of the cap |
| `app/components/views/item-page/item-panel.tsx` | shows the `Video` rows (`VideoDetails`) |
| `app/components/Gallery.tsx` | legacy `VideoItem`, the URL overload |
| `prisma/models/facet.prisma` | `Video` model |
