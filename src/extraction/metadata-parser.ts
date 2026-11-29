import type { Paper, ExtractedQuote, GroundedCitation } from './types'
import type { BoundingBoxItem } from './types'
import { journalName, publicationLabel, rowsOf } from './pdf-column-sorter'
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

export function htmlPageMetadata(doc: Document, url: string) {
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
  const types = (row: Record<string, unknown>) => names(row['@type'])
    .map(type => type.split(/[/#]/).at(-1) ?? '')
  const article = records.find(row => types(row).some(type => /(?:Article|BlogPosting)$/i.test(type)))
  const news = values('og:type')[0] === 'article' ||
    !!article && types(article).some(type => /(?:NewsArticle|ReportageNewsArticle)$/i.test(type))
  return {
    metadata: result,
    news,
    restricted: article?.isAccessibleForFree === false || article?.isAccessibleForFree === 'false',
    homepage: records.some(row => types(row).includes('CollectionPage')) || values('og:type')[0] === 'website',
  }
}

export function htmlMetadata(doc: Document, url: string) {
  return htmlPageMetadata(doc, url).metadata
}

const placeholder = /^(?:untitled(?: document)?|unknown|anonymous|user|admin(?:istrator)?|microsoft (?:word|powerpoint).*|.*\.(?:docx?|tex|pdf))$/i
const affiliation = /\b(?:university|institute|department|laborator(?:y|ies)|college|school|abstract|introduction|proceedings|conference|journal|copyright)\b|@/i

function pdfAuthors(value: string) {
  // A single comma can also denote an inverted surname, e.g. "Lovelace, Ada".
  return value.split(/\s*(?:;|\s+and\s+|\s+&\s+)\s*/i).flatMap(part => {
    const parts = part.split(',').map(name => name.trim()).filter(Boolean)
    return parts.length > 1 && parts.every(name => name.includes(' ')) ? parts : [part.trim()]
  }).filter(name => name && !placeholder.test(name))
}

function printedMetadata(items: BoundingBoxItem[], publication: string) {
  const lines = rowsOf(items).map(row => ({
    text: row.map(item => item.str.trim()).join(' '),
    byline: row.map((item, index) => {
      const previous = row[index - 1]
      const gap = previous && item.x - previous.x - previous.width
      return (gap > item.height * 1.5 ? '; ' : ' ') + item.str.trim()
    }).join('').trim(),
    size: Math.max(...row.map(item => item.height)),
    y: row[0].y,
  }))
  const body = lines.findIndex(line => /^(?:1[.)]?\s+)?(?:abstract|introduction)\b/i.test(line.text))
  const header = lines.slice(0, body < 0 ? 12 : Math.min(body, 18))
  const sizes = lines.map(line => line.size).sort((a, b) => a - b)
  const normal = sizes[Math.floor(sizes.length / 2)]
  let best = { title: '', authors: [] as string[], score: -Infinity }
  for (let start = 0; start < header.length; start++) {
    const first = header[start]
    if (first.size < normal || !/\p{L}/u.test(first.text) || publicationLabel.test(first.text)
      || first.text.toLowerCase() === publication || journalName.test(first.text) || first.byline.includes('@')) continue
    let end = start + 1
    while (end < header.length && Math.abs(header[end].size - first.size) <= first.size * 0.08
      && header[end - 1].y - header[end].y <= first.size * 1.7
      && !publicationLabel.test(header[end].text) && !journalName.test(header[end].text)) end++
    const authors: string[] = []
    for (const line of header.slice(end)) {
      if (line.size >= first.size || affiliation.test(line.text) || publicationLabel.test(line.text)) break
      const names = pdfAuthors(line.byline.replace(/^by\s+/i, '').replace(/[\d*†‡¹²³⁴⁵⁶⁷⁸⁹]+/gu, ''))
      if (!names.length || !names.every(name => /^[\p{Lu}][\p{L}.'’-]*(?:\s+(?:(?:de|del|van|von|da|di)\s+)?[\p{Lu}][\p{L}.'’-]*){1,4}$/u.test(name))) break
      authors.push(...names)
    }
    if (authors.length || first.size >= normal * 1.18) {
      const score = authors.length ? 100 + end : first.size / Math.max(normal, 1)
      if (score > best.score) best = { title: header.slice(start,end).map(line => line.text).join(' '), authors, score }
    }
    start = end - 1
  }
  return best
}

export function pdfMetadata(
  info: Record<string, unknown>, sourceUrl: string, filename: string,
  xmp?: { get(key: string): unknown } | null, firstPage: BoundingBoxItem[] = [],
) {
  const field = (name: string) => typeof info[name] === 'string' ? info[name].trim() : ''
  const publication = names(xmp?.get('prism:publicationname'))[0]?.toLowerCase() ?? ''
  const printed = sourceUrl.startsWith('file:') ? printedMetadata(firstPage, publication) : undefined
  const embeddedTitle = [...names(xmp?.get('dc:title')), field('Title')]
    .find(value => value && value.toLowerCase() !== publication && !placeholder.test(value) && !(printed && (journalName.test(value) || publicationLabel.test(value))))
  const creators = names(xmp?.get('dc:creator')).flatMap(pdfAuthors)
  const embeddedAuthors = creators.length ? creators : pdfAuthors(field('Author'))
  let fallback = filename
  try { fallback = decodeURIComponent(filename) } catch { /* Literal percent in filename. */ }
  const printedAuthors = printed?.authors ?? []
  const hasByline = printedAuthors.length > 0
  const title = (hasByline && printed?.title) || embeddedTitle || printed?.title || fallback
  const authors = hasByline && !printedAuthors.every(name => embeddedAuthors.includes(name))
    ? printedAuthors : embeddedAuthors
  return paper(sourceUrl, title, [...new Set(authors)], field('DOI') || field('Subject'), field('CreationDate'))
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
