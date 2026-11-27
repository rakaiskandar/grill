import { beforeEach, expect, it, vi } from 'vitest'
import { loadDivePdf } from '../../src/extraction/pdf-evidence'
import type { StoredDocument } from '../../src/storage/db'

const sdk = vi.hoisted(() => ({ open: vi.fn(), fetch: vi.fn(), destroy: vi.fn() }))
vi.mock('../../src/extraction/pdf-worker-bridge', async original => ({
  ...(await original<typeof import('../../src/extraction/pdf-worker-bridge')>()),
  openPdf: sdk.open,
}))
vi.mock('../../src/extraction/remote-pdf-streamer', () => ({ fetchPdf: sdk.fetch }))
const source: StoredDocument = {
  id: 'doc',
  title: 'PDF',
  authors: [],
  sourceUrl: 'https://paper.test',
  pdfUrl: 'https://paper.test/p.pdf',
  chunks: [],
}

beforeEach(() => {
  vi.resetAllMocks()
  sdk.fetch.mockResolvedValue(new TextEncoder().encode('%PDF-original-document'))
  sdk.destroy.mockResolvedValue(undefined)
  sdk.open.mockResolvedValue({ promise: Promise.resolve({ numPages: 80 }), destroy: sdk.destroy })
})

it('encodes the complete original PDF and keeps every page available for citations', async () => {
  const pdf = await loadDivePdf(source, new AbortController().signal)
  expect(atob(pdf.data)).toBe('%PDF-original-document')
  expect(pdf.pageCount).toBe(80)
  expect(sdk.destroy).toHaveBeenCalledOnce()
})

it('rejects invalid headers and excessive file size before opening a PDF', async () => {
  sdk.fetch.mockResolvedValueOnce(new TextEncoder().encode('<html>challenge'))
  await expect(loadDivePdf(source, new AbortController().signal)).rejects.toThrow('PDF header')
  const oversized = new Uint8Array(10_000_001)
  oversized.set(new TextEncoder().encode('%PDF-'))
  sdk.fetch.mockResolvedValueOnce(oversized)
  await expect(loadDivePdf(source, new AbortController().signal)).rejects.toThrow('10 MB')
  expect(sdk.open).not.toHaveBeenCalled()
})

it('rejects an oversized page count without silently sampling pages', async () => {
  sdk.open.mockResolvedValueOnce({
    promise: Promise.resolve({ numPages: 301 }),
    destroy: sdk.destroy,
  })
  await expect(loadDivePdf(source, new AbortController().signal)).rejects.toThrow('300-page')
  expect(sdk.destroy).toHaveBeenCalledOnce()
})

it('honors cancellation before fetching or while opening the original PDF', async () => {
  const before = new AbortController()
  before.abort()
  await expect(loadDivePdf(source, before.signal)).rejects.toThrow()
  expect(sdk.fetch).not.toHaveBeenCalled()
  let rejectOpen!: (reason: Error) => void
  sdk.open.mockResolvedValueOnce({
    promise: new Promise((_, reject) => {
      rejectOpen = reject
    }),
    destroy: sdk.destroy,
  })
  sdk.destroy.mockImplementation(async () => {
    rejectOpen(new DOMException('Cancelled', 'AbortError'))
  })
  const controller = new AbortController()
  const running = loadDivePdf(source, controller.signal)
  const rejection = expect(running).rejects.toThrow('Cancelled')
  await vi.waitFor(() => expect(sdk.open).toHaveBeenCalledOnce())
  controller.abort()
  await rejection
  expect(sdk.destroy).toHaveBeenCalled()
})
