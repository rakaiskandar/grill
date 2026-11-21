import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { infer } from '../ai/hybrid-router'
import { synthesisPrompt, type CrossQuoteSynthesisResponse } from '../ai/prompts'
import { formatCitation, locator, searchCitations } from '../sidepanel/library'
import { openGrillDB } from '../storage/db'
import type { GroundedCitation } from '../extraction/types'

export function ResearchCitations() {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<GroundedCitation[]>([])
  const [summary, setSummary] = useState<CrossQuoteSynthesisResponse>()
  const [selected, setSelected] = useState<GroundedCitation>()
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const version = useRef(0)
  const source = useRef<HTMLElement>(null)
  useEffect(() => {
    const id = ++version.current
    setLoading(true); setMatches([]); setSummary(undefined); setSelected(undefined); setMessage(''); setError(''); setGenerating(false)
    void searchCitations(query).then(rows => { if (version.current === id) setMatches(rows) })
      .catch(e => { if (version.current === id) setError(String(e)) })
      .finally(() => { if (version.current === id) setLoading(false) })
    return () => { version.current++ }
  }, [query])
  useEffect(() => { if (selected) source.current?.focus() }, [selected])
  async function synthesize() {
    const id = version.current
    setGenerating(true); setError(''); setSummary(undefined)
    try {
      const result = await infer(synthesisPrompt(query || 'Synthesize the common findings', matches))
      if (id === version.current) setSummary(result)
    } catch (e) { if (id === version.current) setError(String(e)) }
    finally { if (id === version.current) setGenerating(false) }
  }
  function show(citation?: GroundedCitation) {
    setSelected(citation); setMessage('')
    source.current?.focus()
  }
  async function copy(format: 'APA' | 'BibTeX') {
    if (!selected) return
    try {
      const paper = await (await openGrillDB()).get('documents', selected.documentId)
      await navigator.clipboard.writeText(formatCitation(selected, format, paper?.year))
      setMessage(format + ' citation copied.')
    } catch (e) { setError(String(e)) }
  }
  return <><h2>Research &amp; citations</h2>
    <label htmlFor="citation-query">Topic or paper title</label>
    <div className="search"><Search size={18}/><input id="citation-query" type="search" value={query}
      placeholder="Search saved passages" onChange={e => setQuery(e.target.value)}/></div>
    <p role="status">{loading ? 'Searching…' : matches.length + (matches.length === 1 ? ' matching passage' : ' matching passages')}</p>
    <button className="primary" disabled={loading || !matches.length || generating} onClick={() => void synthesize()}>
      {generating ? 'Synthesizing…' : 'Synthesize matches with Cloud Gemini'}</button>
    {summary && <section className="sheet"><h3>Synthesis</h3><p className="summary">{summary.summary.split(/(\[\d+\])/g).map((part, i) => {
      if (!/^\[\d+\]$/.test(part)) return part
      const ref = summary.sources.find(s => s.chipIndex === Number(part.slice(1, -1)))
      return <button className="chip" key={i} aria-label={'Show source ' + part} onClick={() => show(matches.find(c => c.id === ref?.citationId))}>{part}</button>
    })}</p>{summary.keyThemes.length > 0 && <p>{summary.keyThemes.join(' · ')}</p>}</section>}
    {selected && <section className="source sheet" tabIndex={-1} ref={source} aria-label="Selected source">
      <h3>{selected.paperTitle}</h3><p className="meta">{selected.citationKey} · {locator(selected)}</p>
      <blockquote>{selected.text}</blockquote><div className="actions"><button onClick={() => void copy('BibTeX')}>Copy BibTeX</button>
        <button onClick={() => void copy('APA')}>Copy APA</button></div>
      {message && <p role="status">{message}</p>}
    </section>}
    <ul className="claims">{matches.map(c => <li key={c.id}><button aria-pressed={c.id === selected?.id} onClick={() => show(c)}>
      <strong>{c.paperTitle}</strong><span className="meta">{locator(c)}</span><span className="excerpt">{c.text}</span>
    </button></li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </>
}
