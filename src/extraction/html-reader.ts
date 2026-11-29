import { normalizeText } from './chunker'
import { htmlTags, type HtmlReaderBlock, type HtmlReaderCapture, type ReaderElement, type SourcePassage } from './types'

const blockTags = new Set('p h1 h2 h3 h4 h5 h6 ul ol blockquote pre table dl'.split(' '))
const tags = new Set<string>(htmlTags)
const aliases: Record<string, ReaderElement['tag']> = { b: 'strong', i: 'em', del: 's', tt: 'code' }
const outlineHeading = /^h[1-6]$/
const bibliography = /^(?:notes|references|citations|bibliography|works cited|further reading|external links)$/i
const CAPTURE_LIMIT = 512 * 1024

export const readerChrome = [
  'nav', 'aside:not(.infobox)', 'footer', 'script', 'style', 'noscript', 'template',
  '[role="navigation"]', '[role="complementary"]:not(.infobox)', '.navbar', '.sidebar',
  '.toc', '#toc', '.table-of-contents', 'button:not(.method)', '[role="button"]:not(.method)',
  '.mw-editsection', '.navbox', '.vertical-navbox', '.mw-indicators', '.hatnote',
  '.headerlink', '.anchor-link', '.permalink', '.pilcrow', '.collapse-button', 'a[aria-label="Permalink"]',
  'a.self-link:not(.method)',
].join(',')

export const articleChrome = [
  '.related-stories', '.related-content', '.related-articles', '.related-links', '.RelatedStories',
  '[class*="RelatedStory"]', '[class*="RelatedContent"]', '[data-component*="related"]',
  '[data-testid*="related"]', '[aria-label="Related stories" i]', '.ad', '.advertisement',
  '[data-ad-slot]', '[data-testid*="ad-slot"]', '.share-tools', '.social-share', '[class*="ShareBar"]',
  '.comments', '#comments', '.pullquote', '.pull-quote', '.image-gallery', '[class*="Carousel"]',
  '[class*="Gallery"]', '[data-component="share"]', '[data-gu-name="share"]',
].join(',')

function integer(node: Element, attribute: string, min: number, max: number) {
  const value = node.getAttribute(attribute)
  if (value == null || !/^-?\d+$/.test(value.trim())) return undefined
  const number = Number(value)
  return number >= min && number <= max ? number : undefined
}

export function readerLink(raw: string, base: string) {
  if (!raw.trim() || !URL.canParse(raw, base)) return undefined
  const url = new URL(raw, base)
  return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
}

function serialize(node: Element, url: string, depth = 0): ReaderElement | undefined {
  if (depth === 48) return undefined
  const name = node.localName
  const tag = aliases[name] ?? (tags.has(name) ? name as ReaderElement['tag'] : undefined)
  if (!tag) return undefined
  if (tag === 'pre') {
    const code = node.querySelector('code') ?? node
    const language = [...code.classList, ...node.classList]
      .map(value => /^(?:language|lang)-([\w+-]+)$/.exec(value)?.[1]).find(Boolean)
    return { tag, children: [(code.textContent ?? '').replace(/\r\n?/g, '\n')], language }
  }
  const children = [...node.childNodes].flatMap(child => inlineOrBlock(child, url, depth + 1))
  const element: ReaderElement = { tag, children }
  if (tag === 'a') element.href = readerLink(node.getAttribute('href') ?? '', url)
  if (tag === 'ol') {
    element.start = integer(node, 'start', -1_000_000, 1_000_000)
    if (node.hasAttribute('reversed')) element.reversed = true
  }
  if (tag === 'li') element.value = integer(node, 'value', -1_000_000, 1_000_000)
  if (tag === 'td' || tag === 'th') {
    element.colSpan = integer(node, 'colspan', 1, 1000)
    element.rowSpan = integer(node, 'rowspan', 0, 65_534)
    const scope = node.getAttribute('scope')
    if (scope === 'row' || scope === 'col' || scope === 'rowgroup' || scope === 'colgroup')
      element.scope = scope
  }
  return element
}

function inlineOrBlock(node: Node, url: string, depth: number): (ReaderElement | string)[] {
  if (depth >= 48) return []
  if (node.nodeType === Node.TEXT_NODE) return [node.nodeValue ?? '']
  if (node.nodeType !== Node.ELEMENT_NODE) return []
  const element = node as Element
  const serialized = serialize(element, url, depth)
  if (serialized) return element.matches('.method,.http-method') ? [serialized, ' '] : [serialized]
  const children = [...element.childNodes].flatMap(child => inlineOrBlock(child, url, depth + 1))
  if (element.matches('.method,.http-method')) return [...children, ' ']
  if (element.matches('div,section,article,header,figure,figcaption')) {
    const lineBreak: ReaderElement = { tag: 'br', children: [] }
    return [
      ...(element.previousSibling ? [lineBreak] : []),
      ...children,
      ...(element.nextSibling ? [lineBreak] : []),
    ]
  }
  return children
}

export function readerText(element: ReaderElement): string {
  if (element.tag === 'br') return '\n'
  return element.children.map(child => typeof child === 'string' ? child : readerText(child)).join('')
}

