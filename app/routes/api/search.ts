import { authMiddleware } from '@/services/middleware/auth'
import { sessionContext } from '@/services/middleware/context'
/**
 * `/api/search/:type` — the query side of the search feature.
 *
 * Two halves, because the two rankers have very different request shapes:
 *
 *   • `GET`  — keyword-only. Cheap, cacheable, works everywhere, and answers
 *     while the client's embedding model is still warming up.
 *   • `POST` — hybrid. Carries the browser-computed 768-dim query embedding,
 *     which is ~10KB as text and so cannot travel in a URL. It reads rather
 *     than mutates; the POST is purely a payload-size decision.
 *
 * Both are scoped to the session user's own items inside the ranking SQL.
 *
 * @see docs/semantic-search.md
 */
import { searchSounds } from '@/services/earmark-actions'
import { isSpaceTextReady } from '@/services/space-actions'
import { getHitPassages, getSearchIndexStats, searchItemsHybrid } from '@/services/search-actions'
import {
  searchApiRouteInput,
  searchApiRouteOutput,
  soundSearchRouteOutput,
  searchApiRouteQuery,
  searchHitPassagesQuery,
  searchScope,
} from '@/schemas/api.schemas'
import { parseOrRespond, rethrowAsResponse, toErrorInfo } from '@/utils/api.errors'
import { buildItemFilters } from '@/utils/filters/item.filters'
import { parseFormData, parseSearchParams } from '@/utils/parsers'
import { isSearchableQuery, normalizeQuery, parseSearchScope } from '@/utils/search-query'
import { SPACE_TEXT_MODEL_ID } from '@/utils/space'
import { data } from 'react-router'
import type { Route } from './+types/search'

/** Empty result, shared by the too-short-query and unknown-scope paths. */
const EMPTY = {
  items: [],
  total: 0,
  hasMore: false,
  semantic: false,
  keywordCount: 0,
  semanticCount: 0,
}

/**
 * Validate `:type` against the declared scopes so an unknown segment 404s
 * loudly instead of silently answering with an empty list.
 */
function assertScope(type: string | undefined) {
  const parsed = searchScope.safeParse(type)
  if (!parsed.success) {
    throw data({ error: `Unknown search scope: ${type}` }, { status: 404 })
  }
  return parsed.data
}

/** The structured half of the request — shared by both handlers. */
function filtersFor(input: {
  category?: string[]
  type?: string[]
  extension?: string[]
  tags?: string[]
}) {
  return buildItemFilters({
    ...(input.category?.length && { category: input.category }),
    ...(input.type?.length && { type: input.type }),
    ...(input.extension?.length && { extension: input.extension }),
    ...(input.tags?.length && { tags: input.tags }),
  } as Parameters<typeof buildItemFilters>[0])
}

export const middleware: Route.MiddlewareFunction[] = [authMiddleware]

export async function loader({ request, params, context }: Route.LoaderArgs) {
  const session = context.get(sessionContext)

  assertScope(params.type)

  const url = new URL(request.url)

  // The index-coverage probe is a separate concern from running a query: the
  // view asks for it once on mount to explain a thin semantic half, with no
  // query typed yet.
  if (url.searchParams.get('intent') === 'index_stats') {
    return data(await getSearchIndexStats(session.user.id))
  }

  // Which text model the browser should embed the next search with.
  if (url.searchParams.get('intent') === 'space_ready') {
    return data({ ready: await isSpaceTextReady(session.user.id, SPACE_TEXT_MODEL_ID) })
  }

  // Every hit's passage in one item, fetched when the card's stepper is first
  // used. Access is checked in the action; its typed 403/404 keeps its status.
  if (url.searchParams.get('intent') === 'hit_passages') {
    const input = parseOrRespond(() =>
      parseSearchParams({ schema: searchHitPassagesQuery, searchParams: url.searchParams })
    )
    try {
      return data(await getHitPassages({ userId: session.user.id, ...input }))
    } catch (e) {
      const err = toErrorInfo(e)
      return data({ error: err.message ?? 'Could not load passages' }, { status: err.status ?? 500 })
    }
  }

  // An absent or one-character `query` is the normal state of a search page, not
  // an error — answer with an empty result rather than a validation throw.
  if (!isSearchableQuery(url.searchParams.get('query') ?? '')) {
    return data(EMPTY)
  }

  const input = parseOrRespond(() =>
    parseSearchParams({
      schema: searchApiRouteQuery,
      searchParams: url.searchParams,
    })
  )

  try {
    const results = await searchItemsHybrid({
      ownerId: session.user.id,
      query: input.query,
      where: filtersFor(input),
      scope: parseSearchScope(input.in),
      take: input.take,
      skip: input.skip,
    })
    return data(searchApiRouteOutput.parse(results))
  } catch (e) {
    // A scope the user can't read is a typed 403/404 from the access check;
    // keep its status rather than letting it escape as a 500.
    const err = toErrorInfo(e)
    return data({ error: err.message ?? 'Search failed' }, { status: err.status ?? 500 })
  }
}

export async function action({ request, params, context }: Route.ActionArgs) {
  const session = context.get(sessionContext)

  assertScope(params.type)

  const input = await parseFormData({ request, schema: searchApiRouteInput }).catch(
    rethrowAsResponse
  )

  // Earmark: the browser sends only the query's CLAP text vector.
  if (input.intent === 'sound_search') {
    let soundVector: unknown
    try {
      soundVector = JSON.parse(input.vector)
    } catch {
      return data({ error: 'Malformed query embedding' }, { status: 400 })
    }
    try {
      const found = await searchSounds(session.user.id, { vector: soundVector, take: input.take })
      return data(soundSearchRouteOutput.parse(found))
    } catch (e) {
      const err = toErrorInfo(e)
      return data({ error: err.message ?? 'Sound search failed' }, { status: err.status ?? 500 })
    }
  }

  if (!isSearchableQuery(input.query)) return data(EMPTY)

  // The vector is user input — it round-trips through the browser — so a
  // malformed one has to become a 400 here rather than a Postgres cast error
  // inside the ranking query. `toVectorLiteral` (called by `searchItemsHybrid`)
  // enforces length and finiteness; JSON.parse enforces that it is even an
  // array.
  let vector: unknown
  try {
    vector = JSON.parse(input.vector)
  } catch {
    return data({ error: 'Malformed query embedding' }, { status: 400 })
  }

  try {
    const results = await searchItemsHybrid({
      ownerId: session.user.id,
      query: normalizeQuery(input.query),
      vector: vector as number[],
      spaceModel: input.spaceModel,
      where: filtersFor(input),
      scope: parseSearchScope(input.in),
      take: input.take,
      skip: input.skip,
    })
    return data(searchApiRouteOutput.parse(results))
  } catch (e) {
    const err = toErrorInfo(e)
    // A bad vector is the client's fault (400); anything else is ours (500).
    const isVectorError = /vector|dim/i.test(err.message ?? '')
    return data(
      { error: err.message ?? 'Search failed' },
      { status: err.status ?? (isVectorError ? 400 : 500) },
    )
  }
}
