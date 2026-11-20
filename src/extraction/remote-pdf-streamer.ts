import { arxivId } from './metadata-parser'
import { extractPdf, hasPdfHeader } from './pdf-worker-bridge'
import { extractPage } from './readability-extractor'
import type { RawDocument } from './types'

async function streamPdf(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return null
  const header = new Uint8Array(5)
  let length = 0
  const parts: Uint8Array[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (length < 5) header.set(value.subarray(0, 5 - length), length)
      length += value.length
      if (length >= 5 && !hasPdfHeader(header)) { await reader.cancel(); return null }
      parts.push(value)
    }
  } finally { reader.releaseLock() }
  if (length < 5) return null
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of parts) { bytes.set(part, offset); offset += part.length }
  return bytes
}

async function arxivHtml(id: string) {
  const url = 'https://arxiv.org/html/' + id
  const response = await fetch(url)
  if (!response.ok) return null
  const dom = new DOMParser().parseFromString(await response.text(), 'text/html')
  return dom.querySelector('article.ltx_document, .ltx_section') ? extractPage(dom, url) : null
}

export async function extractRemotePdf(url: string, captureTab: () => Promise<RawDocument | null>) {
  try {
    const id = arxivId(url)
    const html = id && await arxivHtml(id).catch(() => null)
    if (html && html.chunks.length) return { document: html, showFileDrop: false }
    const pdfUrl = id ? 'https://arxiv.org/pdf/' + id : url
    const response = await fetch(pdfUrl, { credentials: 'include' })
    if (response.ok) {
      const bytes = await streamPdf(response)
      if (bytes) return { document: await extractPdf(bytes, url, url), showFileDrop: false }
    } else await response.body?.cancel()
  } catch { /* Network failures and inaccessible PDFs use the visible tab. */ }
  return { document: await captureTab().catch(() => null), showFileDrop: true }
}
