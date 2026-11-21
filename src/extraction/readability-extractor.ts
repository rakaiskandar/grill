import { Readability } from '@mozilla/readability'
import { htmlMetadata } from './metadata-parser'
import type { RawDocument } from './types'

function preserveMath(doc: Document) {
  for (const node of doc.querySelectorAll('.katex, .MathJax, mjx-container, math, script[type^="math/tex"]')) {
    if (!doc.documentElement.contains(node)) continue
    const script = node.nextElementSibling
    const paired = script?.matches('script[type^="math/tex"]') ? script : null
    const latex = paired?.textContent || node.querySelector('annotation[encoding="application/x-tex"]')?.textContent
      || node.getAttribute('alttext') || node.querySelector('[alttext]')?.getAttribute('alttext')
      || node.getAttribute('aria-label') || node.textContent
    paired?.remove()
    node.replaceWith(doc.createTextNode(latex || ''))
  }
}

export function extractPage(doc: Document, url = doc.URL): RawDocument {
  const metadata = htmlMetadata(doc, url)
  const copy = doc.cloneNode(true) as Document
  // Readability copies attributes when it replaces article elements.
  for (const element of copy.querySelectorAll('*')) {
    for (const name of element.getAttributeNames()) {
      if (/^on/i.test(name)) element.removeAttribute(name)
    }
  }
  preserveMath(copy)
  const article = new Readability(copy, { serializer: node => node as HTMLElement }).parse()
  const body = article?.content ?? copy.body
  body.querySelectorAll('script, style, nav, footer').forEach(node => node.remove())
  const blocks = [...body.querySelectorAll('p,h1,h2,h3,h4,li,pre,blockquote')]
    .filter(node => !node.querySelector('p,h1,h2,h3,h4,li,pre,blockquote'))
  const chunks = (blocks.length ? blocks : [body]).map(node => node.textContent?.trim() || '').filter(Boolean)
    .map((text, i) => ({ text, locator: { paragraph: i + 1 } }))
  return { metadata, chunks }
}

export function extractSelection(doc: Document) {
  const selection = doc.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return null
  const node = selection.getRangeAt(0).startContainer
  const element = node.nodeType === 1 ? node as Element : node.parentElement
  return { text: selection.toString(), context: element?.closest('p,li,section,article')?.textContent || selection.toString(),
    metadata: htmlMetadata(doc, doc.URL) }
}
