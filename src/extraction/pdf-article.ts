import { journalName, orderPdfRows, pdfBodyPage, publicationLabel } from './pdf-column-sorter'
import type { BoundingBoxItem, ExtractedQuote, Paper } from './types'

export function articlePage(items: BoundingBoxItem[], bottom: number, top: number) {
  return orderPdfRows(items).map(row => {
    const first = row[0]
    const text = row.map(item => item.str.trim()).join(' ')
    const margin = first.y < bottom + (top - bottom) * 0.1 || first.y > top - (top - bottom) * 0.1
    return { text, margin, x: first.x, y: first.y, size: Math.max(...row.map(item => item.height)) }
  })
}

const marginKey = (text: string) => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim()
const sentenceEnd = /[.!?。！？][”’"')\]]*$/u
const sentences = new Intl.Segmenter(undefined, { granularity: 'sentence' })

export function articleExcerpts(pages: ReturnType<typeof articlePage>[], paper: Paper) {
  const counts = new Map<string, number>()
  for (const page of pages) {
    for (const key of new Set(page.filter(line => line.margin).map(line => marginKey(line.text)))) {
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  const excerpts: ExtractedQuote[] = []
  let section: string | undefined
  let unfinished = false
  for (const [index, page] of pages.entries()) {
    const lines: string[] = []
    let previous: (typeof page)[number] | undefined
    for (const line of page) {
      const key = marginKey(line.text)
      if (publicationLabel.test(line.text) || /^(?:https?:\/\/|www\.)\S+$/i.test(line.text)
        || (line.margin &&
        (journalName.test(line.text) || /^\s*(?:page\s+)?\d+(?:\s+of\s+\d+)?\s*$/i.test(line.text)
          || (counts.get(key) ?? 0) > 1))) continue
      if (previous && sentenceEnd.test(previous.text) && (
        previous.y - line.y > 1.55 * Math.max(previous.size, line.size) ||
        line.y > previous.y || line.x - previous.x > line.size * 0.8
      )) lines.push('')
      lines.push(line.text)
      previous = line
    }

    // For papers without an Abstract heading, remove the identified title and byline.
    if (index === 0 && !lines.some(line => /^(?:1[.)]?\s+)?(?:abstract|introduction)\b/i.test(line))) {
      const lastAuthor = lines.map(line => paper.authors.some(author => line.includes(author))).lastIndexOf(true)
      const title = lines.findIndex(line => line.length > 3 && paper.title.startsWith(line))
      if (title >= 0 && lastAuthor >= title && lastAuthor <= title + 12) {
        lines.splice(0, lastAuthor + 1)
        while (lines.length && (!lines[0] || /@|^(?:\d+\s*)?(?:department|university|institute|school|faculty)\b/i.test(lines[0]))) lines.shift()
      }
    }

    const body = pdfBodyPage(lines.join('\n'), index + 1, section, true)
    for (const [position, block] of body.chunks.entries()) {
      // Replacing each soft newline with one space preserves offsets into the exact quote.
      const parts = Array.from(sentences.segment(block.text.replace(/\n/g, ' ')))
      const continuesPrevious = position === 0 && unfinished && section === block.locator.section
        && /^\s*[\p{Ll},;:]/u.test(block.text)
      const first = continuesPrevious ? parts[0].segment.length : 0
      const crossesPage = position === body.chunks.length - 1 && index + 1 < pages.length
        && !body.done && !sentenceEnd.test(block.text.trimEnd())
      const last = crossesPage ? parts.at(-1)!.index : block.text.length
      const text = block.text.slice(first, last).trim()
      if (text) excerpts.push({ text, locator: block.locator })
      unfinished = crossesPage
      section = block.locator.section
    }
    section = body.section
    if (body.done) break
  }
  return excerpts
}
