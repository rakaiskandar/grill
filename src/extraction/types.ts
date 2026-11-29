export interface Paper {
  id: string
  title: string
  authors: string[]
  sourceUrl: string
  doi?: string
  year?: string
  arxivId?: string
  organization?: string
  documentHash?: string
}

export interface ExtractedQuote {
  text: string
  locator: { page?: number; paragraph?: number; section?: string }
}

export const htmlTags = [
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre',
  'table', 'caption', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd',
  'a', 'br', 'code', 'em', 'strong', 'sub', 'sup', 's', 'kbd', 'mark',
] as const

export interface ReaderElement {
  tag: (typeof htmlTags)[number]
  children: (ReaderElement | string)[]
  href?: string
  start?: number
  value?: number
  reversed?: boolean
  colSpan?: number
  rowSpan?: number
  scope?: 'row' | 'col' | 'rowgroup' | 'colgroup'
  language?: string
}

export interface HtmlReaderBlock {
  id: string
  anchor?: string
  element: ReaderElement
  supplemental?: 'facts' | 'references'
}

export interface HtmlReaderCapture {
  version: 1
  blocks: HtmlReaderBlock[]
  headline?: string
  standfirst?: string
  byline?: string
  published?: { label: string; datetime?: string }
  preview?: boolean
  truncated?: boolean
}

export type HtmlCaptureIssue = 'article-unavailable' | 'article-index'

export interface SourcePassage extends ExtractedQuote {
  blockIds?: string[]
}

export interface RawDocument {
  metadata: Paper
  chunks: SourcePassage[]
  htmlReader?: HtmlReaderCapture
  captureIssue?: HtmlCaptureIssue
  pdfUrl?: string
  pdfBytes?: Blob
}

export interface GroundedCitation extends ExtractedQuote {
  id: string
  documentId: string
  citationKey: string
  paperTitle: string
  authors: string[]
  doi?: string
  sourceUrl: string
  topics: string[]
  textHash?: string
  createdAt: string
}

export interface BoundingBoxItem {
  str: string
  x: number
  y: number
  width: number
  height: number
}
