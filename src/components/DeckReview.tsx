import { useEffect, useState } from 'react'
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
  const [draft, setDraft] = useState<{ front: string; back: string }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const filtered =
    rows?.filter(
      ({ card }) => card.archived === archived && (!source || source === card.documentId),
    ) ?? []
  const entry = filtered.find(({ card }) => card.id === selected) ?? filtered[0]
  const sources = new Map(rows?.map(({ citation, card }) => [card.documentId, citation.paperTitle]))

  useEffect(() => {
    let active = true
    let sequence = 0
    const refresh = () => {
      const request = ++sequence
      void loadDeck()
        .then(cards => {
          if (active && sequence === request) setRows(cards)
        })
        .catch(e => {
          if (active && sequence === request) setError(String(e))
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
  }, [entry, draft])

  function select(id: string) {
    setSelected(id)
    setFlipped(false)
    setDraft(undefined)
  }

  async function update(patch: Parameters<typeof editCard>[1]) {
    if (!entry) return
    setError('')
    setBusy(true)
    try {
      await editCard(entry.card.id, patch)
      setDraft(undefined)
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="workspace-grid deck-grid">
      <aside className="surface pane library-pane">
        <div className="pane-title">
          <Layers3 size={19} />
          <h1>Deck</h1>
          <span className="pill">{filtered.length}</span>
        </div>
        <label className="filter-label">
          Source document
          <select
            value={source}
            onChange={e => {
              setSource(e.target.value)
              select('')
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
            aria-pressed={!archived}
            onClick={() => {
              setArchived(false)
              select('')
            }}
          >
            Active
          </button>
          <button
            aria-pressed={archived}
            onClick={() => {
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
                aria-pressed={entry?.card.id === card.id}
                onClick={() => select(card.id)}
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
        <header className="pane-header">
          <h2>Flashcard</h2>
          <div className="actions">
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
        {entry ? (
          <>
            {draft ? (
              <form
                className="flashcard"
                onSubmit={e => {
                  e.preventDefault()
                  void update({ front: draft.front.trim(), back: draft.back.trim() })
                }}
              >
                <label>
                  Question
                  <textarea
                    required
                    rows={3}
                    value={draft.front}
                    onChange={e => setDraft({ ...draft, front: e.target.value })}
                  />
                </label>
                <label>
                  Grounded Answer
                  <textarea
                    required
                    rows={5}
                    value={draft.back}
                    onChange={e => setDraft({ ...draft, back: e.target.value })}
                  />
                </label>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={busy || !draft.front.trim() || !draft.back.trim()}
                  >
                    Save changes
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft(undefined)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div
                className="flashcard"
                key={entry.card.id}
              >
                <span className="eyebrow">{flipped ? 'GROUNDED ANSWER' : 'QUESTION'}</span>
                <p className="flashcard-text">{flipped ? entry.card.back : entry.card.front}</p>
                <button onClick={() => setFlipped(value => !value)}>
                  <RotateCcw size={15} /> Flip card <kbd>Space</kbd>
                </button>
              </div>
            )}
            <div className="source-detail">
              <span className="eyebrow">
                <BookOpen size={14} /> SOURCE QUOTE
              </span>
              <blockquote>{entry.citation.text}</blockquote>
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
            </div>
            <div className="actions">
              <button
                disabled={busy || !!draft}
                onClick={() => setDraft({ front: entry.card.front, back: entry.card.back })}
              >
                <Pencil size={15} /> Edit card
              </button>
              <button
                disabled={busy || !!draft}
                onClick={() => void update({ archived: !entry.card.archived })}
              >
                <Archive size={15} />
                {entry.card.archived ? 'Restore card' : 'Archive card'}
              </button>
            </div>
          </>
        ) : (
          <div className="flashcard text-center">
            <p className="text-base">There is no flashcard</p>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
      </section>
    </div>
  )
}
