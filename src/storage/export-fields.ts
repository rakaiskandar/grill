import type { GroundedCitation } from '../extraction/types'
import type { Card } from './db'

export interface ExportRow {
  card: Card
  citation: GroundedCitation
}

export function fields({ card, citation }: ExportRow) {
  const { locator } = citation
  const source = [
    citation.citationKey,
    citation.paperTitle,
    citation.authors.join(', '),
    citation.doi,
    locator.section,
    locator.page && 'p. ' + locator.page,
    locator.paragraph && 'para. ' + locator.paragraph,
    citation.sourceUrl,
  ]
    .filter(Boolean)
    .join(' | ')
  return [card.front, card.back, citation.text, source]
}

export function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
