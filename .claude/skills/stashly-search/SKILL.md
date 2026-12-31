---
name: stashly-search
description: 'Load when changing what Stashly''s search finds or shows: ranking, search by keyword and by meaning, the results page and its evidence snippets, how a query is read, and what gets indexed or reindexed. The models that make the embeddings are in stashly-ai-inference.'
metadata:
  clues: >-
    *earchChunk* upsertSearch* searchItemsHybrid rankSearchResults reciprocalRankFusion RRF_K RANK_DEPTH SEARCH_* EXPANSION_*
    tokenizeQuery splitQueryTerms normalizeQuery pickExpandedTerms *EvidenceSnippet build*Snippet highlightSegments useItemSearch
    scopeFromRouteParams parseSearchScope Match{Kind,Tier} MATCH_KIND_* reindex_* reindexTextItem* findReindexCandidates
    save_search_chunk_embeddings appendSearchPage
---

# Stashly Search

Hybrid retrieval: a sparse (trigram/substring) ranker and a dense (pgvector) ranker are fused with **Reciprocal Rank Fusion**. Server logic is `app/.server/search-actions.ts` (~2,400 lines, the single owner); routes are `app/routes/api/search.ts` (query) and `app/routes/api/items.ts` (index writes); the view is `app/routes/stash/search.tsx` → `app/components/views/search-view.tsx`.

Long-form background lives in `docs/search.md` and `docs/semantic-search.md` — read those before changing ranking behaviour.

## The two-phase client flow

Embedding happens **in the browser** on WebGPU, and the first query of a session pays for MPNet's download and warm-up. So `app/hooks/useItemSearch.ts` runs every query twice:

| Pass | Request | Needs a model? |
|------|---------|----------------|
| 1 — keyword | `GET /api/search/:type` | No. |
| 2 — semantic | embed query → `POST` the vector to the same route | Yes. Returns the fused ranking. |

In meaning mode (the default) both passes start together and the page shows skeletons until the fused ranking arrives, so it paints once; pass 1's results show only as the fallback. By name only (`?searchMode=fuzzy`) runs pass 1 alone, server-rendered by the route loader.

Pass 2 is **best-effort**: no WebGPU, a model that won't load, a failed request, or a 45s timeout all show pass 1's results instead and set `degradedReason` so the view can say *why* it stayed keyword-only. Never make a semantic failure blank the results. The search field sends its text after 750 ms without typing (`SEND_AFTER_IDLE_MS`, `core-components/search-refine/index.tsx`); `useItemSearch` adds no delay of its own.

The query vector is user input (it round-trips through the browser), so `POST` must reject a malformed one as a 400 — `toVectorLiteral` enforces length and finiteness before it reaches Postgres.

## Where a search runs, and its scope

The header's search-and-refine dialog (`core-components/search-refine`) is the only search box. On the search page it writes `?query=` in place; on any other stash page it navigates to the search page (`searchPageUrl` in `app/utils/search-refine.ts`), adding `?in=folder:<id>` or `?in=collection:<id>` from a folder or collection page (`scopeFromRouteParams`). Home, All and the rest search the whole stash.

`?in=` is read by `parseSearchScope` (`app/utils/search-query.ts`), sent by `useItemSearch` on both passes, and applied by `scopeFilter` **inside both rankers' SQL**, not after them, because filtering the top `RANK_DEPTH` of the drive would drop in-scope matches ranked below it. A folder means its whole subtree, walked down `parentId` by a recursive CTE inside the ranking statement (no stored path column exists); a collection means its `CollectionMember` rows. With a scope, the dense ranker is an exact scan of the scope's chunks instead of an HNSW walk. `searchItemsHybrid` and `getSearchScopeLabel` check read access to the scope item first, and both route handlers map that error to its status through `toErrorInfo`. The search page shows a "Searching in …" chip whose × drops `?in=`.

## Data model

Two tables, both in `prisma/models/search.prisma`:

- **`Search`** — one row per item. `content` is the whole document body; carries a document-level vector plus a `gin_trgm_ops` index (`search_content_trgm_idx`) that answers the sparse half's `word_similarity()` / `ILIKE`.
- **`SearchChunk`** — one row per ~300-token passage. Carries `pageNum`, `section` (nearest preceding heading), `charStart`/`charEnd`, and its own vector. **Write the locators at index time** — the point is never having to re-chunk to highlight a passage.

`section` is what gives non-paginated formats (`.md`, `.txt`) a locator at all: "§ Why chunk?" where a PDF says "page 5".

