import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ResearchCitations } from '../../src/components/ResearchCitations'
import type { CrossQuoteSynthesisResponse, ModelRequest } from '../../src/ai/types'
import { makeCitation } from '../../src/extraction/metadata-parser'
import type { StoredDocument } from '../../src/storage/db'

const mocks = vi.hoisted(() => ({ open: vi.fn(), infer: vi.fn() }))
vi.mock('../../src/storage/db', () => ({ openGrillDB: mocks.open }))
vi.mock('../../src/ai/hybrid-router', () => ({ infer: mocks.infer }))

it('keeps the reader, topic matches, and synthesis scoped to the selected source', async () => {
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
  mocks.infer.mockImplementation(async (request: ModelRequest<CrossQuoteSynthesisResponse>) =>
    request.responseSchema.parse({ summary: 'Intervals [ 1 ].' }),
  )
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const readerTitle = () => container.querySelector('.reader-pane h3')?.textContent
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
    expect(readerTitle()).toBe(active.title)
    expect(passageList()).toContain(active.chunks[0].text)
    expect(passageList()).not.toContain(first.chunks[0].text)
    expect(getAllFromIndex).toHaveBeenCalledWith('citations', 'documentId', active.id)

    await act(async () => {
      container.querySelector<HTMLButtonElement>('.research-pane .primary')!.click()
    })
    expect(mocks.infer.mock.calls[0][0].text).toContain(active.chunks[0].text)
    expect(mocks.infer.mock.calls[0][0].text).not.toContain(first.chunks[0].text)
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.synthesis .chip')!.click()
    })
    expect(container.querySelector('.active-passage')?.textContent).toBe(active.chunks[0].text)

    const query = container.querySelector<HTMLInputElement>('input[type="search"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
        query,
        'protocol',
      )
      query.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(readerTitle()).toBe(active.title)
    expect(container.textContent).toContain('No matching passages in this source.')

    await act(async () => {
      const select = container.querySelector<HTMLSelectElement>('select')!
      select.value = first.id
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(readerTitle()).toBe(first.title)
    expect(passageList()).toContain(first.chunks[0].text)
    expect(container.querySelector('.synthesis')).toBeNull()
    expect(getAllFromIndex).toHaveBeenLastCalledWith('citations', 'documentId', first.id)
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  }
})
