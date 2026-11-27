import { beforeEach, expect, it, vi } from 'vitest'
import { SocraticSession } from '../../src/session/socratic-fsm'
import { rankQuotes } from '../../src/session/quote-triager'
import { makeCitation } from '../../src/extraction/metadata-parser'

const { put, committed, notifyDeckChange } = vi.hoisted(() => ({
  put: vi.fn(),
  committed: vi.fn(),
  notifyDeckChange: vi.fn(),
}))
vi.mock('../../src/storage/db', () => ({
  notifyDeckChange,
  openGrillDB: async () => ({
    transaction: () => ({ objectStore: () => ({ put }), done: committed() }),
  }),
}))
const citation = makeCitation(
  { id: 'd', title: 'P', sourceUrl: 'p', authors: [] },
  { text: 'Excerpt.', locator: {} },
  [],
)
const partial = { verdict: 'partial_probing', reasoning: 'Incomplete', probe_question: 'Why?' }
beforeEach(() => {
  put.mockReset()
  notifyDeckChange.mockReset()
  committed.mockReset().mockResolvedValue(undefined)
})
function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>(accept => {
    resolve = accept
  })
  return { resolve, promise }
}

it('retries a failed card write without evaluating the learner again', async () => {
  const generate = vi
    .fn()
    .mockResolvedValue({ verdict: 'missed', grounded_explanation: 'Explanation' })
  put.mockRejectedValueOnce(Error('offline'))
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await fsm.answer(' ')
  expect(generate).not.toHaveBeenCalled()
  await expect(fsm.answer('Unsure')).rejects.toThrow('offline')
  expect(fsm.state.phase).toBe('missed')
  await fsm.saveFailure()
  expect(fsm.state.phase).toBe('cardGenerated')
})

it('caps probes at two, reveals the excerpt and saves exactly one linked failure card', async () => {
  const generate = vi
    .fn()
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce({ front: 'Why?', back: citation.text })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await fsm.answer('Partial')
  expect(fsm.state.probes).toBe(1)
  await fsm.answer('Still partial')
  expect(fsm.state.probes).toBe(2)
  await fsm.answer('Unresolved')
  await fsm.saveFailure()
  await fsm.answer('Duplicate')
  expect(fsm.state.phase).toBe('cardGenerated')
  expect(fsm.state.explanation).toBe(citation.text)
  expect(put).toHaveBeenCalledTimes(2)
  expect(put).toHaveBeenCalledWith(
    expect.objectContaining({ citationId: citation.id, cachedQuote: citation.text }),
  )
})
it('ignores late missed verdicts after a manual override', async () => {
  const delayed = deferred()
  const generate = vi.fn().mockReturnValue(delayed.promise)
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  const answer = fsm.answer('answer')
  await fsm.answer('duplicate')
  fsm.markUnderstood()
  delayed.resolve({ verdict: 'missed', grounded_explanation: citation.text })
  await answer
  expect(fsm.state.phase).toBe('mastered')
  expect(generate).toHaveBeenCalledTimes(1)
  expect(put).not.toHaveBeenCalled()
})
it('accepts mastery on the second follow-up without generating a card', async () => {
  const generate = vi
    .fn()
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce(partial)
    .mockResolvedValueOnce({
      verdict: 'mastered',
      reasoning: 'The learner explained the mechanism.',
    })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await fsm.answer('First attempt')
  await fsm.answer('Partial explanation')
  await fsm.answer('Complete explanation')
  expect(fsm.state.phase).toBe('mastered')
  expect(fsm.state.probes).toBe(2)
  expect(generate.mock.calls.map(([request]) => request.task)).toEqual([
    'evaluation',
    'evaluation',
    'evaluation',
  ])
  expect(put).not.toHaveBeenCalled()
})
it('restores a retryable evaluation after errors and skips cards on mastery', async () => {
  const generate = vi
    .fn()
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValue({ verdict: 'mastered' })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await expect(fsm.answer('first')).rejects.toThrow('offline')
  await fsm.answer('retry')
  expect(fsm.state.phase).toBe('mastered')
  expect(put).not.toHaveBeenCalled()
})
it('writes the original question and grounded explanation and waits for the commit before showing success', async () => {
  const transaction = deferred()
  committed.mockReturnValue(transaction.promise)
  const generate = vi
    .fn()
    .mockResolvedValue({ verdict: 'missed', grounded_explanation: 'Grounded explanation' })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  const pending = fsm.answer('Unsure')
  await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  expect(fsm.state.phase).toBe('missed')
  expect(notifyDeckChange).not.toHaveBeenCalled()
  expect(put).toHaveBeenCalledWith(
    expect.objectContaining({
      id: expect.any(String),
      documentId: citation.documentId,
      citationId: citation.id,
      front: 'How?',
      back: 'Grounded explanation',
      cachedQuote: citation.text,
      createdAt: expect.any(String),
      archived: false,
    }),
  )
  transaction.resolve(undefined)
  await pending
  expect(fsm.state.phase).toBe('cardGenerated')
  expect(notifyDeckChange).toHaveBeenCalledOnce()
  expect(generate).toHaveBeenCalledOnce()
})

it('removes reference-only lines and citation numbers from scoring', () => {
  const quotes = [
    '[12] T. Author. DOI: 10.1000/112233',
    'Smith et al. (Author, 2020)',
    'A claim yields 12% (Author, 2020) [5].',
  ].map(text => ({ text, locator: {} }))
  expect(rankQuotes(quotes)).toEqual([{ ...quotes[2], score: 4.5, focus: 'evidence' }])
})

it('retains glossary, metric and causal signal scores for fallback ranking', () => {
  const quotes = ['empty', 'ML yields 20% because C++', 'MLP', '2', '3', '4', '5'].map(text => ({
    text,
    locator: {},
  }))
  const ranked = rankQuotes(quotes, ['ML', 'C++'])
  expect(ranked).toHaveLength(5)
  expect(ranked[0].score).toBe(10)
  expect(ranked[1].text).toBe('2')
})
