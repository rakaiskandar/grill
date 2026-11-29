import { chunkArticleParagraphs, chunkParagraphs, hashText, MAX_CHUNKS_PER_DOC, normalizeText } from '../extraction/chunker'
import { citationKey, makeCitation } from '../extraction/metadata-parser'
import type { ExtractedQuote, GroundedCitation, Paper, RawDocument } from '../extraction/types'
import { rankQuotes, type StudyFocus } from '../session/quote-triager'
import { openGrillDB } from '../storage/db'

export type RankedCitation = GroundedCitation & { score: number; focus?: StudyFocus }

export function rankCitations(rows: GroundedCitation[]): RankedCitation[] {
  return rankQuotes(rows).flatMap(quote => {
    const citation = rows.find(row => row.text === quote.text)
    return citation ? [{ ...citation, score: quote.score, focus: quote.focus }] : []
  })
}

function tokens(value: string) {
  return [
    ...new Set(
      value
        .normalize('NFKC')
        .toLowerCase()
        .match(/[\p{L}\p{N}]+/gu) ?? [],
    ),
  ]
}

function sourceAddress(url: string) {
  return url.split('#', 1)[0]
}

function boundedPassages(rows: GroundedCitation[], chunks: readonly ExtractedQuote[] = []) {
  const positions = new Map<string, number>()
  for (const [index, chunk] of chunks.entries()) {
    const text = normalizeText(chunk.text)
    if (!positions.has(text)) positions.set(text, index)
  }
  const position = (row: GroundedCitation) => positions.get(normalizeText(row.text)) ?? chunks.length
  rows.sort(
    (a, b) =>
      position(a) - position(b) ||
      (a.locator.page ?? 0) - (b.locator.page ?? 0) ||
      (a.locator.paragraph ?? 0) - (b.locator.paragraph ?? 0),
  )
  const passages: GroundedCitation[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    const text = normalizeText(row.text)
    if (!text || seen.has(text)) continue
    seen.add(text)
    passages.push(row)
    if (passages.length === MAX_CHUNKS_PER_DOC) break
  }
  return passages
}

export async function ingest(doc: RawDocument) {
  const localPdf = doc.pdfUrl && doc.metadata.sourceUrl.startsWith('file:')
  const chunks = localPdf ? chunkArticleParagraphs(doc.chunks) : chunkParagraphs(doc.chunks)
  const documentHash = await hashText(doc.chunks.map(chunk => chunk.text).join('\n'))
  const sourceKey = JSON.stringify([
    sourceAddress(new URL(doc.metadata.sourceUrl).href),
    documentHash,
    ...(localPdf ? ['article-paragraphs'] : []),
  ])
  const hashes = await Promise.all(chunks.map(chunk => hashText(chunk.text)))
  const tx = (await openGrillDB()).transaction(['documents', 'citations'], 'readwrite')
  const documents = tx.objectStore('documents')
  const citations = tx.objectStore('citations')
  const existing = await documents.index('sourceKey').get(sourceKey)
  const metadata = { ...doc.metadata, id: existing?.id ?? doc.metadata.id, documentHash }
  const seen = new Set<string>()
  const rows = existing
    ? await citations.index('documentId').getAll(existing.id)
    : chunks.flatMap((quote, index) => {
        const textHash = hashes[index]
        if (seen.has(textHash)) return []
        seen.add(textHash)
        return [{ ...makeCitation(metadata, { text: quote.text, locator: quote.locator }, tokens(quote.text)), textHash }]
      })
  if (existing && doc.pdfUrl && doc.metadata.sourceUrl.startsWith('file:') &&
    (existing.title !== metadata.title || JSON.stringify(existing.authors) !== JSON.stringify(metadata.authors)
      || existing.year !== metadata.year || existing.doi !== metadata.doi)) {
    await documents.put({ ...existing, ...metadata, pdfBytes: doc.pdfBytes ?? existing.pdfBytes })
    for (const row of rows) {
      Object.assign(row, { paperTitle: metadata.title, authors: metadata.authors, doi: metadata.doi,
        citationKey: citationKey(metadata) })
      await citations.put(row)
    }
  } else if (existing && doc.htmlReader && (!existing.htmlReader || existing.htmlReader.version !== doc.htmlReader.version ||
      existing.htmlReader.preview && !doc.htmlReader.preview) &&
      existing.chunks.length === chunks.length && existing.chunks.every(({ text, locator }, index) => {
        const next = chunks[index]
        return text === next.text && locator.page === next.locator.page &&
          locator.paragraph === next.locator.paragraph && locator.section === next.locator.section
      })) {
    await documents.put({ ...existing, chunks, htmlReader: doc.htmlReader })
  } else if (!existing) {
    await Promise.all([
      documents.put({ ...metadata, chunks, sourceKey, pdfUrl: doc.pdfUrl, pdfBytes: doc.pdfBytes, htmlReader: doc.htmlReader }),
      ...rows.map(row => citations.put(row)),
    ])
  }
  await tx.done
  return { documentId: metadata.id, claims: rankCitations(rows) }
}

