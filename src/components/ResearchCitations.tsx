import { useTransientStatus } from '../shared/useTransientStatus'
import { ActionToast } from '../shared/action-toast'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ZodError } from 'zod'
import { ArrowUpRight, BookOpen, Copy, Flame as FlameIcon, ScanSearch, Search, Trash2 } from 'lucide-react'
import { exploreDeepDive } from '../ai/local-deep-dive'
import { useEngineMode, readEngineMode } from '../shared/engine-preference'
import {
  deepDivePrompt,
  documentEvidence,
  type DeepDiveResponse,
  type DiveEvidence,
} from '../ai/deep-dive'
import { loadDivePdf } from '../extraction/pdf-evidence'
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
import { useGrillReader } from '../shared/useGrillReader'
import { SourceReader } from '../workspace/SourceReader'
import { grillOnSource } from '../shared/grill-launch'
import { GrillSession } from './GrillSession'
import { LoadingStatus } from './LoadingStatus'

const emptyMatches: GroundedCitation[] = []
const PASSAGE_PAGE_SIZE = 10

function CopyButtons({
  source,
  quote,
  announce,
}: {
  source?: Paper
  quote?: string
  announce: (message: string) => void
}) {
  const [error, setError] = useState('')
  function copy(text: string, label: string) {
    setError('')
    announce('')
    void navigator.clipboard
      .writeText(text)
      .then(() => announce(label + ' copied.'))
      .catch(e => setError(String(e)))
  }
  return (
    <div className="actions copy-actions">
      {source && (
        <>
          <button
            type="button"
            onClick={() => copy(formatCitation(source, 'APA'), 'APA citation')}
          >
            <Copy size={14} /> Copy APA
          </button>
          <button
            type="button"
            onClick={() => copy(formatCitation(source, 'BibTeX'), 'BibTeX citation')}
          >
            <Copy size={14} /> Copy BibTeX
          </button>
        </>
      )}
      {quote && (
        <button onClick={() => copy(quote, 'Passage')}>
          <Copy size={14} /> Copy passage
        </button>
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  )
}

export function References() {
  const [sources, setSources] = useState<Awaited<ReturnType<typeof loadReferences>>>()
  const [selected, setSelected] = useState('')
  const [visible, setVisible] = useState(PASSAGE_PAGE_SIZE)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [status, setStatus] = useTransientStatus()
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
      <header className="workspace-toolbar">
        <div className="pane-title">
          <BookOpen size={19} />
          <h1>References</h1>
          <span className="pill">{sources?.length ?? 0}</span>
        </div>
      </header>
      <aside className="surface pane library-pane" aria-label="Saved references">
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
              key={source.id}
              source={source}
              announce={setStatus}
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
                    className="btn-primary"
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
                    announce={setStatus}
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
        {error && <p role="alert">{error}</p>}
      </section>
      <ActionToast message={status} />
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
  const [results, setResults] = useState<{ documentId: string; rows: GroundedCitation[] }>()
  const [explanation, setExplanation] = useState<{
    response: DeepDiveResponse
    evidence: DiveEvidence[]
    route: 'Local Nano' | 'Cloud Gemini'
    query: string
  }>()
  const [allowPdf, setAllowPdf] = useState(false)
  const [selectedPage, setSelectedPage] = useState<number>()
  const [navigationKey, setNavigationKey] = useState(0)
  const [selectedId, setSelectedId] = useState<string>()
  const panes = useGrillReader()
  const insightPosition = useRef(0)
  const launchButton = useRef<HTMLElement | null>(null)
  const [grillCitation, setGrillCitation] = useState<GroundedCitation>()
  const [generating, setGenerating] = useState(false)
  const [openingGrill, setOpeningGrill] = useState(false)
  const [concept, setConcept] = useState<{ heading: string; claim: string }>()
  const [error, setError] = useState('')
  const [status, announce] = useTransientStatus()
  const version = useRef(0)
  const operation = useRef<AbortController | undefined>(undefined)
  const [progress, setProgress] = useState('')
  const { mode, ready: engineReady } = useEngineMode(() => {
    version.current++
    operation.current?.abort()
    operation.current = undefined
    setGenerating(false)
    setExplanation(undefined)
    setError('')
    setAllowPdf(false)
  })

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
  const readerChunks = source?.chunks
  useEffect(() => {
    let active = true
    setResults(undefined)
    setSelectedId(undefined)
    setSelectedPage(undefined)
    if (readerId) {
      setError('')
      void searchCitations('', readerId, readerChunks)
        .then(rows => {
          if (active) setResults({ documentId: readerId, rows })
        })
        .catch(e => {
          if (active) setError(String(e))
        })
    }
    return () => {
      active = false
    }
  }, [readerId, readerChunks])

  useEffect(() => {
    ++version.current
    setExplanation(undefined)
    setGenerating(false)
    setError('')
    return () => {
      version.current++
      operation.current?.abort()
    }
  }, [readerId, allowPdf, mode])

  function updateQuery(value: string) {
    version.current++
    operation.current?.abort()
    operation.current = undefined
    setGenerating(false)
    setProgress('')
    setError('')
    setQuery(value)
  }

  const current = results?.documentId === readerId ? results : undefined
  const matches = current?.rows ?? []
  const selected =
    matches.find(quote => quote.id === selectedId) ??
    explanation?.evidence
      .flatMap(item => (item.kind === 'passage' ? [item.citation] : []))
      .find(quote => quote.id === selectedId)
  const readerMatches = useMemo(() => (selected ? [selected] : []), [selected])
  const loading = !error && (loadingSource || !sources || (!!readerId && !current))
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

  async function explore() {
    if (!source || generating || !engineReady || (operation.current && !operation.current.signal.aborted)) return
    const id = ++version.current
    const controller = new AbortController()
    operation.current?.abort()
    operation.current = controller
    setGenerating(true)
    setProgress('')
    setError('')
    const submittedQuery = query.trim() || 'Explain the main findings and limitations'
    try {
      if (await readEngineMode() !== mode) throw new Error('The engine preference changed. Explore again with the selected engine.')
      if (mode === 'nano' && allowPdf) throw new Error('Original PDF analysis requires Cloud Gemini.')
      const pdf =
        (source.pdfUrl || source.pdfBytes) && allowPdf
          ? await loadDivePdf(source, controller.signal)
          : undefined
      const evidence = documentEvidence(matches, source.id, pdf)
      if (controller.signal.aborted || id !== version.current) return
      let route: 'Local Nano' | 'Cloud Gemini' = 'Cloud Gemini'
      const request = { ...deepDivePrompt(query, source.title, evidence, pdf), signal: controller.signal }
      const response = await exploreDeepDive(request, evidence, query, mode, value => { route = value }, message => {
        if (!controller.signal.aborted && id === version.current) setProgress(message)
      })
      if (!controller.signal.aborted && id === version.current)
        setExplanation({ response, evidence, route, query: submittedQuery })
    } catch (e) {
      if (!controller.signal.aborted && id === version.current)
        setError(
          e instanceof ZodError
            ? (e.issues[0]?.message ?? e.message)
            : e instanceof Error
              ? e.message
              : String(e),
        )
    } finally {
      if (!controller.signal.aborted && id === version.current) setGenerating(false)
      if (operation.current === controller) operation.current = undefined
    }
  }

  function startGrill(citation: GroundedCitation, focus?: { heading: string; claim: string }) {
    insightPosition.current = panes.panel.current?.scrollTop ?? 0
    launchButton.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    panes.reset()
    announce('')
    setConcept(focus)
    setGrillCitation(citation)
  }

  function backToInsights() {
    panes.reset()
    setGrillCitation(undefined)
    requestAnimationFrame(() => {
      if (panes.panel.current) panes.panel.current.scrollTop = insightPosition.current
      const key = launchButton.current?.dataset.grillKey
      const trigger = Array.from(panes.panel.current?.querySelectorAll<HTMLButtonElement>('[data-grill-key]') ?? [])
        .find(button => button.dataset.grillKey === key)
      trigger?.focus({ preventScroll: true })
    })
  }
  function showEvidence(index: number) {
    const item = explanation?.evidence[index - 1]
    if (!item) return
    setNavigationKey(value => value + 1)
    setSelectedId(item.kind === 'passage' ? item.citation.id : undefined)
    setSelectedPage(item.kind === 'page' ? item.page : undefined)
  }

  return (
    <>
      <header className="workspace-toolbar deep-dive-toolbar">
        <div className="pane-title">
          <ScanSearch size={19}/>
          <h1>Deep Dive</h1>
        </div>
        {source && !grillCitation && sources && sources.length > 1 && (
          <label className="filter-label deep-dive-picker">
            Change source
            <select title={source.title} value={source.id} onChange={e => setSourceId(e.target.value)}>
              {sources.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
            </select>
          </label>
        )}
        {!grillCitation && (
          <form
            className="spotlight"
            role="search"
            aria-label="Explore source"
            onSubmit={e => {
              e.preventDefault()
              void explore()
            }}
          >
            <Search size={19} aria-hidden="true" />
            <input
              aria-label="Search topics"
              type="search"
              value={query}
              maxLength={1000}
              placeholder="What do you want to understand about this source?"
              onChange={e => updateQuery(e.target.value)}
            />
            <button type="submit" aria-busy={generating} disabled={loading || !source || generating || !engineReady}>
              {generating ? 'Exploring…' : 'Explore'}
            </button>
          </form>
        )}
      </header>
      <div className={'workspace-grid research-grid' + (grillCitation ? ' grill-split' : '')} data-source-visible={panes.sourceVisible}>
        {grillCitation && <button ref={panes.back} className="back-to-question" onClick={panes.backToQuestion}>Back to question</button>}
        <SourceReader
          source={source}
          loading={loadingSource}
          showTitle={false}
          selected={grillCitation ? panes.evidence : selected}
          selectedPage={grillCitation ? undefined : selectedPage}
          navigationKey={grillCitation ? panes.navigationKey : navigationKey}
          matches={grillCitation ? emptyMatches : readerMatches}
          openingGrill={openingGrill}
          onGrill={grillCitation ? undefined : () => void openGrill()}
        />
        <section className="surface pane research-pane grill-pane" ref={panes.panel}>
          <header className="pane-header">
            <h2>{grillCitation ? 'Interrogation' : 'Insights'}</h2>
            {grillCitation && (
              <button
                type="button"
                className="inline-grill-btn"
                onClick={backToInsights}
              >
                ← Back to insights
              </button>
            )}
          </header>
          {grillCitation ? (
            <GrillSession
              claims={[]}
              active={true}
              targetCitation={grillCitation}
              concept={concept}
              onShowSource={panes.showSource}
            />
          ) : !loadingSource && (
            <>
              {(source?.pdfUrl || source?.pdfBytes) && (
                <div className="dive-consent">
                  <label className="consent">
                    <input type="checkbox" disabled={mode === 'nano'} checked={allowPdf && mode !== 'nano'} onChange={e => setAllowPdf(e.target.checked)} />
                    Allow Cloud Gemini to read the original PDF
                  </label>
                  {allowPdf && <p className="meta">Explore reads the original PDF across all pages. Limits: 10 MB and 300 pages.</p>}
                  {mode === 'nano' && <p className="meta">Original PDF analysis requires selecting Cloud Gemini in the engine selector.</p>}
                  {allowPdf && mode === 'auto' && <p className="meta">This Explore request will use Cloud Gemini because original PDF access is enabled.</p>}
                </div>
              )}
              {!loading && !explanation && !generating && (
                <p>
                  Enter a topic to find explanations grounded in this source. Original excerpts remain
                  available below.
                </p>
              )}
              {generating && <section className="dive-loading" aria-label="Exploring source">
                <LoadingStatus message={progress || 'Preparing evidence and writing cited explanations…'} />
                <p className="meta">Reading the source and checking references. You can cancel this request.</p>
                <div className="dive-loading-preview" aria-hidden="true">
                  {[0, 1, 2].map(index => <div className="dive-loading-card" key={index}><span /><span /><span /></div>)}
                </div>
                <button type="button" onClick={() => {
                  version.current++
                  operation.current?.abort()
                  operation.current = undefined
                  setGenerating(false)
                  setProgress('')
                }}>Cancel</button>
              </section>}
              {current && explanation && !generating && (
                <section
                  className="dive-results"
                  aria-label="AI explanations"
                >
                  <p className="meta">Generated with {explanation.route}{explanation.route === 'Local Nano' ? ' from captured text processed in local batches.' : '.'}</p>
                  {explanation.response.status === 'insufficient' && (
                    <p role="status">Insufficient evidence: {explanation.response.message}</p>
                  )}
                  {explanation.response.insights.map((insight, i) => (
                    <article
                      className="synthesis tally-card"
                      key={i}
                    >
                      <h2>{insight.heading}</h2>
                      {insight.claims.map((claim, j) => (
                        <p key={j}>
                          {claim.text}
                          {[...new Set(claim.sources)].map(index => {
                            const item = explanation.evidence[index - 1]
                            return (
                              <button
                                className="chip"
                                key={index}
                                onClick={() => showEvidence(index)}
                                title={
                                  item?.kind === 'page'
                                    ? 'Page ' + item.page + ' (page reference)'
                                    : item?.kind === 'passage'
                                      ? locator(item.citation)
                                      : ''
                                }
                                aria-label={'Show source [' + index + ']'}
                              >
                                [{index}]
                                {item?.kind === 'page' && <span className="citation-kind"> page</span>}
                              </button>
                            )
                          })}
                        </p>
                      ))}
                      <footer>
                        {(() => {
                          const indices = insight.claims.flatMap(claim => claim.sources)
                          const cited = indices.map(index => explanation.evidence[index - 1])
                          const passage = cited.find(item => item.kind === 'passage')
                          const citation = passage?.citation ?? matches.find(row =>
                            cited.some(item => item.kind === 'page' && item.page === row.locator.page),
                          )
                          if (!citation) {
                            return <button title="This insight cites a page without a captured passage" onClick={() => showEvidence(indices[0])}>View cited page</button>
                          }
                          const claim = insight.claims.find(claim => claim.sources.some(index => {
                            const item = explanation.evidence[index - 1]
                            return item.kind === 'passage'
                              ? item.citation.id === citation.id
                              : item.page === citation.locator.page
                          }))!
                          return (
                            <button className="inline-grill-btn" data-grill-key={`insight-${i}`} onClick={() => startGrill(citation, {
                              heading: insight.heading, claim: claim.text,
                            })}>
                              <FlameIcon size={14} /> Grill Me on This
                            </button>
                          )
                        })()}
                      </footer>
                    </article>
                  ))}
                </section>
              )}
              {loading ? (
                <LoadingStatus message="Loading captured passages…" />
              ) : (
                !matches.length &&
                !error && (
                  <p role="status">
                    {source
                      ? 'No captured text is available. For a PDF, enable original PDF access to explore its pages.'
                      : 'Open Deep Dive on a source to add it.'}
                  </p>
                )
              )}
              <details className="original-excerpts">
                <summary>Original excerpts ({matches.length})</summary>
                {selected && !matches.some(quote => quote.id === selected.id) && (
                  <div className="passage">
                    <p className="meta">{locator(selected)}</p>
                    <blockquote>{formatPassage(selected.text)}</blockquote>
                    <CopyButtons
                      quote={selected.text}
                      announce={announce}
                    />
                    <button
                      type="button"
                      className="inline-grill-btn"
                      data-grill-key={selected.id}
                      onClick={() => startGrill(selected)}
                    >
                      <FlameIcon size={12} /> Grill Me on This
                    </button>
                  </div>
                )}
                <ul className="passage-list">
                  {matches.map(quote => (
                    <li
                      className="passage"
                      key={quote.id}
                    >
                      <button
                        type="button"
                        className="inline-grill-btn"
                        data-grill-key={quote.id}
                        onClick={() => startGrill(quote)}
                      >
                        <FlameIcon size={12} /> Grill Me
                      </button>
                      <button
                        className="passage-select"
                        aria-pressed={quote.id === selected?.id}
                        onClick={() => {
                          setSelectedId(quote.id)
                          setSelectedPage(undefined)
                          setNavigationKey(value => value + 1)
                        }}
                      >
                        <strong>{quote.paperTitle}</strong>
                        <span className="meta">
                          {[quote.citationKey, locator(quote)].filter(Boolean).join(' · ')}
                        </span>
                        <span className="excerpt">{formatPassage(quote.text)}</span>
                      </button>
                      {quote.id === selected?.id && (
                        <CopyButtons
                          quote={quote.text}
                          announce={announce}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}

          {error && <p role="alert">{error}</p>}
        </section>
      </div>
      {!grillCitation && <ActionToast message={status} />}
    </>
  )
}
