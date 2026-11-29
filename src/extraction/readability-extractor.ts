import { Readability } from '@mozilla/readability'
import { normalizeText } from './chunker'
import { articleChrome, captureReader, readerChrome } from './html-reader'
import { clipsText, elementHidden, explicitPreview, findGate, isRendered } from './html-visibility'
import { htmlMetadata, htmlPageMetadata } from './metadata-parser'
import type { HtmlReaderCapture, RawDocument } from './types'

const articleRoot = 'article, [itemprop="articleBody"], main, [role="main"]'
const bylineSelector = '[rel~="author"], [itemprop="author"], .byline, [class*="Byline"], [data-testid="byline"]'
const standfirstSelector = '[itemprop="description"], .standfirst, .article-subtitle, .article-dek, [data-testid="standfirst"], [data-gu-name="standfirst"]'
const dateSelector = 'time[itemprop="datePublished"], [itemprop="datePublished"]:not(meta), time, .article-date, [class*="Timestamp"]'
const safeAttributes = /^(?:id|class|name|href|role|itemprop|scope|start|reversed|value|colspan|rowspan|datetime|lang|dir|alttext|encoding|type|data-[\w-]+|aria-[\w-]+)$/i

function preserveMath(doc: Document) {
  for (const node of doc.querySelectorAll(
    '.katex, .MathJax, mjx-container, math, script[type^="math/tex"]',
  )) {
    if (!doc.documentElement.contains(node)) continue
    const script = node.nextElementSibling
    const paired = script?.matches('script[type^="math/tex"]') ? script : null
    const latex =
      paired?.textContent ||
      node.querySelector('annotation[encoding="application/x-tex"]')?.textContent ||
      node.getAttribute('alttext') ||
      node.querySelector('[alttext]')?.getAttribute('alttext') ||
      node.getAttribute('aria-label') ||
      node.textContent
    paired?.remove()
    node.replaceWith(doc.createTextNode(latex || ''))
  }
}

function inertCopy(doc: Document, gate?: Element, gateRegion?: Element, preview?: Element, checkClipping = false) {
  const copy = doc.implementation.createHTMLDocument('')
  let clipped = false
  function transfer(node: Node, depth = 0): Node | null {
    if (depth >= 128 || (gate && !preview && (node.compareDocumentPosition(gate) & Node.DOCUMENT_POSITION_PRECEDING)))
      return null
    if (node.nodeType === 3) return copy.createTextNode(node.nodeValue ?? '')
    if (node.nodeType !== 1) return null
    const element = node as Element
    if (
      element === gate || element.matches('iframe,frame,object,embed,link,style,template,svg,canvas,audio,video') ||
      element.matches('script:not([type^="math/tex"])') ||
      (element.parentElement?.matches('details:not([open])') && !element.matches('summary')) ||
      (elementHidden(element) && !element.matches('script[type^="math/tex"],annotation[encoding="application/x-tex"]'))
    )
      return null
    if (checkClipping && element !== doc.documentElement && element !== doc.body && clipsText(element)) {
      if (element.matches('p,blockquote') || element.querySelector('p,blockquote')) clipped = true
      return null
    }
    const clean = copy.createElementNS(element.namespaceURI, element.localName)
    for (const name of element.getAttributeNames()) {
      const value = element.getAttribute(name) ?? ''
      if (!safeAttributes.test(name) || /^\s*javascript:/i.test(value)) continue
      clean.setAttribute(name, value)
    }
    if (element === preview) clean.setAttribute('data-grill-preview', '')
    if (element === gateRegion) clean.setAttribute('data-grill-gate-region', '')
    for (const child of element.childNodes) {
      if (element.matches('details:not([open])') && !(child instanceof Element && child.matches('summary')))
        continue
      const safe = transfer(child, depth + 1)
      if (safe) clean.appendChild(safe)
    }
    return clean
  }
  const root = transfer(doc.documentElement)
  if (root) {
    copy.removeChild(copy.documentElement)
    copy.appendChild(root)
  }
  return { copy, clipped }
}

