import { articleExcerpts, articlePage } from './pdf-article'
import { pdfMetadata } from './metadata-parser'
import { pdfBodyPage, sortPdfColumns } from './pdf-column-sorter'
import type { PDFPageProxy } from 'pdfjs-dist'
import type { BoundingBoxItem, RawDocument } from './types'

export function hasPdfHeader(bytes: Uint8Array) {
  return String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-'
}

export async function openPdf(data: Uint8Array) {
  if (!hasPdfHeader(data)) throw new Error('Expected a PDF file.')
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist')
  GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.mjs')
  return getDocument({ data, useSystemFonts: true })
}

export async function pageItems(page: PDFPageProxy) {
  const { items } = await page.getTextContent()
  return items.flatMap(item =>
    'str' in item
      ? [
          {
            str: item.str,
            x: item.transform[4],
            y: item.transform[5],
            width: item.width,
            height: item.height,
          },
        ]
      : [],
  )
}

export async function extractPdf(
  data: Uint8Array,
  url: string,
  pdfUrl: string,
): Promise<RawDocument> {
  const pdfBytes = new Blob([new Uint8Array(data)], { type: 'application/pdf' })
  const task = await openPdf(data)
  try {
    const pdf = await task.promise
    const { info, metadata: xmp } = await pdf.getMetadata()
    const filename = URL.canParse(pdfUrl)
      ? (new URL(pdfUrl).pathname.split('/').at(-1) ?? '')
      : pdfUrl
    const local = url.startsWith('file:')
    const pages: ReturnType<typeof articlePage>[] = []
    let firstPage: BoundingBoxItem[] = []
    const chunks: RawDocument['chunks'] = []
    let section: string | undefined
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber)
      const items = await pageItems(page)
      if (pageNumber === 1) firstPage = items
      if (local) {
        const rows = articlePage(items, page.view[1], page.view[3])
        pages.push(rows)
        page.cleanup()
        if (rows.some(row => /^(?:\d+[.)]?\s+)?(?:references|bibliography|works cited)\s*$/i.test(row.text))) break
        continue
      }
      const body = pdfBodyPage(sortPdfColumns(items), pageNumber, section)
      page.cleanup()
      chunks.push(...body.chunks)
      section = body.section
      if (body.done) break
    }
    const metadata = pdfMetadata(info as Record<string, unknown>, url, filename, xmp, firstPage)
    return { metadata, chunks: local ? articleExcerpts(pages, metadata) : chunks, pdfUrl, pdfBytes }
  } finally {
    await task.destroy()
  }
}
