# Developer notes

Short notes on the data model and code patterns that the code alone doesn't
make obvious. Conventions for day-to-day work are in `CLAUDE.md` and the
subsystem skills; the full schema profile is
[data_profile_stashly _prisma_schema.md](data_profile_stashly%20_prisma_schema.md).

## Item and its facets

Files, folders and collections are all rows of `Item`
(`prisma/models/item.prisma`), told apart by `type` (`file`, `folder`,
`collection`). Type-specific data lives in one-to-one facet tables keyed by
`itemId` (`prisma/models/facet.prisma`): `File` (bucket, key,
mime type, hash), `Folder` (`childCount`, `inclusiveChildCount`), `Image`,
`Video`, `Audio`, `Pdf`, `Markdown`. A collection is an `Item` with
`type = 'collection'`; membership is the `CollectionMember` self-relation, and only files can be
added. A file has `File` plus at most one media facet.

The folder tree is `Item.parentId`. Item status is `normal`, `archived`,
`trashed`, `locked` or `shared`; `normal` is the live state.

## Counters the database keeps

Database functions keep these columns, almost all from triggers. Don't add
size or count arithmetic in application code:

| Column | Kept by |
|---|---|
| `Item.size`, `Item.inclusiveSize` on folders | `update_size()`, plus the statement-level triggers `item_status_change` (trash and restore) and `item_delete_rollup` (permanent delete) |
| `Folder.childCount`, `Folder.inclusiveChildCount` | `update_child_count()`, plus the same two statement-level triggers |
| a collection's `Item.size` | `update_collection_size()`, `sync_item_size_to_collections()` |
| `Quota.used` for uploads | `stashly_charge_upload()`, called inside the upload's insert; other charges and refunds go through `quota-actions.ts` |

Two code paths set totals themselves on purpose: a copy (`copySubtree`), which
inserts its folders with their totals, and `emptyUserBucket()`, which zeroes the
root it keeps.

`size` counts live descendants only and `inclusiveSize` counts trashed ones
too, so a trashed folder has `size` 0. While the database is busy, uploads go
through the `ItemSizeDelta` / `QuotaDelta` logs and reach their folders within
about 250 ms (`app/.server/size-rollup.ts`). The functions are re-issued with
`CREATE OR REPLACE` across migrations, so an old migration shows an old
definition; the schema profile lists the current one for each. The
`stashly-prisma-data` skill has the rules for tests that read these values.

## Typing patterns

- **Overloads on a discriminant.** `paginate` and `searchFactory`
  (`app/utils/pagination.ts`, `app/utils/search.ts`) take an options object
  that is a discriminated union on `strategy` (`offset` / `cursor` / `stream`),
  and the return type follows it. Separate interfaces merged together don't
  narrow; the union does.
- **`DbDelegate`** stands in for a Prisma model delegate, so the generic
  helpers type-check against any model and can be tested with a plain object.
- **Filters.** One `*.filters.ts` per filtered model in `app/utils/filters/`, built with
  `createFilter` and `buildFiltersFactory`. A schema key without a filter adds
  no constraint, silently; see [search.md](search.md#filters).
- **BigInt.** Sizes and quota values are `BigInt`. JSON has no BigInt, so a
  resource route sends them through an output schema with `z.coerce.number()`
  (the `stashly-routes` skill, Schemas and types).

## Tests

- Vitest runs `environment: 'node'` and only collects **`.test.ts`** (not `.tsx`); there is no jsdom and no `@testing-library/react`. A React component or hook therefore **cannot be rendered in a test** without new dependencies — which Scope Discipline forbids adding unasked. Keep hooks as thin glue over a pure function and test the function (`useItemUrl` → `itemUrlFor`, `breadcrumbs` → `trimBreadcrumbs`).
- `pnpm test` is **1479 tests in 120 files**, green in CI on 2026-11-22 (`6c79562`); the E2E job ran 97 tests in 11 specs on the same commit. A local full run on 2026-11-12 failed 38 while another session was reproducing deadlocks on the shared dev database; the one failure shown passed alone. The rollup start test imports the whole server module and has a 20 s timeout for it (tech-debt item 81: up to 2,490 ms under CPU load, 5,047 ms once). Some tests need a live database: `activity-feed`, `collection-actions`, `pin-actions`, `favorite-actions`, `health-actions`, `item-delete-objects`, `item-trash-access`, `search-index-access`, `upload-activity`, `upload-folder-tree`, `item-size-trigger`, `empty-user-bucket`, `user-bucket-repair` and `onboard.machine`. CI runs **every** file against a `pgvector/pgvector:pg17` service with migrations applied, and excludes nothing. A failing test must be fixed, not excluded, skipped or marked `it.fails`.
- A JSDoc block ending `**a**/**b**` contains `*/` and closes the comment early; `tsc` then bails on a parse error and the total error count **drops**. A falling `error TS` count is not automatically good news — check that your touched files are clean, not just that the number went down.

## Build and production

- **The production server build bundles every dependency** (`environments.ssr.resolve.noExternal` in `vite.config.ts`, build only). Left external, its first import loaded 1,697 `node_modules` files and the first page after a start took 4–15 s on this machine (1.6 s on Linux); bundled it loads 38 (tech-debt item 24). Dev doesn't bundle, so a new server-side dependency that can't be bundled (a native addon, or code that reads its own files by path) only fails in `pnpm build` / `pnpm start`. Exclude it with `environments.ssr.resolve.external` rather than turning bundling off. Check after a dependency change: the only bare imports left in `build/server/assets/server-build-*.js` should be Node built-ins.
- **`.env` is loaded by `app/.server/env.ts`** (`process.loadEnvFile`), imported first by `db.ts` and `stripe.ts`; that side effect is also how Vitest gets `DATABASE_URL`. Not dotenvx at runtime: its import ran hardware probes plus a shell command, ~0.6 s per process. Existing variables win over the file, and a missing file is a no-op (production has none). Scripts and the E2E setup still use dotenvx.
- Prod logs `MaxListenersExceededWarning … drain listeners added to [BrotliCompress]` on large document responses. **Measured not a leak** (heap flat across 500 responses, all streams GC'd): `compression` forwards `res.on('drain')` to its stream but not `off`, so `@react-router/node`'s `waitForDrain` strands one listener per backpressure wait. Don't chase it.
- `pnpm build` runs a dependency install step first; on 2026-09-25 that step failed with `Access is denied (os error 5)` renaming a `node_modules/.pnpm` staging dir while the prod server was running — an install failure, not a build failure.