**`SpaceVector`** (27 Dec 2026, `docs/one-space-plan.md` phase 1) holds One Space's vectors: one row per passage, photo or video frame, with the model that made it. `saveSpaceVectors` and `searchSpace` (`app/.server/space-actions.ts`) write and read it. **Text search uses it only in a browser with the developer switch `stashly:one-space` = `on`** (`isOneSpaceOn`, off for everyone), and only once `isSpaceTextReady` says the model has read all the text the drive had when it started; until then MPNet answers. Text that arrives later doesn't send the drive back: it is found by its words until it is read, unless more files wait than have been read. The browser sends `spaceModel` beside the vector, and `rankBySpaceText` replaces `rankByVector`. EmbeddingGemma scores nearly every pair 0.5 to 0.8, so `SEMANTIC_SIMILARITY_FLOOR` doesn't apply: `spaceMinScore` (`app/utils/space.ts`) asks a file to stand out from the search's other files. Query expansion is off for it. Measured: `docs/measurements/one-space-text-2026-12-27.md`. `searchSpace` compares all of the owner's vectors instead of using the HNSW index: an index shared by every drive and filtered by owner afterwards returned 0 of a small drive's 60 passages.

## Ranking rules

- **Never fabricate a locator.** `lineNum` is `null` when the stored body has no line structure. A PDF's text layer has none (`extractPdfText` collapses whitespace runs); Markdown, text files and OCR text keep their newlines. Returning `1` for everything else is a fabricated value and is explicitly forbidden (see CLAUDE.md → Data Honesty).
- **A `semantic` result's score is its real cosine**, as a percentage. A `content` result shows its fused rank normalized so the leader is 100: RRF's raw sum has no absolute meaning, so the normalization is the only honest thing it can express: *how this result compares with the best one found*.
- `SEMANTIC_SIMILARITY_FLOOR = 0.15` is deliberately low — a ~1,500-char chunk against a three-word query scores well below 1.0 even when it quotes the query verbatim. Don't raise it by intuition; raise it with the displayed scores as evidence.
- `CHUNK_SCAN_DEPTH = 400` is deeper than `RANK_DEPTH = 100` because one long document can occupy many nearest chunks; `DISTINCT ON` collapses them back to items before fusing.
- `splitQueryTerms` is shared by the sparse ranker and the match-detail query **on purpose**. If they disagree, an item ranks on a word the hit counter never looks for and comes back `hitCount: 0` while sitting in the `content` group.

**`MatchKind`** (`'name' | 'content' | 'fuzzy' | 'semantic'`) is derived **server-side**, ordered by how much the user can trust it. Only the server sees `Search.content`; the client has a single passage and would mislabel any document whose literal hits fall outside it.

`fuzzy` and `semantic` are the two *no literal evidence* kinds and are told apart by **which ranker produced the id**: `rankByVector` builds `ids` and `passages` from the same array, so an id with no detail row and no entry in `ranking.passages` can only have come from the trigram half (`similarity(name, query) > NAME_SIMILARITY_FLOOR`) — a typo match, with no embedding involved. Merging the two labelled every typo "closest by meaning", which in fuzzy mode is a claim about a model that never ran. Neither kind renders a score or a snippet: `name` and `fuzzy` have nothing to quote, and a fused-rank number on a trigram match is not a similarity.

The vector-nearest chunk and the chunk containing the typed words are routinely different passages — that is semantic retrieval working. Don't quote the dense passage under a "2 hits" label.

## Query expansion

`app/utils/search-expansion.ts` — client-side, embedding-based. `collectCandidateTerms` gathers up to `EXPANSION_MAX_CANDIDATES` (24), `pickExpandedTerms` keeps at most `EXPANSION_MAX_TERMS` (6) above `EXPANSION_MIN_SIMILARITY` (0.35). Tuning constants live at the top of the file with their rationale; keep them there rather than inlining numbers.

## View

`app/components/views/search-components/` — barrel-exported. `EvidenceCard` is the unit: a result is a claim plus the evidence for it (`ScoreBadge`, `SnippetBlock`, `HighlightedText`); `EvidenceRow` is the same in the list view and `EvidenceInspector` the panel Peek opens. `MatchGroup` groups by `MatchKind`, `ResultsSummary` heads the list. Pure helpers (`tokenizeQuery`, `highlightSegments`, `toEvidenceSnippet`, `passageLinkSearch`, `scoreBand`) live in `app/utils/search-evidence.ts` and are unit-tested (`app/utils/__tests__/search-evidence.test.ts`) — put new display logic there, not in a component.

## Sound search (Earmark) on the search page

