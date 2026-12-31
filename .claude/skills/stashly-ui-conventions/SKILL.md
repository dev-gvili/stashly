---
name: stashly-ui-conventions
description: 'Load before changing anything people see in Stashly: any component, page, icon, dialog, menu, card, table, filter, pagination or layout, even one class. When a colour, corner, text size or shadow changes, load stashly-design-tokens too.'
metadata:
  clues: >-
    jsx className= *ClassName= cva( SVGProps
  classes: >-
    {bg,text,border,ring,rounded,p,px,py,pt,pb,pl,pr,m,mx,my,mt,mb,ml,mr,gap,gap-x,gap-y,space-x,space-y,w,h,size,min-w,max-w,min-h,max-h,z,inset,grid-cols,col-span}-* {items,justify,self}-{start,center,end,between,stretch,baseline}
---

# Stashly UI Conventions

Components use shadcn/ui (source-owned, in `app/components/ui/`) built on Radix UI primitives, styled with TailwindCSS 4. Use `cn()` from `@/utils/styles` for conditional classNames.

## Component placement & primitives

**Icons**: All icons live in `app/components/icons.tsx`. Always grep it before using any icon. **Do NOT use `lucide-react` directly** — if a needed icon is missing from `icons.tsx`, stop and notify the user so they can add it first.

**Custom components**: Reusable UI components go in `app/components/core-components/`. Route-level views go in `app/components/views/`.

**`NOT CONNECTED YET, don't delete`**: a comment that starts this way marks a control that is built but hidden behind a `…_CONNECTED` constant, because nothing answers it yet. It is not dead code. To hide another one, mark it the same way and add it to "Hidden until connected" in `docs/ui-debt.md`.

**Hooks location**: All hooks go in `app/hooks/` — never co-locate them inside `app/components/` subdirectories, even if tightly coupled to one component family.

**`JSX` namespace**: Always `import type { JSX } from 'react'` when a file uses `JSX.Element` in type annotations — the namespace is not globally available in this project.

## Dialogs, dropdowns, and clickable cards

**Destructive actions**: Use the `useConfirm` hook from `@/hooks/useConfirm` — never inline alert dialogs or `window.confirm`.

**Dialog + Dropdown composition**: To open a dialog from a dropdown item, wrap the item with `DialogTrigger asChild` and call `onSelect={(e) => e.preventDefault()}` to prevent the menu closing before the dialog opens. Don't lift open/close state into the parent as props.

**Dropdowns inside clickable cards**: Always use `modal={false}` on `DropdownMenu` and `e.stopPropagation()` on the trigger to prevent card navigation firing.

**Portal event bubbling in clickable cards**: React portals (dialogs, dropdowns) bubble events through the fiber tree even when not DOM descendants. Do NOT add `stopPropagation` inside `DialogContent`. Instead, guard the card's click handler: `if (!e.currentTarget.contains(e.target as Node)) return` — this silently ignores clicks that originate from any portal overlaying the card.

**Dialog data loading**: For dialogs that load data on-demand (not at route load time), use `fetcher.load('/api/route?param=x')` inside a `useEffect` triggered by the dialog's `open` state. Use **two separate fetchers** when a component both reads and mutates — one for `fetcher.load()`, one for `fetcher.submit()`.

**Clipboard copy**: Always use `useClipboard` from `@/hooks/useClipboard` — never call `navigator.clipboard.writeText` directly. The hook ladders through the Clipboard API then an `execCommand` fallback for iOS Safari < 13.1 and Android WebView.

## Data, navigation & pagination

**`formatSize` signature**: Three args — `formatSize('byte', 'unit', Number(value))`. It is the only way to write a size: 1 KB = 1024 bytes, as plans are stored, so never divide bytes by hand.

**Type-safe navigation**: Use `href()` from `react-router` for route links: `href('/:me/stash/collections/:collectionId', { me, collectionId })`.

**`paginateItems`**: Use this from `@/services/item-actions` in loaders when fetching paginated item lists; supports `include`, `where`, `cursor`, `limit`.

**Pagination**: All paginated routes use `usePagination<T>(limit)` from `@/hooks/usePagination`. The loader returns `{ items, nextCursor, hasMore }`. The hook reads initial data from `useLoaderData` and appends pages via URL search params.

**Multi-select grids**: Wrap item grids with `<SelectionProvider items={items.map(i => i.id)}>` from `@/components/stash/selection` to enable shift-click range selection and `useSelection()` in child checkboxes.

- **Debouncing**: use `createDebouncer` (`app/utils/debounce.ts`) or the `useDebouncedCommit` hook (`app/hooks/useDebouncedCommit.ts`) rather than a new `setTimeout`-based debounce. The hook handles two easy-to-miss details on its own: a "committed" guard so a value arriving from outside (URL, route) isn't immediately echoed back and looped, and a callback ref so an inline `commit` closure doesn't silently restart the timer every render. Current adopters: filters search, move-dialog folder search, the indexing revalidate, design-canvas viewport saves.

## ItemCard & DataTable

**Header vs Toolbar**: `app-header.tsx` — sticky top bar with the primary New button, the search/filter/sort field, layout toggle, notifications and color mode. The page toolbar is `PageToolbarPathRail` (`core-components/page-toolbar/`, drawn by `StashPageToolbar`) — back, path, stats badges, and the bulk-action group when a selection exists. The old bottom bar `app-toolbar.tsx` was deleted on 15 Nov 2026.

**An item in someone else's drive carries a `role`** (`withRoles(session.user, items)` in the loader; none means it is theirs). `useItemAccess()` in a card, or `itemAccess(item, userId)`, says what to offer: `isOwner`, `canEdit`, `canMove`, `canTrash`. The server refuses the rest anyway, and the refusal is shown as below.

**A refused action says why, beside its control** (owner: no toasts). The text is the server's own `error`, read with `refusalText` (`app/utils/refusal.ts`). A window shows it inside itself, stays open with what was typed, and closes on the server's yes (`useWentThrough`). Any other control draws `<RefusalNote anchor={ref} {...useRefusal(fetcher.data)} />` next to itself. A menu's rows unmount when it closes, so they send through a fetcher outside the menu. Send with a fetcher, never a navigation: a refused navigation to `/api/…` leaves an empty page.

**Small controls on a touch screen**: `Button`, `Checkbox`, `Switch`, tabs and toggles already take a 44px press (`touch-target` in `globals.css`). Give a hand-made control `relative touch-target`, and add `touch-target-wide` only when nothing sits closer than 8px beside it.

**`DataTable` styling**: Accepts a `className` prop applied to the `<Table>` element — use it for background/border/rounding (e.g. `className="bg-card rounded-md"`).

**`DataTable` with `ItemCard` actions**: To use `ItemCard.Actions` inside a `DataTable` row, create a wrapper component that provides `ItemCardContext.Provider` (with `useRouteLoaderData` + `useSearchParams`) and pass it to the `actions` prop: `actions={(item) => <ListRowActions item={item} />}`.

**`ItemCard.Thumbnail` is Avatar-style**: Wraps Radix `AvatarPrimitive`. Self-closing `<ItemCard.Thumbnail />` defaults to `ThumbnailImage` + `ThumbnailFallback`. For explicit control compose them: `<ItemCard.Thumbnail><ItemCard.ThumbnailImage /><ItemCard.ThumbnailFallback className="…" /></ItemCard.Thumbnail>`. Real thumbnails have URLs **not** starting with `#` — stage-0 color hashes are placeholders.

**`ItemCard.Thumbnail` carries its own `aspect-video`**: to make it fill a flex parent instead of holding a ratio, pass `aspect-auto` alongside `flex-1` — otherwise the base aspect ratio fights the flex height.

**`StashPickerItem` → `ItemCard` adapter**: To render a picker shape through `ItemCard`, fill defaults: `status: 'normal'`, `inclusiveSize: item.size`, `parentId: null`, `ownerId: ''`, `workspaceId: null`, `driveId: ''`, `updatedAt: null`, `tags: []`, `favorites: []`, `file: null`, `folder: null`. Map `thumbnailUrl` → `thumbnails: [{ id, url, width: null, height: null, size: 'medium', view: 'grid' }]`.

**`ItemStatus` values**: `'normal' | 'archived' | 'trashed' | 'locked' | 'shared'` — there is no `'active'`.

**Item card dropdown**: Actions are a **compound component** in their own file, `app/components/stash/item-card-actions.tsx`, attached to the card as `ItemCard.Actions`. Bare `<ItemCard.Actions />` renders the default menu; to customise, compose the sub-components explicitly:

```tsx
<ItemCard.Actions>
  <ItemCard.Actions.Group label="Quick actions">
    <ItemCard.Actions.Favorite />
    <ItemCard.Actions.Pin />
  </ItemCard.Actions.Group>
</ItemCard.Actions>
```

Available sub-components: `Group`, `Item`, `Preview`, `Download`, `Copy`, `Move`, `Rename`, `Details`, `Favorite`, `Pin`, `Lock`, `Share`, `Invite`, `Activity`, `Leave`, `Trash`, `Restore`, `Delete`, `RemoveFromCollection`, and `Default`, the whole menu, to add a row to. They read the current item from `useItemCard()`, so they only work inside an `ItemCard`. Menu contents render inside a Radix `DropdownMenuContent` (not force-mounted), so a closed menu costs no DOM.

## Layout, surface & z-index

**Surface layering**: chrome (headers, toolbars, dialog top/bottom) uses `bg-sidebar`; canvas (content, item grids) uses `bg-background`. App-header pattern: `h-14`, outline buttons with `bg-card!`. Page-toolbar pattern (`PageToolbarPathRail`): `h-14` sticky top.

**z-index layering**: Tooltips use `z-9999` (highest). Sticky toolbars use `z-10` max — never `z-40` or higher, or they cover tooltip portals. **The one exception is `app-header.tsx` (`z-40`):** it shares the root stacking context with the item-page overlays (`image-stage` and `video-stage` controls at `z-20`, `sibling-nav` at `z-30`), measured on a file page 2026-11-03, so lowering it to `z-10` would let those draw over it as content scrolls. Lower the overlays first if you want the header lower. Dialogs/dropdowns use `z-50`, set in the `ui/` components.

**Border color**: structural separators (`border-b`/`border-t` between regions) always use `border-input` — never the default `border` token.

**`Card` component pattern**: Always override Card defaults — never use a bare `<Card>` without explicit classes. Full pattern: `<Card className="border border-input rounded-md surface-glass bg-card p-0 overflow-hidden">`. `CardHeader`: `flex items-baseline px-4 py-4`. `CardTitle`: `text-sm uppercase font-stashly`. `CardDescription`: `text-sm text-muted-foreground`. `CardContent`: `p-4`. **Tile cards are a second, deliberate pattern** (collection, home and file cards, the overview panels in `overview-components/`): `rounded-2xl border border-border/50 bg-card` with `overflow-hidden`, and a `border-b border-border/50` between cover and body. Use it for browsable tiles, the panel pattern for page sections. Don't mix them in one grid.

**Touch has no hover**: Tailwind's `hover:` / `group-hover:` rules don't apply on a touch screen, so a control revealed by hover also needs its `pointer-coarse:` twin (`pointer-coarse:flex!`, `:visible` or `:opacity-100`). The item cards, `DataTable` rows and the Gallery tile do this.

**A page with no list view** passes `always` to `GridLayout` (without it `?layout=list` draws nothing) (Trash and Shares do). List it in `PAGES_WITHOUT_LAYOUTS` (`layout-toggle.tsx`) too, so the header has no layout switch there.

**`ScrollArea` grows to its widest content.** Radix lays the content out as a table, and the sideways part is hidden, so one long word cuts off every line on a phone. Where content can be wide, add `[&_[data-slot=scroll-area-viewport]>div]:block!` (the Markdown page, the share dialog, the Move window).

**Page margins on a phone**: `app-content.tsx` and the header bring 8px on both sides (`max-md:pl-2`, `pr-2`); from `md` up the sidebar's gutter is the left one. A page adds its own padding evenly, not to one side.

## Typography, icons & inputs

**Inline icons in tables/lists**: Use `size-5` — matches the standard icon scale used in `DataTable` cells and list rows. Don't override icon color unless intentional (they inherit `text-current`).

**Section/card headers**: Label text uses `text-sm uppercase font-stashly`; secondary descriptor (count, subtitle) uses `text-sm text-muted-foreground` via `CardDescription` or a `<span>`. Keep them on the same baseline row with `flex items-baseline gap-3`.

**`font-stashly`**: Apply to all data-display components (cards, tables, lists, KPI strips). It is the app's monospaced/display font — use it consistently, not just on headings.

**Search inputs use `InputGroup`**: import `InputGroup` + `InputGroupAddon` + `InputGroupInput` from `@/ui/input-group`. Don't roll your own input with an absolutely-positioned search icon — mirror `core-components/search-input.tsx`.

**`ButtonGroup` is for related secondary actions only**: never fuse a primary submit button with a secondary action in a `ButtonGroup` — primary actions stand alone.

**Toggle/segmented control styling**: For filter rows or segmented controls, mirror `LayoutMenu`/`LayoutMenuItem` from `app/components/ui/layout-menu.tsx` — container `max-w-max rounded`, items `bg-card text-foreground hover:bg-muted aria-checked:bg-muted! aria-checked:text-accent-foreground first-of-type:rounded-l-md last-of-type:rounded-r-md`. Don't roll your own `ToggleGroup` styling. **Two styles coexist on purpose:** `LayoutMenu` is the header-bar toggle (`layout-toggle.tsx`); `SegmentedControl` (`ui/segmented-control.tsx`) is a recessed `bg-muted` track with a raised `bg-card` active segment, used for in-page single-choice filters (`collections/kind-filter-segments.tsx`, `layout-segments.tsx`). Use `SegmentedControl` in a page body, `LayoutMenu` in the header bar.

**No sub-`text-xs` sizes**: never use arbitrary text sizes like `text-[10px]` / `text-[11px]`. `text-xs` is the smallest allowed scale value.

**Never fully rounded corners (mandatory)**: no `rounded-full`, and no radius that turns a short element into a pill. A pill is a corner of half the height or more; `--radius` is 12px, so `rounded-lg` is a pill on anything 24px tall. **Badges:** use `<Badge>` from `@/ui/badge` with no shape, size or font classes. It is the collection header's badge (24px, `rounded-sm` 8px, mono `text-xs`, 14px muted icon, neutral fill; the owner's reference, 13 Nov). Variants change colour only (`destructive` is the one signal colour); a status colour goes in `className`. **Checkboxes:** use `<Checkbox>` from `@/ui/checkbox` with no size, colour or corner classes (position, opacity and a cover blur are fine). It is the file card's checkbox (24px, `rounded-sm` 8px, `bg-input` box; checked: `bg-foreground`, `text-background` double check, 2px `ring-accent/50`; the owner's reference, 14 Nov). Smaller chips, `Kbd` keys and counts (20px or less) take `rounded-[4px]`. Switches in new UI use `<Switch shape="square">`. A mockup's round avatars, pills and circles become square shapes. Only the owner can approve a round shape, in words.

