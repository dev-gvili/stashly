/**
 * Drives the search page: keyword-first retrieval and the optional upgrade to
 * semantic ranking. The query arrives already settled (the search field sends
 * it after 750 ms without typing), so this hook adds no delay of its own.
 *
 * The shape of this hook follows from where embedding happens. Vectors are
 * produced in the browser on WebGPU (`app/workers/embedding.ai.ts`), and the
 * first call has to download and warm up MPNet — seconds, not milliseconds.
 * Each query runs in two passes, started together:
 *
 *   1. **Keyword** — a `GET` that needs no model. In "by name only" mode it is
 *      the answer and paints at once.
 *   2. **Semantic** — embed the query, `POST` the vector, get the fused
 *      ranking. In meaning mode the page shows a loader until this lands and
 *      then paints once (owner, 26 Nov): showing pass 1 first and replacing it
 *      wholesale read as broken.
 *
 * Pass 2 is best-effort by design: no WebGPU, a model that won't load, a
 * failed request, a query too short to embed, or the 45 s ceiling all show
 * pass 1's results instead and set `degradedReason`, so the view can say
 * *why* it stayed keyword-only instead of silently ranking worse.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { SearchMode } from '@/types/filter.types'
import type { SearchResponse } from '@/types/stash.types'
import {
  SEARCH_PAGE_SIZE,
  SEARCH_SCOPE_KEY,
  isSearchableQuery,
  normalizeQuery,
  shouldEmbedQuery,
  type SearchDegradedReason,
  type SearchStatus,
} from '@/utils/search-query'
import { isOneSpaceOn, SPACE_TEXT_MODEL_ID } from '@/utils/space'
import { classifyDegradation, reportDegraded } from '@/utils/report-degraded'
import {
  collectCandidateTerms,
  pickExpandedTerms,
  queryWords,
} from '@/utils/search-expansion'

/**
 * Longest a semantic upgrade may run before the view gives up and keeps the
 * keyword results. Generous, because the first query of a session pays for
 * the embedding model's download and warm-up — but bounded, because the
 * alternative is an indefinite spinner.
 */
const SEMANTIC_TIMEOUT_MS = 45_000

/**
 * Rejects after `ms`, leaving the underlying promise to settle unobserved.
 * There is no cancellation here on purpose: the embedding job it wraps runs on
 * a shared queue and can't be pulled back, so the timeout only frees the *view*
 * from waiting on it.
 *
 * @param promise - The work to bound.
 * @param ms - How long to wait before rejecting.
 *
 * @example
 * // Cap the semantic upgrade so the view never spins forever
 * const semantic = await withTimeout(fetchSemantic(q, 0, signal), SEMANTIC_TIMEOUT_MS)
 *
 * @example
 * // The rejection is distinguishable from a real failure
 * catch (e) { if (e instanceof Error && /timed out/.test(e.message)) … }
 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Semantic search timed out after ${ms}ms`)),
      ms
    )
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

/** A query's vector, and the One Space model that made it, if it wasn't MPNet. */
interface QueryVector {
  vector: number[]
  spaceModel?: string
}

/**
 * Embeds a query with the model this drive's text was read with. One Space's
 * model answers only where its switch is on and it has read the whole drive once;
 * until then the old model does. New files don't send it back (`isSpaceTextReady`).
 */
async function embedQuery(q: string, signal: AbortSignal): Promise<QueryVector> {
  if (isOneSpaceOn()) {
    const res = await fetch('/api/search/items?intent=space_ready', { signal })
    if (!res.ok) throw new Error(`Search failed: ${res.status}`)
    if (((await res.json()) as { ready: boolean }).ready) {
      const { embedSpaceQuery } = await import('@/workers/space-text.ai')
      return { vector: await embedSpaceQuery(q), spaceModel: SPACE_TEXT_MODEL_ID }
    }
  }
  const { embedText } = await import('@/workers/embedding.ai')
  return { vector: await embedText(q) }
}

const EMPTY: SearchResponse = {
  items: [],
  total: 0,
  hasMore: false,
  semantic: false,
  keywordCount: 0,
  semanticCount: 0,
}

export interface UseItemSearchParams {
  query: string
  mode: SearchMode
  /** Structured filters, forwarded verbatim as repeated query params. */
  filters?: {
    category?: string[]
    type?: string[]
    extension?: string[]
    tags?: string[]
  }
  take?: number
  /** Server-rendered first page, so a shared `?q=` URL paints without a fetch. */
  initialData?: SearchResponse
  /** Raw `?in=` value (`folder:<id>` / `collection:<id>`), sent to both passes. */
  scope?: string | null
}

