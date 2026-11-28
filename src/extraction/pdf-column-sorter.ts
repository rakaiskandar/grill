import type { BoundingBoxItem } from './types'

type Row = BoundingBoxItem[]

function splitRow(row: Row, cut: number, minimumGap: number) {
  const first = row.filter(item => item.x < cut && item.x + item.width <= cut)
  const second = row.filter(item => item.x >= cut)
  const spanning =
    row.some(item => item.x < cut && item.x + item.width > cut) ||
    (first.length > 0 &&
      second.length > 0 &&
      second[0].x - Math.max(...first.map(item => item.x + item.width)) < minimumGap)
  return { first, second, spanning }
}

export function rowsOf(items: BoundingBoxItem[]) {
  const rows: Row[] = []
  for (const item of items.filter(item => item.str.trim()).sort((a, b) => b.y - a.y)) {
    const row = rows.at(-1)
    if (row && row[0].y - item.y <= Math.max(1, Math.min(item.height, row[0].height) * 0.45))
      row.push(item)
    else rows.push([item])
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x))
}

export function orderPdfRows(items: BoundingBoxItem[]): Row[] {
  items = items.filter(item => item.str.trim())
  const rows = rowsOf(items)
  if (!rows.length) return []
  const left = Math.min(...items.map(item => item.x))
  const right = Math.max(...items.map(item => item.x + item.width))
  const minimumGap = (right - left) * 0.035
  // Require repeated, vertically adjacent text on both sides of a real gutter.
  // Spanning rows separate regions instead of counting against column detection.
  let gutter: number | undefined
  let best = 0
  for (let percent = 50; percent >= 25; percent--) {
    for (const fraction of [percent / 100, 1 - percent / 100]) {
      const x = left + (right - left) * fraction
      const before: BoundingBoxItem[] = [],
        after: BoundingBoxItem[] = []
      let nearestLeft = left,
        nearestRight = right
      for (const row of rows) {
        const { first, second, spanning } = splitRow(row, x, minimumGap)
        if (spanning) continue
        if (first.length) {
          before.push(first[0])
          nearestLeft = Math.max(nearestLeft, ...first.map(item => item.x + item.width))
        }
        if (second.length) {
          after.push(second[0])
          nearestRight = Math.min(nearestRight, second[0].x)
        }
      }
      const gap = nearestRight - nearestLeft
      const adjacent = (a: BoundingBoxItem, b: BoundingBoxItem) =>
        Math.abs(a.y - b.y) <= Math.max(1, Math.min(a.height, b.height) * 0.75)
      const support = Math.min(
        before.filter(a => after.some(b => adjacent(a, b))).length,
        after.filter(b => before.some(a => adjacent(a, b))).length,
      )
      const score = support + gap / (right - left)
      if (support >= 2 && gap >= minimumGap && score > best) {
        best = score
        gutter = x
      }
    }
  }
  const lines: Row[] = [],
    deferred: Row[] = []

  for (const row of rows) {
    const cut = gutter
    const split = cut === undefined ? undefined : splitRow(row, cut, minimumGap)
    if (!split || split.spanning) {
      lines.push(...deferred.splice(0), row)
    } else {
      const { first, second } = split
      if (first.length) lines.push(first)
      if (second.length) deferred.push(second)
    }
  }
  return [...lines, ...deferred]
}

export function sortPdfColumns(items: BoundingBoxItem[]) {
  return orderPdfRows(items)
    .map(row => row.map(item => item.str.trim()).join(' '))
    .join('\n')
}

// Standalone publishing labels; ordinary body prose can mention journals and copyright.
export const publicationLabel = /^(?:©|copyright\b|all rights reserved\b|published by\b|contents lists available\b|journal homepage\b|(?:electronic |print |online )?(?:[ep]-?)?issn\b|(?:doi\s*:|https?:\/\/(?:dx\.)?doi\.org\/)|(?:received|accepted|revised|available online)\s*[:\d]|(?:original|research|review) article$|article (?:info(?:rmation)?|history)\b|open access$|vol(?:ume)?\.?\s+\d|this (?:is an open access article|article is distributed)\b|creative commons\b)/i
export const journalName = /^(?:(?:the|international|american|european|british|asian|open|scientific)\s+)*(?:journal\s+(?:of|for)\b|transactions on\b|proceedings of\b)|^[\p{L} &-]{2,65}\s+journal(?:\s*\d|\s*$)/iu

const bodyHeading = /^(?:\d+(?:\.\d+)*[.)]?\s+)?(abstract|introduction)\b/i
const endHeading =
  /^(?:\d+(?:\.\d+)*[.)]?\s+)?(?:references|bibliography|works cited|acknowledg(?:e)?ments?|appendix)\s*[:.]?\s*$/i

const articleSection = /^(?:\d+(?:\.\d+)*[.)]?\s+)?(background|methods|materials and methods|methodology|results(?: and discussion)?|discussion|conclusions?)\s*$/i

export function pdfBodyPage(text: string, page: number, previousSection?: string, article = false) {
  let lines = text.split('\n')
  if (page === 1) {
    const start = lines.findIndex(line => bodyHeading.test(line.trim()) || (article && articleSection.test(line.trim())))
    if (start >= 0) lines = lines.slice(start)
  }
  const end = lines.findIndex(line => endHeading.test(line.trim()))
  if (end >= 0) lines = lines.slice(0, end)
  const chunks: { text: string; locator: { page: number; section?: string } }[] = []
  let section = previousSection
  let paragraph: string[] = []
  function flush() {
    if (paragraph.length) chunks.push({ text: paragraph.join('\n'), locator: { page, section } })
    paragraph = []
  }
  for (const line of lines) {
    const match = line.trim().match(bodyHeading) ?? (article ? line.trim().match(articleSection) : null)
    if (match) {
      flush()
      section = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase()
      const following = line
        .trim()
        .slice(match[0].length)
        .replace(/^\s*[-:.\u2014]\s*/, '')
        .trim()
      if (following) paragraph.push(following)
    } else if (line.trim()) paragraph.push(line)
    else flush()
  }
  flush()
  return { chunks, done: end >= 0, section }
}
