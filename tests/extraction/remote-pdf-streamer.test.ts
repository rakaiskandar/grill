import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { extractRemotePdf, fetchPdf } from '../../src/extraction/remote-pdf-streamer'
import type { RawDocument } from '../../src/extraction/types'

const parser = vi.hoisted(() => vi.fn())
vi.mock('../../src/extraction/pdf-worker-bridge', async original => ({
  ...(await original<typeof import('../../src/extraction/pdf-worker-bridge')>()),
  extractPdf: parser,
}))
const url =
  'https://scispace.com/pdf/problem-based-learning-what-and-how-do-students-learn-456c11ro51.pdf'
const document: RawDocument = {
  metadata: { id: 'paper', title: 'Problem-based learning', authors: [], sourceUrl: url },
  chunks: [{ text: 'Students learn through problem-based learning.', locator: { page: 1 } }],
}
const fetcher = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => vi.unstubAllGlobals())

it.each([401, 403])('preserves HTTP %s denial after DOM fallback fails', async status => {
  const cancel = vi.fn()
  fetcher.mockResolvedValue({ ok: false, status, body: { cancel } })
  const fallback = vi.fn().mockResolvedValue(null)
  await expect(extractRemotePdf(url, fallback)).rejects.toThrow(
    'denied PDF access (HTTP ' + status + ')',
  )
  expect(fallback).toHaveBeenCalledOnce()
  expect(cancel).toHaveBeenCalledOnce()
  expect(parser).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(url, {
    credentials: 'include',
    signal: undefined,
  })
})

it('explains the local-file recovery path for the reported SciSpace URL', async () => {
  fetcher.mockResolvedValue(new Response('<html>Access denied</html>', { status: 403 }))
  await expect(extractRemotePdf(url, async () => ({ ...document, chunks: [] }))).rejects.toThrow(
    'Download the PDF, open the local file in Chrome, and enable file URL access for Grill',
  )
})

it('uses readable DOM fallback when the PDF request is denied', async () => {
  fetcher.mockResolvedValue(new Response('Denied', { status: 403 }))
  await expect(extractRemotePdf(url, async () => document)).resolves.toBe(document)
})

it('preserves rate limiting instead of retrying or reporting an empty page', async () => {
  fetcher.mockResolvedValue(new Response('Too many requests', { status: 429 }))
  await expect(extractRemotePdf(url, async () => null)).rejects.toThrow(
    'limiting PDF requests (HTTP 429)',
  )
  expect(fetcher).toHaveBeenCalledOnce()
})

it('rejects HTML challenges before PDF parsing and retains the reason after fallback fails', async () => {
  fetcher.mockResolvedValue(new Response('<html>Verify your browser</html>'))
  await expect(extractRemotePdf(url, async () => null)).rejects.toThrow(
    'HTML access or verification page',
  )
  expect(parser).not.toHaveBeenCalled()
})

it('accepts a PDF header split across streamed chunks', async () => {
  fetcher.mockResolvedValue(
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('%P'))
          controller.enqueue(new TextEncoder().encode('DF-content'))
          controller.close()
        },
      }),
    ),
  )
  parser.mockResolvedValue(document)
  const fallback = vi.fn()
  await expect(extractRemotePdf(url, fallback)).resolves.toBe(document)
  expect(parser).toHaveBeenCalledWith(new TextEncoder().encode('%PDF-content'), url, url)
  expect(fallback).not.toHaveBeenCalled()
})

it('retains PDF parsing errors rather than reporting no readable tab text', async () => {
  fetcher.mockResolvedValue(new Response('%PDF-content'))
  parser.mockRejectedValue(new Error('PDF worker could not start'))
  await expect(extractRemotePdf(url, async () => null)).rejects.toThrow(
    'PDF worker could not start',
  )
})

it('validates non-streaming local PDF responses', async () => {
  fetcher.mockResolvedValue({
    ok: true,
    body: null,
    arrayBuffer: async () => new TextEncoder().encode('<html>Denied').buffer,
  })
  await expect(fetchPdf('file:///paper.pdf')).rejects.toThrow('did not return a valid PDF')
})
