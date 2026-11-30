import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { ResearchCitations } from '../../src/components/ResearchCitations'
import type { ModelRequest } from '../../src/ai/types'
import type { DeepDiveResponse } from '../../src/ai/deep-dive'
import { makeCitation } from '../../src/extraction/metadata-parser'
import type { StoredDocument } from '../../src/storage/db'
import { SourceReader } from '../../src/workspace/SourceReader'

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  infer: vi.fn(),
  pdfOpen: vi.fn(),
  loadPdf: vi.fn(),
}))
beforeEach(() => {
  vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ grill_engine_mode: 'cloud' }) } } })
})
vi.mock('../../src/storage/db', () => ({ openGrillDB: mocks.open }))
vi.mock('../../src/ai/hybrid-router', () => ({ infer: mocks.infer }))
vi.mock('../../src/extraction/pdf-evidence', async original => ({
  ...(await original<typeof import('../../src/extraction/pdf-evidence')>()),
  loadDivePdf: mocks.loadPdf,
}))
vi.mock('../../src/extraction/pdf-worker-bridge', () => ({
  openPdf: mocks.pdfOpen,
  pageItems: async () => [],
}))
vi.mock('../../src/extraction/remote-pdf-streamer', () => ({
  fetchPdf: async () => new Uint8Array([1]),
}))

