import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import { Await, Link, useLocation } from 'react-router'
import {
  DocumentFillIcon,
  ItemPanelFillIcon,
  OutlineFillIcon,
} from '@/components/icons'
import { Button, SidebarTrigger, useSidebar } from '@/components/ui'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useMarkdownLanding } from '@/hooks/useMarkdownLanding'
import { useNarrationHighlight } from '@/hooks/useNarrationHighlight'
import type { MarkdownDoc, StashItemMarkdown } from '@/types/stash.types'
import type { MarkdownHeading } from '@/utils/markdown'
import { cn } from '@/utils/styles'
import { MermaidBlock } from './mermaid-block'
import { StageSkeletonLoader } from './stage-skeleton-loader'

const RAIL_WIDTH = '18rem' // expanded outline rail width

// Sanitize schema: start from the GitHub-flavoured default (which already
// blocks `javascript:` hrefs, event handlers, <script>, etc.) and additionally
// allow `className` (task-list / code-language classes) plus per-cell
// `text-align` on table cells. Heading ids come from rehype-slug, which runs
// *after* sanitize so its ids are never stripped.
const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    // `dataLine`: the source line `rehypeSourceLines` stamps on each block,
    // which a search permalink lands on. A bare number, nothing executable.
    '*': [...(defaultSchema.attributes?.['*'] ?? []), 'className', 'dataLine'],
    a: [...(defaultSchema.attributes?.a ?? []), 'target', 'rel'],
    img: [...(defaultSchema.attributes?.img ?? []), 'loading'],
    td: [...(defaultSchema.attributes?.td ?? []), 'style'],
    th: [...(defaultSchema.attributes?.th ?? []), 'style'],
  },
}

/**
 * Renders one Markdown link.
 *
 * Three cases, because a Markdown doc mixes them freely:
 * - `#heading` — in-document anchor. Plain `<a>`; rehype-slug already put the
 *   matching id on the heading, and a router navigation would lose the scroll.
 * - `https://…`, `mailto:…`, `//host` — leaves the app. Plain `<a>` in a new
 *   tab, as before.
 * - anything relative (`upload-multipart.md`, `../notes/spec.md`) — points at
 *   another *uploaded* file, so it becomes a router `<Link>`: the file route
 *   re-renders in place instead of hard-loading a new tab.
 *
 * Relative hrefs are resolved through `new URL(href, base)` rather than handed
 * to `<Link relative="path">`: React Router treats the current pathname as a
 * directory, so `other.md` would land on `/…/files/current/other.md`, while a
 * browser treats the last segment as a file and yields `/…/files/other.md` —
 * which is what a doc author writing `[x](other.md)` means. The dummy origin
 * keeps this working during SSR, where there's no `window.location`.
 *
 * The resulting `:fileId` is a *file name*, not an item id — the file loader
 * resolves it against the folder before anything else runs.
 */
function MarkdownLink({
  href,
  children,
  node: _node,
  ...props
}: ComponentProps<'a'> & { node?: unknown }) {
  const { pathname } = useLocation()

  const to = useMemo(() => {
    if (href == null) return null
    // In-document anchor, or anything with a scheme / protocol-relative host.
    if (href.startsWith('#') || /^([a-z][a-z\d+.-]*:|\/\/)/i.test(href))
      return null
    try {
      const url = new URL(href, `http://stash${pathname}`)
      return `${url.pathname}${url.search}${url.hash}`
    } catch {
      return null
    }
  }, [href, pathname])

  if (to == null) {
    const isExternal = href != null && !href.startsWith('#')
    return (
      <a
        href={href}
        {...(isExternal && { target: '_blank', rel: 'noopener noreferrer' })}
        {...props}
      >
        {children}
      </a>
    )
  }

  return (
    <Link to={to} {...props}>
      {children}
    </Link>
  )
}

/** Fence text arrives as a single text node, but join defensively. */
function fenceText(children: ReactNode): string {
  if (typeof children === 'string') return children
  if (Array.isArray(children)) return children.map(fenceText).join('')
  return children == null || children === false ? '' : String(children)
}

/**
 * Fenced code blocks, tokenized by Monaco itself.
 *
 * Inline code keeps the CSS treatment in globals.css — a backticked span is an
 * identifier, and identifiers carry the one Ink hue. A *block* is a program, so
 * it goes through `colorizeCode`, which runs the editor's own tokenizer and
 * returns markup coloured by the same global `.mtkN` rules the code stage uses.
 * That's what makes the block match the editor rather than merely quote its
 * background: same tokenizer, same theme object, one source of truth.
 *
 * Progressive: the raw text renders immediately in `--foreground` (SSR, and
 * before the dynamic import lands), then swaps to the coloured markup. Monaco
 * escapes its own output, so the `dangerouslySetInnerHTML` carries no user HTML.
 */
