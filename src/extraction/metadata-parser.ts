import type { Paper, ExtractedQuote, GroundedCitation } from './types'

export function arxivId(url: string) {
  return /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/([\w.-]+(?:\/[\d.]+)?)(?:[?#]|$)/i.exec(url)?.[1].replace(/\.pdf$/i, '')
}

function paper(sourceUrl: string, title: string, authors: string[], identifier = '', date = ''): Paper {
  return {
    id: crypto.randomUUID(), sourceUrl, title: title || sourceUrl, authors,
    arxivId: arxivId(sourceUrl),
    doi: identifier.match(/10\.\d{4,9}\/[^\s]+/i)?.[0],
    year: date.match(/(?:19|20)\d{2}/)?.[0],
  }
}

export function htmlMetadata(doc: Document, url: string) {
  const tags = Array.from(doc.querySelectorAll<HTMLMetaElement>('meta[name]'))
  function values(...names: string[]) {
    for (const name of names) {
      const found = tags.filter(tag => tag.name.toLowerCase() === name)
        .map(tag => tag.content.trim()).filter(Boolean)
      if (found.length) return found
    }
    return []
  }
  return paper(url, values('citation_title', 'dc.title')[0] || doc.title,
    values('citation_author', 'dc.creator', 'author'),
    values('citation_doi', 'dc.identifier').find(value => value.includes('10.')),
    values('citation_publication_date', 'citation_date', 'dc.date')[0])
}

export function pdfMetadata(info: Record<string, unknown>, sourceUrl: string, filename: string) {
  const field = (name: string) => typeof info[name] === 'string' ? info[name] : ''
  return paper(sourceUrl, field('Title') || filename,
    field('Author').split(/\s*;\s*/).filter(Boolean), field('DOI') || field('Subject'), field('CreationDate'))
}

export function makeCitation(doc: Paper, quote: ExtractedQuote, topics: string[]): GroundedCitation {
  const author = doc.authors[0] || 'Anonymous'
  const surname = author.includes(',') ? author.split(',')[0] : author.trim().split(/\s+/).at(-1)!
  return { ...quote, id: crypto.randomUUID(), documentId: doc.id, paperTitle: doc.title,
    citationKey: surname.replace(/[^\p{L}\p{N}]/gu, '') + (doc.year || 'ND'),
    authors: doc.authors, sourceUrl: doc.sourceUrl, doi: doc.doi, topics, createdAt: new Date().toISOString() }
}
