import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, FlameIcon, ZoomIn, ZoomOut } from 'lucide-react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import type { BoundingBoxItem, GroundedCitation } from '../extraction/types'
import { normalizeText } from '../extraction/chunker'
import { formatPassage } from '../extraction/passage-text'
import { orderPdfRows } from '../extraction/pdf-column-sorter'
import { openPdf, pageItems } from '../extraction/pdf-worker-bridge'
import { fetchPdf } from '../extraction/remote-pdf-streamer'
import type { StoredDocument } from '../storage/db'
import { LoadingStatus } from '../components/LoadingStatus'
import { HtmlSourceArticle } from './HtmlSourceArticle'

const MIN_ZOOM = 50
const MAX_ZOOM = 200
const ZOOM_STEP = 25

function pdfMatches(items: BoundingBoxItem[], citations: GroundedCitation[]) {
  // Match against the same reading order used during extraction.
  const ordered = orderPdfRows(items).flat()
  let text = ''
  const ranges = ordered.map(item => {
    const start = text.length
    text += normalizeText(item.str) + ' '
    return { start, end: text.length, item }
  })
  const marked = new Set<BoundingBoxItem>()
  for (const citation of citations) {
    const quote = normalizeText(citation.text)
    const start = text.indexOf(quote)
    if (start < 0) continue
    const end = start + quote.length
    for (const range of ranges) {
      if (range.start < end && range.end > start) marked.add(range.item)
    }
  }
  return [...marked]
}

function PdfReader({
  source,
  selected,
  selectedPage,
  initialPage,
  navigationKey,
  matches,
  zoom,
}: {
  source: StoredDocument
  selected?: GroundedCitation
  selectedPage?: number
  initialPage?: number
  navigationKey?: number
  matches: GroundedCitation[]
  zoom: number
}) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [page, setPage] = useState(selected?.locator.page ?? initialPage ?? 1)
  const [error, setError] = useState('')
  const [highlights, setHighlights] = useState<
    { left: number; top: number; width: number; height: number }[]
  >([])
  const canvas = useRef<HTMLCanvasElement>(null)
  const target = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    let task: PDFDocumentLoadingTask | undefined
    async function load() {
      const bytes = source.pdfBytes
        ? new Uint8Array(await source.pdfBytes.arrayBuffer())
        : await fetchPdf(source.pdfUrl!, controller.signal)
      if (!bytes) throw new Error('This PDF could not be reopened.')
      if (controller.signal.aborted) return
      task = await openPdf(bytes)
      if (controller.signal.aborted) {
        await task.destroy()
        return
      }
      const document = await task.promise
      if (!controller.signal.aborted) {
        setPage(current => Math.min(current, document.numPages))
        setPdf(document)
      }
    }
    void load().catch(e => {
      if (!controller.signal.aborted) setError(String(e))
    })
    return () => {
      controller.abort()
      if (task) void task.destroy().catch(() => undefined)
    }
  }, [source])

  useEffect(() => {
    const next = selectedPage ?? selected?.locator.page
    if (next) setPage(next)
  }, [selected, selectedPage, navigationKey])

  useEffect(() => {
    if (!pdf) return
    let active = true
    let render: RenderTask | undefined
    setHighlights([])
    async function draw(document: PDFDocumentProxy) {
      const pdfPage = await document.getPage(page)
      const element = canvas.current
      if (!active || !element) return
      const base = pdfPage.getViewport({ scale: 1 })
      const viewport = pdfPage.getViewport({ scale: Math.min(2, 1050 / base.width) })
      element.width = Math.ceil(viewport.width)
      element.height = Math.ceil(viewport.height)
      render = pdfPage.render({ canvas: element, viewport })
      const [items] = await Promise.all([pageItems(pdfPage), render.promise])
      pdfPage.cleanup()
      if (!active) return
      const samePage = matches.filter(
        match => match.documentId === source.id && match.locator.page === page,
      )
      const relevant =
        selected?.documentId === source.id && selected.locator.page === page
          ? [selected, ...samePage.filter(match => match !== selected)]
          : samePage
      setHighlights(
        pdfMatches(items, relevant).map(item => {
          const [x1, y1] = viewport.convertToViewportPoint(item.x, item.y - item.height * 0.2)
          const [x2, y2] = viewport.convertToViewportPoint(
            item.x + item.width,
            item.y + item.height * 0.8,
          )
          return {
            left: (100 * Math.min(x1, x2)) / viewport.width,
            top: (100 * Math.min(y1, y2)) / viewport.height,
            width: (100 * Math.abs(x2 - x1)) / viewport.width,
            height: (100 * Math.abs(y2 - y1)) / viewport.height,
          }
        }),
      )
    }
    void draw(pdf).catch(e => {
      if (active) setError(String(e))
    })
    return () => {
      // Ignore late page results before cancelling the render task.
      active = false
      render?.cancel()
    }
  }, [pdf, page, matches, selected, source.id])

  useEffect(() => {
    if (highlights.length && selected?.locator.page === page)
      target.current?.scrollIntoView({ block: 'nearest' })
  }, [highlights, page, selected, navigationKey])

  return (
    <>
      <div className="reader-toolbar flex items-center justify-center gap-2.5">
        <button
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          <ArrowLeft size={16} />
        </button>
        <span>
          Page {page}
          {pdf && ' of ' + pdf.numPages}
        </span>
        <button
          aria-label="Next page"
          disabled={!pdf || page >= pdf.numPages}
          onClick={() => setPage(page + 1)}
        >
          <ArrowRight size={16} />
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {selectedPage === page && (
        <p className="meta">Page reference - inspect the original page for supporting evidence.</p>
      )}
      {pdf && selected?.locator.page === page && !highlights.length && (
        <p className="meta">
          Opened the source page. An exact text highlight could not be located.
        </p>
      )}
      {!error && !pdf && <LoadingStatus message="Opening PDF…" />}
      {pdf && (
        <div
          className="flex-none overflow-x-auto"
          role="region"
          aria-label="PDF page view"
          tabIndex={zoom > 100 ? 0 : undefined}
        >
          <div className="pdf-page" style={{ width: zoom + '%' }}>
            <canvas
              ref={canvas}
              aria-label={'PDF page ' + page}
            />
            {highlights.map((mark, index) => (
              <span
                className="pdf-highlight"
                key={index}
                ref={index === 0 ? target : undefined}
                style={{
                  left: mark.left + '%',
                  top: mark.top + '%',
                  width: mark.width + '%',
                  height: mark.height + '%',
                }}
              />
            ))}
          </div>
        </div>
      )}
    </>
  )
}

