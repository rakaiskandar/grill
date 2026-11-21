import { afterEach, expect, it, vi } from 'vitest'
import { extractRemotePdf } from '../../src/extraction/remote-pdf-streamer'
import { extractFile } from '../../src/extraction/file-drop-extractor'
import { rankQuotes } from '../../src/session/quote-triager'
import { extractPage, extractSelection } from '../../src/extraction/readability-extractor'
import { extractPdf } from '../../src/extraction/pdf-worker-bridge'

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {}, getDocument: () => ({ destroy: vi.fn(), promise: Promise.resolve({
    numPages: 2, getMetadata: async () => ({ info: { Author: 'A; B', CreationDate: '2023', DOI: '10.1234/abc' } }),
    getPage: async (n: number) => ({ cleanup: vi.fn(), getTextContent: async () => ({ items: n === 1 ?
      [{ type: 'marker' }, { str: 'Learning (ML) yields 90%.', transform: [0,0,0,0,10,10], width: 12, height: 10 }] : [] }) }),
  }) }),
}))
afterEach(() => vi.unstubAllGlobals())
it('retains the immediate paragraph around a selected claim', () => {
  const dom = document
  dom.body.innerHTML = '<p>Context. This claim yields 3%.</p>'
  const selection = dom.getSelection()!
  selection.removeAllRanges()
  expect(extractSelection(dom)).toBeNull()
  const range = dom.createRange()
  range.setStart(dom.querySelector('p')!.firstChild!, 9)
  range.setEnd(dom.querySelector('p')!.firstChild!, 29)
  selection.addRange(range)
  const excerpt = extractSelection(dom)!
  expect(excerpt.text).toContain('claim')
  expect(excerpt.context).toBe('Context. This claim yields 3%.')
})
function setup() {
  vi.stubGlobal('chrome', { runtime: { getURL: (path: string) => path } })
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}
it('scores remote and dropped PDF passages and keeps their original page locator', async () => {
  const fetcher = setup()
  fetcher.mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('%PDF-content'))
  const { document } = await extractRemotePdf('https://arxiv.org/abs/1234.56789', vi.fn())
  expect(rankQuotes(document!.chunks)[0]).toMatchObject({ score: 6.5, locator: { page: 1 } })
  const file = await extractFile(new File(['%PDF-test'], 'paper.pdf'))
  expect(file.metadata.fileHash).toHaveLength(64)
  expect(file.metadata.authors).toEqual(['A', 'B'])
  await expect(extractPdf(new Uint8Array(), '', '')).rejects.toThrow('PDF')
})
it.each([['<html>challenge', 200], ['abc', 200], [null, 200], [null, 403]] as const)(
  'uses the visible document for inaccessible PDFs (%s, %i)', async (body, status) => {
    setup().mockResolvedValue(new Response(body, { status }))
    const dom = new DOMParser().parseFromString('<html><body>Model therefore improves.</body></html>', 'text/html')
    const { document, showFileDrop } = await extractRemotePdf('https://paper.test/p.pdf', async () => extractPage(dom, 'https://paper.test'))
    expect(showFileDrop).toBe(true)
    expect(rankQuotes(document!.chunks)[0].score).toBe(1.5)
  })
it('uses structured arXiv HTML and preserves paragraphs', async () => {
  setup().mockResolvedValue(new Response('<article class="ltx_document"><p>Paper yields 42%.</p></article>'))
  const result = await extractRemotePdf('https://arxiv.org/pdf/1234.56789', vi.fn())
  expect(rankQuotes(result.document!.chunks)[0]).toMatchObject({ score: 4.5, locator: { paragraph: 1 } })
})
it('splits large excerpts into bounded contexts and ignores blank chunks', () => {
  const ranked = rankQuotes([{ text: 'word '.repeat(601), locator: { page: 1 } }, { text: ' ', locator: {} }])
  expect(ranked.map(q => q.text.split(' ').length)).toEqual([200, 200, 201])
})
