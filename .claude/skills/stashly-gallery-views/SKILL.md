---
name: stashly-gallery-views
description: 'Load when changing Stashly''s gallery (Images and Videos): the grid, river and waterfall layouts, its tiles, date groups, depth sway and scroll position, the data its page loads, or the animation from a tile into the file page.'
metadata:
  clues: >-
    ViewTransition viewTransition viewTransitionName view-transition* useViewTransitionState
    tileAspectFromId aspectClassFromId buildJustifiedRows groupByDate GALLERY_* *GalleryPrefs useGallery*
    Gallery{Tile,Photo,Section}* useDepthSway addSwayTile useScrollRestoration galleryTake
---

# Stashly Gallery Views

## Where things live

- **Gallery page** `app/routes/stash/gallery.tsx` (`/:me/stash/images`, called **Gallery** everywhere a person reads it; "Images page" below means this page). One page with photos **and** videos (owner, 25 Dec 2026: there is no separate Videos page for users). The loader strips `query`/`searchMode` (search runs client-side via `useItemSearch`), returns `crumbs` `[{id:'images',name:'Gallery'}]`, `totals` and `prefs`. Its `shouldRevalidate` skips `layout`, `query`, `searchMode` and `selectedItems`.
- **Every file is listed, thumbnail or not.** `getGalleryMedia` once required a stored thumbnail, so a photo nobody had scrolled past in a folder never appeared. `GalleryPhoto` (`app/components/gallery/gallery-photo.tsx`) draws an icon and the file's name until there is a picture, and `WaitingPhoto` asks for the thumbnail with `useThumbnailWhenVisible`, so only tiles near the screen are made.
- **Paged, never all at once.** 50 files (`GALLERY_PAGE_SIZE`, `app/utils/gallery-images.ts`), and Load More grows `?take=` by a page (`galleryTake`: whole pages, 10,000 at most). "N of total" and the size come from `getGalleryTotals`. A search match that isn't loaded yet is fetched by id from `GET /api/gallery?ids=` (at most `RANK_DEPTH`).
- **Read the loader's `url` argument, not `request.url`.** On a navigation inside the app `request.url` is `/images.data`, so a test on its pathname gave a different page by tap than by reload.
- **Gallery body** `app/components/Gallery.tsx` (`Gallery`), `app/components/gallery/gallery-section.tsx` (date-group sections), `app/components/gallery/gallery-tile.tsx` (`GalleryTile`, memoised), `app/components/gallery/gallery-view-controls.tsx` (`GalleryHeaderTools`, `GalleryViewControls`).
- **Pure helpers** `app/utils/gallery-layout.ts`: `buildJustifiedRows`, `groupByDate`, `aspectOf`, `tileAspectFromId`, `aspectClassFromId`, `GALLERY_ZOOM_SIZES`, `DEFAULT_GALLERY_PREFS`, `parseGalleryPrefs` / `serializeGalleryPrefs`. Put new gallery math here and test it as a function.
- **Prefs** cookie `stashly-gallery` = `zoom.gap.byDate` (zoom 1–5, gap 0–20 step 2, byDate). Read in the loader; shared client store `app/hooks/useGalleryPrefs.ts`, because the header controls and the page live in different routes. Defaults: waterfall layout, zoom 3, gap 16, byDate on.
- **CSS** `app/styles/globals.css`: utilities `gallery-grid`, `gallery-columns`, `gallery-river`, `content-auto`; tokens `--ease-gallery`, `--container-gallery-label`, `--container-gallery-header`.
- **Header** `app/components/app-header.tsx` hosts the view controls, the layout toggle (`LayoutToggle`, List hidden on images; `LayoutMenu` `defaultLayout` is `waterfall` on `/images`, `grid` elsewhere) and the main search (`<SearchRefine searchOnly />`, `app/components/core-components/search-refine/`). Gallery search does not get its own bar.
- **Scope** `routes/stash/gallery.tsx` serves three route ids (`stash-images`, `stash-videos`, `workspace-gallery`). The loader forwards `params.workspaceId` to `getGalleryMedia(userId, where, take, workspaceId)`, which checks membership (403 for a non-member) and lists that workspace's media the user may read (`workspaceItemWhere`); without it the list is the media in the user's own drive, guests' uploads included (`drive.ownerId`, `workspaceId: null`; their uploads into a workspace belong to that workspace's gallery). Before 10 Nov the loader ignored `:workspaceId` and showed the viewer's own media in every workspace (measured: 44 tiles, now 0 in an empty workspace).
- **Legacy gallery** `LegacyGallery` in `Gallery.tsx` still renders the unlinked `/stash/videos` address and the workspace gallery (thumbnail required, 200 at most, as before) through `app/components/views/{river,waterfall,grid}-view.tsx`. Do not delete those files without the owner's approval.