Every search in meaning mode also listens for the query: `useSoundSearch` (`app/hooks/`) turns the words into a 512-d CLAP text vector in the browser (`embedSoundQuery`, WASM, outside the AI queue; Hebrew is translated to English first, a one-time ~367 MB translator download), then posts only the vector to `POST /api/search/items` → `searchSounds` (`app/.server/earmark-actions.ts`). There is no prefix to type. The loader passes `canSearchSounds` (Sound search on **and** at least one `AudioMoment` row exists, so the CLAP model isn't downloaded to search an empty index); a scoped search (`?in=`) passes `false`.

- **No group unless something sounds like the query.** Moments under `EARMARK_MIN_SCORE` (0.28 cosine, `app/utils/earmark.ts`) are dropped server-side, because sound search runs on every query and most queries aren't about sounds. A search for "invoice" therefore looks as it did before Earmark.
- **Group order is Filename → In content → Similar name → Sounds like → Semantic**: a match on the audio is closer evidence than a passage that only means something near the query. The kinds are `ResultGroupKind = MatchKind | 'sound'`, labelled by `RESULT_GROUP_LABEL` / `RESULT_GROUP_NOTE` in `search-evidence.ts`; a category filter narrows sound matches like text ones.
- **A moment links into the file at that time** with `?t=<seconds>` (`soundLinkSearch`, `TIME_PARAM`). `useLinkedTime` in the audio and video stages seeks once metadata has loaded (a `currentTime` set earlier is dropped), clamps to the duration, and never starts playback.
- **The tier bar can be wider than a phone.** With the fourth "Sounds like" tab the `SegmentedControl` in `search-filter-bar.tsx` measured ~414px; a non-wrapping child stretches the Radix ScrollArea viewport's `display: table` box, so every card on the page was clipped (table 415px in a 383px viewport, 12 Dec 2026). The bar carries `max-sm:w-full max-sm:contain-inline-size` so it scrolls sideways in its row instead; `max-w-full` alone doesn't help, because a percentage max-width is ignored when the table computes its intrinsic width.

E2E: `tests/e2e/earmark.spec.ts`, with its clips in `tests/e2e/earmark/`.

## What has a body to index

`Search.content` is only ever written from text something produced. Three
producers, all in `extractMediaMetadata` (`app/utils/media-metadata.ts`):
the PDF text layer, the markdown `mdMeta` worker, and — for every other text
format (source, config, data, `.txt`) — a direct `File.text()` read gated on
`isIndexableTextFile` from `app/utils/text-files.ts`, capped at
`MAX_INDEXED_TEXT_CHARS`. A format none of the three claim gets **no `Search`
row at all** and is then findable by name only; that was the state of every code
file before the text branch existed. Lockfiles and minified bundles are excluded
by name — the same exclusion has to appear in the re-index candidate SQL, or a
refused candidate sits at the head of the queue forever.

Images get a body from a fourth producer, outside `extractMediaMetadata`: the
browser caption model (the registry's `caption` feature; `save_image_caption`). Its text is
generated, so its passages carry the "AI description" section and never pass as
text quoted from the file.

## Index writes

All through `POST /api/items` intents:

| Intent | Writes |
|--------|--------|
| `save_ocr_page` | one OCR'd page into `Search.content` (`appendSearchPage`) |
| `save_image_caption` | an image's caption into `Item.description` **only when empty** (one conditional raw `UPDATE`, `updatedAt` untouched), then passages with `section` `IMAGE_CAPTION_SECTION` ("AI description", shown as "§ AI description") plus `Search.content` (`saveImageCaption`). Nothing is indexed when the description was already there. In `SEARCH_INDEX_INTENTS`: only the file page shows the description |
| `save_search_chunk_embeddings` | vectors onto existing `SearchChunk` rows |
| `reindex_text` | re-chunks text items (`reindexTextItems`) — markdown through `parseMarkdownMetadata`, everything else raw; the only route for files uploaded before their type was indexable |
| `reindex_candidates` (GET) | items whose index is thin or missing |

**Every index write needs `write` on the item, checked in the action.** `saveMediaMetadata`, `appendSearchPage`, `saveImageCaption` and `setSearchChunkVectors` take the session user first and throw a 403 (tech-debt item 32); vectors are checked once per batch through the chunks' distinct items. The low-level writers they call (`upsertSearchContent`, `upsertSearchChunks`, the facet upserts) are unchecked on purpose, because `reindexTextItems` shares them over the user's own items. A new route must call the checked entry points, never the writers.

**`save_ocr_page`, `save_image_caption` and `save_search_chunk_embeddings` must not trigger revalidation** — see `app/utils/revalidation.ts` and the `isSearchIndexSubmission` predicate. A 15-page OCR submits ~30 times; before the guard each submission re-ran the route loader *and* the thumbnail presign loader. Any new background index-write intent belongs in `SEARCH_INDEX_INTENTS`. An intent that also writes displayable facets (like `save_media_metadata`) does **not** — it must still revalidate.

## Tests

`app/utils/__tests__/`: `search-query.test.ts`, `search-expansion.test.ts`, `search-evidence.test.ts`, `search-api-output.test.ts`, `search-refine.test.ts`, `search-text.test.ts`, `markdown-sections.test.ts`. E2E: `tests/e2e/search.spec.ts`, `search-permalink.spec.ts`, `earmark.spec.ts`. Ranking SQL is `$queryRaw` and invisible to `tsc` — verify it against the dev DB with `npx tsx --env-file=.env <script.ts>`.
