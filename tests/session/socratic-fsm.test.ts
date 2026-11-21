import { beforeEach, expect, it, vi } from 'vitest'
import { SocraticSession } from '../../src/session/socratic-fsm'
import { rankQuotes } from '../../src/session/quote-triager'
import { makeCitation } from '../../src/extraction/metadata-parser'

const put = vi.hoisted(() => vi.fn())
vi.mock('../../src/storage/db', () => ({ openGrillDB: async () => ({
  transaction: () => ({ objectStore: () => ({ put }), done: Promise.resolve() }),
}) }))
const citation = makeCitation({ id: 'd', title: 'P', sourceUrl: 'p', authors: [] }, { text: 'Excerpt.', locator: {} }, [])
const partial = { verdict: 'partial_probing', reasoning: 'Incomplete', probe_question: 'Why?' }
beforeEach(() => put.mockClear())
function deferred() {
  let resolve!: (value: unknown) => void
  const promise = new Promise<unknown>(accept => { resolve = accept })
  return { resolve, promise }
}

it('retries a failed card write without evaluating the learner again', async () => {
  const generate = vi.fn().mockResolvedValueOnce({ verdict: 'missed', grounded_explanation: 'Explanation' })
    .mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce({ front: 'Question', back: 'Answer' })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await fsm.answer(' ')
  expect(generate).not.toHaveBeenCalled()
  await expect(fsm.answer('Unsure')).rejects.toThrow('offline')
  expect(fsm.state.phase).toBe('missed')
  await fsm.saveFailure()
  expect(fsm.state.phase).toBe('cardGenerated')
})

it('caps probes at two, reveals the excerpt and saves exactly one linked failure card', async () => {
  const generate = vi.fn().mockResolvedValueOnce(partial).mockResolvedValueOnce(partial).mockResolvedValueOnce(partial)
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
  expect(put).toHaveBeenCalledWith(expect.objectContaining({ citationId: citation.id, cachedQuote: citation.text }))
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
  const generate = vi.fn().mockResolvedValueOnce(partial).mockResolvedValueOnce(partial)
    .mockResolvedValueOnce({ verdict: 'mastered', reasoning: 'The learner explained the mechanism.' })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await fsm.answer('First attempt')
  await fsm.answer('Partial explanation')
  await fsm.answer('Complete explanation')
  expect(fsm.state.phase).toBe('mastered')
  expect(fsm.state.probes).toBe(2)
  expect(generate.mock.calls.map(([request]) => request.task)).toEqual(['evaluation', 'evaluation', 'evaluation'])
  expect(put).not.toHaveBeenCalled()
})
it('restores a retryable evaluation after errors and skips cards on mastery', async () => {
  const generate = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValue({ verdict: 'mastered' })
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  await expect(fsm.answer('first')).rejects.toThrow('offline')
  await fsm.answer('retry')
  expect(fsm.state.phase).toBe('mastered')
  expect(put).not.toHaveBeenCalled()
})
it('drops a pending failure card if the reader overrides during generation', async () => {
  const card = deferred()
  const generate = vi.fn().mockResolvedValueOnce({ verdict: 'missed', grounded_explanation: 'Quote' }).mockReturnValueOnce(card.promise)
  const fsm = new SocraticSession(citation, 'How?', vi.fn(), generate)
  const pending = fsm.answer('Unsure')
  await Promise.resolve()
  fsm.markUnderstood()
  card.resolve({ front: 'Q', back: 'A' })
  await pending
  expect(put).not.toHaveBeenCalled()
})
it('ranks five excerpts by glossary occurrences, metrics and causal words', () => {
  const quotes = ['empty', 'ML yields 20% because C++', 'MLP', '2', '3', '4', '5'].map(text => ({ text, locator: {} }))
  const ranked = rankQuotes(quotes, ['ML', 'C++'])
  expect(ranked).toHaveLength(5)
  expect(ranked[0].score).toBe(10)
  expect(ranked[1].text).toBe('2')
})
