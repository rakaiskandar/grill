import { createElement, useEffect, useRef, type ReactNode } from 'react'
import { normalizeText } from '../extraction/chunker'
import { htmlTags, type GroundedCitation, type HtmlReaderCapture, type ReaderElement } from '../extraction/types'
import type { StoredDocument } from '../storage/db'

const allowedTags = new Set<string>(htmlTags)
const headingTag = /^h[1-6]$/

function samePageFragment(href: string, sourceUrl: string) {
  const target = new URL(href)
  const source = new URL(sourceUrl)
  let fragment = target.hash.slice(1)
  target.hash = source.hash = ''
  if (!fragment || source.href !== target.href) return undefined
  try { fragment = decodeURIComponent(fragment) } catch { /* Keep a literal source ID. */ }
  return fragment
}

export function HtmlSourceArticle({ source, reader, selected, matches, zoom, navigationKey }: {
  source: StoredDocument
  reader: HtmlReaderCapture
  selected?: GroundedCitation
  matches: GroundedCitation[]
  zoom: number
  navigationKey?: number
}) {
  const article = useRef<HTMLElement>(null)
  const current = new Set<string>()
  const matched = new Set<string>()
  const byText = new Map(source.chunks.map(chunk => [normalizeText(chunk.text), chunk.blockIds]))
  for (const match of matches) {
    if (match.documentId !== source.id) continue
    byText.get(normalizeText(match.text))?.forEach(id => matched.add(id))
  }
  if (selected?.documentId === source.id)
    byText.get(normalizeText(selected.text))?.forEach(id => current.add(id))
  const firstActive = current.values().next().value

  function jumpTo(id: string, focus = false) {
    const block = article.current?.querySelector<HTMLElement>(`[data-reader-block="${id}"]`)
    if (!block) return
    block.scrollIntoView({ block: 'nearest' })
    if (focus) block.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (firstActive) jumpTo(firstActive)
  }, [firstActive, source, navigationKey])

  const anchors = new Map<string, string>()
  const headings = reader.blocks.filter(block => headingTag.test(block.element.tag) && !block.supplemental)
  const firstLevel = headings.reduce((level, block) => Math.min(level, Number(block.element.tag[1])), 6)
  for (const block of reader.blocks) if (block.anchor && !anchors.has(block.anchor)) anchors.set(block.anchor, block.id)

  function render(element: ReaderElement | string, key?: number, outline = false): ReactNode {
    if (typeof element === 'string') return element
    const { tag } = element
    if (!allowedTags.has(tag)) return null
    const children = element.children.map((child, index) => render(child, index, outline))
    if (tag === 'br') return <br key={key} />
    if (tag === 'a') {
      const href = element.href
      if (outline || !href || !URL.canParse(href) || !/^https?:$/.test(new URL(href).protocol))
        return <span key={key}>{children}</span>
      const fragment = samePageFragment(href, source.sourceUrl)
      const id = fragment ? anchors.get(fragment) : undefined
      return <a key={key} href={href} target={id ? undefined : '_blank'} rel="noreferrer"
        onClick={id ? event => { event.preventDefault(); jumpTo(id, true) } : undefined}>{children}</a>
    }
    if (tag === 'pre') return <pre key={key} tabIndex={0}><code className={element.language ? 'language-' + element.language : undefined}>{children}</code></pre>
    if (tag === 'table') return <div key={key} className="reader-table-scroll" tabIndex={0} role="region" aria-label="Table"><table>{children}</table></div>
    const attributes = { key, start: element.start, reversed: element.reversed, value: element.value,
      colSpan: element.colSpan, rowSpan: element.rowSpan, scope: element.scope }
    return createElement(tag, attributes, ['thead', 'tbody', 'tfoot', 'tr'].includes(tag) ?
      children.filter(child => typeof child !== 'string' || child.trim()) : children)
  }

  return (
    <article ref={article} className="reader-article structured-reader" style={{ fontSize: zoom / 100 + 'em' }}>
      {(reader.preview || reader.truncated) && (
        <p className="reader-capture-status" role="status">
          {[reader.preview && 'Article preview', reader.truncated && 'Capture shortened'].filter(Boolean).join(' · ')}
        </p>
      )}
      {(reader.standfirst || reader.byline || reader.published) && (
        <header className="reader-article-meta">
          {reader.standfirst && <p>{reader.standfirst}</p>}
          {(reader.byline || reader.published) && (
            <p>
              {reader.byline}
              {reader.byline && reader.published && ' · '}
              {reader.published && <time dateTime={reader.published.datetime}>{reader.published.label}</time>}
            </p>
          )}
        </header>
      )}
      {headings.length > 0 && (
        <details className="reader-contents" key={source.id}>
          <summary>Contents</summary>
          <nav aria-label="Article contents">
            <ul>
              {headings.map(block => (
                <li key={block.id} data-top-level={Number(block.element.tag[1]) === firstLevel}
                  style={{ paddingInlineStart: `${(Number(block.element.tag[1]) - firstLevel) * 0.8}em` }}>
                  <button type="button" onClick={() => jumpTo(block.id, true)}>
                    {block.element.children.map((child, index) => render(child, index, true))}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </details>
      )}
      {reader.blocks.map(block => {
        const props = { 'data-reader-block': block.id, tabIndex: -1 }
        const content = render(block.element)
        return block.supplemental === 'facts'
          ? <details key={block.id} className="reader-facts" {...props}><summary>Quick facts</summary>{content}</details>
          : <div key={block.id} {...props} className={current.has(block.id) ? 'active-passage' : matched.has(block.id) ? 'matched-passage' : undefined}>{content}</div>
      })}
    </article>
  )
}
