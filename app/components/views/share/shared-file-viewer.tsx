import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import ReactMarkdown from 'react-markdown'
import rehypeSanitize from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'
import { useLazyPageCanvas } from '@/hooks/useLazyPageCanvas'
import { usePdfDocument } from '@/hooks/usePdfDocument'
import type { SharedView } from '@/services/share-visit-actions'

const FRAME = 'overflow-hidden rounded-md border border-input bg-card'

/**
 * Shows a shared file. Not the app's own stages: those stand on the signed-in
 * shell (side panels, AI tools, neighbouring files), which a visitor has not.
 */
export function SharedFileViewer({
  view,
  name,
  canDownload,
}: {
  view: Exclude<SharedView, { kind: 'folder' }>
  name: string
  canDownload: boolean
}) {
  switch (view.kind) {
    case 'image':
      return (
        <img
          src={view.src}
          alt={name}
          className={`${FRAME} mx-auto max-h-[calc(100dvh-9rem)] max-w-full object-contain`}
        />
      )
    case 'video':
      return (
        <video
          src={view.src}
          controls
          playsInline
          className={`${FRAME} mx-auto max-h-[calc(100dvh-9rem)] w-full bg-black`}
        />
      )
    case 'audio':
      return (
        <div className={`${FRAME} p-4`}>
          <audio
            src={view.src}
            controls
            aria-label={name}
            className="w-full dark:scheme-dark"
          />
        </div>
      )
    case 'pdf':
      return <SharedPdf src={view.src} />
    case 'markdown':
      return (
        <article
          className={`${FRAME} markdown-stage w-full overflow-x-auto px-4 pb-8 font-stashly`}
        >
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            rehypePlugins={[rehypeSanitize]}
            components={{ a: MarkdownLink }}
          >
            {view.text}
          </ReactMarkdown>
        </article>
      )
    case 'text':
      return (
        <pre
          dir="auto"
          className={`${FRAME} p-4 font-stashly text-sm break-words whitespace-pre-wrap`}
        >
          {view.text}
        </pre>
      )
    case 'none':
      return (
        <p className="py-16 text-center text-sm text-balance text-muted-foreground">
          {WHY_NOT[view.reason]}
          {canDownload && ' You can still download it.'}
        </p>
      )
  }
}

const WHY_NOT = {
  type: "This type of file can't be shown here.",
  size: 'This file is too big to show here.',
  error: "This file couldn't be loaded.",
}

/**
 * A link in a shared document. One to another file is plain text: it names a
 * file in the owner's stash, which this link doesn't open.
 */
function MarkdownLink({
  href,
  children,
}: {
  href?: string
  children?: React.ReactNode
}) {
  if (href?.startsWith('#')) return <a href={href}>{children}</a>
  if (!href || !/^(https?:|mailto:)/i.test(href)) return <span>{children}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

function SharedPdf({ src }: { src: string }) {
  const { doc, baseSize, error } = usePdfDocument(src)
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.round(entry.contentRect.width))
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])

  return (
    <div ref={box} className="flex w-full flex-col gap-4">
      {error ? (
        <p className="py-16 text-center text-sm text-muted-foreground">
          {WHY_NOT.error}
        </p>
      ) : doc && baseSize && width ? (
        Array.from({ length: doc.numPages }, (_, i) => (
          <SharedPdfPage
            key={i}
            doc={doc}
            pageNumber={i + 1}
            scale={width / baseSize.width}
            height={(width / baseSize.width) * baseSize.height}
          />
        ))
      ) : (
        <p className="py-16 text-center text-sm text-muted-foreground">
          Loading…
        </p>
      )}
    </div>
  )
}

function SharedPdfPage({
  doc,
  pageNumber,
  scale,
  height,
}: {
  doc: PDFDocumentProxy
  pageNumber: number
  scale: number
  height: number
}) {
  const page = useRef<HTMLDivElement>(null)
  const { canvasRef, rendered } = useLazyPageCanvas({
    doc,
    pageNumber,
    scale,
    observeEl: page,
    rootMargin: '800px 0px',
  })
  return (
    <div
      ref={page}
      role="img"
      aria-label={`Page ${pageNumber} of ${doc.numPages}`}
      data-rendered={rendered}
      className={FRAME}
      // Holds the page's place until it is drawn.
      style={{ minHeight: height }}
    >
      <canvas ref={canvasRef} className="block" />
    </div>
  )
}
