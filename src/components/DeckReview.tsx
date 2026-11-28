import { RemoveCard } from './RemoveCard'
import { useTransientStatus } from '../shared/useTransientStatus'
import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArrowDownToLine,
  ArrowUpRight,
  BookOpen,
  Layers3,
  Pencil,
  RotateCcw,
} from 'lucide-react'
import { editCard, openGrillDB } from '../storage/db'
import { locator } from '../storage/library'
import { exportMarkdown } from '../storage/export-markdown'
import type { ExportRow } from '../storage/export-fields'
import { formatPassage } from '../extraction/passage-text'

type CardDraft = {
  cardId: string
  front: string
  back: string
  originalFront: string
  originalBack: string
}

async function loadDeck(): Promise<ExportRow[]> {
  const db = await openGrillDB()
  const tx = db.transaction(['cards', 'citations', 'documents'], 'readonly')
  const [cards, citations, documents] = await Promise.all([
    tx.objectStore('cards').getAll(),
    tx.objectStore('citations').getAll(),
    tx.objectStore('documents').getAll(),
  ])
  const sources = new Map(documents.map(doc => [doc.id, doc]))
  const anchors = new Map(citations.map(citation => [citation.id, citation]))
  return cards
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(card => {
      const source = sources.get(card.documentId)
      return {
        card,
        citation: anchors.get(card.citationId) ?? {
          id: card.citationId,
          documentId: card.documentId,
          text: card.cachedQuote,
          locator: {},
          citationKey: '',
          paperTitle: source?.title ?? 'Source unavailable',
          authors: source?.authors ?? [],
          sourceUrl: source?.sourceUrl ?? '',
          topics: [],
          createdAt: card.createdAt,
        },
      }
    })
}