function proseLength(root: Element) {
  return [...root.querySelectorAll('p,blockquote')].reduce((total, paragraph) => {
    if (paragraph.closest(articleChrome) || paragraph.querySelector('p')) return total
    const text = (paragraph.textContent ?? '').trim()
    const linkLength = [...paragraph.querySelectorAll('a')].reduce((size, a) => size + (a.textContent?.length ?? 0), 0)
    return total + (text.length >= 18 && /\s/.test(text) && linkLength < text.length * 0.7 ? text.length : 0)
  }, 0)
}

function legacyDocs(body: Element) {
  if (body.querySelectorAll('pre').length < 2 && body.querySelectorAll('.method,.http-method').length < 2)
    return null
  const candidates = body.querySelectorAll('main, .content, #content, .documentation, [role="main"]')
  return [...candidates].find(node => node.querySelectorAll('h1,h2,h3,h4').length >= 3 &&
    !!node.querySelector('pre,.method,.http-method')) ?? null
}

function isNewsIndex(body: Element, homepage: boolean, news: boolean) {
  if (news) return false
  const main = body.querySelector('main,[role="main"]') ?? body
  const cards = [...main.querySelectorAll('article')].filter(node => !node.parentElement?.closest('article'))
  const headlines = main.querySelectorAll('h2 a,h3 a,h4 a,a > h2,a > h3,a > h4').length
  return cards.length >= 3 && cards.every(card => proseLength(card) < 250) ||
    homepage && headlines >= 3 && !cards.some(card => proseLength(card) >= 250)
}

function articleHeader(body: Element, isNews: boolean): Omit<HtmlReaderCapture, 'version' | 'blocks'> {
  const clean = (node: Element | null) => (node?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 500) || undefined
  const headline = clean(body.querySelector('h1'))
  if (!isNews) return { headline }
  const bylines = [...body.querySelectorAll(bylineSelector)]
    .filter(node => !node.parentElement?.closest(bylineSelector) && !node.closest('p:not(.byline,[itemprop="author"])'))
  const byline = bylines.map(clean).filter(Boolean).filter((name, index, all) => all.indexOf(name) === index).join(', ') || undefined
  const standfirst = body.querySelector(standfirstSelector)
  const date = body.querySelector(dateSelector)
  const dateText = clean(date)
  const datetime = date?.getAttribute('datetime')?.slice(0, 64)
  const standfirstText = clean(standfirst)
  const headingText = normalizeText(headline ?? '')
  for (const candidate of body.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    if (headingText && normalizeText(clean(candidate) ?? '') === headingText) candidate.remove()
  }
  bylines.forEach(node => node.remove())
  standfirst?.remove()
  date?.remove()
  return { headline, byline: byline?.slice(0, 500), standfirst: standfirstText, published: dateText ? { label: dateText, datetime } : undefined }
}