it('renders structured article content, focuses outline targets, and highlights all citation blocks', async () => {
  const source: StoredDocument = {
    id: 'article', title: 'Local report', authors: [], sourceUrl: 'https://news.test/article',
    chunks: [{ text: 'First paragraph.\n\nSecond paragraph.', locator: { paragraph: 1 }, blockIds: ['block-2', 'block-3'] }],
    htmlReader: { version: 1, preview: true, byline: 'By Ada Writer', blocks: [
      { id: 'block-1', anchor: 'summary', element: { tag: 'h2', children: ['Summary'] } },
      { id: 'block-2', element: { tag: 'p', children: ['First paragraph.'] } },
      { id: 'block-3', element: { tag: 'p', children: ['Second paragraph.'] } },
      { id: 'block-4', supplemental: 'facts', element: { tag: 'p', children: ['Founded 1851.'] } },
      { id: 'block-5', element: { tag: 'pre', children: ['  Inline source example'] } },
    ] },
  }
  const quote = makeCitation(source, source.chunks[0], [])
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
  try {
    await act(async () => root.render(<SourceReader source={source} selected={quote} matches={[]} />))
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Article preview')
    expect(container.querySelectorAll('.active-passage')).toHaveLength(2)
    expect(scroll.mock.contexts[0]).toBe(container.querySelector('[data-reader-block="block-2"]'))
    expect(container.querySelector('pre')?.textContent).toBe('  Inline source example')
    expect(container.querySelector('.reader-facts')?.hasAttribute('open')).toBe(false)
    const outline = container.querySelector<HTMLDetailsElement>('.reader-contents')!
    outline.open = true
    await act(async () => outline.querySelector('button')!.click())
    expect(document.activeElement).toBe(container.querySelector('[data-reader-block="block-1"]'))
  } finally {
    await act(async () => root.unmount())
    container.remove()
    scroll.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('sends the complete PDF only after consent and navigates citations beyond extracted text', async () => {
  mocks.infer.mockReset()
  mocks.loadPdf.mockReset()
  const pdf: StoredDocument = {
    id: 'pdf',
    title: 'Visual paper',
    authors: [],
    sourceUrl: 'https://paper.test/p.pdf',
    pdfUrl: 'https://paper.test/p.pdf',
    chunks: [],
  }
  mocks.open.mockResolvedValue({ getAll: async () => [pdf], getAllFromIndex: async () => [] })
  const getPage = vi.fn(async () => ({
    cleanup: vi.fn(),
    getViewport: () => ({ width: 100, height: 200 }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
  }))
  mocks.pdfOpen.mockResolvedValue({
    destroy: vi.fn().mockResolvedValue(undefined),
    promise: Promise.resolve({ numPages: 8, getPage }),
  })
  mocks.loadPdf.mockResolvedValue({ pageCount: 8, data: 'original-pdf' })
  mocks.infer.mockImplementation(async (request: ModelRequest<DeepDiveResponse>) =>
    request.responseSchema.parse({
      status: 'sufficient',
      message: '',
      insights: [
        {
          heading: 'Figure findings',
          claims: [{ text: 'The plotted curve levels off.', sources: [4] }],
        },
      ],
    }),
  )
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () => root.render(<ResearchCitations documentId={pdf.id} loadingSource />))
    expect(container.querySelector('.reader-pane [role="status"]')?.textContent).toBe('Reading source…')
    expect(container.querySelector('.original-excerpts')).toBeNull()
    expect(container.querySelector<HTMLButtonElement>('.spotlight button')?.disabled).toBe(true)
    await act(async () => {
      root.render(
        <ResearchCitations
          documentId={pdf.id}
          loadingSource={false}
        />,
      )
    })
    expect(container.textContent).not.toContain('Reading source…')
    const checkboxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(1)
    expect(checkboxes[0].disabled).toBe(false)
    expect(checkboxes[0].checked).toBe(false)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })
    expect(mocks.loadPdf).not.toHaveBeenCalled()
    expect(mocks.infer).not.toHaveBeenCalled()
    await act(async () => {
      checkboxes[0].click()
    })
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })
    expect(mocks.loadPdf).toHaveBeenCalledWith(pdf, expect.any(AbortSignal))
    expect(mocks.infer.mock.calls[0][0].document.data).toBe('original-pdf')
    expect(mocks.infer.mock.calls[0][0].text).toContain('all 8 physical pages')
    const citation = container.querySelector<HTMLButtonElement>('.synthesis .chip')!
    expect(citation.textContent).toContain('page')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.synthesis footer button')!.click()
    })
    expect(container.querySelector('.reader-toolbar')?.textContent).toContain('Page 4 of 8')
    const renders = getPage.mock.calls.length
    const floatingZoom = container.querySelector('.reader-pane .reader-zoom-floating')!
    await act(async () => floatingZoom.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!.click())
    expect(container.querySelector<HTMLElement>('.pdf-page')?.style.width).toBe('125%')
    expect(getPage).toHaveBeenCalledTimes(renders)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click()
    })
    expect(container.querySelector('.reader-toolbar')?.textContent).toContain('Page 5 of 8')
    expect(container.querySelector<HTMLElement>('.pdf-page')?.style.width).toBe('125%')
    await act(async () => {
      citation.click()
    })
    expect(container.querySelector('.reader-toolbar')?.textContent).toContain('Page 4 of 8')
    const rendersAfterNavigation = getPage.mock.calls.length
    await act(async () => {
      const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        input,
        'another question',
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.querySelector('.reader-toolbar')?.textContent).toContain('Page 4 of 8')
    expect(container.querySelector('.reader-pane')?.textContent).toContain('Page reference')
    expect(rendersAfterNavigation).toBeGreaterThan(renders)
    expect(getPage).toHaveBeenCalledTimes(rendersAfterNavigation)
    expect(container.querySelector('.dive-results')).toBeTruthy()
    expect(container.querySelector('.dive-results')?.textContent).toContain('Question changed. Explore to update these insights.')
    expect(container.querySelector('.reader-pane')?.textContent).toContain('Page reference')
    expect(container.querySelector('.pdf-highlight')).toBeNull()
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('sends text only on Explore and keeps explanations and the reader scoped to the selected source', async () => {
  mocks.infer.mockReset()
  const article = (id: string, title: string, text: string): StoredDocument => ({
    id,
    title,
    sourceUrl: 'https://paper.test/' + id,
    authors: [],
    chunks: [{ text, locator: { paragraph: 1 } }],
  })
  const first = article('first', 'Archived article', 'An earlier protocol.')
  const active = article('active', 'Current article', 'Current results and confidence intervals.')
  const citations = [
    makeCitation(first, first.chunks[0], ['protocol']),
    makeCitation(active, active.chunks[0], ['current', 'intervals']),
  ]
  const getAllFromIndex = vi.fn(async (_store: string, _index: string, id: string) =>
    citations.filter(citation => citation.documentId === id),
  )
  mocks.open.mockResolvedValue({ getAll: async () => [first, active], getAllFromIndex })
  mocks.infer.mockImplementation(async (request: ModelRequest<DeepDiveResponse>) =>
    request.responseSchema.parse({
      status: 'sufficient',
      message: '',
      insights: [
        {
          heading: 'Uncertainty',
          claims: [{ text: 'The source reports confidence intervals.', sources: [1] }],
        },
      ],
    }),
  )
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const readerSource = () => container.querySelector<HTMLAnchorElement>('.reader-pane a')?.href
  const passageList = () => container.querySelector('.passage-list')?.textContent

  try {
    await act(async () => {
      root.render(
        <ResearchCitations
          documentId={active.id}
          loadingSource={false}
        />,
      )
    })
    expect(readerSource()).toBe(active.sourceUrl)
    expect(container.querySelector('.deep-dive-toolbar label')?.textContent).toContain('Change source')
    expect(passageList()).toContain(active.chunks[0].text)
    expect(passageList()).not.toContain(first.chunks[0].text)
    expect(getAllFromIndex).toHaveBeenCalledWith('citations', 'documentId', active.id)

    expect(container.querySelector<HTMLButtonElement>('.spotlight button')!.disabled).toBe(false)
    expect(container.querySelector('input[type="checkbox"]')).toBeNull()
    expect(mocks.infer).not.toHaveBeenCalled()
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })
    expect(container.querySelector('[aria-label="AI explanations"]')?.textContent).toContain(
      'confidence intervals',
    )
    expect(mocks.infer.mock.calls[0][0].text).toContain(active.chunks[0].text)
    expect(mocks.infer.mock.calls[0][0].text).not.toContain(first.chunks[0].text)
    const reader = container.querySelector('.reader-pane')
    expect(reader?.querySelector('.reader-zoom-floating')).toBeNull()
    await act(async () => reader?.querySelector<HTMLButtonElement>('[aria-label="Zoom out"]')!.click())
    expect(reader?.querySelector('article')?.style.fontSize).toBe('0.75em')
    mocks.infer.mockResolvedValueOnce({ question: 'What do the intervals measure?' })
    const grill = container.querySelector<HTMLButtonElement>('.synthesis footer [data-grill-key="insight-0"]')!
    await act(async () => grill.click())
    expect(container.querySelector('.spotlight')).toBeNull()
    expect(container.querySelector('.deep-dive-toolbar select')).toBeNull()
    expect(readerSource()).toBe(active.sourceUrl)
    expect(container.querySelector('.reader-pane')).toBe(reader)
    expect(reader?.querySelector('article')?.style.fontSize).toBe('0.75em')
    expect(container.querySelector('.active-passage')).toBeNull()
    const answer = container.querySelector<HTMLTextAreaElement>('.sheet textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(answer, 'My draft')
      answer.dispatchEvent(new Event('input', { bubbles: true }))
      container.querySelector<HTMLButtonElement>('.show-evidence')!.click()
    })
    expect(container.querySelector('.active-passage')?.textContent).toBe(active.chunks[0].text)
    await act(async () => container.querySelector<HTMLButtonElement>('.back-to-question')!.click())
    expect(container.querySelector('.sheet textarea')).toBe(answer)
    expect(answer.value).toBe('My draft')
    await act(async () => container.querySelector<HTMLButtonElement>('.research-pane .pane-header button')!.click())
    expect(container.querySelector('input[type="search"]')).toBeTruthy()
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.synthesis .chip')!.click()
    })
    expect(container.querySelector('.active-passage')?.textContent).toBe(active.chunks[0].text)

    const query = container.querySelector<HTMLInputElement>('input[type="search"]')!
    const reads = getAllFromIndex.mock.calls.length
    const originalExcerpts = passageList()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        query,
        'protocol',
      )
      query.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(readerSource()).toBe(active.sourceUrl)
    expect(getAllFromIndex).toHaveBeenCalledTimes(reads)
    expect(passageList()).toBe(originalExcerpts)
    expect(container.querySelector('.active-passage')?.textContent).toBe(active.chunks[0].text)
    expect(passageList()).toContain(active.chunks[0].text)
    expect(container.textContent).not.toContain('text matches')
    expect(getAllFromIndex.mock.calls.every(call => call[2] === active.id)).toBe(true)
    expect(container.querySelector('.dive-results')?.textContent).toContain('confidence intervals')
    expect(container.querySelector('.dive-results')?.textContent).toContain('Question changed. Explore to update these insights.')
    // Concept exploration is available even without shared query words.
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })
    expect(container.querySelector('.dive-results')?.textContent).toContain('confidence intervals')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.synthesis .chip')!.click()
    })
    expect(container.querySelector('.active-passage')?.textContent).toBe(active.chunks[0].text)

    let oldSource!: (value: DeepDiveResponse) => void
    mocks.infer.mockImplementationOnce(
      () =>
        new Promise<DeepDiveResponse>(resolve => {
          oldSource = resolve
        }),
    )
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })

    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>('select')!
      select.value = first.id
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(readerSource()).toBe(first.sourceUrl)
    expect(passageList()).toContain(first.chunks[0].text)
    expect(container.querySelector('.synthesis')).toBeNull()
    expect(getAllFromIndex).toHaveBeenLastCalledWith('citations', 'documentId', first.id)
    await act(async () => {
      oldSource({
        status: 'sufficient',
        message: '',
        insights: [
          { heading: 'Old source', claims: [{ text: 'An old source response.', sources: [1] }] },
        ],
      })
    })
    expect(container.querySelector('.dive-results')).toBeNull()

    let finish!: (value: DeepDiveResponse) => void
    mocks.infer.mockImplementationOnce(
      () =>
        new Promise<DeepDiveResponse>(resolve => {
          finish = resolve
        }),
    )
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.spotlight button')!.click()
    })
    expect(finish).toBeDefined()
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        query,
        'new question',
      )
      query.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => {
      finish({
        status: 'sufficient',
        message: '',
        insights: [
          { heading: 'Stale result', claims: [{ text: 'This must not be shown.', sources: [1] }] },
        ],
      })
    })
    expect(container.querySelector('.dive-results')).toBeNull()
    expect(container.textContent).not.toContain('This must not be shown.')
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  }
})
