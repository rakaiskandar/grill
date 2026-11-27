import { arxivId } from './metadata-parser'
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
    if (bytes) return await extractPdf(bytes, url, pdfUrl)
  } catch {
    /* Unavailable PDFs fall back to visible content. */
  }
  // A readable active page can still provide evidence when its PDF request fails.
  return captureTab().catch(() => null)
}
