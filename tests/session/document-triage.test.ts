import { afterEach, expect, it, vi } from 'vitest'
import { extractRemotePdf } from '../../src/extraction/remote-pdf-streamer'
import { rankQuotes } from '../../src/session/quote-triager'
import { extractPage, extractSelection } from '../../src/extraction/readability-extractor'
import { extractPdf } from '../../src/extraction/pdf-worker-bridge'

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    destroy: vi.fn(),
    promise: Promise.resolve({
      numPages: 2,
      getMetadata: async () => ({
        info: { Author: 'A; B', CreationDate: '2023', DOI: '10.1234/abc' },
      }),
      getPage: async (n: number) => ({
        view: [0, 0, 612, 792],
        cleanup: vi.fn(),
        getTextContent: async () => ({
          items:
            n === 1
              ? [
                  { type: 'marker' },
                  {
                    str: 'Learning (ML) yields 90%.',
                    transform: [0, 0, 0, 0, 10, 10],
                    width: 12,
                    height: 10,
                  },
                ]
              : [],
        }),
      }),
    }),
  }),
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
it('supplements PDF authors with arXiv landing metadata while retaining PDF locators', async () => {
  setup().mockImplementation(
    async (url: string) =>
      new Response(
        url.includes('/abs/')
          ? '<meta name="citation_title" content="Policy research"><meta name="citation_author" content="Ada Researcher">'
          : '%PDF-content',
      ),
  )
  const result = await extractRemotePdf('https://arxiv.org/pdf/2401.00001', vi.fn())
  expect(result?.metadata).toMatchObject({ title: 'Policy research', authors: ['Ada Researcher'] })
  expect(result?.chunks[0].locator.page).toBe(1)
  expect(result?.pdfBytes).toBeTruthy()
})
it('scores remote and local PDF passages and keeps their original page locator', async () => {
  const fetcher = setup()
  fetcher.mockImplementation(async () => new Response('%PDF-content'))
  const document = await extractRemotePdf('https://arxiv.org/abs/1234.56789', vi.fn())
  expect(rankQuotes(document!.chunks)[0]).toMatchObject({ score: 6.5, locator: { page: 1 } })
  const file = await extractRemotePdf('file:///paper.pdf', vi.fn())
  expect(file?.pdfUrl).toBe('file:///paper.pdf')
  expect(file?.metadata.authors).toEqual(['A', 'B'])
  await expect(extractPdf(new Uint8Array(), '', '')).rejects.toThrow('PDF')
})
it.each([
  ['<html>challenge', 200],
  ['abc', 200],
  [null, 200],
  [null, 403],
] as const)('uses the visible document for inaccessible PDFs (%s, %i)', async (body, status) => {
  setup().mockResolvedValue(new Response(body, { status }))
  const dom = new DOMParser().parseFromString(
    '<html><body>Model therefore improves.</body></html>',
    'text/html',
  )
  const document = await extractRemotePdf('https://paper.test/p.pdf', async () =>
    extractPage(dom, 'https://paper.test'),
  )
  expect(rankQuotes(document!.chunks)[0].score).toBe(1.5)
})
it('splits large excerpts into bounded contexts and ignores blank chunks', () => {
  const ranked = rankQuotes([
    { text: Array.from({ length: 601 }, (_, i) => 'word' + i).join(' '), locator: { page: 1 } },
    { text: ' ', locator: {} },
  ])
  expect(ranked.map(q => q.text.split(' ').length)).toEqual([200, 200, 201])
})
