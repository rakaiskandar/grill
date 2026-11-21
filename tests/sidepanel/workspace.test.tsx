import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DeckReview } from '../../src/components/DeckReview'
import { GrillSession } from '../../src/components/GrillSession'
import { ResearchCitations } from '../../src/components/ResearchCitations'
import { Header } from '../../src/components/Header'
import { makeCitation } from '../../src/extraction/metadata-parser'
import { type ModelRequest } from '../../src/ai/types'

const sdk = vi.hoisted(() => ({ infer: vi.fn(), review: vi.fn(), due: vi.fn(), search: vi.fn() }))
vi.mock('../../src/ai/hybrid-router', () => ({ infer: sdk.infer }))
vi.mock('../../src/storage/db', () => ({ recordReview: sdk.review, openGrillDB: async () => ({
  getAllFromIndex: sdk.due, get: async () => ({ year: '2026' }),
}) }))
vi.mock('../../src/sidepanel/library', async original => ({
  ...await original<typeof import('../../src/sidepanel/library')>(), searchCitations: sdk.search,
}))
const citation = makeCitation({ id: 'paper', title: 'Routing', authors: ['Ada Lovelace'], sourceUrl: 'https://example.org' },
  { text: 'Routing depends on load.', locator: { page: 2 } }, ['routing'])
let root: Root
let node: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  node = document.createElement('div')
  document.body.append(node)
  root = createRoot(node)
})
afterEach(async () => {
  await act(() => root.unmount())
  node.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks()
})
function button(text: string) {
  const match = [...node.querySelectorAll('button')].find(b => b.textContent?.includes(text))
  if (!match) throw Error('Missing control: ' + text)
  return match
}
async function key(value: string, options: KeyboardEventInit = {}) {
  await act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: value, ...options })) })
}

it('flips with Space and grades a revealed card only once', async () => {
  vi.stubGlobal('IDBKeyRange', { upperBound: (value: string) => value })
  sdk.due.mockResolvedValue([{ id: 'c', front: 'Question', back: 'Answer', cachedQuote: citation.text }])
  await act(() => root.render(<DeckReview/>))
  await key('3')
  expect(sdk.review).not.toHaveBeenCalled()
  await key(' ')
  expect(node.querySelector('blockquote')?.textContent).toBe(citation.text)
  await key('3')
  await key('3')
  expect(sdk.review).toHaveBeenCalledExactlyOnceWith('c', 3, expect.any(Number))
  expect(node.textContent).toContain('No cards due')
})

it.each(['ctrlKey', 'metaKey'])('scopes the %s+Enter override to the visible session', async modifier => {
  sdk.infer.mockResolvedValue({ question: 'What determines the route?' })
  const claims = [{ ...citation, score: 3 }]
  await act(() => root.render(<GrillSession claims={claims} active/>))
  await act(() => button(citation.text).click())
  expect(node.textContent).toContain('Probes 0/2')
  await act(() => root.render(<GrillSession claims={claims} active={false}/>))
  await key('Enter', { [modifier]: true })
  expect(node.querySelector('textarea')).toBeTruthy()
  await act(() => root.render(<GrillSession claims={claims} active/>))
  await key('Enter', { [modifier]: true })
  expect(node.textContent).toContain('Marked as understood')
  expect(sdk.infer).toHaveBeenCalledTimes(1)
})

it('opens the original passage from a synthesis chip and copies its citations', async () => {
  sdk.search.mockResolvedValue([citation])
  sdk.infer.mockImplementation(async (req: ModelRequest<unknown>) => ({
    sources: JSON.parse(req.text.split('\n').at(-1)!).sources, summary: 'Routing depends on load [1].', keyThemes: [],
  }))
  const copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  await act(() => root.render(<ResearchCitations/>))
  await act(() => button('Synthesize').click())
  await act(() => button('[1]').click())
  expect(node.querySelector('blockquote')?.textContent).toBe(citation.text)
  await act(() => button('Copy BibTeX').click())
  expect(copy).toHaveBeenLastCalledWith(expect.stringContaining('year = {2026}'))
  await act(() => button('Copy APA').click())
  expect(copy).toHaveBeenLastCalledWith('Lovelace, A. (2026). Routing. https://example.org')
})

it('shows actual routing changes and Nano download progress', async () => {
  await act(() => root.render(<Header title="Routing paper"/>))
  await act(() => {
    window.dispatchEvent(new CustomEvent('grill-inference-route', { detail: 'Cloud Gemini' }))
    window.dispatchEvent(new CustomEvent('grill-model-download', { detail: 35 }))
  })
  expect(node.querySelector('.privacy')?.textContent).toContain('Cloud Gemini')
  expect(node.querySelector('progress')?.value).toBe(35)
  await act(() => {
    window.dispatchEvent(new Event('grill-model-ready'))
    window.dispatchEvent(new CustomEvent('grill-inference-route', { detail: 'Local Nano' }))
  })
  expect(node.querySelector('progress')).toBeNull()
  expect(node.querySelector('.privacy')?.textContent).toContain('Local Nano')
})
