import { arxivId, htmlMetadata } from './metadata-parser'
import { extractPdf, hasPdfHeader } from './pdf-worker-bridge'
import type { RawDocument } from './types'

export async function fetchPdf(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { credentials: 'include', signal })
  if (!response.ok) {
    await response.body?.cancel()
    return null
  }
  // Chrome file URLs may have no streaming response body.
  const reader = response.body?.getReader()
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    return hasPdfHeader(bytes) ? bytes : null
  }
  const header = new Uint8Array(5)
  let length = 0
  const parts: Uint8Array[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (length < 5) {
        // The signature may arrive in several chunks; reject HTML before buffering it.
        header.set(value.subarray(0, 5 - length), length)
        if (length + value.length >= 5 && !hasPdfHeader(header)) {
          await reader.cancel()
          return null
        }
      }
      length += value.length
      parts.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (length < 5) return null
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  return bytes
}

export async function extractRemotePdf(url: string, captureTab: () => Promise<RawDocument | null>) {
  try {
    const id = arxivId(url)
    // Other hosts use the supplied PDF URL directly; only arXiv needs URL rewriting.
    const pdfUrl = id ? 'https://arxiv.org/pdf/' + id : url
    const bytes = await fetchPdf(pdfUrl)
    if (bytes) {
      const doc = await extractPdf(bytes, url, pdfUrl)
      if (id) {
        try {
          const response = await fetch('https://arxiv.org/abs/' + id, {
            signal: AbortSignal.timeout(5000),
          })
          if (response.ok) {
            const landing = new DOMParser().parseFromString(await response.text(), 'text/html')
            if (landing.querySelector('meta[name="citation_title"], .authors a')) {
              const metadata = htmlMetadata(landing, url)
              if (!metadata.organization && metadata.authors.length)
                doc.metadata.authors = metadata.authors
              if (metadata.title !== url) doc.metadata.title = metadata.title
              doc.metadata.year ??= metadata.year
              doc.metadata.doi ??= metadata.doi
            }
          }
        } catch {
          /* Keep the parsed PDF when optional metadata is unavailable. */
        }
      }
      return doc
    }
  } catch {
    /* Unavailable PDFs fall back to visible content. */
  }
  // A readable active page can still provide evidence when its PDF request fails.
  return captureTab().catch(() => null)
}
