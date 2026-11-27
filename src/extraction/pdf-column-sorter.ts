import type { BoundingBoxItem } from './types'

type Row = BoundingBoxItem[]

function rowsOf(items: BoundingBoxItem[]) {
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
  const rows = rowsOf(items)
  if (!rows.length) return []
  const left = Math.min(...items.map(item => item.x))
  const right = Math.max(...items.map(item => item.x + item.width))
  // Score vertical cuts by the number of occupied rows on both sides.
  // Penalize cuts through text and restrict the search to the middle of the page.
  let gutter: number | undefined
  let best = 0
  for (let percent = 50; percent >= 25; percent--) {
    for (const fraction of [percent / 100, 1 - percent / 100]) {
      const x = left + (right - left) * fraction
      let before = 0,
        after = 0,
        crossing = 0
      let nearestLeft = left,
        nearestRight = right
      for (const row of rows) {
        if (row.some(item => item.x < x && item.x + item.width > x)) {
          crossing++
          continue
        }
        const l = row.filter(item => item.x + item.width <= x)
        const r = row.filter(item => item.x >= x)
        if (l.length) {
          before++
          nearestLeft = Math.max(nearestLeft, ...l.map(item => item.x + item.width))
        }
        if (r.length) {
          after++
          nearestRight = Math.min(nearestRight, r[0].x)
        }
      }
      const gap = nearestRight - nearestLeft
      const support = Math.min(before, after)
      const score = support - crossing + gap / (right - left)
      if (support >= 2 && gap >= (right - left) * 0.035 && score > best) {
        best = score
        gutter = x
      }
    }
  }
  const lines: Row[] = [],
    deferred: Row[] = []

  for (const row of rows) {
    const cut = gutter
    if (cut === undefined || row.some(item => item.x < cut && item.x + item.width > cut)) {
      lines.push(...deferred.splice(0), row)
    } else {
      const first = row.filter(item => item.x < cut)
      const second = row.filter(item => item.x >= cut)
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

const bodyHeading = /^(?:\d+(?:\.\d+)*[.)]?\s+)?(abstract|introduction)\b/i
const endHeading =
  /^(?:\d+(?:\.\d+)*[.)]?\s+)?(?:references|bibliography|works cited|acknowledg(?:e)?ments?|appendix)\b/i

export function pdfBodyPage(text: string, page: number, previousSection?: string) {
  let lines = text.split('\n')
  if (page === 1) {
    const start = lines.findIndex(line => bodyHeading.test(line.trim()))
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
    const match = line.trim().match(bodyHeading)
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