function MarkdownCode({
  className,
  children,
  node: _node,
  ...props
}: ComponentProps<'code'> & { node?: unknown }) {
  const lang = /language-([\w-]+)/.exec(className ?? '')?.[1]
  const code = fenceText(children)
  const [html, setHtml] = useState<string | null>(null)

  useEffect(() => {
    if (!lang) return
    let live = true
    const colorize = () => {
      void import('@/.client/monaco')
        .then((m) => m.colorizeCode(code, lang))
        .then((out) => live && setHtml(out))
        .catch(() => {}) // stays plain text; never break the reader over colour
    }
    colorize()
    // A theme flip rebuilds Monaco's colour map, so the `mtkN` indices already
    // in the DOM point at the wrong colours — re-tokenize instead of restyling.
    const observer = new MutationObserver(colorize)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    media.addEventListener('change', colorize)
    return () => {
      live = false
      observer.disconnect()
      media.removeEventListener('change', colorize)
    }
  }, [code, lang])

  if (lang && html !== null) {
    return (
      <code
        className={className}
        {...props}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    )
  }
  return (
    <code className={className} {...props}>
      {children}
    </code>
  )
}

/**
 * The fence a `<pre>` wraps, read off the hast node.
 *
 * The info-string is only recoverable here as the `language-*` class remark put
 * on the inner `<code>`; by the time React renders, the `<pre>`'s own props say
 * nothing about the language. Reading the raw node also sidesteps walking React
 * children to recover the text.
 */
function fenceInfo(node: unknown): { lang: string; code: string } | null {
  const el = node as { children?: unknown[] } | undefined
  const code = el?.children?.[0] as
    | {
        type?: string
        tagName?: string
        properties?: { className?: unknown }
        children?: { value?: string }[]
      }
    | undefined
  if (code?.type !== 'element' || code.tagName !== 'code') return null
  const raw = code.properties?.className
  const classes = Array.isArray(raw)
    ? raw.map(String)
    : typeof raw === 'string'
      ? raw.split(' ')
      : []
  const lang = classes
    .find((c) => c.startsWith('language-'))
    ?.slice('language-'.length)
  if (!lang) return null
  return {
    lang,
    code: (code.children ?? []).map((c) => c.value ?? '').join(''),
  }
}

/**
 * Code blocks at the `<pre>` level, which is where a *diagram* has to be
 * intercepted: a mermaid fence becomes an SVG figure, and an SVG has no
 * business inside a `white-space: pre` monospace box. Every other fence falls
 * through untouched and is coloured by `MarkdownCode` one level down.
 */
function MarkdownPre({
  children,
  node,
  ...props
}: ComponentProps<'pre'> & { node?: unknown }) {
  const block = <pre {...props}>{children}</pre>
  const fence = fenceInfo(node)
  if (fence?.lang !== 'mermaid') return block
  // The plain block is handed down as the fallback: it is what shows while
  // mermaid loads, and what stays if the diagram doesn't parse.
  return <MermaidBlock code={fence.code} fallback={block} />
}

/** A table scrolls sideways in a box of its own, as a code block does. */
function MarkdownTable({ node: _node, ...props }: ComponentProps<'table'> & { node?: unknown }) {
  return (
    <div className="overflow-x-auto">
      <table {...props} />
    </div>
  )
}

const REMARK_PLUGINS = [remarkGfm]

/** Blocks a landing can sit on: the smallest units a source line opens. */
const LANDING_BLOCKS = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'tr', 'dt', 'dd'])

type HastNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  position?: { start: { line: number } }
  children?: HastNode[]
}

/**
 * Stamp each block element with the source line it starts on (`data-line`),
 * so a search permalink can find the block holding its line. Runs before
 * sanitize, which keeps the attribute (see `sanitizeSchema`) but may drop the
 * positions it reads.
 */
function rehypeSourceLines() {
  const stamp = (node: HastNode) => {
    if (node.type === 'element' && node.tagName && LANDING_BLOCKS.has(node.tagName) && node.position) {
      node.properties = { ...node.properties, dataLine: node.position.start.line }
    }
    node.children?.forEach(stamp)
  }
  return (tree: HastNode) => stamp(tree)
}