export async function loadReferences() {
  const tx = (await openGrillDB()).transaction(['documents', 'citations'])
  const [documents, citations] = await Promise.all([
    tx.objectStore('documents').getAll(),
    tx.objectStore('citations').getAll(),
  ])
  const byDocument = new Map<string, GroundedCitation[]>()
  const newest = new Map<string, string>()
  for (const row of citations) {
    const list = byDocument.get(row.documentId) ?? []
    list.push(row)
    byDocument.set(row.documentId, list)
    if (row.createdAt > (newest.get(row.documentId) ?? ''))
      newest.set(row.documentId, row.createdAt)
  }
  const bySource = new Map<string, { source: Paper; passages: GroundedCitation[] }>()
  documents.sort(
    (a, b) =>
      Number(byDocument.has(b.id)) - Number(byDocument.has(a.id)) ||
      Number(!!b.sourceKey) - Number(!!a.sourceKey) ||
      (newest.get(b.id) ?? '').localeCompare(newest.get(a.id) ?? ''),
  )
  for (const { id, sourceUrl, title, authors, year, doi, organization, chunks } of documents) {
    const address = sourceAddress(sourceUrl) || id
    if (bySource.has(address)) continue
    const passages = boundedPassages(byDocument.get(id) ?? [], chunks)
    bySource.set(address, {
      source: { id, sourceUrl, title, authors, year, doi, organization },
      passages,
    })
  }
  return [...bySource.values()].sort((a, b) => a.source.title.localeCompare(b.source.title))
}

export async function deleteReference(documentId: string) {
  const tx = (await openGrillDB()).transaction(['documents', 'citations', 'cards'], 'readwrite')
  const documents = tx.objectStore('documents')
  const citations = tx.objectStore('citations')
  const [allDocuments, cards] = await Promise.all([
    documents.getAll(),
    tx.objectStore('cards').getAll(),
  ])
  const selected = allDocuments.find(doc => doc.id === documentId)
  if (!selected) {
    await tx.done
    return
  }
  const targets = allDocuments.filter(
    doc => sourceAddress(doc.sourceUrl) === sourceAddress(selected.sourceUrl),
  )
  const rows = (
    await Promise.all(targets.map(doc => citations.index('documentId').getAll(doc.id)))
  ).flat()
  const retained = new Set(cards.map(card => card.citationId))
  await Promise.all([
    ...targets.map(doc => documents.delete(doc.id)),
    ...rows.filter(row => !retained.has(row.id)).map(row => citations.delete(row.id)),
    tx.done,
  ])
}

export async function searchCitations(
  query: string,
  documentId: string,
  chunks?: readonly ExtractedQuote[],
) {
  const terms = tokens(query).filter(
    term =>
      !/^(a|an|the|what|is|are|of|in|on|for|to|and|about|how|does|do|can|with|me|show|find)$/.test(
        term,
      ),
  )
  const citations = await (
    await openGrillDB()
  ).getAllFromIndex('citations', 'documentId', documentId)
  const passages = boundedPassages(citations, chunks)
  if (!terms.length) return passages
  const phrase = terms.join(' ')
  return passages
    .map(row => {
      const text = tokens(row.text + ' ' + (row.locator.section ?? ''))
      const coverage = terms.filter(term => text.includes(term)).length / terms.length
      const exact = tokens(row.text).join(' ').includes(phrase)
      return { row, score: coverage + Number(exact) }
    })
    .filter(hit => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(hit => hit.row)
}

export function locator(c: GroundedCitation) {
  return [
    c.locator.section,
    c.locator.page && 'Page ' + c.locator.page,
    c.locator.paragraph && 'Paragraph ' + c.locator.paragraph,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function formatCitation(source: Paper, format: 'APA' | 'BibTeX') {
  if (format === 'BibTeX') {
    const escape = (value: string) =>
      value.replace(/\\/g, '\\textbackslash{}').replace(/(?<!\\)[%&_$#]/g, '\\$&')
    const author = source.organization
      ? '{' + escape(source.organization) + '}'
      : source.authors.map(name => escape(name.replace(/[{}]/g, ''))).join(' and ')
    const fields = Object.entries({
      title: source.title,
      year: source.year,
      doi: source.doi,
      url: source.sourceUrl,
    })
      .filter(([, value]) => value)
      .map(([key, value]) => '  ' + key + ' = {' + escape(value!.replace(/[{}]/g, '')) + '}')
    if (author) fields.splice(1, 0, '  author = {' + author + '}')
    return '@misc{' + citationKey(source) + ',\n' + fields.join(',\n') + '\n}'
  }
  const authors = source.organization
    ? [source.organization]
    : source.authors.map(name => {
        const [family, given] = name.split(',').map(part => part.trim())
        const parts = family.split(/\s+/)
        const surname = given ? family : parts.pop()
        const initials = (given ? given.split(/\s+/) : parts).map(part => part[0] + '.').join(' ')
        return initials ? surname + ', ' + initials : surname
      })
  const author =
    authors.length > 1 ? authors.slice(0, -1).join(', ') + ', & ' + authors.at(-1) : authors[0]
  const date = '(' + (source.year || 'n.d.') + ').'
  return [
    author,
    author ? date : undefined,
    source.title.replace(/[.]$/, '') + '.',
    author ? undefined : date,
    source.doi ? 'https://doi.org/' + source.doi : source.sourceUrl,
  ]
    .filter(Boolean)
    .join(' ')
}