export interface UseItemSearch extends SearchResponse {
  status: SearchStatus
  /** Set when semantic was requested but keyword-only ran. */
  degradedReason: SearchDegradedReason | null
  /** Whether a request of any kind is in flight. */
  isLoading: boolean
  loadMore: () => void
  isLoadingMore: boolean
  /**
   * Words the query vector matched that the user never typed, for the snippet's
   * dotted highlight tier. Arrives after the results, and only in semantic
   * mode — the other modes have no expansion to show.
   */
  expandedTerms: string[]
}

/**
 * Serializes filters into the comma-joined form both search handlers parse,
 * writing into either a `URLSearchParams` (the keyword GET) or a `FormData`
 * (the semantic POST). Empty and missing groups are skipped entirely.
 *
 * @param target - The params or form data to append onto, mutated in place.
 * @param filters - Structured filters; each present group becomes one param.
 *
 * @example
 * // Keyword pass — goes on the query string
 * const params = new URLSearchParams({ query: q })
 * appendFilters(params, { category: ['image', 'pdf'] }) // → …&category=image,pdf
 *
 * @example
 * // Semantic pass — same call, different container
 * const fd = new FormData()
 * appendFilters(fd, filters)
 */
function appendFilters(
  target: URLSearchParams | FormData,
  filters: UseItemSearchParams['filters'],
) {
  if (!filters) return
  for (const [key, values] of Object.entries(filters)) {
    if (!values?.length) continue
    // `toZodArraySchema` accepts the comma-joined form used everywhere else
    // in the app's URLs (see `useFilters`).
    target.append(key, values.join(','))
  }
}

/**
 * Search the signed-in user's items. Debounces the query, runs the keyword pass
 * immediately, and upgrades to semantic ranking when the mode asks for it —
 * falling back to keyword results with a `degradedReason` if the upgrade can't
 * run.
 *
 * @param params - Search inputs.
 * @param params.query - The raw query text; normalized internally; it should arrive settled.
 * @param params.mode - `'fuzzy'` for keyword only, `'semantic'` to attempt the
 *   embedding upgrade.
 * @param params.filters - Structured filters forwarded to both passes.
 * @param params.take - Page size (default `SEARCH_PAGE_SIZE`).
 * @param params.initialData - Server-rendered first page, so a shared `?q=` URL
 *   paints without a fetch.
 *
 * @example
 * const { state } = useFilters()
 * const { items, status, degradedReason } = useItemSearch({
 *   query: state.query,
 *   mode: state.searchMode,
 * })
 *
 * @example
 * // Filtered search seeded from the loader
 * const { items, loadMore, hasMore, isLoadingMore } = useItemSearch({
 *   query, mode: 'fuzzy', filters: { category: ['pdf'] }, initialData: loaderData.search,
 * })
 *
 * @example
 * // Explain a downgrade instead of silently ranking worse
 * const { degradedReason } = useItemSearch({ query, mode: 'semantic' })
 * {degradedReason === 'no_webgpu' && <Notice>Meaning-based ranking needs WebGPU.</Notice>}
 */