function evidence(element: ReaderElement): string {
  if (element.tag === 'pre') {
    const code = readerText(element).trimEnd()
    let length = 3
    for (const [run] of code.matchAll(/~+/g)) length = Math.max(length, run.length + 1)
    const fence = '~'.repeat(length)
    return fence + (element.language ?? '') + '\n' + code + '\n' + fence
  }
  const elements = (parent: ReaderElement) => parent.children.filter(child => typeof child !== 'string')
  if (element.tag === 'table') {
    const rows = elements(element).flatMap(node => node.tag === 'tr' ? [node] : elements(node))
      .filter(row => row.tag === 'tr')
      .map(row => elements(row).map(cell => readerText(cell).trim().replace(/\s+/g, ' ').replaceAll('|', '\\|')))
    if (!rows.length) return readerText(element).trim()
    const width = Math.max(...rows.map(row => row.length))
    rows.splice(1, 0, Array<string>(width).fill('---'))
    return rows.map(row => '| ' + Array.from({ length: width }, (_, col) => row[col] ?? '').join(' | ') + ' |').join('\n')
  }
  if (element.tag === 'ol' || element.tag === 'ul') {
    const items = elements(element).filter(node => node.tag === 'li')
    const step = element.reversed ? -1 : 1
    let ordinal = element.start ?? (element.reversed ? items.length : 1)
    return items.map(item => {
      ordinal = item.value ?? ordinal
      const prefix = element.tag === 'ol' ? `${ordinal}. ` : '- '
      ordinal += step
      const lines = item.children.map(child => typeof child === 'string' ? child :
        child.tag === 'ul' || child.tag === 'ol' ? '\n' + evidence(child).replace(/^/gm, '  ') : readerText(child))
      return prefix + lines.join('').trim()
    }).join('\n')
  }
  return readerText(element).trim().replace(/[\t\f\r ]+/g, ' ')
}

function findAnchor(node: Element, enclosing?: string) {
  return node.id || node.getAttribute('name') || enclosing || undefined
}

export function captureReader(
  root: Element,
  url: string,
  header: Omit<HtmlReaderCapture, 'version' | 'blocks' | 'truncated'>,
) {
  const reader: HtmlReaderCapture = { version: 1, ...header, blocks: [] }
  const chunks: SourcePassage[] = []
  const encoder = new TextEncoder()
  let size = encoder.encode(JSON.stringify({ ...reader, truncated: true })).length
  let section: string | undefined
  let referenceLevel = 0

  function append(element: ReaderElement, anchor?: string, facts = false) {
    const text = readerText(element).trim()
    if (!text) return
    const heading = outlineHeading.test(element.tag)
    if (heading && normalizeText(text) === normalizeText(header.headline ?? '')) return
    if (heading && !facts) {
      const level = Number(element.tag[1])
      if (referenceLevel >= level) referenceLevel = 0
      if (bibliography.test(text)) referenceLevel = level
      if (!referenceLevel) section = text
    }
    const block: HtmlReaderBlock = { id: `block-${reader.blocks.length + 1}`, anchor, element }
    if (facts) block.supplemental = 'facts'
    else if (referenceLevel) block.supplemental = 'references'
    size += encoder.encode(JSON.stringify(block)).length + Number(reader.blocks.length > 0)
    if (size > CAPTURE_LIMIT) {
      reader.truncated = true
      return
    }
    reader.blocks.push(block)
    if (heading || block.supplemental) return
    const passage = evidence(element)
    if (passage) chunks.push({ text: passage, locator: { paragraph: chunks.length + 1, section }, blockIds: [block.id] })
  }

  function walk(container: Element, enclosing?: string, depth = 0) {
    if (depth >= 48) return
    let inline: (ReaderElement | string)[] = []
    let anchor = enclosing
    function flush() {
      if (!inline.length) return
      const before = reader.blocks.length
      append({ tag: 'p', children: inline }, anchor)
      if (reader.blocks.length > before) anchor = undefined
      inline = []
    }
    for (const child of container.childNodes) {
      if (reader.truncated) return
      if (child.nodeType === Node.ELEMENT_NODE) {
        const node = child as Element
        if (blockTags.has(node.localName) || node.matches('.infobox')) {
          flush()
          const element = serialize(node, url)
          if (element) append(element, findAnchor(node, anchor), node.matches('.infobox'))
          else if (node.matches('.infobox')) {
            const table = node.querySelector('table')
            const facts = table && serialize(table, url)
            if (facts) append(facts, findAnchor(node, anchor), true)
            else append({ tag: 'p', children: inlineOrBlock(node, url, 0) }, findAnchor(node, anchor), true)
          }
          anchor = undefined
          continue
        }
        if (node.matches('div,section,article,main,header,figure,figcaption') ||
            node.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,blockquote,pre,table,dl')) {
          flush()
          const before = reader.blocks.length
          walk(node, findAnchor(node, anchor), depth + 1)
          if (reader.blocks.length > before) anchor = undefined
          continue
        }
        if (!node.textContent?.trim() && (node.id || node.getAttribute('name'))) {
          flush()
          anchor = findAnchor(node, anchor)
          continue
        }
      }
      inline.push(...inlineOrBlock(child, url, 0))
    }
    if (!reader.truncated) flush()
  }

  if (size <= CAPTURE_LIMIT) walk(root, findAnchor(root))
  else reader.truncated = true
  return { reader, chunks }
}
