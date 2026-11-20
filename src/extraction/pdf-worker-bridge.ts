import { pdfMetadata } from './metadata-parser'
import { sortPdfColumns } from './pdf-column-sorter'
import type { RawDocument } from './types'

export function hasPdfHeader(bytes: Uint8Array) {
  return String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-'
}

export async function extractPdf(data: Uint8Array, url: string, filename: string): Promise<RawDocument> {
  if (!hasPdfHeader(data)) throw new Error('Expected a PDF file.')
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs')
  const task = getDocument({ data, useSystemFonts: true })
  try {
    const pdf = await task.promise
    const { info } = await pdf.getMetadata()
    const metadata = pdfMetadata(info as Record<string, unknown>, url, filename)
    const chunks: RawDocument['chunks'] = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const { items } = await page.getTextContent()
      const text = sortPdfColumns(items.flatMap(item => 'str' in item ? [{
        str: item.str, x: item.transform[4], y: item.transform[5], width: item.width, height: item.height,
      }] : []))
      if (text) chunks.push({ text, locator: { page: n } })
      page.cleanup()
    }
    return { metadata, chunks }
  } finally { await task.destroy() }
}
