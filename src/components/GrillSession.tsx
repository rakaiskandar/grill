import { RemoveCard } from './RemoveCard'
import { LoadingStatus } from './LoadingStatus'
import { useCallback, useEffect, useRef, useState } from 'react'
import { SocraticSession } from '../session/socratic-fsm'
import type { SessionState } from '../session/types'
import { questionPrompt } from '../ai/prompts'
import { infer, type EngineMode } from '../ai/hybrid-router'
import { formatPassage } from '../extraction/passage-text'
import { QuoteTriageList } from './QuoteTriageList'
import { locator, type RankedCitation } from '../storage/library'
import { ActionToast } from '../shared/action-toast'
import { useTransientStatus } from '../shared/useTransientStatus'

import type { GroundedCitation } from '../extraction/types'

export function GrillSession({
  claims,
  active,
  targetCitation,
  concept,
  onShowSource,
  onPassageChange,
}: {
  claims: RankedCitation[]
  active: boolean
  onShowSource?: (quote: GroundedCitation) => void
  onPassageChange?: () => void
  targetCitation?: GroundedCitation
  concept?: { heading: string; claim: string }
}) {
  const [state, setState] = useState<SessionState>()
  const [quote, setQuote] = useState<RankedCitation>()
  const [error, setError] = useState('')
  const [removedCardId, setRemovedCardId] = useState<string>()
  const [status, announce] = useTransientStatus()
  const [answer, setAnswer] = useState('')
  const [loading, setLoading] = useState(false)
  const session = useRef<SocraticSession | undefined>(undefined)
  const input = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLDetailsElement>(null)
  const generation = useRef(0)
  const markUnderstood = useCallback(() => {
    generation.current++
    if (session.current) session.current.markUnderstood()
    else setState({ phase: 'mastered', question: '', probes: 0, turns: [] })
    setLoading(false)
    setError('')
  }, [])
  useEffect(() => {
    if (active && (state?.phase === 'questioning' || state?.phase === 'probing')) input.current?.focus()
  }, [active, state?.phase, state?.question])
  async function readEngineMode(): Promise<EngineMode> {
    try {
      const { grill_engine_mode: mode } = await chrome.storage.local.get('grill_engine_mode')
      if (mode === undefined) return 'auto'
      return mode === 'auto' || mode === 'cloud' ? mode : 'nano'
    } catch {
      return 'nano'
    }
  }

  async function start(citation: RankedCitation) {
    const id = ++generation.current
    session.current?.cancel()
    session.current = undefined
    onPassageChange?.()
    setQuote(citation)
    setState(undefined)
    announce('')
    setError('')
    setAnswer('')
    setLoading(true)
    const mode = await readEngineMode()
    if (id !== generation.current) return
    try {
      const { question } = await infer(questionPrompt(citation.text, citation.focus, concept), mode)
      if (id !== generation.current) return
      session.current = new SocraticSession(citation, question, next => {
        setState(next)
        if (next.phase === 'cardGenerated') announce('Saved to deck.')
      }, async req => {
        const currentMode = await readEngineMode()
        if (id !== generation.current) throw new Error('The Grill session was closed.')
        return infer(req, currentMode)
      })
      setState(session.current.state)
    } catch (e) {
      if (id === generation.current) {
        const message = e instanceof Error ? e.message : String(e)
        setError(message + (mode === 'nano' ? ' You can switch to Auto or Cloud in the engine selector in the toolbar popup.' : ''))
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
  const first = targetCitation ?? claims[0]
  useEffect(() => {
    if (!active || !first) return
    void start(targetCitation ? { ...targetCitation, score: 0 } : claims[0])
    return () => {
      generation.current++
      session.current?.cancel()
    }
  }, [active, first?.id, first?.text, concept?.heading, concept?.claim])

  if (!first) return <p role="status">No readable passage is available for a question.</p>
  if (!quote && active) return <LoadingStatus message="Preparing your question…" />
  return (
    <>
      {quote && (
        <section className="sheet grid content-start gap-4 py-3">
          <header className="session-heading flex items-baseline justify-between gap-3">
            <h2>{concept?.heading ?? 'Question'}</h2>
            {state && <small className="whitespace-nowrap">Probes {state.probes}/2</small>}
          </header>
          {loading && <LoadingStatus message="Preparing your question…" />}
          {state && (
            <>
              {state.turns.length > 0 && <details>
                <summary className="cursor-pointer text-grill-muted">Earlier turns ({state.turns.length})</summary>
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
              </details>}
              {['questioning', 'evaluating', 'probing'].includes(state.phase) && (
                <form
                  className="grid content-start gap-3"
                  onSubmit={e => {
                    e.preventDefault()
                    void submit()
                  }}
                >
                  <p className="text-[17px] font-semibold wrap-anywhere" id="grill-question">{state.question}</p>
                  <label className="grid gap-1.5 font-medium">
                    Your answer
                    <textarea
                      className="tally-input min-h-20"
                      aria-describedby="grill-question"
                      ref={input}
                      rows={3}
                      value={answer}
                      disabled={state.phase === 'evaluating'}
                      placeholder="Explain in your own words"
                      onKeyDown={e => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          if (answer.trim() && state.phase !== 'evaluating') {
                            void submit()
                          }
                        }
                      }}
                      onChange={e => setAnswer(e.target.value)}
                    />
                  </label>
                  <button
                    className="btn-primary"
                    disabled={!answer.trim() || state.phase === 'evaluating'}
                  >
                    {state.phase === 'evaluating' ? 'Evaluating…' : 'Submit answer'}
                  </button>
                  <small>Ctrl/Cmd + Enter to submit</small>
                </form>
              )}
              {state.phase === 'mastered' && <p role="status">Marked as understood.</p>}
              {state.explanation && (
                <p>
                  {state.explanation === quote.text ? formatPassage(quote.text) : state.explanation}
                </p>
              )}
              {state.phase === 'cardGenerated' && state.savedCardId && removedCardId !== state.savedCardId && (
                <RemoveCard id={state.savedCardId} onRemoved={() => {
                  setRemovedCardId(state.savedCardId)
                  announce('Removed from deck.')
                }} />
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
              className="btn-secondary"
              onClick={markUnderstood}
            >
              Mark as Understood
            </button>
          )}
          {onShowSource ? (
            <button className="show-evidence" onClick={() => onShowSource(quote)}>
              {state?.explanation ? 'Show evidence' : 'View source'}
              {locator(quote) && ' · ' + locator(quote)}
            </button>
          ) : (
            <details className="session-source" key={quote.id}>
              <summary className="cursor-pointer text-grill-accent">View source excerpt</summary>
              <blockquote>{formatPassage(quote.text)}</blockquote>
            </details>
          )}
          {!targetCitation && claims.length > 1 && (
            <details ref={picker}>
              <summary className="cursor-pointer text-grill-accent">Choose another passage</summary>
              <QuoteTriageList claims={claims} selected={quote.id} onSelect={citation => {
                if (picker.current) picker.current.open = false
                if (citation.id !== quote.id) void start(citation)
                else input.current?.focus()
              }} />
            </details>
          )}
          {!state && error && <button onClick={() => void start(quote)}>Retry question</button>}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
      {active && <ActionToast message={status} />}
    </>
  )
}