// Source lines first (they need the parser's positions), then rehype-sanitize
// (cleans the tree), then rehype-slug (adds heading ids).
const REHYPE_PLUGINS = [rehypeSourceLines, [rehypeSanitize, sanitizeSchema], rehypeSlug] as never

// ---------------------------------------------------------------------------
// MarkdownStage — exported main component
// ---------------------------------------------------------------------------

/**
 * MarkdownStage — Suspense/Await boundary around the server-loaded document.
 *
 * The file loader reads the Markdown body from S3 and returns it as an
 * unawaited promise (React Router deferred data), so the page shell paints
 * immediately while the document streams in here. `MarkdownReader` renders the
 * resolved text; the fallback and `errorElement` cover the streaming and
 * failure states that the old client-side fetch handled inline.
 */
export function MarkdownStage({
  item,
  markdownDoc,
}: {
  item: StashItemMarkdown
  markdownDoc: Promise<MarkdownDoc> | null
}) {
  if (!markdownDoc) return <MarkdownError message="No file URL" />
  return (
    <Suspense fallback={<StageSkeletonLoader variant="document" />}>
      <Await resolve={markdownDoc} errorElement={<MarkdownError />}>
        {(doc: MarkdownDoc) => (
          <MarkdownReader headings={doc.headings} text={doc.text} itemId={item.id} />
        )}
      </Await>
    </Suspense>
  )
}

function MarkdownError({
  message = 'Could not load this document',
}: {
  message?: string
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col items-center justify-center gap-3 bg-background text-muted-foreground">
      <DocumentFillIcon className="size-10 opacity-40" />
      <p className="font-stashly text-sm">{message}</p>
    </div>
  )
}

// ---------------------------------------------------------------------------
// MarkdownReader — renders the resolved document + outline
// ---------------------------------------------------------------------------

function MarkdownReader({ text, headings, itemId }: MarkdownDoc & { itemId: string }) {
  // The outline rail's open state lives in the app's shared sidebar provider
  // (keyed by id) so the SidebarTrigger toggle and cookie persistence integrate
  // with the rest of the app — same pattern as the PDF page rail.
  const scrollRef = useRef<HTMLDivElement>(null)
  const headingEls = useRef(new Map<string, HTMLElement>())
  // const [activeId, setActiveId] = useState<string | null>(null)
  let activeId: string | null = null
  const hasOutline = useMemo(() => headings.length > 0, [headings])
  const actId = useMemo(() => activeId, [activeId])

  useMarkdownLanding(scrollRef, text)
  // The sentence Echo's player is reading, painted in place.
  useNarrationHighlight(scrollRef, itemId)

  // Index rendered heading elements by id once the HTML mounts.
  useEffect(() => {
    const root = scrollRef.current
    if (!root) return
    headingEls.current.clear()
    for (const el of root.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
      if (el.id) headingEls.current.set(el.id, el)
    }
    activeId = headings[0]?.id ?? null
    // setActiveId(headings[0]?.id ?? null)
  }, [text, headings])

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 overflow-hidden gap-2">
      {/* Outline rail — inline collapsible panel nested after the app sidebar.
          Driven by the shared provider state; width animates to 0 when
          collapsed. */}

      <Outline
        activeId={actId || activeId || headings[0]?.id || null}
        hasOutline={hasOutline}
        headingEls={headingEls}
        headings={headings}
        scrollRef={scrollRef}
      />

      {/* Main reader */}
      <div
        ref={scrollRef}
        // border-2 rather than ring-2: a ring paints outside the box, and the
        // stage is flush against `main`'s overflow-hidden clip, which shears the
        // line off the top, left and bottom edges. Matches the text/code stage.
        className="relative h-[calc(100vh-4rem)] min-h-0 min-w-0 flex-1 overflow-hidden rounded-md border-2 border-input bg-card! p-0 shadow-stashly"
      >
        {/* block, not Radix's table: a table grows to its widest code word, table
            or fence, and the end of every line was cut off on a phone. */}
        <ScrollArea
          key="markdown"
          type="hover"
          className="h-full [&_[data-slot=scroll-area-viewport]>div]:block!"
        >
          {/* pb-24: the floating toolbar overlays the bottom — extra padding so
              the last block can scroll fully above it. */}
          <article className="markdown-stage mx-auto w-full px-4 pb-8 group-has-[[data-echo-card]]/echo:pb-80 font-stashly">
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS}
              components={{
                a: MarkdownLink,
                img: (props) => <img {...props} loading="lazy" />,
                // `code` is overridden only to *tokenize* fenced blocks with
                // Monaco; every colour still comes from the Ink theme (globals
                // .css for inline code, Monaco's own `.mtkN` rules for blocks).
                // `pre` stays untouched — utility overrides there would win
                // over the stylesheet and pull the block out of the palette.
                code: MarkdownCode,
                // `pre` intercepts mermaid fences only (see MarkdownPre); it
                // re-renders the identical <pre> for every other language, so
                // the stylesheet still owns the block's look.
                pre: MarkdownPre,
                table: MarkdownTable,
              }}
            >
              {text}
            </ReactMarkdown>
          </article>

          {/* Floating toolbar */}
          {hasOutline && (
            <div className="fixed bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-1 rounded-md border border-input bg-card px-2 py-1 shadow-lg">
              <SidebarTrigger
                sidebarId="md_outline_rails"
                asChild
                tooltip="Toggle Outline"
              >
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-md border-none"
                >
                  <OutlineFillIcon
                    className={cn('size-5 text-muted-foreground')}
                  />
                </Button>
              </SidebarTrigger>
              <span className="px-1 font-stashly text-xs tabular-nums text-muted-foreground">
                {headings.length}{' '}
                {headings.length === 1 ? 'heading' : 'headings'}
              </span>
              <SidebarTrigger
                sidebarId="item_panel"
                asChild
                tooltip="Toggle Item Panel"
              >
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-md border-none"
                >
                  <ItemPanelFillIcon
                    className={cn('size-5 text-muted-foreground')}
                  />
                </Button>
              </SidebarTrigger>
            </div>
          )}
        </ScrollArea>
      </div>
    </div>
  )
}