**AA contrast on fixed-color backgrounds**: when text sits on a fixed gradient or color (e.g. `from-black/90` overlays), use literal `text-white` / `text-white/80` — `text-foreground` and `text-muted-foreground` invert per theme and break contrast in the opposite scheme.

## Filter system layout

The header's search, filter and sort are one control, `SearchRefine` (`app/components/core-components/search-refine/`), over the `useFilters` hook (`app/hooks/useFilters.ts`). Types are in `app/types/filter.types.ts`; CATEGORIES/STATUSES/TYPES/FLAGS and the URL constants are in `app/utils/filter-data.ts`. `app/components/filters/` holds the controls it replaced: `filter-primitives.tsx` (Chip/DashedDiv), `sort-pill.tsx` (SortPill) and `filters.tsx` (Filters, HeaderFilters, HeaderSearch). No page renders those now; only `hasHeaderFilters` from `filters.tsx` is still used.

## Styling conventions

- Use Tailwind utility classNames directly. Do NOT use `var(--*)` CSS variables or injected style tokens unless explicitly requested. Token names, the radius/type/shadow scales and how to add a token are in `stashly-design-tokens`; values and per-component specs are in `docs/Stashly Design System.md`.
- Follow the app's established Card override pattern rather than bare shadcn Card styles.
- Use theme classNames over arbitrary values (e.g., `text-sm` not `text-[14px]`).

