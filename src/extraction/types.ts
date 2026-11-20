export interface Paper {
  id: string
  title: string
  authors: string[]
  sourceUrl: string
  doi?: string
  year?: string
  arxivId?: string
  fileHash?: string
}

export interface ExtractedQuote {
  text: string
  locator: { page?: number; paragraph?: number; section?: string }
}

export interface RawDocument {
  metadata: Paper
  chunks: ExtractedQuote[]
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
  createdAt: string
}

export interface BoundingBoxItem {
  str: string
  x: number
  y: number
  width: number
  height: number
}
