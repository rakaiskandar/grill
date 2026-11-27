import { useCallback, useEffect, useRef, useState } from 'react'
import { SocraticSession } from '../session/socratic-fsm'
import type { SessionState } from '../session/types'
import { questionPrompt } from '../ai/prompts'
import { infer } from '../ai/hybrid-router'
import { formatPassage } from '../extraction/passage-text'
import { QuoteTriageList } from './QuoteTriageList'
import type { RankedCitation } from '../storage/library'

export function GrillSession({ claims, active }: { claims: RankedCitation[]; active: boolean }) {
  const [state, setState] = useState<SessionState>()
  const [quote, setQuote] = useState<RankedCitation>()
  const [error, setError] = useState('')
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const [route, setRoute] = useState('')
  const cloud = useRef(false)
  const session = useRef<SocraticSession | undefined>(undefined)
  const sheet = useRef<HTMLElement>(null)
  const toast = useRef<HTMLParagraphElement>(null)
  const generation = useRef(0)
  const markUnderstood = useCallback(() => {
    generation.current++
    if (session.current) session.current.markUnderstood()
    else setState({ phase: 'mastered', question: '', probes: 0, turns: [] })
    setLoading(false)
    setError('')
  }, [])
  useEffect(
    () => () => {
      generation.current++
      session.current?.cancel()
    },
    [],
  )
  useEffect(() => {
    if (quote) sheet.current?.scrollIntoView({ block: 'nearest' })
  }, [quote])
  useEffect(() => {
    if (state?.phase === 'cardGenerated') toast.current?.scrollIntoView({ block: 'nearest' })
  }, [state?.phase])
  useEffect(() => {
    if (!active) return
    function key(event: KeyboardEvent) {
      if (
        !event.isComposing &&
        (event.ctrlKey || event.metaKey) &&
        event.key === 'Enter' &&
        quote
      ) {
        event.preventDefault()
        markUnderstood()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [active, markUnderstood, quote])
  useEffect(() => {
    if (!active) return
    const routed = (event: Event) => setRoute((event as CustomEvent<string>).detail)
    window.addEventListener('grill-inference-route', routed)
    return () => window.removeEventListener('grill-inference-route', routed)
  }, [active])
  async function start(citation: RankedCitation) {
    const id = ++generation.current
    session.current?.cancel()
    session.current = undefined
    setQuote(citation)
    setState(undefined)
    setError('')
    setAnswer('')
    setRoute('')
    setLoading(true)
    const allowCloud = cloud.current
    try {
      const { question } = await infer(questionPrompt(citation.text, citation.focus), allowCloud)
      if (id !== generation.current) return
      session.current = new SocraticSession(citation, question, setState, req =>
        infer(req, cloud.current),
      )
      setState(session.current.state)
    } catch (e) {
      if (id === generation.current) {
        const message = e instanceof Error ? e.message : String(e)
        setError(message + (allowCloud ? '' : ' You can enable Cloud Gemini fallback and retry.'))
      }
    } finally {
      if (id === generation.current) setLoading(false)
    }
  }
  async function submit() {
    const id = generation.current
    setError('')
    try {
      await session.current?.answer(answer)
      if (id === generation.current) setAnswer('')
    } catch (e) {
      if (id === generation.current) setError(String(e))
    }
  }
  return (
    <>
      <label className="consent">
        <input
          type="checkbox"
          onChange={e => {
            cloud.current = e.target.checked
          }}
        />
        Allow Cloud Gemini fallback
      </label>
      <QuoteTriageList
        claims={claims}
        selected={quote?.id}
        onSelect={c => void start(c)}
      />
      {quote && (
        <section
          ref={sheet}
          className="sheet"
        >
          <h2>
            Grill session <small>Probes {state?.probes ?? 0}/2</small>
          </h2>
          <blockquote>{formatPassage(quote.text)}</blockquote>
          {loading && <p role="status">Preparing question…</p>}
          {state && route && <p className="meta">{route}</p>}
          {state && (
            <>
              <div className="dialogue">
                {state.turns.map((turn, index) => (
                  <div key={index}>
                    <p className="bubble">
                      <b>grill</b>
                      {turn.question}
                    </p>
                    <p className="bubble reply">
                      <b>You</b>
                      {turn.answer}
                    </p>
                  </div>
                ))}
              </div>
              {['questioning', 'evaluating', 'probing'].includes(state.phase) && (
                <form
                  onSubmit={e => {
                    e.preventDefault()
                    void submit()
                  }}
                >
                  <p className="bubble">
                    <b>grill</b>
                    {state.question}
                  </p>
                  <label>
                    Your answer
                    <textarea
                      rows={3}
                      value={answer}
                      disabled={state.phase === 'evaluating'}
                      onChange={e => setAnswer(e.target.value)}
                    />
                  </label>
                  <button
                    className="primary"
                    disabled={!answer.trim() || state.phase === 'evaluating'}
                  >
                    {state.phase === 'evaluating' ? 'Evaluating…' : 'Submit answer'}
                  </button>
                </form>
              )}
              {state.phase === 'mastered' && <p role="status">Marked as understood.</p>}
              {state.explanation && (
                <p>
                  {state.explanation === quote.text ? formatPassage(quote.text) : state.explanation}
                </p>
              )}
              {state.phase === 'cardGenerated' && (
                <p
                  ref={toast}
                  className="toast"
                  role="status"
                >
                  Saved to Deck
                </p>
              )}
              {state.phase === 'missed' && error && (
                <button
                  onClick={() =>
                    void session.current
                      ?.saveFailure()
                      .then(() => setError(''))
                      .catch(e => setError(String(e)))
                  }
                >
                  Retry card save
                </button>
              )}
            </>
          )}
          {state?.phase !== 'mastered' && (
            <button
              className="override"
              title="Ctrl+Enter or Cmd+Enter"
              onClick={markUnderstood}
            >
              Mark as Understood
            </button>
          )}
          {!state && error && <button onClick={() => void start(quote)}>Retry question</button>}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
    </>
  )
}
