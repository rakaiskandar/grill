import { Readability } from '@mozilla/readability'
import { htmlMetadata } from './metadata-parser'
import type { ExtractedQuote, RawDocument } from './types'

const chromeElements =
  'nav, aside, footer, script, style, noscript, [role="navigation"], [role="complementary"], .navbar, .sidebar, .toc, #toc, .table-of-contents, button, [role="button"]'
const blockSelector = 'p,h1,h2,h3,h4,li,pre,blockquote,table'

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

function blockText(node: Element) {
  if (node.tagName === 'PRE') {
    const code = node.querySelector('code') ?? node
    const language = [...code.classList, ...node.classList].find(name =>
      /^(language|lang)-[\w+-]+$/.test(name),
    )
    const content = (code.textContent ?? '').trimEnd()
    const fence = '~'.repeat(
      Math.max(3, ...(content.match(/~+/g) ?? []).map(run => run.length + 1)),
    )
    return (
      fence + (language?.replace(/^(language|lang)-/, '') ?? '') + '\n' + content + '\n' + fence
    )
  }
  if (node.tagName === 'TABLE') {
    const rows = [...node.querySelectorAll('tr')].map(row =>
      [...row.querySelectorAll('th,td')].map(cell =>
        (cell.textContent ?? '').trim().replace(/\s+/g, ' ').replaceAll('|', '\\|'),
      ),
    )
    if (!rows.length) return ''
    const width = Math.max(...rows.map(row => row.length))
    rows.splice(1, 0, Array<string>(width).fill('---'))
    return rows
      .map(
        row => '| ' + Array.from({ length: width }, (_, col) => row[col] ?? '').join(' | ') + ' |',
      )
      .join('\n')
  }
  return node.textContent?.trim() ?? ''
}

function inertCopy(doc: Document) {
  const copy = doc.implementation.createHTMLDocument('')
  function transfer(node: Node): Node | null {
    if (node.nodeType === 3) return copy.createTextNode(node.nodeValue ?? '')
    if (node.nodeType !== 1) return null
    const element = node as Element
    if (
      element.matches('iframe,frame,object,embed,link,style') ||
      element.matches('script:not([type^="math/tex"])')
    )
      return null
    const clean = copy.createElementNS(element.namespaceURI, element.localName)
    for (const name of element.getAttributeNames()) {
      const value = element.getAttribute(name) ?? ''
      if (/^(on|src$|srcset$|style$)/i.test(name) || /^\s*javascript:/i.test(value)) continue
      clean.setAttribute(name, value)
    }
    for (const child of element.childNodes) {
      const safe = transfer(child)
      if (safe) clean.appendChild(safe)
    }
    return clean
  }
  const root = transfer(doc.documentElement)
  if (root) {
    copy.removeChild(copy.documentElement)
    copy.appendChild(root)
  }
  return copy
}

export function extractPage(doc: Document, url = doc.URL): RawDocument {
  const metadata = htmlMetadata(doc, url)
  const copy = inertCopy(doc)
  preserveMath(copy)
  copy.querySelectorAll(chromeElements).forEach(node => node.remove())
  const academic = copy.querySelector('article.ltx_document, .ltx_document')
  academic
    ?.querySelectorAll(
      '.ltx_authors, .ltx_title_document, .ltx_bibliography, .ltx_acknowledgements, .ltx_role_affiliation, .ltx_role_address, .ltx_role_email, .ltx_note, .ltx_page_navbar',
    )
    .forEach(node => node.remove())
  const main = copy.querySelector('main')
  const docs =
    academic ??
    copy.querySelector('main article, .markdown-body, .theme-doc-markdown, [data-docs-content]') ??
    (main?.querySelector('pre code') ? main : null)
  const article = docs
    ? null
    : new Readability(copy.cloneNode(true) as Document, {
        serializer: node => node as HTMLElement,
      }).parse()
  const body = docs ?? article?.content ?? main ?? copy.body
  const chunks: ExtractedQuote[] = []
  let section: string | undefined
  const push = (text: string) => {
    if (text) chunks.push({ text, locator: { paragraph: chunks.length + 1, section } })
  }
  for (const node of body.querySelectorAll(blockSelector)) {
    if (node.parentElement?.closest('pre,table')) continue
    if (/^H[1-4]$/.test(node.tagName)) section = blockText(node)
    else if (node.matches('pre,table') || !node.querySelector(blockSelector)) push(blockText(node))
  }
  if (!chunks.length) push(body.textContent?.trim() ?? '')
  return { metadata, chunks }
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
