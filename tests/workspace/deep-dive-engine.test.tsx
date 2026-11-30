import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EngineBadge } from '../../src/components/EngineBadge'
import { ResearchCitations } from '../../src/components/ResearchCitations'
import { makeCitation } from '../../src/extraction/metadata-parser'
import { engineMode, readEngineMode } from '../../src/shared/engine-preference'
import type { StoredDocument } from '../../src/storage/db'

const mocks = vi.hoisted(() => ({ run: vi.fn(), open: vi.fn() }))
vi.mock('../../src/ai/local-deep-dive', () => ({ exploreDeepDive: mocks.run }))
vi.mock('../../src/ai/nano-client', () => ({ nanoAvailability: async () => 'available' }))
vi.mock('../../src/storage/db', () => ({ openGrillDB: mocks.open }))
vi.mock('../../src/workspace/SourceReader', () => ({ SourceReader: () => <div>Source reader</div> }))
const source: StoredDocument = {
  id: 'doc', title: 'Paper', sourceUrl: 'https://paper.test', authors: [],
  chunks: [{ text: 'Compression reduces transmitted bytes.', locator: { paragraph: 1 } }],
}
const response = { status: 'sufficient', message: '', insights: [{ heading: 'Mechanism', claims: [{ text: 'Fewer bytes are sent.', sources: [1] }] }] }
let saved: unknown
let listeners: Set<(changes: Record<string, chrome.storage.StorageChange>, area: string) => void>
function change(value: unknown) {
  saved = value
  listeners.forEach(listener => listener({ grill_engine_mode: { newValue: value } }, 'local'))
}
beforeEach(() => {
  vi.resetAllMocks()
  saved = 'auto'
  listeners = new Set()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('chrome', { storage: {
    local: { get: async () => ({ grill_engine_mode: saved }), set: async (items: { grill_engine_mode: unknown }) => change(items.grill_engine_mode) },
    onChanged: { addListener: (listener: Parameters<typeof listeners.add>[0]) => listeners.add(listener), removeListener: (listener: Parameters<typeof listeners.delete>[0]) => listeners.delete(listener) },
  } })
  mocks.open.mockResolvedValue({
    getAll: async () => [source],
    getAllFromIndex: async () => [makeCitation(source, source.chunks[0], [])],
  })
  mocks.run.mockImplementation(async (_request, _evidence, _query, _mode, route) => { route('Local Nano'); return response })
})
afterEach(() => vi.unstubAllGlobals())

async function mount() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<><EngineBadge /><ResearchCitations loadingSource={false} /></>))
  return { container, root, close: async () => { await act(async () => root.unmount()); container.remove() } }
}

it('keeps engine selection available with no source and synchronizes an external preference change', async () => {
  mocks.open.mockResolvedValue({ getAll: async () => [] })
  const app = await mount()
  try {
    expect(app.container.querySelector<HTMLButtonElement>('.spotlight button')!.disabled).toBe(true)
    expect(app.container.querySelector('.engine-badge')).toBeTruthy()
    await act(async () => change('cloud'))
    expect(app.container.querySelector('.engine-badge')?.textContent).toContain('Cloud Gemini')
    expect(mocks.run).not.toHaveBeenCalled()
    await act(async () => app.container.querySelector<HTMLButtonElement>('.engine-badge')!.click())
    await act(async () => Array.from(app.container.querySelectorAll<HTMLButtonElement>('.engine-option')).find(button => button.textContent?.includes('On-Device Nano'))!.click())
    expect(saved).toBe('nano')
    expect(app.container.querySelector('.engine-badge')?.textContent).toContain('Nano (Local)')
  } finally { await app.close() }
})

it('cancels a pending Explore on an engine change and does not publish its late result', async () => {
  let finish!: (result: typeof response) => void
  mocks.run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const app = await mount()
  try {
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    expect(mocks.run.mock.calls[0][3]).toBe('auto')
    const signal: AbortSignal = mocks.run.mock.calls[0][0].signal
    await act(async () => change('cloud'))
    expect(signal.aborted).toBe(true)
    await act(async () => finish(response))
    expect(app.container.querySelector('.dive-results')).toBeNull()
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    expect(mocks.run.mock.calls[1][3]).toBe('cloud')
    expect(app.container.querySelector('.dive-results')?.textContent).toContain('Generated with Local Nano')
  } finally { await app.close() }
})

it('lets the reader cancel and retry and disables original-PDF uploads in Nano mode', async () => {
  saved = 'nano'
  mocks.open.mockResolvedValue({ getAll: async () => [{ ...source, pdfUrl: 'https://paper.test/a.pdf' }], getAllFromIndex: async () => [makeCitation(source, source.chunks[0], [])] })
  let finish!: (result: typeof response) => void
  mocks.run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const app = await mount()
  try {
    expect(app.container.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled).toBe(true)
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    const signal: AbortSignal = mocks.run.mock.calls[0][0].signal
    await act(async () => app.container.querySelector<HTMLButtonElement>('.dive-loading button')!.click())
    expect(signal.aborted).toBe(true)
    await act(async () => finish(response))
    expect(app.container.querySelector('.dive-results')).toBeNull()
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    expect(mocks.run).toHaveBeenCalledTimes(2)
    expect(app.container.querySelector('.dive-results')).toBeTruthy()
  } finally { await app.close() }
})

