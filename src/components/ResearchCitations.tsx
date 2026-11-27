import { useEffect, useRef, useState } from 'react'
import { ZodError } from 'zod'
import { ArrowUpRight, BookOpen, Copy, Search, Sparkles, Trash2 } from 'lucide-react'
import { infer } from '../ai/hybrid-router'
import { synthesisPrompt, type CrossQuoteSynthesisResponse } from '../ai/prompts'
import type { GroundedCitation, Paper } from '../extraction/types'
import { formatPassage } from '../extraction/passage-text'
import {
  deleteReference,
  formatCitation,
  loadReferences,
  locator,
  searchCitations,
} from '../storage/library'
import { openGrillDB, type StoredDocument } from '../storage/db'
import { SourceReader } from '../workspace/SourceReader'
import { grillOnSource } from '../shared/grill-launch'

const PASSAGE_PAGE_SIZE = 10

function CopyButtons({
  source,
  quote,
  onStatus,
}: {
  source?: Paper
  quote?: string
  onStatus: (message: string) => void
}) {
  function copy(text: string, label: string) {
    void navigator.clipboard
      .writeText(text)
      .then(() => onStatus(label + ' copied.'))
      .catch(e => onStatus(String(e)))
  }
  return (
    <div className="actions copy-actions">
      {quote && (
        <button onClick={() => copy(quote, 'Passage')}>
          <Copy size={14} /> Copy passage
        </button>
      )}
      {source &&
        (['APA', 'BibTeX'] as const).map(format => (
          <button
            key={format}
            onClick={() => copy(formatCitation(source, format), format)}
          >
            Copy {format}
          </button>
        ))}
    </div>
  )
}