async function download(rows: ExportRow[], format: 'tsv' | 'md') {
  const text =
    format === 'md'
      ? exportMarkdown(rows)
      : (await import('../storage/export-anki')).exportTsv(rows)
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'grill-deck.' + format
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DeckReview() {
  const [rows, setRows] = useState<ExportRow[]>()
  const [source, setSource] = useState('')
  const [archived, setArchived] = useState(false)
  const [selected, setSelected] = useState('')
  const [flipped, setFlipped] = useState(false)
  const [draft, setDraft] = useState<CardDraft>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useTransientStatus()
  const saving = useRef(false)
  const refreshVersion = useRef(0)
  const filtered =
    rows?.filter(
      ({ card }) => card.archived === archived && (!source || source === card.documentId),
    ) ?? []
  const entry = draft
    ? rows?.find(({ card }) => card.id === draft.cardId)
    : (filtered.find(({ card }) => card.id === selected) ?? filtered[0])
  const dirty =
    !!draft && (draft.front !== draft.originalFront || draft.back !== draft.originalBack)
  const sources = new Map(rows?.map(({ citation, card }) => [card.documentId, citation.paperTitle]))

  useEffect(() => {
    let active = true
    const refresh = () => {
      const request = ++refreshVersion.current
      void loadDeck()
        .then(cards => {
          if (active && refreshVersion.current === request) setRows(cards)
        })
        .catch(e => {
          if (active && refreshVersion.current === request) setError(String(e))
        })
    }
    const channel = new BroadcastChannel('grill-deck')
    channel.addEventListener('message', refresh)
    window.addEventListener('grill-deck-change', refresh)
    window.addEventListener('grill-deck-restored', refresh)
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      active = false
      channel.close()
      window.removeEventListener('grill-deck-change', refresh)
      window.removeEventListener('grill-deck-restored', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    function key(event: KeyboardEvent) {
      if (
        !entry ||
        draft ||
        busy ||
        event.code !== 'Space' ||
        event.repeat ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof Element &&
          event.target.closest('button,a,input,textarea,select,[contenteditable]') &&
          !event.target.closest('.item-list button[aria-pressed="true"]'))
      )
        return
      event.preventDefault()
      setFlipped(value => !value)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [entry, draft, busy])

  function canLeave() {
    return !saving.current && (!dirty || window.confirm('Discard unsaved changes to this card?'))
  }
  function select(id: string) {
    setSelected(id)
    setFlipped(false)
    setDraft(undefined)
    setError('')
    setStatus('')
  }

  async function update(patch: Parameters<typeof editCard>[1]) {
    if (!entry || saving.current) return
    if (
      (patch.front !== undefined && !patch.front.trim()) ||
      (patch.back !== undefined && !patch.back.trim())
    ) {
      setError('Question and answer cannot be blank.')
      return
    }
    saving.current = true
    setError('')
    setStatus('')
    setBusy(true)
    try {
      const card = await editCard(draft?.cardId ?? entry.card.id, patch)
      ++refreshVersion.current
      setRows(current => current?.map(row => (row.card.id === card.id ? { ...row, card } : row)))
      setSelected(card.id)
      setDraft(undefined)
      setFlipped(false)
      setStatus(
        patch.archived === undefined
          ? 'Changes saved.'
          : patch.archived
            ? 'Card archived.'
            : 'Card restored.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      saving.current = false
      setBusy(false)
    }
  }

  return (
    <div className="workspace-grid deck-grid">
      <header className="workspace-toolbar">
        <div className="pane-title">
          <Layers3 size={19} />
          <h1>Deck</h1>
          <span className="pill">{filtered.length}</span>
        </div>
        <div className="actions" role="group" aria-label="Export filtered cards">
          {(['tsv', 'md'] as const).map(format => (
            <button
              key={format}
              disabled={!filtered.length}
              onClick={() => void download(filtered, format).catch(e => setError(String(e)))}
            >
              <ArrowDownToLine size={15} />
              {format === 'tsv' ? 'Anki TSV' : 'Markdown'}
            </button>
          ))}
        </div>
      </header>
      <aside className="surface pane library-pane" aria-label="Flashcard list">
        <label className="filter-label">
          Source document
          <select
            value={source}
            disabled={busy}
            onChange={e => {
              if (canLeave()) {
                setSource(e.target.value)
                select('')
              }
            }}
          >
            <option value="">All sources</option>
            {[...sources].map(([id, title]) => (
              <option
                key={id}
                value={id}
              >
                {title}
              </option>
            ))}
          </select>
        </label>
        <div
          className="segmented"
          aria-label="Card status"
        >
          <button
            disabled={busy}
            aria-pressed={!archived}
            onClick={() => {
              if (!archived || !canLeave()) return
              setArchived(false)
              select('')
            }}
          >
            Active
          </button>
          <button
            disabled={busy}
            aria-pressed={archived}
            onClick={() => {
              if (archived || !canLeave()) return
              setArchived(true)
              select('')
            }}
          >
            Archived
          </button>
        </div>
        <ul className="item-list">
          {filtered.map(({ card, citation }) => (
            <li key={card.id}>
              <button
                disabled={busy}
                aria-pressed={entry?.card.id === card.id}
                onClick={() => {
                  if (entry?.card.id !== card.id && canLeave()) select(card.id)
                }}
              >
                <strong>{card.front}</strong>
                <span>{citation.paperTitle}</span>
              </button>
            </li>
          ))}
        </ul>
        {!filtered.length && (
          <p
            className="empty"
            role="status"
          >
            {rows ? (archived ? 'No archived cards.' : 'No active cards.') : 'Loading deck…'}
          </p>
        )}
      </aside>
      <section className="surface pane detail-pane">
        <h2>{draft ? 'Edit flashcard' : 'Flashcard'}</h2>
        {entry ? (
          <>
            <div className="deck-card-meta">
              <span className="pill">{entry.card.archived ? 'Archived' : 'Active'}</span>
              <span className="meta deck-source-title">{entry.citation.paperTitle}</span>
              {filtered.some(row => row.card.id === entry.card.id) && (
                <span className="meta deck-position">
                  {filtered.findIndex(row => row.card.id === entry.card.id) + 1} of{' '}
                  {filtered.length}
                </span>
              )}
            </div>
            {draft ? (
              <form
                className="card-editor"
                aria-label="Edit flashcard"
                onSubmit={e => {
                  e.preventDefault()
                  void update({ front: draft.front.trim(), back: draft.back.trim() })
                }}
              >
                <p className="meta">
                  Edit the question and answer. The original source quote stays unchanged.
                </p>
                <label>
                  Question
                  <textarea
                    required
                    autoFocus
                    rows={4}
                    value={draft.front}
                    disabled={busy}
                    onChange={e =>
                      setDraft(current => current && { ...current, front: e.target.value })
                    }
                  />
                </label>
                <label>
                  Grounded answer
                  <textarea
                    required
                    rows={8}
                    value={draft.back}
                    disabled={busy}
                    onChange={e =>
                      setDraft(current => current && { ...current, back: e.target.value })
                    }
                  />
                </label>
                <div className="editor-actions">
                  <span className="meta">
                    {busy ? 'Saving to your deck…' : dirty ? 'Unsaved changes' : 'No changes yet'}
                  </span>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setDraft(undefined)
                        setError('')
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      className="btn-primary"
                      type="submit"
                      disabled={busy || !dirty || !draft.front.trim() || !draft.back.trim()}
                    >
                      {busy ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div
                  className={'flashcard' + (flipped ? ' flashcard-answer' : '')}
                  key={entry.card.id}
                >
                  <span className="eyebrow">{flipped ? 'GROUNDED ANSWER' : 'QUESTION'}</span>
                  <p className="flashcard-text">{flipped ? entry.card.back : entry.card.front}</p>
                </div>
                <div className="deck-card-actions">
                  <button
                    disabled={busy}
                    onClick={() => setFlipped(value => !value)}
                  >
                    <RotateCcw size={15} />
                    {flipped ? 'Show question' : 'Show answer'} <kbd>Space</kbd>
                  </button>
                  <div className="actions">
                    <button
                      disabled={busy}
                      onClick={() => {
                        setSelected(entry.card.id)
                        setError('')
                        setStatus('')
                        setDraft({
                          cardId: entry.card.id,
                          front: entry.card.front,
                          back: entry.card.back,
                          originalFront: entry.card.front,
                          originalBack: entry.card.back,
                        })
                      }}
                    >
                      <Pencil size={15} /> Edit card
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => void update({ archived: !entry.card.archived })}
                    >
                      <Archive size={15} />
                      {entry.card.archived ? 'Restore card' : 'Archive card'}
                    </button>
                    <RemoveCard
                      key={entry.card.id}
                      id={entry.card.id}
                      disabled={busy}
                      onBusy={setBusy}
                      onRemoved={() => {
                        ++refreshVersion.current
                        setRows(current => current?.filter(row => row.card.id !== entry.card.id))
                        if (source && !rows?.some(({ card }) => card.id !== entry.card.id && card.documentId === source)) setSource('')
                        select('')
                        setStatus('Card removed from this device.')
                      }}
                    />
                  </div>
                </div>
              </>
            )}
            <details
              className="source-detail deck-evidence"
              key={entry.card.id}
            >
              <summary>
                <BookOpen size={14} /> Original source
              </summary>
              <blockquote>{formatPassage(entry.citation.text)}</blockquote>
              <p className="meta">{locator(entry.citation)}</p>
              {entry.citation.sourceUrl && (
                <a
                  href={entry.citation.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {entry.citation.paperTitle} <ArrowUpRight size={14} />
                </a>
              )}
            </details>
          </>
        ) : (
          <div className="flashcard text-center">
            <h3>
              {draft
                ? 'This card is no longer available'
                : rows
                  ? 'No cards in this view'
                  : 'Loading your deck…'}
            </h3>
            <p className="meta">
              {draft
                ? 'Your draft was not saved into another card.'
                : 'Cards saved from Grill appear here. Try another source or card status.'}
            </p>
            {draft && (
              <button
                disabled={busy}
                onClick={() => setDraft(undefined)}
              >
                Cancel edit
              </button>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {status && (
          <p
            role="status"
            className="toast"
          >
            {status}
          </p>
        )}
      </section>
    </div>
  )
}
