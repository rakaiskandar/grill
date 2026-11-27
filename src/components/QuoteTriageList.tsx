import { locator, type RankedCitation } from '../storage/library'
import { formatPassage } from '../extraction/passage-text'
import { studyFocusLabels } from '../session/quote-triager'

export function QuoteTriageList({
  claims,
  selected,
  onSelect,
}: {
  claims: RankedCitation[]
  selected?: string
  onSelect: (citation: RankedCitation) => void
}) {
  return (
    <section>
      <h2>
        Prioritized claims <small>{claims.length}</small>
      </h2>
      <p className="meta">
        Suggested study focuses from captured passages. Coverage may be incomplete.
      </p>
      <ol className="claims">
        {claims.map(c => (
          <li key={c.id}>
            <button
              aria-pressed={selected === c.id}
              onClick={() => onSelect(c)}
            >
              <span className="meta">
                {locator(c)} <span>{studyFocusLabels[c.focus ?? 'general']}</span>
              </span>
              <span className="excerpt">{formatPassage(c.text)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