## Layouts (Images page)

The browser lays tiles out. No per-frame JavaScript position engine exists; the old `layoutRiver/Waterfall/Grid` engines were deleted.

- **Grid** — CSS grid `repeat(auto-fill, minmax(var(--gallery-col), 1fr))`, `gap: var(--gallery-gap)`. Tile shape is 4:3 (`tileAspectFromId` for grid).
- **Waterfall** — CSS `column-width: var(--gallery-col)` masonry. Tile shapes come from the id hash, cycle `[0.8, 1, 0.4, 1.2]` (`aspectClassFromId` order). Default layout.
- **River** — one wrapping flex container. Each tile is `flex: var(--aspect) var(--aspect) calc(var(--aspect) * var(--row-h))` with `aspect-ratio`; a `::after` with `flex: 10000 1 0` keeps the last line at target height. Tile shapes come from `RIVER_ASPECT_CYCLE`.
- `--gallery-col` and `--gallery-gap` are set on the gallery body in px. `GALLERY_ZOOM_SIZES`: river row height `[110,150,190,240,300]`; waterfall column `[150,190,240,300,380]`; grid column `[130,170,210,260,320]`.

**Tile shapes are id-based, not real image dimensions.** `tileAspectFromId(layout, id)` hashes the item id, so a tile keeps the same shape across reloads. Real photo dimensions (26 of 39 test photos are portrait 3:4) looked uniform, and the owner chose the id-based shapes. Do not switch to real dimensions without asking. The 512×512 thumbnail size is not an image aspect; reading it as one made every tile square.

**Measured parity.** Sidebar expand/collapse at 60 Hz, 4 cycles, 39 images: old code 57–59 fps (waterfall), 59 fps (river), 59 fps (grid); new code 58–59 fps across the same set. Before the fix, River dropped to 37–39 fps. Keep this check when touching layout CSS. Script: `window.__measure({cycles:4, settle:900})`. Check every zoom size, not only a large one (the smallest slider size is the risky one).

## Depth sway (Images page)

An image with a saved depth map (Parallax feature) **sways in place, always on**: its thumbnail slowly orbits through the parallax mesh. No setting turns it off (owner, 5 Dec 2026); reduced motion does.