export function References() {
  const [sources, setSources] = useState<Awaited<ReturnType<typeof loadReferences>>>()
  const [selected, setSelected] = useState('')
  const [visible, setVisible] = useState(PASSAGE_PAGE_SIZE)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    void loadReferences()
      .then(entries => {
        if (active) setSources(entries)
      })
      .catch(e => {
        if (active) setError(String(e))
      })
    return () => {
      active = false
    }
  }, [])
  const entry = sources?.find(({ source }) => source.id === selected) ?? sources?.[0]
  const { source, passages = [] } = entry ?? {}

  async function removeReference() {
    if (!source || deleting || !confirmDelete) return
    setDeleting(true)
    setError('')
    setStatus('')
    try {
      await deleteReference(source.id)
      setSources(await loadReferences())
      setSelected('')
      setVisible(PASSAGE_PAGE_SIZE)
      setStatus('Reference deleted.')
      setConfirmDelete(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="workspace-grid library-grid">
      <aside className="surface pane library-pane">
        <div className="pane-title">
          <BookOpen size={19} />
          <h1>References</h1>
          <span className="pill">{sources?.length ?? 0}</span>
        </div>
        <ul className="item-list">
          {sources?.map(({ source: doc, passages }) => (
            <li key={doc.id}>
              <button
                disabled={deleting || confirmDelete}
                aria-pressed={doc.id === source?.id}
                onClick={() => {
                  setSelected(doc.id)
                  setVisible(PASSAGE_PAGE_SIZE)
                  setStatus('')
                }}
              >
                <strong>{doc.title}</strong>
                <span>{[doc.year, passages.length + ' passages'].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
        {!sources?.length && (
          <p className="empty">
            {sources ? 'Open Grill Me or Deep Dive on a source to add it.' : 'Loading references…'}
          </p>
        )}
      </aside>
      <section className="surface pane detail-pane">
        {source && (
          <>
            <h2>{source.title}</h2>
            <p className="meta">
              {[source.authors.join('; '), source.year].filter(Boolean).join(' · ')}
            </p>
            <p>
              <a
                className="source-link"
                href={source.doi ? 'https://doi.org/' + source.doi : source.sourceUrl}
                target="_blank"
                rel="noreferrer"
              >
                {source.doi ?? source.sourceUrl} <ArrowUpRight size={14} />
              </a>
            </p>
            <CopyButtons
              source={source}
              onStatus={setStatus}
            />
            {!confirmDelete && (
              <button
                onClick={() => {
                  setConfirmDelete(true)
                  setError('')
                  setStatus('')
                }}
              >
                <Trash2 size={14} />
                Delete reference
              </button>
            )}
            {confirmDelete && (
              <section
                className="callout"
                aria-label="Confirm reference deletion"
              >
                <h3>Delete {source.title}?</h3>
                <p>
                  This removes all saved captures, excerpts, and PDF data for this reference. Saved
                  cards and their source citations stay available.
                </p>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={deleting}
                    onClick={() => void removeReference()}
                  >
                    {deleting ? 'Deleting…' : 'Delete saved reference'}
                  </button>
                  <button
                    disabled={deleting}
                    onClick={() => {
                      setConfirmDelete(false)
                      setError('')
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </section>
            )}
            <h3>
              Grounded passages <span className="pill">{passages.length}</span>
            </h3>
            <ul className="passage-list">
              {passages.slice(0, visible).map(quote => (
                <li
                  className="passage"
                  key={quote.id}
                >
                  <p className="meta">{locator(quote)}</p>
                  <blockquote>{formatPassage(quote.text)}</blockquote>
                  <CopyButtons
                    quote={quote.text}
                    onStatus={setStatus}
                  />
                </li>
              ))}
            </ul>
            {visible < passages.length && (
              <button onClick={() => setVisible(value => value + PASSAGE_PAGE_SIZE)}>
                Show more passages ({passages.length - visible} remaining)
              </button>
            )}
          </>
        )}
        {status && (
          <p
            role="status"
            className="toast"
          >
            {status}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  )
}

export function ResearchCitations({
  documentId,
  loadingSource,
}: {
  documentId?: string
  loadingSource: boolean
}) {
  const [query, setQuery] = useState('')
  const [sources, setSources] = useState<StoredDocument[]>()
  const [sourceId, setSourceId] = useState('')
  const [results, setResults] = useState<{
    documentId: string
    query: string
    rows: GroundedCitation[]
  }>()
  const [summary, setSummary] = useState<CrossQuoteSynthesisResponse>()
  const [selectedId, setSelectedId] = useState<string>()
  const [generating, setGenerating] = useState(false)
  const [openingGrill, setOpeningGrill] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const version = useRef(0)

  useEffect(() => {
    if (loadingSource) return
    let active = true
    void openGrillDB()
      .then(db => db.getAll('documents'))
      .then(rows => {
        if (active) setSources(rows.sort((a, b) => a.title.localeCompare(b.title)))
      })
      .catch(e => {
        if (active) setError(String(e))
      })
    return () => {
      active = false
    }
  }, [documentId, loadingSource])

  const source = loadingSource
    ? undefined
    : (sources?.find(doc => doc.id === (sourceId || documentId)) ?? sources?.[0])
  const readerId = source?.id
  useEffect(() => {
    const id = ++version.current
    setResults(undefined)
    setSummary(undefined)
    setSelectedId(undefined)
    setGenerating(false)
    if (readerId) {
      setError('')
      void searchCitations(query, readerId)
        .then(rows => {
          if (version.current !== id) return
          setResults({ documentId: readerId, query, rows })
          if (query.trim()) setSelectedId(rows[0]?.id)
        })
        .catch(e => {
          if (version.current === id) setError(String(e))
        })
    }
    return () => {
      version.current++
    }
  }, [query, readerId])

  const current = results?.documentId === readerId && results?.query === query ? results : undefined
  const matches = current?.rows ?? []
  const selected = matches.find(quote => quote.id === selectedId)
  const loading = !error && (loadingSource || !sources || (!!readerId && !current))
  const candidates = matches.slice(0, 10)
  async function openGrill() {
    if (!source) return
    setError('')
    setOpeningGrill(true)
    try {
      await grillOnSource(source)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOpeningGrill(false)
    }
  }

  async function synthesize() {
    const id = version.current
    setGenerating(true)
    setError('')
    setSummary(undefined)
    try {
      const result = await infer(
        synthesisPrompt(query || 'Synthesize the common findings', candidates),
      )
      if (id === version.current) setSummary(result)
    } catch (e) {
      if (id === version.current)
        setError(
          e instanceof ZodError
            ? (e.issues[0]?.message ?? e.message)
            : e instanceof Error
              ? e.message
              : String(e),
        )
    } finally {
      if (id === version.current) setGenerating(false)
    }
  }

  return (
    <>
      <label className="spotlight">
        <Search size={22} />
        <input
          aria-label="Search topics"
          type="search"
          value={query}
          placeholder="Search the selected source"
          onChange={e => {
            setQuery(e.target.value)
            setMessage('')
          }}
        />
      </label>
      <div className="workspace-grid research-grid">
        <SourceReader
          source={source}
          selected={selected}
          matches={query.trim() ? matches : selected ? [selected] : []}
          openingGrill={openingGrill}
          onGrill={() => void openGrill()}
        />
        <section className="surface pane research-pane">
          <header className="pane-header">
            <h1>Deep Dive</h1>
            <span className="pill">{matches.length} passages</span>
          </header>
          {source && (
            <label className="filter-label">
              Source document
              <select
                value={source.id}
                onChange={e => {
                  setSourceId(e.target.value)
                  setMessage('')
                }}
              >
                {sources?.map(doc => (
                  <option
                    key={doc.id}
                    value={doc.id}
                  >
                    {doc.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="primary"
            disabled={loading || !candidates.length || generating}
            onClick={() => void synthesize()}
          >
            <Sparkles size={16} />
            {generating ? 'Synthesizing…' : 'Synthesize with Cloud Gemini'}
          </button>
          {current && summary && (
            <section className="synthesis">
              <h2>Synthesis</h2>
              <p>
                {summary.summary.split(/(\[\d+\])/g).map((part, i) => {
                  if (!/^\[\d+\]$/.test(part)) return part
                  const ref = summary.sources.find(
                    item => item.chipIndex === Number(part.slice(1, -1)),
                  )
                  return (
                    <button
                      className="chip"
                      key={i}
                      aria-label={'Show source ' + part}
                      onClick={() => setSelectedId(ref?.citationId)}
                    >
                      {part}
                    </button>
                  )
                })}
              </p>
              {summary.keyThemes.length > 0 && (
                <p className="meta">{summary.keyThemes.join(' · ')}</p>
              )}
            </section>
          )}
          {loading ? (
            <p role="status">Finding passages…</p>
          ) : (
            !matches.length &&
            !error && (
              <p role="status">
                {source
                  ? 'No matching passages in this source.'
                  : 'Open Deep Dive on a source to add it.'}
              </p>
            )
          )}
          <ul className="passage-list">
            {matches.map(quote => (
              <li
                className="passage"
                key={quote.id}
              >
                <button
                  className="passage-select"
                  aria-pressed={quote.id === selected?.id}
                  onClick={() => setSelectedId(quote.id)}
                >
                  <strong>{quote.paperTitle}</strong>
                  <span className="meta">
                    {[quote.citationKey, locator(quote)].filter(Boolean).join(' · ')}
                  </span>
                  <span className="excerpt">{formatPassage(quote.text)}</span>
                </button>
                {quote.id === selected?.id && (
                  <CopyButtons
                    source={source?.id === quote.documentId ? source : undefined}
                    quote={quote.text}
                    onStatus={setMessage}
                  />
                )}
              </li>
            ))}
          </ul>
          {message && (
            <p
              role="status"
              className="toast"
            >
              {message}
            </p>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      </div>
    </>
  )
}