interface OutlineProps {
  activeId: string | null
  headings: MarkdownHeading[]
  hasOutline: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  headingEls: RefObject<Map<string, HTMLElement>>
}

const Outline = ({
  activeId,
  headings,
  hasOutline,
  scrollRef,
  headingEls,
}: OutlineProps) => {
  const { open } = useSidebar('md_outline_rails')
  let [actId, setActId] = useState(activeId)
  // Scroll only the viewer's own viewport — scrollIntoView would also scroll
  // every scrollable ancestor and shove the stage under the sticky app header.
  const goToHeading = (id: string) => {
    const el = headingEls.current.get(id)
    const viewport = scrollRef.current?.querySelector<HTMLElement>(
      '[data-slot="scroll-area-viewport"]'
    )
    if (!el || !viewport) return
    const top =
      viewport.scrollTop +
      el.getBoundingClientRect().top -
      viewport.getBoundingClientRect().top -
      24
    viewport.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }

  // Track which heading dominates the viewport for the outline highlight.
  useEffect(() => {
    const ratios = new Map<string, number>()
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set((entry.target as HTMLElement).id, entry.intersectionRatio)
        }
        let best: string | null = null
        let bestRatio = -1
        for (const [id, r] of ratios) {
          if (r > bestRatio) {
            best = id
            bestRatio = r
          }
        }
        if (bestRatio > 0 && best) {
          setActId(best)
        }
      },
      { threshold: [0, 0.5, 1], rootMargin: '0px 0px -60% 0px' }
    )
    for (const el of headingEls.current.values()) io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div
      data-state={open ? 'expanded' : 'collapsed'}
      className={cn(
        'h-[calc(100vh-4rem)] shrink-0 overflow-hidden bg-card transition-[width,display] duration-200 ease-linear border-input flex w-full flex-col rounded-lg border shadow-stashly',
        open && hasOutline ? `w-[${RAIL_WIDTH}] max-w-80` : 'hidden'
      )}
    >
      <ScrollArea className={`h-full w-[${RAIL_WIDTH}]`} type="auto">
        <div className="flex flex-col gap-0.5  pt-4">
          <span className="px-2 pb-2 font-stashly text-xs uppercase text-muted-foreground">
            Outline
          </span>
          <ul className="flex flex-col gap items-start w-full">
            {headings.map((h) => (
              <Button
                asChild
                variant="ghost"
                size="sm"
                key={h.id}
                onClick={() => goToHeading(h.id)}
                aria-current={actId === h.id || undefined}
                className={cn(
                  'font-stashly text-xs transition-colors hover:cursor-pointer',
                  actId === h.id
                    ? 'bg-transparent text-current font-semibold'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
                style={{ paddingLeft: `${(h.level - 1) * 6}px` }}
                title={h.text}
              >
                <li key={h.id}>
                  <span className="w-60 truncate">{h.text}</span>
                </li>
              </Button>
            ))}
          </ul>
        </div>
      </ScrollArea>
    </div>
  )
}
