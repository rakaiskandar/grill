import { useEffect, useRef, useState } from 'react'
import { SocraticSession } from '../session/socratic-fsm'
import type { SessionState } from '../session/types'
import { questionPrompt } from '../ai/prompts'
import { infer } from '../ai/hybrid-router'
import { QuoteTriageList } from './QuoteTriageList'
import type { RankedCitation } from '../sidepanel/library'

export function GrillSession({ claims, active }: { claims: RankedCitation[]; active: boolean }) {
  const [state, setState] = useState<SessionState>()
  const [quote, setQuote] = useState<RankedCitation>()
  const [error, setError] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const cloud = useRef(false)
  const session = useRef<SocraticSession | undefined>(undefined)
  const generation = useRef(0)
  useEffect(() => () => { generation.current++; session.current?.cancel() }, [])
  useEffect(() => {
    if (!active) return
    function key(event: KeyboardEvent) {
      if (!event.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter' && session.current) {
        event.preventDefault()
        session.current.markUnderstood()
        setError('')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active])
  async function start(citation: RankedCitation) {
    const id = ++generation.current
    session.current?.cancel()
    session.current = undefined
    setQuote(citation); setState(undefined); setError(''); setAnswer(''); setLoading(true)
    try {
      const { question } = await infer(questionPrompt(citation.text), cloud.current)
      if (id !== generation.current) return
      session.current = new SocraticSession(citation, question, setState, req => infer(req, cloud.current))
      setState(session.current.state)
    } catch (e) { if (id === generation.current) setError(String(e)) }
    finally { if (id === generation.current) setLoading(false) }
  }
  async function submit() {
    const id = generation.current
    setError('')
    try { await session.current?.answer(answer); if (id === generation.current) setAnswer('') }
    catch (e) { if (id === generation.current) setError(String(e)) }
  }
  return <>
    <label className="consent"><input type="checkbox" onChange={e => { cloud.current = e.target.checked }}/>Allow cloud fallback for this paper</label>
    <QuoteTriageList claims={claims} selected={quote?.id} onSelect={c => void start(c)}/>
    {quote && <section className="sheet"><h2>Grill session <small>Probes {state?.probes ?? 0}/2</small></h2>
      <blockquote>{quote.text}</blockquote>
      {loading && <p role="status">Preparing question…</p>}
      {state && <>
        <div className="dialogue">{state.turns.map((turn, index) => <div key={index}>
          <p className="bubble"><b>grill</b>{turn.question}</p><p className="bubble reply"><b>You</b>{turn.answer}</p>
        </div>)}</div>
        {['questioning', 'evaluating', 'probing'].includes(state.phase) && <form onSubmit={e => { e.preventDefault(); void submit() }}>
          <p className="bubble"><b>grill</b>{state.question}</p>
          <label>Your answer<textarea rows={3} value={answer} disabled={state.phase === 'evaluating'} onChange={e => setAnswer(e.target.value)}/></label>
          <button className="primary" disabled={!answer.trim() || state.phase === 'evaluating'}>{state.phase === 'evaluating' ? 'Evaluating…' : 'Submit answer'}</button>
        </form>}
        {state.phase !== 'mastered' && <button className="override" title="Ctrl+Enter or Cmd+Enter" onClick={() => { session.current?.markUnderstood(); setError('') }}>Mark as Understood</button>}
        {state.phase === 'mastered' && <p role="status">Marked as understood.</p>}
        {state.explanation && <p>{state.explanation}</p>}
        {state.phase === 'cardGenerated' && <p role="status">Flashcard saved to your deck.</p>}
        {state.phase === 'missed' && error && <button onClick={() => void session.current?.saveFailure().then(() => setError('')).catch(e => setError(String(e)))}>Retry card save</button>}
      </>}
      {error && <p role="alert">{error}</p>}
    </section>}
  </>
}