export function SourceReader({
  source,
  loading = false,
  showTitle = true,
  selected,
  selectedPage,
  initialPage,
  navigationKey,
  matches,
  onGrill,
  openingGrill,
}: {
  source?: StoredDocument
  loading?: boolean
  showTitle?: boolean
  selected?: GroundedCitation
  selectedPage?: number
  initialPage?: number
  navigationKey?: number
  matches: GroundedCitation[]
  onGrill?: () => void
  openingGrill?: boolean
}) {
  const [zoom, setZoom] = useState(100)
  const active = useRef<HTMLElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, source, navigationKey])
  const highlighted = new Set(
    matches.filter(match => match.documentId === source?.id).map(match => match.text),
  )
  const isPdf = !!source && !!(source.pdfUrl || source.pdfBytes)
  const zoomControls = (
    <div
      className={'reader-zoom flex items-center justify-end gap-2.5' + (isPdf ? ' reader-zoom-floating' : '')}
      role="group"
      aria-label="Source zoom"
    >
      <button
        type="button"
        aria-label="Zoom out"
        disabled={zoom <= MIN_ZOOM}
        onClick={() => setZoom(value => Math.max(MIN_ZOOM, value - ZOOM_STEP))}
      >
        <ZoomOut size={16} />
      </button>
      <button
        type="button"
        aria-label="Zoom in"
        disabled={zoom >= MAX_ZOOM}
        onClick={() => setZoom(value => Math.min(MAX_ZOOM, value + ZOOM_STEP))}
      >
        <ZoomIn size={16} />
      </button>
    </div>
  )

  return (
    <section
      className="surface pane reader-pane"
      aria-label="Source reader"
    >
      <header className="pane-header">
        <div className="pane-title">
          <BookOpen size={19} />
          <h2>Source reader</h2>
        </div>
        {source && (
          <div className="flex flex-wrap items-center gap-2">
            {onGrill && (
              <button
                type="button"
                className="inline-grill-btn"
                disabled={openingGrill}
                onClick={onGrill}
              >
                <FlameIcon size={12} /> {openingGrill ? 'Opening source…' : 'Grill Source'}
              </button>
            )}
            <a
              href={source.sourceUrl}
              target="_blank"
              rel="noreferrer"
            >
              Open original <ArrowUpRight size={15} />
            </a>
          </div>
        )}
      </header>
      {source && (showTitle || source.htmlReader?.headline && source.htmlReader.headline !== source.title) &&
        <h3>{source.htmlReader?.headline || source.title}</h3>}
      {source && !isPdf && zoomControls}
      {isPdf ? (
        <>
          <PdfReader
            key={source.id}
            source={source}
            selected={selected}
            initialPage={initialPage}
            selectedPage={selectedPage}
            navigationKey={navigationKey}
            matches={matches}
            zoom={zoom}
          />
          {zoomControls}
        </>
      ) : source?.htmlReader?.version === 1 ? (
        <HtmlSourceArticle source={source} reader={source.htmlReader} selected={selected} matches={matches}
          zoom={zoom} navigationKey={navigationKey} />
      ) : source ? (
        <article
          className="reader-article grid gap-2.5 rounded-[11px] border border-grill-line bg-grill-surface p-4.5"
          style={{ fontSize: zoom / 100 + 'em' }}
        >
          {source.chunks.map((chunk, index) => {
            const current = chunk.text === selected?.text
            const showHeading =
              chunk.locator.section &&
              chunk.locator.section !== source.chunks[index - 1]?.locator.section
            return (
              <section
                key={index}
                ref={current ? active : undefined}
              >
                {showHeading && <h4>{chunk.locator.section}</h4>}
                <p
                  className={
                    current
                      ? 'active-passage'
                      : highlighted.has(chunk.text)
                        ? 'matched-passage'
                        : ''
                  }
                >
                  {formatPassage(chunk.text)}
                </p>
              </section>
            )
          })}
        </article>
      ) : loading ? (
        <LoadingStatus message="Reading source…" />
      ) : (
        <p className="empty">Select a passage to open its source.</p>
      )}
    </section>
  )
}