export function useItemSearch({
  query,
  mode,
  filters,
  take = SEARCH_PAGE_SIZE,
  initialData,
  scope,
}: UseItemSearchParams): UseItemSearch {
  // In meaning mode the server's first page is keyword-ranked, and the list
  // shows once, ranked (owner, 26 Nov): start empty and loading instead, so
  // the page doesn't paint one order and swap it for another.
  const holdsForRanking = mode === 'semantic' && isSearchableQuery(normalizeQuery(query))
  const [response, setResponse] = useState<SearchResponse>(
    holdsForRanking ? EMPTY : (initialData ?? EMPTY),
  )
  const [status, setStatus] = useState<SearchStatus>(
    holdsForRanking ? 'upgrading' : initialData?.items.length ? 'ready' : 'idle',
  )
  const [degradedReason, setDegradedReason] =
    useState<SearchDegradedReason | null>(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [expandedTerms, setExpandedTerms] = useState<string[]>([])
  
  // One controller per query generation. A new keystroke aborts the previous
  // generation's *both* passes — without this, a slow semantic response for
  // "rep" could land after the keyword response for "report" and overwrite it.
  const controllerRef = useRef<AbortController | null>(null)
  const skipRef = useRef(0)
  // The query vector behind the list on screen, when semantic ranking
  // produced it. Load more pages the same fused ranking with it rather than
  // re-embedding, and null means the list is keyword-ranked.
  const vectorRef = useRef<QueryVector | null>(null)

  // The filter object is rebuilt every render by callers; comparing its
  // serialized form keeps the effect from re-firing on identical filters.
  // The scope rides in the same key, so changing it re-runs the search.
  const filterKey = JSON.stringify({ filters: filters ?? {}, scope: scope ?? null })

  const buildParams = useCallback(
    (q: string, skip: number) => {
      const params = new URLSearchParams()
      params.set('query', q)
      params.set('take', String(take))
      params.set('skip', String(skip))
      appendFilters(params, filters)
      if (scope) params.set(SEARCH_SCOPE_KEY, scope)
      return params
    },
    [take, filterKey],
  )

  /** Pass 1. Always runs — it is also the permanent path in fuzzy mode. */
  const fetchKeyword = useCallback(
    async (q: string, skip: number, signal: AbortSignal) => {
      const res = await fetch(
        `/api/search/items?${buildParams(q, skip).toString()}`,
        { signal },
      )
      if (!res.ok) throw new Error(`Search failed: ${res.status}`)
      return (await res.json()) as SearchResponse
    },
    [buildParams],
  )

  /**
   * Pass 2. Imported lazily so a session that never searches semantically
   * doesn't pull in the model wrapper — or trigger its weight download.
   */
  const fetchSemantic = useCallback(
    async (q: string, skip: number, signal: AbortSignal, known?: QueryVector) => {
      const embedded = known ?? (await embedQuery(q, signal))
      if (signal.aborted) return null

      const fd = new FormData()
      fd.append('intent', 'semantic_search')
      fd.append('query', q)
      fd.append('take', String(take))
      fd.append('skip', String(skip))
      fd.append('vector', JSON.stringify(embedded.vector))
      if (embedded.spaceModel) fd.append('spaceModel', embedded.spaceModel)
      appendFilters(fd, filters)
      if (scope) fd.append(SEARCH_SCOPE_KEY, scope)

      const res = await fetch('/api/search/items', {
        method: 'POST',
        body: fd,
        signal,
      })
      if (!res.ok) throw new Error(`Semantic search failed: ${res.status}`)
      // The vector rides back out with the results: pass 3 needs it to score
      // candidate expansions, and re-embedding the same query to get it again
      // would cost a second model round trip for a value already in hand.
      return { response: (await res.json()) as SearchResponse, embedded }
    },
    [take, filterKey],
  )

  /**
   * Pass 3. Which words in the results the query vector actually matched.
   *
   * Runs after the list is on screen and never blocks it — nothing here
   * changes what was found, only how the snippets are marked. Queued at
   * `'background'` so a follow-up query embeds ahead of it.
   */
  const fetchExpansions = useCallback(
    async (
      q: string,
      items: SearchResponse['items'],
      queryVector: number[],
      signal: AbortSignal,
    ): Promise<string[]> => {
      const passages = items
        .map((item) => item.passage?.content)
        .filter((content): content is string => !!content)
      if (passages.length === 0) return []

      const candidates = collectCandidateTerms(passages, queryWords(q))
      if (candidates.length === 0) return []

      const { embedTexts } = await import('@/workers/embedding.ai')
      const vectors = await embedTexts(candidates, undefined, 'background')
      if (signal.aborted) return []

      return pickExpandedTerms(candidates, vectors, queryVector)
    },
    [],
  )

  useEffect(() => {
    const q = normalizeQuery(query)
    controllerRef.current?.abort()
    skipRef.current = 0
    vectorRef.current = null

    // Expansions belong to the query that produced them. Clearing here rather
    // than when the new ones arrive stops the previous search's dotted marks
    // sitting over the next search's snippets.
    setExpandedTerms([])

    if (!isSearchableQuery(q)) {
      setResponse(EMPTY)
      setStatus('idle')
      setDegradedReason(null)
      return
    }

    const controller = new AbortController()
    controllerRef.current = controller
    const { signal } = controller

    void (async () => {
      const wantsSemantic = mode === 'semantic'
      setStatus(wantsSemantic ? 'upgrading' : 'keyword')
      setDegradedReason(null)

      if (!wantsSemantic) {
        try {
          const keyword = await fetchKeyword(q, 0, signal)
          if (signal.aborted) return
          setResponse(keyword)
          setStatus('ready')
        } catch (e) {
          if (signal.aborted) return
          console.error('[search] keyword pass failed', e)
          setStatus('error')
        }
        return
      }

      // Meaning mode shows one list, the ranked one: the previous query's
      // results and this query's keyword pass stay off screen while it ranks
      // (owner, 26 Nov: the keyword list appearing and then being replaced
      // wholesale read as broken). The keyword pass still starts now, as the
      // fallback when ranking can't run.
      setResponse(EMPTY)
      const keywordPass = fetchKeyword(q, 0, signal)
      // Handled where it is awaited; this keeps an unused failure quiet.
      keywordPass.catch(() => {})
      /** Shows the keyword results, saying why ranking didn't run. */
      const fallBackToKeyword = async (reason: SearchDegradedReason) => {
        try {
          const keyword = await keywordPass
          if (signal.aborted) return
          setResponse(keyword)
          setDegradedReason(reason)
          setStatus('ready')
        } catch (e) {
          if (signal.aborted) return
          console.error('[search] keyword pass failed', e)
          setStatus('error')
        }
      }

      if (!shouldEmbedQuery(q)) {
        // Long enough to search, too short to embed usefully.
        await fallBackToKeyword('query_too_short')
        return
      }

      try {
        // Hard ceiling on the upgrade. The embedding runs on a queue shared
        // with background AI work, and the first call of a session also
        // downloads model weights — so "slow" is normal and "never" is
        // possible. Without this the view would sit on "Ranking by meaning…"
        // forever; at the ceiling it shows the keyword results instead.
        const semantic = await withTimeout(
          fetchSemantic(q, 0, signal),
          SEMANTIC_TIMEOUT_MS
        )
        if (signal.aborted || !semantic) return
        vectorRef.current = semantic.embedded
        setResponse(semantic.response)
        setStatus('ready')

        // Pass 3, fire and forget. The list is already on screen and correct;
        // this only decides which words in it get the dotted tier, so a
        // failure here must leave the search entirely intact. Its limit was
        // measured for MPNet only, so One Space's searches go without it.
        if (semantic.embedded.spaceModel) return
        void fetchExpansions(q, semantic.response.items, semantic.embedded.vector, signal)
          .then((terms) => {
            if (!signal.aborted) setExpandedTerms(terms)
          })
          .catch((e) => {
            if (signal.aborted) return
            console.warn('[search] expansion pass failed', e)
          })
      } catch (e) {
        if (signal.aborted) return
        // Ranking couldn't run: the keyword results show instead, with the
        // reason. That downgrades the ranking; it doesn't fail the search.
        const timedOut = e instanceof Error && /timed out/.test(e.message)
        if (timedOut) {
          console.warn('[search] semantic upgrade timed out', e)
          await fallBackToKeyword('request_failed')
        } else {
          const reason = classifyDegradation(e)
          reportDegraded('search_query', reason)
          await fallBackToKeyword(
            reason === 'webgpu_unavailable' ? 'no_webgpu' : 'embedding_failed',
          )
        }
      }
    })()

    return () => controller.abort()
  }, [query, mode, filterKey, fetchKeyword, fetchSemantic, fetchExpansions])

  /**
   * Append the next page.
   *
   * Offset-based rather than cursor-based: results are ordered by a fused
   * relevance score that exists only for the duration of the request, so
   * there is no row to anchor a cursor to. The next page must come from the
   * same ranking as the first: a semantic list pages with the vector it was
   * ranked by (no re-embedding), a keyword list with the keyword pass. Paging
   * a semantic list with keyword offsets repeated items already on screen
   * (duplicate React keys) and reported the list as keyword-only.
   */
  const loadMore = useCallback(() => {
    const q = normalizeQuery(query)
    if (!isSearchableQuery(q) || isLoadingMore || !response.hasMore) return

    setIsLoadingMore(true)
    const nextSkip = skipRef.current + take
    const controller = new AbortController()

    const generation = controllerRef.current
    const embedded = vectorRef.current
    const next = embedded
      ? fetchSemantic(q, nextSkip, controller.signal, embedded).then((r) => r?.response ?? null)
      : fetchKeyword(q, nextSkip, controller.signal)

    next
      .then((page) => {
        // A new query started meanwhile: this page belongs to the old list.
        if (!page || controllerRef.current !== generation) return
        skipRef.current = nextSkip
        setResponse((current) => {
          // Index changes between requests can still shift an item across a
          // page boundary; it stays where it was first shown.
          const seen = new Set(current.items.map((item) => item.id))
          return {
            ...current,
            items: [...current.items, ...page.items.filter((item) => !seen.has(item.id))],
            total: page.total,
            // The freshly-fetched page is authoritative about what follows it.
            hasMore: page.hasMore,
          }
        })
      })
      .catch((e) => {
        if (controller.signal.aborted) return
        console.error('[search] load more failed', e)
      })
      .finally(() => setIsLoadingMore(false))
  }, [query, take, isLoadingMore, response.hasMore, fetchKeyword, fetchSemantic])

  return {
    ...response,
    status,
    degradedReason,
    isLoading: status === 'keyword' || status === 'upgrading',
    loadMore,
    isLoadingMore,
    expandedTerms,
  }
}
