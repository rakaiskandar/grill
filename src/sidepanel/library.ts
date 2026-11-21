import { makeCitation } from '../extraction/metadata-parser'
import type { GroundedCitation, RawDocument } from '../extraction/types'
import { rankQuotes } from '../session/quote-triager'
import { openGrillDB } from '../storage/db'

export type RankedCitation = GroundedCitation & { score: number }

function tokens(value: string) {
  return [...new Set(value.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
}

export async function ingest(doc: RawDocument) {
  const ranked = rankQuotes(doc.chunks)
  const tx = (await openGrillDB()).transaction(['documents', 'citations'], 'readwrite')
  const store = tx.objectStore('citations')
  const citations = new Map<string, GroundedCitation>()
  function anchor(quote: RawDocument['chunks'][number]) {
    const key = JSON.stringify([quote.locator, quote.text])
    let citation = citations.get(key)
    if (!citation) {
      citation = makeCitation(doc.metadata, { locator: quote.locator, text: quote.text }, tokens(quote.text))
      citations.set(key, citation)
    }
    return citation
  }
  doc.chunks.forEach(anchor)
  const claims = ranked.map(quote => ({ ...anchor(quote), score: quote.score }))
  await Promise.all([tx.objectStore('documents').put({ ...doc.metadata, chunks: doc.chunks }),
    ...Array.from(citations.values(), citation => store.put(citation)), tx.done])
  return claims
}

export async function searchCitations(query: string) {
  const terms = tokens(query)
  const store = (await openGrillDB()).transaction('citations').store
  if (!terms.length) return store.getAll()
  const [citations, ...hits] = await Promise.all([store.index('paperTitle').getAll(),
    ...terms.map(term => store.index('topics').getAll(term))])
  const indexed = hits.map(rows => new Set(rows.map(row => row.id)))
  return citations.filter(row => {
    const title = row.paperTitle.normalize('NFKC').toLowerCase()
    const legacy = !row.topics.length ? tokens(row.text) : []
    return terms.every((term, i) => indexed[i].has(row.id) || title.includes(term) || legacy.includes(term))
  })
}

export function locator(c: GroundedCitation) {
  return [c.locator.section, c.locator.page && 'Page ' + c.locator.page,
    c.locator.paragraph && 'Paragraph ' + c.locator.paragraph].filter(Boolean).join(' · ')
}

export function formatCitation(c: GroundedCitation, format: 'APA' | 'BibTeX', year?: string) {
  if (format === 'BibTeX') {
    const escape = (s: string) => s.replace(/[{}%&_$#]/g, char => '\\' + char)
    const fields = Object.entries({ title: c.paperTitle, author: c.authors.join(' and '), year, doi: c.doi, url: c.sourceUrl })
      .filter(([, value]) => value).map(([key, value]) => '  ' + key + ' = {' + escape(value!) + '}')
    return '@misc{' + c.citationKey + ',\n' + fields.join(',\n') + '\n}'
  }
  const authors = c.authors.map(name => {
    const [family, given] = name.split(',').map(s => s.trim())
    const parts = family.split(/\s+/)
    const surname = given ? family : parts.pop()
    const initials = (given ? given.split(/\s+/) : parts).map(s => s[0] + '.').join(' ')
    return initials ? surname + ', ' + initials : surname
  })
  const author = authors.length > 1 ? authors.slice(0, -1).join(', ') + ', & ' + authors.at(-1) : authors[0]
  const date = '(' + (year || 'n.d.') + ').'
  return [author, author ? date : undefined, c.paperTitle.replace(/[.]$/, '') + '.', author ? undefined : date,
    c.doi ? 'https://doi.org/' + c.doi : c.sourceUrl].filter(Boolean).join(' ')
}
