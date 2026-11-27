import type { Paper, ExtractedQuote, GroundedCitation } from './types'
import { randomId } from '../shared/id'

export function arxivId(url: string) {
  return /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf|html)\/([\w.-]+(?:\/[\d.]+)?)(?:[?#]|$)/i
    .exec(url)?.[1]
    .replace(/\.pdf$/i, '')
}

function paper(
  sourceUrl: string,
  title: string,
  authors: string[],
  identifier = '',
  date = '',
): Paper {
  return {
    id: randomId(),
    sourceUrl,
    title: title.trim() || sourceUrl,
    authors,
    arxivId: arxivId(sourceUrl),
    doi: identifier.match(/10\.\d{4,9}\/[^\s]+/i)?.[0],
    year: date.match(/(?:19|20)\d{2}/)?.[0],
  }
}

function jsonLdRecords(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.flatMap(jsonLdRecords)
  if (!value || typeof value !== 'object') return []
  const row = value as Record<string, unknown>
  return [row, ...jsonLdRecords(row['@graph'])]
}

function names(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(names)
  if (typeof value === 'object' && value && 'name' in value) return names(value.name)
  return typeof value === 'string' && value.trim() ? [value.trim()] : []
}

export function htmlMetadata(doc: Document, url: string) {
  const tags = [...doc.querySelectorAll<HTMLMetaElement>('meta[name],meta[property]')]
  const values = (...keys: string[]) =>
    keys
      .map(key =>
        tags
          .filter(tag => (tag.getAttribute('property') ?? tag.name).toLowerCase() === key)
          .map(tag => tag.content.trim())
          .filter(Boolean),
      )
      .find(found => found.length) ?? []
  const records = [...doc.querySelectorAll('script[type="application/ld+json"]')].flatMap(node => {
    try {
      return jsonLdRecords(JSON.parse(node.textContent || ''))
    } catch {
      return []
    }
  })
  const visibleAuthors = [...doc.querySelectorAll('.ltx_authors .ltx_personname, .authors a')]
    .map(node => node.textContent?.trim() ?? '')
    .filter(Boolean)
  const authors = values('citation_author', 'dc.creator', 'dc.creator.personalname', 'author')
  if (!authors.length) authors.push(...visibleAuthors)
  const structuredAuthors = records.flatMap(record => names(record.author))
  const publisher =
    records.flatMap(record => names(record.publisher))[0] || values('og:site_name')[0]
  const hostname = URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, '') : ''
  const genericAuthor = publisher || hostname
  const title =
    values('citation_title', 'dc.title', 'og:title')[0] ||
    doc.querySelector('h1')?.textContent?.trim() ||
    doc.title.trim().replace(/\s+[|\u2013\u2014-]\s+[^|]+$/, '')
  const date =
    values(
      'citation_publication_date',
      'citation_date',
      'dc.date',
      'article:published_time',
      'article:modified_time',
    )[0] ||
    doc.querySelector('time[datetime]')?.getAttribute('datetime') ||
    ''
  const result = paper(
    url,
    title,
    [
      ...new Set(
        authors.length
          ? authors
          : structuredAuthors.length
            ? structuredAuthors
            : names(genericAuthor),
      ),
    ],
    values('citation_doi', 'dc.identifier').find(value => value.includes('10.')),
    date,
  )
  result.year ??= String(new Date().getFullYear())
  if (!authors.length && !structuredAuthors.length && genericAuthor)
    result.organization = genericAuthor
  return result
}

export function pdfMetadata(info: Record<string, unknown>, sourceUrl: string, filename: string) {
  const field = (name: string) => (typeof info[name] === 'string' ? info[name] : '')
  return paper(
    sourceUrl,
    field('Title') || filename,
    field('Author')
      .split(/\s*;\s*/)
      .filter(Boolean),
    field('DOI') || field('Subject'),
    field('CreationDate'),
  )
}

export function citationKey(doc: Paper) {
  const author = doc.authors[0] || 'Anonymous'
  const surname = author.includes(',') ? author.split(',')[0] : author.trim().split(/\s+/).at(-1)!
  return (surname.replace(/[^\p{L}\p{N}]/gu, '') || 'Source') + (doc.year || 'ND')
}

export function makeCitation(
  doc: Paper,
  quote: ExtractedQuote,
  topics: string[],
): GroundedCitation {
  return {
    ...quote,
    id: crypto.randomUUID(),
    documentId: doc.id,
    paperTitle: doc.title,
    citationKey: citationKey(doc),
    authors: doc.authors,
    sourceUrl: doc.sourceUrl,
    doi: doc.doi,
    topics,
    createdAt: new Date().toISOString(),
  }
}