export function extractPage(doc: Document, url = doc.URL): RawDocument {
  const pageMetadata = htmlPageMetadata(doc, url)
  const { metadata, restricted, homepage } = pageMetadata
  const news = pageMetadata.news || [...doc.querySelectorAll('article')].some(node =>
    !!node.querySelector('h1') && !!node.querySelector(bylineSelector) && !!node.querySelector(dateSelector))
  const unavailable: RawDocument = { metadata, chunks: [], captureIssue: 'article-unavailable' }
  const gate = findGate(doc)
  const gateRegion = gate?.closest(articleRoot) ?? undefined
  if (gate?.closest('dialog,[role="dialog"],[role="alertdialog"],[aria-modal="true"]')) return unavailable
  const previews = gate && [...(gateRegion ?? doc).querySelectorAll(explicitPreview)]
    .filter(node => isRendered(node) && !node.contains(gate) && !gate.contains(node))
  const preview = previews && previews.length === 1 ? previews[0] : undefined
  if (gate && !preview && (!gateRegion || gateRegion === gate)) return unavailable
  const { copy, clipped } = inertCopy(doc, gate, gateRegion, preview, !!gate || news || restricted)
  if (!copy.body) return news || restricted || gate ? unavailable : { metadata, chunks: [] }
  preserveMath(copy)
  copy.querySelectorAll(readerChrome).forEach(node => node.remove())
  if (news || restricted || gate) copy.querySelectorAll(articleChrome).forEach(node => node.remove())
  if (isNewsIndex(copy.body, homepage, news)) return { metadata, chunks: [], captureIssue: 'article-index' }
  const academic = copy.querySelector('article.ltx_document, .ltx_document')
  academic
    ?.querySelectorAll(
      '.ltx_authors, .ltx_title_document, .ltx_bibliography, .ltx_acknowledgements, .ltx_role_affiliation, .ltx_role_address, .ltx_role_email, .ltx_note, .ltx_page_navbar',
    )
    .forEach(node => node.remove())
  const main = copy.querySelector('main,[role="main"]')
  const docs =
    academic ??
    copy.querySelector('.mw-parser-output, .markdown-body, .theme-doc-markdown, [data-docs-content]') ??
    (!news && !gate ? legacyDocs(copy.body) : null)
  const semanticArticle = [...copy.querySelectorAll('article, [itemprop="articleBody"]')]
    .find(node => proseLength(node) >= 65 || !!(news && proseLength(node)))
  const selected = copy.querySelector('[data-grill-preview]') ??
    copy.querySelector('[data-grill-gate-region]') ?? docs ?? semanticArticle
  const article = selected ? null : new Readability(copy.cloneNode(true) as Document, {
    serializer: node => node as HTMLElement,
  }).parse()
  const body = selected ?? article?.content ?? main ?? copy.querySelector('article') ?? copy.body
  const isNews = news || !!body.querySelector('h1') && !!body.querySelector(`${bylineSelector},${dateSelector}`)
  const partial = !!gate || clipped && restricted
  if (partial) {
    const paragraphs = [...body.querySelectorAll('p,blockquote')].filter(node => !node.querySelector('p'))
    if (!proseLength(body) || (!preview && (paragraphs.length > 3 || (body.textContent ?? '').trim().split(/\s+/).length > 220)))
      return unavailable
  }
  if (isNews && !proseLength(body)) return unavailable
  if (isNews) body.querySelectorAll(articleChrome).forEach(node => node.remove())
  const header = articleHeader(body, isNews)
  header.headline ??= copy.querySelector('h1')?.textContent?.trim().slice(0, 500) || metadata.title.slice(0, 500)
  if (partial) header.preview = true
  const { reader, chunks } = captureReader(body, url, header)
  if (partial && !chunks.length) return unavailable
  return { metadata, chunks, htmlReader: reader }
}

export function waitForPageText(doc: Document, timeout = 600) {
  const ready = () => (doc.body?.innerText ?? doc.body?.textContent ?? '').trim().length >= 200
  if (ready()) return Promise.resolve()
  return new Promise<void>(resolve => {
    const finish = () => {
      observer.disconnect()
      clearTimeout(timer)
      resolve()
    }
    const observer = new MutationObserver(() => {
      if (ready()) finish()
    })
    const timer = setTimeout(finish, timeout)
    observer.observe(doc.documentElement, { childList: true, characterData: true, subtree: true })
  })
}

export function extractSelection(doc: Document) {
  const selection = doc.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const node = selection.getRangeAt(0).startContainer
  const element = node.nodeType === 1 ? (node as Element) : node.parentElement
  return {
    text: selection.toString(),
    context: element?.closest('p,li,section,article')?.textContent || selection.toString(),
    metadata: htmlMetadata(doc, doc.URL),
  }
}
