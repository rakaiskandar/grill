import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { exploreDeepDive, planLocalEvidence } from '../../src/ai/local-deep-dive'
import { deepDivePrompt, documentEvidence } from '../../src/ai/deep-dive'
import { makeCitation } from '../../src/extraction/metadata-parser'
import { defaults } from '../../src/firebase/remote-config'
import type { ModelRequest } from '../../src/ai/types'

const mocks = vi.hoisted(() => ({ infer: vi.fn(), availability: vi.fn(), prepare: vi.fn(), count: vi.fn() }))
vi.mock('../../src/ai/hybrid-router', () => ({ infer: mocks.infer }))
vi.mock('../../src/ai/nano-client', () => ({
  nanoAvailability: mocks.availability, prepareNano: mocks.prepare, countPromptTokens: mocks.count,
}))
const source = { id: 'doc', title: 'Paper', sourceUrl: 'https://paper.test', authors: [] }
function evidence(texts = ['Compression reduces transmitted bytes.']) {
  return documentEvidence(texts.map((text, index) => makeCitation(source, { text, locator: { paragraph: index + 1 } }, [])), source.id)
}
function input(texts?: string[]) {
  const rows = evidence(texts)
  return { rows, request: deepDivePrompt('Why?', 'Paper', rows) }
}
const cloudResult = { status: 'insufficient', message: 'No cloud evidence.', insights: [] }
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ routing_config: defaults }) } } })
  mocks.availability.mockResolvedValue('available')
  mocks.prepare.mockResolvedValue({})
  mocks.count.mockImplementation(async (text: string) => Math.ceil(text.length / 4))
  mocks.infer.mockImplementation(async (request: ModelRequest<unknown>, mode: string) => {
    if (mode === 'cloud') return cloudResult
    const data = JSON.parse(request.text.split('\n').at(-1)!)
    if (data.candidates) return { ids: [data.candidates[0].id] }
    return { status: 'sufficient', insights: [{ heading: 'Mechanism', text: 'Grounded claim ' + data.source, sources: [data.source] }] }
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('covers every source character in ordered, bounded windows without filtering by query', async () => {
  const text = ('An unrelated but captured statement. ').repeat(40).trim()
  const rows = evidence([text, 'A second passage.'])
  const plan = await planLocalEvidence('Another topic', rows, 160)
  expect(plan.length).toBeGreaterThan(2)
  expect(plan.filter(window => window.source === 1).map(window => window.text).join('')).toBe(text)
  expect(plan.at(-1)?.source).toBe(2)
  for (const [index, window] of plan.entries()) {
    expect(window.end - window.start).toBe(window.text.length)
    if (index && plan[index - 1].source === window.source) expect(window.start).toBe(plan[index - 1].end)
  }
  const count = mocks.count.mock.calls.map(([text]) => Math.ceil(text.length / 4))
  expect(count.some(tokens => tokens > 160)).toBe(true)
})

it('processes all passages sequentially, selects existing claims, and reports the verified local route', async () => {
  const { rows, request } = input(Array.from({ length: 8 }, (_, index) => 'Source ' + index))
  const route = vi.fn()
  const progress = vi.fn()
  let active = 0
  let maximum = 0
  const generate = mocks.infer.getMockImplementation()!
  mocks.infer.mockImplementation(async (...args) => {
    active++
    maximum = Math.max(maximum, active)
    await Promise.resolve()
    const result = await generate(...args)
    active--
    return result
  })
  const result = await exploreDeepDive(request, rows, 'Why?', 'nano', route, progress)
  expect(maximum).toBe(1)
  expect(mocks.infer.mock.calls.filter(([req]) => !req.text.includes('"candidates":'))).toHaveLength(8)
  expect(mocks.infer.mock.calls.every(([, mode]) => mode === 'nano')).toBe(true)
  expect(result.insights.length).toBeLessThanOrEqual(5)
  expect(result.insights[0].claims[0]).toEqual({ text: 'Grounded claim 1', sources: [1] })
  expect(route).toHaveBeenCalledExactlyOnceWith('Local Nano')
  expect(progress).toHaveBeenCalledWith('On-device analysis: 8 of 8 text windows')
})

it.each(['unavailable', 'downloadable', 'downloading'])('uses one whole-request Auto fallback for %s', async status => {
  mocks.availability.mockResolvedValue(status)
  const { rows, request } = input(['First evidence.', 'Second evidence.'])
  await expect(exploreDeepDive(request, rows, 'Why?', 'auto', vi.fn(), vi.fn())).resolves.toEqual(cloudResult)
  expect(mocks.infer).toHaveBeenCalledExactlyOnceWith(request, 'cloud')
  expect(mocks.prepare).not.toHaveBeenCalled()
})

it('waits for model setup in Nano-only mode and does not require network or App Check', async () => {
  mocks.availability.mockResolvedValue('downloadable')
  const fetch = vi.fn().mockRejectedValue(Error('Offline'))
  vi.stubGlobal('fetch', fetch)
  const { rows, request } = input()
  await exploreDeepDive(request, rows, 'Why?', 'nano', vi.fn(), vi.fn())
  expect(mocks.prepare).toHaveBeenCalledOnce()
  expect(fetch).not.toHaveBeenCalled()
  expect(mocks.infer.mock.calls.every(([, mode]) => mode === 'nano')).toBe(true)
})

it('rejects out-of-window references without uploading in Nano mode', async () => {
  mocks.infer.mockResolvedValue({ status: 'sufficient', insights: [{ heading: 'Bad', text: 'Wrong reference', sources: [2] }] })
  const { rows, request } = input(['First.', 'Second.'])
  await expect(exploreDeepDive(request, rows, 'Why?', 'nano', vi.fn(), vi.fn())).rejects.toThrow('outside')
  expect(mocks.infer).toHaveBeenCalledOnce()
  expect(mocks.infer.mock.calls[0][1]).toBe('nano')
})

it('discards failed local candidates and sends the complete original request once on Auto fallback', async () => {
  mocks.infer.mockRejectedValueOnce(Error('Malformed JSON'))
  const { rows, request } = input(['First.', 'Second.'])
  const route = vi.fn()
  await exploreDeepDive(request, rows, 'Why?', 'auto', route, vi.fn())
  expect(mocks.infer).toHaveBeenLastCalledWith(request, 'cloud')
  expect(mocks.infer.mock.calls.filter(([, mode]) => mode === 'cloud')).toHaveLength(1)
  expect(request.text).toContain('First.')
  expect(request.text).toContain('Second.')
  expect(route).toHaveBeenCalledExactlyOnceWith('Cloud Gemini')
})

it('cancels an in-flight local request without starting another batch or cloud fallback', async () => {
  const controller = new AbortController()
  mocks.infer.mockImplementation(() => new Promise(() => {}))
  const { rows, request } = input(['First.', 'Second.'])
  const work = exploreDeepDive({ ...request, signal: controller.signal }, rows, 'Why?', 'auto', vi.fn(), vi.fn())
  const rejection = expect(work).rejects.toThrow('Stop')
  await vi.waitFor(() => expect(mocks.infer).toHaveBeenCalledOnce())
  controller.abort(new Error('Stop'))
  await rejection
  expect(mocks.infer.mock.calls.every(([, mode]) => mode === 'nano')).toBe(true)
})

it('times out a hung local generation and permits only the whole Auto fallback', async () => {
  vi.useFakeTimers()
  mocks.infer.mockImplementationOnce(() => new Promise(() => {}))
  const { rows, request } = input()
  const work = exploreDeepDive(request, rows, 'Why?', 'auto', vi.fn(), vi.fn())
  await vi.advanceTimersByTimeAsync(30_001)
  await expect(work).resolves.toEqual(cloudResult)
  expect(mocks.infer).toHaveBeenLastCalledWith(request, 'cloud')
})

it('rejects PDF attachments locally and routes consented Auto PDF analysis directly to cloud', async () => {
  const { rows, request } = input()
  const pdfRequest = { ...request, document: { label: 'PDF', mimeType: 'application/pdf' as const, data: 'pdf' } }
  await expect(exploreDeepDive(pdfRequest, rows, 'Why?', 'nano', vi.fn(), vi.fn())).rejects.toThrow('requires Cloud')
  await exploreDeepDive(pdfRequest, rows, 'Why?', 'auto', vi.fn(), vi.fn())
  expect(mocks.availability).not.toHaveBeenCalled()
  expect(mocks.infer).toHaveBeenCalledExactlyOnceWith(pdfRequest, 'cloud')
})

it('rejects an unusable query budget and excessive local work without silently dropping evidence', async () => {
  await expect(planLocalEvidence('x'.repeat(1000), evidence(['A word.']), 50)).rejects.toThrow('context budget')
  await expect(planLocalEvidence('Why?', evidence([('word ').repeat(5000)]), 110)).rejects.toThrow('240-window')
})

it('returns insufficient evidence when all windows are irrelevant, without cloud fallback', async () => {
  mocks.infer.mockResolvedValue({ status: 'insufficient', insights: [] })
  const { rows, request } = input(['First.', 'Second.'])
  const result = await exploreDeepDive(request, rows, 'Why?', 'auto', vi.fn(), vi.fn())
  expect(result.status).toBe('insufficient')
  expect(result.insights).toEqual([])
  expect(mocks.infer).toHaveBeenCalledTimes(2)
  expect(mocks.infer.mock.calls.every(([, mode]) => mode === 'nano')).toBe(true)
})

it('rejects invented candidate IDs and never uploads a Nano-only selection failure', async () => {
  const generate = mocks.infer.getMockImplementation()!
  mocks.infer.mockImplementation(async (request, mode) => request.text.includes('"candidates":') ? { ids: [9999] } : generate(request, mode))
  const { rows, request } = input(Array.from({ length: 6 }, (_, index) => 'Evidence ' + index))
  await expect(exploreDeepDive(request, rows, 'Why?', 'nano', vi.fn(), vi.fn())).rejects.toThrow()
  expect(mocks.infer.mock.calls.every(([, mode]) => mode === 'nano')).toBe(true)
})

it('respects local and synthesis kill switches without making local-only generation calls', async () => {
  const { rows, request } = input()
  for (const policy of [{ ...defaults, local_enabled: false }, { ...defaults, enable_cross_quote_synthesis: false }]) {
    vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ routing_config: policy }) } } })
    await expect(exploreDeepDive(request, rows, 'Why?', 'nano', vi.fn(), vi.fn())).rejects.toThrow('disabled')
  }
  expect(mocks.infer).not.toHaveBeenCalled()
})