**Design exploration files**: `option-*.css` and `options/` directories in `app/styles/` are design experiments — never import them in production code and never commit them.

Use the `shadcn-ui-component-builder` skill when building new UI components.

## Implementing a design or mockup

A mockup export (a folder of `.tsx`, a `.html` prototype, a Figma node) is a **reference to translate**, not code to copy. Its shims, preview app and font classes don't belong in the repo. Work in this order:

1. **Read the mockup and name its target.** Open the files the user pointed at first, then only what the plan needs. If the user says "this design" and nothing identifies it, ask which one before planning.
2. **Plan before editing. Wait for an OK.** Send a plan with:
   - **Each file you'll change or create**, with what changes in it (and why a new file beats extending an existing one).
   - **What you're NOT changing**, so scope is explicit (neighbouring views, schema, routes, old components).
   - **Anything not in the mockup**: a control, panel, avatar, picker or toggle you'd have to add, and any mockup element with **no real data behind it** (it gets omitted or labelled unavailable, never faked, per Data Honesty).
   - **Decisions that need the user** (where data comes from, stubs, what to drop).
3. **Translate, don't transcribe**: `font-sans`/`font-mono` → `font-stashly`; mockup shims → the repo's `@/ui` primitives and `@/components/icons`; hooks the app already has (`useUpload`, `usePinItem`, …) replace the mockup's stand-ins; the page's data comes from `*-actions.ts` through the loader.
4. **Add nothing the mockup doesn't show**: no extra pickers, toggles, avatars or panels.
5. **Verify before "done"**: the type gate, unit tests for any pure mapper, then the browser in **light and dark mode** (ask the user to sign in to the MCP Chrome for an authenticated route). "Typecheck passes" alone is not verification. Say what was and wasn't checked.
