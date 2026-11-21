import { useCallback, useEffect, useRef, useState } from 'react'
import { openGrillDB, recordReview, type Card } from '../storage/db'
import type { Rating } from '../storage/sm2'
import { exportMarkdown } from '../storage/export-markdown'
import type { GroundedCitation } from '../extraction/types'

const ratings = ['Again', 'Hard', 'Good', 'Easy'] as const
async function downloadDeck(format: 'apkg' | 'tsv' | 'md') {
  const db = await openGrillDB()
  const cards = await db.getAll('cards')
  if (!cards.length) throw new Error('Your deck is empty.')
  const rows = await Promise.all(cards.map(async card => {
    const citation = await db.get('citations', card.citationId)
    // Cards restored from cloud backup can have only a cached passage on this device.
    const fallback: GroundedCitation = { id: card.citationId, documentId: card.documentId, text: card.cachedQuote,
      locator: {}, citationKey: '', paperTitle: '', authors: [], sourceUrl: '', topics: [], createdAt: '' }
    return { card, citation: citation ?? fallback }
  }))
  let blob: Blob
  if (format === 'md') blob = new Blob([exportMarkdown(rows)], { type: 'text/markdown;charset=utf-8' })
  else {
    const { exportAnki, exportTsv } = await import('../storage/export-anki')
    blob = format === 'apkg' ? await exportAnki(rows) : new Blob([exportTsv(rows)], { type: 'text/tab-separated-values;charset=utf-8' })
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = 'grill-deck.' + format; a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function DeckReview() {
  const [cards, setCards] = useState<Card[]>()
  const [flipped, setFlipped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const started = useRef(Date.now())
  const lock = useRef(false)
  const card = cards?.[0]
  useEffect(() => {
    let live = true
    let request = 0
    const refresh = async () => {
      const id = ++request
      try {
        const due = await (await openGrillDB()).getAllFromIndex('cards', 'due', IDBKeyRange.upperBound(new Date().toISOString()))
        if (live && id === request) setCards(due)
      } catch (e) { if (live) setError(String(e)) }
    }
    void refresh()
    window.addEventListener('grill-deck-change', refresh)
    window.addEventListener('grill-deck-restored', refresh)
    return () => {
      live = false
      window.removeEventListener('grill-deck-change', refresh)
      window.removeEventListener('grill-deck-restored', refresh)
    }
  }, [])
  useEffect(() => { started.current = Date.now(); setFlipped(false) }, [card?.id])
  const grade = useCallback(async (rating: Rating) => {
    if (!card || !flipped || lock.current) return
    lock.current = true; setBusy(true); setError('')
    try {
      await recordReview(card.id, rating, Date.now() - started.current)
      setCards(list => list?.filter(c => c.id !== card.id))
      setFlipped(false)
    } catch (e) { setError(String(e)) }
    finally { lock.current = false; setBusy(false) }
  }, [card, flipped])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!card || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable=true]'))) return
      if (e.key === ' ' && !busy) {
        // Preserve native Space activation for export and grading controls.
        if (e.target instanceof HTMLElement && e.target.closest('button') && !e.target.closest('.flip')) return
        e.preventDefault(); setFlipped(v => !v)
      }
      if (/^[1-4]$/.test(e.key) && flipped) { e.preventDefault(); void grade(Number(e.key) as Rating) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [card, busy, flipped, grade])
  async function exportFile(format: 'apkg' | 'tsv' | 'md') {
    setExporting(true); setError('')
    try { await downloadDeck(format) } catch (e) { setError(String(e)) }
    finally { setExporting(false) }
  }
  return <><h2>Review deck {cards && <small>{cards.length} due</small>}</h2>
    {card ? <section className="sheet"><h3>{flipped ? 'Answer' : 'Question'}</h3>
      <p className="review-text">{flipped ? card.back : card.front}</p>
      {flipped && <blockquote>{card.cachedQuote}</blockquote>}
      <button className="flip" disabled={busy} onClick={() => setFlipped(v => !v)}>Flip card <kbd>Space</kbd></button>
      {flipped && <div className="actions">{ratings.map((label, i) => <button key={label} disabled={busy} onClick={() => void grade((i + 1) as Rating)}><kbd>{i + 1}</kbd> {label}</button>)}</div>}
    </section> : <p role="status">{cards ? 'No cards due for review.' : 'Loading review queue…'}</p>}
    <section><h3>Export entire deck</h3><div className="actions">{(['apkg', 'tsv', 'md'] as const).map((format, i) =>
      <button key={format} disabled={exporting} onClick={() => void exportFile(format)}>{['Anki (.apkg)', 'TSV', 'Markdown'][i]}</button>)}</div></section>
    {error && <p role="alert">{error}</p>}
  </>
}