it('fails closed for corrupt or unreadable preferences and defaults a missing preference to Auto', async () => {
  expect(engineMode(undefined)).toBe('auto')
  expect(engineMode('invalid')).toBe('nano')
  expect(engineMode(null)).toBe('nano')
  vi.stubGlobal('chrome', { storage: { local: { get: async () => { throw Error('Denied') } } } })
  expect(await readEngineMode()).toBe('nano')
})

function draft(container: HTMLElement, value: string) {
  const input = container.querySelector<HTMLInputElement>('.spotlight input')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

it('keeps completed insights when clearing the question and replaces them only after a new Explore succeeds', async () => {
  const app = await mount()
  try {
    await act(async () => draft(app.container, 'Original question'))
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    const completed = app.container.querySelector('.synthesis')
    expect(app.container.querySelector('.dive-result-query')?.textContent).toBe('Results for: Original question')
    await act(async () => draft(app.container, ''))
    expect(app.container.querySelector('.synthesis')).toBe(completed)
    expect(mocks.run).toHaveBeenCalledOnce()

    await act(async () => draft(app.container, 'New question'))
    let finish!: (result: typeof response) => void
    mocks.run.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    const submit = app.container.querySelector<HTMLButtonElement>('.spotlight button')!
    expect(submit.disabled).toBe(true)
    expect(submit.getAttribute('aria-busy')).toBe('true')
    expect(submit.textContent).toBe('Exploring…')
    expect(app.container.querySelector('.dive-loading [role="status"] svg')).toBeTruthy()
    expect(app.container.querySelectorAll('.dive-loading-card')).toHaveLength(3)
    expect(app.container.querySelector('.dive-results')).toBeNull()
    await act(async () => mocks.run.mock.calls[1][5]('On-device analysis: 1 of 2 text windows'))
    expect(app.container.querySelector('.dive-loading [role="status"]')?.textContent).toContain('1 of 2')
    const updated = { ...response, insights: [{ heading: 'Updated', claims: [{ text: 'A new grounded insight.', sources: [1] }] }] }
    await act(async () => finish(updated))
    expect(app.container.querySelector('.dive-loading')).toBeNull()
    expect(submit.disabled).toBe(false)
    expect(submit.getAttribute('aria-busy')).toBe('false')
    expect(app.container.querySelector('.dive-result-query')?.textContent).toBe('Results for: New question')
    expect(app.container.querySelector('.dive-results')?.textContent).toContain('A new grounded insight.')
    expect(app.container.querySelector('.dive-results')?.textContent).not.toContain('Fewer bytes are sent.')
  } finally { await app.close() }
})

it.each(['cancel', 'error', 'edit'])('restores completed insights after %s and rejects late replacements', async action => {
  const app = await mount()
  try {
    await act(async () => draft(app.container, 'Original question'))
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    await act(async () => draft(app.container, 'Another question'))
    let finish!: (result: typeof response) => void
    let fail!: (error: Error) => void
    mocks.run.mockImplementationOnce(() => new Promise((resolve, reject) => { finish = resolve; fail = reject }))
    await act(async () => app.container.querySelector<HTMLButtonElement>('.spotlight button')!.click())
    const signal: AbortSignal = mocks.run.mock.calls[1][0].signal
    if (action === 'error') {
      await act(async () => fail(new Error('Service unavailable')))
      expect(app.container.querySelector('[role="alert"]')?.textContent).toContain('Service unavailable')
    } else {
      await act(async () => {
        if (action === 'edit') draft(app.container, '')
        else app.container.querySelector<HTMLButtonElement>('.dive-loading button')!.click()
      })
      expect(signal.aborted).toBe(true)
      await act(async () => finish({ ...response, insights: [{ heading: 'Late', claims: [{ text: 'Discard this late answer.', sources: [1] }] }] }))
    }
    expect(app.container.querySelector('.dive-loading')).toBeNull()
    expect(app.container.querySelector('.dive-result-query')?.textContent).toBe('Results for: Original question')
    expect(app.container.querySelector('.dive-results')?.textContent).toContain('Fewer bytes are sent.')
    expect(app.container.querySelector('.dive-results')?.textContent).not.toContain('Discard this late answer.')
    expect(mocks.run).toHaveBeenCalledTimes(2)
    expect(app.container.querySelector<HTMLButtonElement>('.spotlight button')!.disabled).toBe(false)
  } finally { await app.close() }
})
