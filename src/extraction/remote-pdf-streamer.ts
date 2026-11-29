import { arxivId, htmlMetadata } from './metadata-parser'
import { extractPdf, hasPdfHeader } from './pdf-worker-bridge'
import type { RawDocument } from './types'

export async function fetchPdf(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { credentials: 'include', signal })
  if (!response.ok) {
    await response.body?.cancel()
    const status = 'HTTP ' + response.status
    if (response.status === 401 || response.status === 403)
      throw new Error(
        'The source server denied PDF access (' +
          status +
          '). Download the PDF, open the local file in Chrome, and enable file URL access for Grill in extension settings.',
      )
    if (response.status === 429)
      throw new Error(
        'The source server is limiting PDF requests (' +
          status +
          '). Wait before retrying, or download the PDF and open it locally with file URL access enabled for Grill.',
      )
    throw new Error(
      'The PDF request failed (' + status + '). Try again later or open a downloaded copy.',
    )
  }

  // Chrome file URLs may have no streaming response body.
  const reader = response.body?.getReader()
  if (!reader) {
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (!hasPdfHeader(bytes))
      throw new Error(
        'The source did not return a valid PDF file. It may have returned an HTML access or verification page. Download the PDF and open it locally with file URL access enabled for Grill.',
      )
    return bytes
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
          throw new Error(
            'The source did not return a valid PDF file. It may have returned an HTML access or verification page. Download the PDF and open it locally with file URL access enabled for Grill.',
          )
        }
      }
      length += value.length
      parts.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  if (length < 5)
    throw new Error(
      'The PDF response was empty or incomplete. Try again or open a downloaded copy.',
    )
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    bytes.set(part, offset)
    offset += part.length
  }
  return bytes
}

export async function extractRemotePdf(url: string, captureTab: () => Promise<RawDocument | null>) {
  let failure: unknown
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
  } catch (error) {
    failure = error
  }
  // A readable active page can still provide evidence when its PDF request fails.
  const captured = await captureTab().catch(() => null)
  if (captured?.captureIssue || captured?.htmlReader?.truncated ||
    captured?.chunks.some(chunk => chunk.text.trim())) return captured
  if (failure)
    throw new Error(
      'Grill could not read the PDF. ' +
        (failure instanceof Error ? failure.message : String(failure)),
      { cause: failure },
    )
  return null
}
