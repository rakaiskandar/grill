import { hasPdfHeader, openPdf } from './pdf-worker-bridge'
import { fetchPdf } from './remote-pdf-streamer'
import type { StoredDocument } from '../storage/db'
import type { DivePdf } from '../ai/deep-dive'

const MAX_PDF_BYTES = 10_000_000

export async function loadDivePdf(source: StoredDocument, signal: AbortSignal): Promise<DivePdf> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  deadline.throwIfAborted()
  if (source.pdfBytes && source.pdfBytes.size > MAX_PDF_BYTES)
    throw new Error('The original PDF exceeds the 10 MB limit. Use a smaller document.')
  const bytes = source.pdfBytes
    ? new Uint8Array(await source.pdfBytes.arrayBuffer())
    : source.pdfUrl
      ? await fetchPdf(source.pdfUrl, deadline)
      : null
  deadline.throwIfAborted()
  if (!bytes || !hasPdfHeader(bytes))
    throw new Error('The original PDF is unavailable or does not have a valid PDF header.')
  if (bytes.length > MAX_PDF_BYTES)
    throw new Error('The original PDF exceeds the 10 MB limit. Use a smaller document.')
  // Encode before PDF.js can transfer the buffer to its worker.
  const parts: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 32_768)
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + 32_768)))
  const data = btoa(parts.join(''))
  const task = await openPdf(bytes)
  const abort = () => {
    void task.destroy().catch(() => undefined)
  }
  deadline.addEventListener('abort', abort, { once: true })
  try {
    deadline.throwIfAborted()
    const pdf = await task.promise
    deadline.throwIfAborted()
    if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 300)
      throw new Error('The original PDF exceeds the 300-page limit. Use a smaller document.')
    return { data, pageCount: pdf.numPages }
  } finally {
    deadline.removeEventListener('abort', abort)
    await task.destroy()
  }
}