- **Data.** The loader streams `getGalleryDepthMaps(userId, ids)` (`depth-map-actions.ts`): one item read, then one `ListObjectsV2` of `depth/` per bucket (at most `DEPTH_LIST_MAX_PAGES` pages), signed GETs for items that have **both** `depth/{id}.png` and its colour copy `depth/{id}.webp`. `usePublishGalleryDepthMaps` puts them in a module store; a tile reads only its own entry (`useGalleryDepthMap`), so the memoised tiles don't re-render for the list.
- **Why a colour copy.** Thumbnails are 512×512 squares or stage-3 salient crops whose position isn't recorded, so a depth map can't be laid over them. The colour copy (512 px long edge, saved with the map) covers the same frame as the map, and the shader crops both like `object-cover` (`coverCrop`).
- **Rendering.** `GallerySwayCanvas` (inside the `content-auto` box, over the `<img>`, same hover zoom; `key={itemId}`) → `useDepthSway` → `addSwayTile` in `app/utils/depth-sway-renderer.ts`, the page's client of `app/workers/depth-sway.worker.ts`. **One WebGL context for every tile, in a worker** (Chrome keeps about 16 per page): each tile's canvas is handed over once (`transferControlToOffscreen`, so a canvas can never go back; the client's release waits 1 s for a StrictMode remount) and drawn through a `bitmaprenderer` context. The worker renders each tile into a square buffer of `swayBufferEdge` device pixels (`SWAY_VERTEX`, `SWAY_GRID_SEGMENTS` 64) and gives the bitmap away (`transferToImageBitmap` → `transferFromImageBitmap`), so the page's main thread does nothing per frame; CSS stretches the square to the box and `coverCrop` already accounts for its shape. 15 frames per second (`SWAY_TICK_MS`, accumulator `swayTickDue`), one orbit per `SWAY_PERIOD_MS` (6 s), phase from the item id (`swayPhase`). The worker's animation frames drive it, with a 100 ms timer as a fallback: after every tile left the page (a visit to the file page) Chrome held back the worker's next animation frame, and tiles drew 6+ s after Back (1.5 s with the fallback, 5 Dec 2026). The page tells the worker when it is hidden, so the timer doesn't draw in a background tab. A tile downloads its two files once, the first time its box comes within 200 px of the viewport; the worker decodes them and holds GPU textures only while the tile is on screen. The canvas fades in after its first frame; no OffscreenCanvas, WebGL failure, a lost context (`swayLoseContextForTest()` in the browser) or a failed download hides it for good and leaves the thumbnail.
- Checked 5 Dec 2026 on a GTX 1650 (dpr 1.7): 1 worker, 0 WebGL contexts on the page, sway at 15.0 frames per second on a 60.4 fps page, every on-screen tile drawn and moving in grid, waterfall and river, zoom 1 and 5, gap 0 and 20, and at 390 px; scrolled away it holds 0 tiles; a lost context shows every thumbnail; reduced motion makes no canvas and no worker. Phase 0 spike, same machine, 9 tiles, sidebar toggle over 7.2 s: page main thread 2305 ms against 2332 with no sway and 3340 for the old main-thread renderer. Many tiles, 6 Dec 2026, same machine, 2268 px, waterfall zoom 1, 29 real photos with saved maps swaying on screen: 60.2 and 60.3 fps, p95 frame 16.8 ms, 0 frames over 50 ms, 0 long tasks over 6 s; reduced motion (no sway) on the same page 60.2 and 60.3 fps, identical p95.

## Date groups

`groupByDate` builds the sections from the **UTC calendar day** of `createdAt` (a `timestamptz`, the stored instant), against `now` from the Images loader, with an `en-US` default locale. It reads nothing from the runtime's timezone or locale, so the server render and hydration build identical groups (the dev server runs `he-IL` / `Asia/Jerusalem`; a runtime-locale month label failed hydration and fetched every image twice). Don't reintroduce local-time grouping without a way for the server to match it. `GallerySection` renders a group header with a native tri-state checkbox (`SelectAllCheckbox`) that selects the whole group. Tiles use the ItemCard checkbox styling (`itemCheckboxClassName`).

## Selection and actions

Images use the existing stash selection (`SelectionProvider`, `useSelection`). The header shows `StashPageToolbar variant="actions"` only while items are selected, with `actionSet=['addToCollection','share','download','trash','clear']` and `confirmTrash`. Do not add a floating bar or a second toolbar row. Handlers live in `app/components/views/stash-page-toolbar.tsx`, drawn by `PathRailSelectionActions` in `page-toolbar-path-rail.tsx`.

- **Share** — existing `ShareDialog`, one item only. Disabled for more than one item ("Share one item at a time").
- **Add to collection** — `AddToCollectionMenu` (loads the collections page loader via `fetcher.load`) plus `useCollectionMutations().addItems`.
- **Download** — one file: fetch-to-blob (cross-origin `<a download>` is ignored). Several: a stored ZIP built by `app/utils/zip.ts` (`createZip`, `crc32`, `uniqueZipNames`), no dependency. Data comes from `getDownloadUrls` in `app/.server/item-actions.ts` (read access, all-or-nothing 404) through the `download_urls` intent on `/api/items`, and `useDownloadItems`.

## View transitions

**React's `<ViewTransition>`, not the router's.** React Router's `viewTransition` prop/option and `useViewTransitionState` are deprecated (reactrouter.com/how-to/view-transitions) and must not come back: the router skips its own running transition when a navigation overlaps and leaves `transition.ready` unhandled, which Vinktar logged as `AbortError: Transition was skipped…` (issues 2107/2108, 9 Nov). Running both implementations also interrupts animations. React Router already wraps navigations in `React.startTransition`, so plain `<Link to={to} prefetch="intent">` and `navigate(to, { replace: true })` trigger React's transitions. Never set `useTransitions={false}` or use `flushSync` for a navigation.

Both ends wrap the media element in the same shared name:
```tsx
<ViewTransition name={`img-${item.id}`} default="none" share="auto">
  <img … />
</ViewTransition>
```
Tiles: `gallery-tile.tsx` (on the `content-auto` media box, see below) and the legacy `Gallery.tsx`, `river-view.tsx`, `waterfall-view.tsx`. Stage: `item-page/image-stage.tsx` and `item-page/video-stage.tsx`. `default="none"` means only the shared pair morphs. Measured 9 Nov: a layout change and a checkbox toggle on the gallery started 0 transitions. 3 quick Next clicks plus 10 quick ArrowLeft presses started 2 transitions and produced 0 unhandled rejections (the router version: 3 errors from 3 clicks).

- **Forward** (tile → file page) morphs 159.5 px → 1281×961 in 450 ms. React holds the commit until the stage image has loaded, and `ImageStage` sizes the image from `item.image` width/height (`fittedBox`) so its box is right.
- **Back** (browser Back, the header's `navigate(-1)`, a push to the gallery) morphs 1281×961 → 159.5 px, also into a scrolled gallery (measured 9 Nov; the docs' `popstate` caveat didn't apply here, because the router commits after the loader, outside the event). Two things broke it, and both must stay fixed:
  1. **The tiles must mount in the navigation's own commit.** `ImagesGallery` used to build the date groups behind `useState(false)` + `useEffect(() => setMounted(true))`, so a client navigation committed the route with 0 tiles and mounted all of them in a later sync commit, which React doesn't animate. Never gate a tile list behind a mount effect or a hydration flag. The groups are built on every render, server included (see Date groups), so the tiles are in the server HTML and in a navigation's first commit.
  2. **The name sits on the tile's `content-auto` box, not the `<img>`.** React measures the entering element synchronously in the commit, before the browser has judged a new `content-visibility: auto` box near the viewport, so an `<img>` inside reads as 0×0, React counts it off screen and drops the pair. The box itself always has its size.
- A tab that browsed before the migration replays old router transitions on Back from sessionStorage `remix-router-transitions` until the tab closes. That is stale state, not a bug in the new code.
- CSS in `globals.css`: no root cross-fade, `::view-transition-group(*)` 0.45 s `cubic-bezier(0.4,0,0.2,1)`, and a `prefers-reduced-motion` block.

Opening an item is a normal navigation to the file page (`routes/stash/file.tsx`); there is no lightbox and no overlay route. The gallery's scroll position is restored through `useScrollRestoration` on the enclosing `[data-slot="scroll-area-viewport"]`.

**`backdrop-blur` on named view-transition elements**: never apply `backdrop-filter: blur` to an element with a `view-transition-name`. The blur bakes into the snapshot and ripples as it fades. Put the blur on an unnamed parent and use `bg-black/75` on the named element.

**Image elements in the waterfall keep `width` and `height` attributes.** Without `height`, lazy loading breaks, because CSS columns render 0-height boxes that never enter the viewport.

## Known open items

- No gap or size controls when the header is under 60rem (e.g. 1024 px with the sidebar open).

## Theme structure

`app/styles/globals.css` has **four** theme blocks that must all be updated together: `[data-theme='light']`, `[data-theme='dark']`, and two `[data-theme='system']` blocks (one per `prefers-color-scheme` media query).
