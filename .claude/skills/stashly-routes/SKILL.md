---
name: stashly-routes
description: 'Load when working on Stashly''s server side of a page or API: a route, loader or action, a new feature or endpoint, middleware and sessions, sign-in, request parsing, permissions checks, API errors, revalidation, streaming or SSE, or a build that fails on a server import.'
metadata:
  clues: >-
    Route.{LoaderArgs,ActionArgs,ClientLoaderArgs,MiddlewareFunction} authMiddleware meMiddleware sessionContext
    parseFormData( parseSearchParams( parseOrRespond( rethrowAsResponse toErrorInfo StashlyError( throwGuardError(
    shouldRevalidate SEARCH_INDEX_INTENTS betterAuth( controller.enqueue(
---

# Stashly Routes, Loaders & Actions

Queries and Zod details are in `stashly-prisma-data`; one new `intent` on an existing route is `add-api-intent`.

## Where things go

Routes are defined centrally in `app/routes.ts` using `prefix`, `layout`, and `route` helpers. The main layout (`app/routes/layout.tsx`) wraps all authenticated app routes. URL pattern: `/:me/stash/*` for personal stash, `/:me/workspaces/:workspaceId/*` for collaborative workspaces.

**Actions pattern**: Business logic lives in `app/.server/*-actions.ts` files. These export plain functions (no classes; pass context as params) that call Prisma directly and enforce permissions inline. Route loaders/actions call these functions — **never call `prisma` directly from routes**.
```typescript
import { getCollectionForUser } from '@/services/collection-actions'
const collection = await getCollectionForUser(session.user.id, collectionId)
```

**Authorization lives in actions, never in loaders.** A loader forwards `userId` (and `workspaceId` when present) and the action throws — `assertItemAccess(userId, itemId, { workspaceId, role })` from `permission-actions.ts` composes the item-permission and workspace-membership checks. A grant on a folder covers everything inside it (`itemAccessSql`, the one place that holds the rule); where the query is Prisma's, `accessibleItemIds` returns the ids it covers. A loader that forgets the check fails *open*; an action that owns it can't be bypassed by a new caller.

**Never mutate in a `loader`**: mutations belong in `action` functions, submitted via `fetcher.submit(..., { method: 'POST' })`. A `GET` `loader` that writes data breaks caching/prefetching assumptions. **One accepted exception:** `updateItemOpenedAt`, called inside `getFolder`/`getFileItem`/`getCollectionForUser` — a separate submit just to stamp a timestamp isn't worth it. Don't flag it; don't add others without asking.

## Sessions and sign-in

**Authentication**: `authMiddleware` (`app/.server/middleware/auth.ts`) resolves the session once per request on the app layout and redirects anonymous users; `meMiddleware` asserts `:me === session.user.id`. The session is served from better-auth's 5-minute cookie cache, so a sign-out or revocation elsewhere takes up to 5 minutes to apply. `authMiddleware` forwards the cache cookie its lookup refreshed (`forwardSetCookies`); a bare server-side `getSession` drops it, and nothing in the browser calls `get-session`. Loaders read it from context — never call `getSession` again:
```typescript
export async function loader({ context }: Route.LoaderArgs) {
  const session = context.get(sessionContext) // `@/context` — guaranteed by the middleware
}
```
Middleware runs parent→child *before any loader*; loaders run in **parallel**, so a parent loader that throws cannot stop a child's query from executing. Shared middleware must be typed `MiddlewareFunction<Response>` — bare `MiddlewareFunction` defaults `Result` to `unknown` and isn't assignable to the route's type. **The boundary is `layout.tsx`**: routes under `api/` and `auth/` sit outside it and don't inherit this middleware. Every API route exports `middleware: Route.MiddlewareFunction[] = [authMiddleware]` itself and reads `context.get(sessionContext)`; none calls `getSession`. A bare `getSession` drops the refreshed cache cookie, so a long upload fell back to a database lookup on every call once the cookie expired (measured 25 Oct: 14 of 30 for 100 MB). `app/.server/__tests__/auth-middleware.test.ts` fails for any `api/*.ts` that doesn't, unless it is in `WITHOUT_AUTH_MIDDLEWARE` with its reason (`metrics` beacon, `auth`, `health`, `stripe` webhook, the preference-cookie routes, two stubs). A route test calling a handler directly sets `sessionContext` on the context it passes.

- **Auth**: `better-auth` in `app/.server/auth.ts`, OAuth via GitHub/Google/Microsoft. Its `hooks.after` writes the `last-account` cookie on each `/callback/:id` (`app/.server/remembered-account.ts`), which the sign-in page reads for "Continue as …". It outlives sign-out by design and grants nothing: the card re-runs that provider's OAuth. The same hook checks the user's bucket (`ensureUserBucket`, `storage-actions.ts`): one `HeadBucket` per sign-in (76 ms p50, skipped for an account under 60 s old); on a 404 it creates a new bucket, moves every `File`/`Thumbnail` row naming the old one plus the user row and drive name in one statement (`repointUserBucket`), and rewrites the session cookie cache, because uploads read `session.user.bucket`. Shares, links and invitations name items, never buckets. Any S3 failure is logged and never blocks sign-in

## Schemas and types

- `app/schemas/` — Zod schemas for API payloads (`api.schemas.ts`), XState events (`machine.schemas.ts`), repository filters (`filters.schemas.ts`). Import with `@/schemas/*`.
- `app/types/` — Shared TS types for API contracts (`api.types.ts`), machine payloads (`machine.types.ts`, `upload-actors.types.ts`), global augmentations (`react.d.ts`). Import with `@/types/*`.
- Keep Zod schemas and derived types co-located — don't scatter them across feature files.
- **A resource route parses a payload holding a `BigInt` column through an output schema before sending it** (`quotaApiRouteOutput`, `collectionsLoaderOutput`, `subscriptionLoaderOutput`, with `z.coerce.number()` for bytes). An API route's `data()` goes out as JSON, which has no BigInt, so a bare `size` or `storageLimit` answers 500 (tech-debt item 63).
- **Wrap free-text request fields in `toUserText(...)`** (`@/utils/converters`). The form and search-param decoders turn `"42"`, `"true"`, `"false"` and `"null"` into values, so a bare `z.string()` rejected a file renamed to "2024" or a search for "true". The decoders keep a number only when it writes back as the same text (`"007"` stays a string).
- `buildFiltersFactory` applies a param only when `key in filters` (`app/utils/filters.ts`). A schema key with no filter, or a filter whose key drifted from the schema, contributes **no constraint** — no error, and the query returns *more* rows than intended. `app/utils/__tests__/item-filters-coverage.test.ts` fails the build if the two key sets diverge; extend that pattern rather than trusting a read.

## Errors and lost replies

**API errors**: Use `StashlyError` and `StashlyErrorCode` from `app/utils/api.errors.ts` in action files. Two error shapes reach routes and disagree on the field name — `StashlyError` sets `status`, `throwGuardError` in `workspace-actions.ts` sets `statusCode` — so route handlers normalise with `toErrorInfo` from the same module: `const err = toErrorInfo(e)` then `err.status ?? 500`. Never duck-type one field directly; that silently turns typed 403/404s into 500s. `parseFormData` / `parseSearchParams` throw `INVALID_INPUT` on a schema mismatch, which escapes a handler as a 500. Every route turns it into a 400 the same way, inside a `try` or not: `await parseFormData(...).catch(rethrowAsResponse)`, and `parseOrRespond(() => parseSearchParams(...))` for the synchronous one (both in `api.errors.ts`; page loaders pass `'text'` so the error boundary shows the message). The one exception is `api/metrics.ts`, a beacon that answers 204 to everything.

**A request that gets no reply keeps the page open** (`app/utils/lost-reply.ts`, 25 Dec 2026): the root route's `clientMiddleware` turns a lost fetcher request (no network, or a 502/503/504 while the server is replaced) into data, because React Router shows the nearest error screen for any fetcher that throws. An action answers `{ success: false, error }`, the shape a refusal has; `ConnectionNotice` says so and offers "Try again". Reading is retried by itself, **an action never is**: it may have gone through. `ConnectionNotice` also loads the `/api/…` routes' browser files ahead, since React Router reloads the page and drops the action when one can't be fetched. Not covered: raw `fetch` calls, and a fetcher that loads a page route.

## Revalidation and streaming

**Don't revalidate on background index writes**: React Router re-runs every active loader after any fetcher submission. Submissions that only feed the search index (OCR pages, chunk embeddings) can't change a pixel, and a 15-page OCR submits ~30 times. Routes compose `isSearchIndexSubmission` from `app/utils/revalidation.ts` into their `shouldRevalidate`. Add a new background-only intent to `SEARCH_INDEX_INTENTS` there — but *not* one that also writes displayable facets (`save_media_metadata` writes page count/dimensions/EXIF, so it must still revalidate).

**Stream large/slow loader payloads**: return an *unawaited* promise from the `loader` and consume it with React Router's `<Suspense>` + `<Await>` so the shell paints while data streams (canonical example: the Markdown body read server-side in `routes/stash/file.tsx` → `MarkdownStage`).

**SSE / stream safety**: Never write to a stream controller without first checking it's still open (closed/aborted guard), and always wrap `enqueue` in `try/catch`. A disconnected client must not be able to take the server down — this has crashed the dev server before. Applies to heartbeats and keep-alives too, which fire on a timer after the client is long gone.

## The client/server split

**Dot-server plugin**: React Router's build rejects a route whose *client-bundled* exports can reach a server module. It strips server code from `loader`, `action`, `middleware` and `headers` only — so a `.server/` import is fine when just those touch it, and fails the build when anything else does (`app/routes/settings/billing.tsx` uses `@/services/*` in five places and builds clean). It reads the **import graph, not usage**: an import nothing references still fails — so removing the last *use* of a `@/services/*` import breaks the build until you delete the import too. A **re-export** from a route (`export { x } from '@/.server/…'`) also fails: a re-export is an ordinary route export, not one of the four stripped ones. Dev never surfaces this — Vite serves modules per request with no tree-shaking, so the server/client split is only attempted at build time, and `pnpm build` is the only check.

## New feature checklist (mandatory, in order)

1. **Actions file** — `app/.server/[feature]-actions.ts` with all business logic. Plain exported functions, no classes, pass context as params.
2. **API route** — `app/routes/api/[feature].ts` using `parseFormData` / `parseSearchParams` for all request parsing. Never access `request` fields manually.
3. **Zod schemas** — Add request/response schemas to `app/schemas/api.schemas.ts`. Use discriminated unions on `intent` for action routes.
4. **UI placement** — Reusable components in `app/components/core-components/`; route-level views in `app/components/views/`. Never scatter feature UI into ad-hoc locations.
5. **Types** — Add shared types to `app/types/stash.types.ts`. Infer from Zod schemas where possible.
6. **Custom hooks** — Name `use[Feature][Noun]` (e.g. `useShareLinks`). Place in `app/hooks/`.
7. **Tests** — E2E tests in `tests/e2e/` for user-facing flows; unit tests in the `__tests__/` beside the module under test.

Notes: use `usePagination<T>(limit)` for any list route; no arbitrary Tailwind sizes (`text-sm` not `text-[10px]`); check `app/utils/` before creating new utilities; use the `shadcn-ui-component-builder` skill when building new UI.
