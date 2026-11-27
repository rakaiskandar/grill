import { locator, type RankedCitation } from '../storage/library'
import { formatPassage } from '../extraction/passage-text'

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
      <ol className="claims">
        {claims.map(c => (
          <li key={c.id}>
            <button
              aria-pressed={selected === c.id}
              onClick={() => onSelect(c)}
            >
              <span className="meta">
                {locator(c)} <span>Score {c.score}</span>
              </span>
              <span className="excerpt">{formatPassage(c.text)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
