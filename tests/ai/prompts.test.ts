import { expect, it } from 'vitest'
import { evaluationPrompt, jsonConstraint, SocraticEvaluationResponse, synthesisPrompt } from '../../src/ai/prompts'
import { makeCitation } from '../../src/extraction/metadata-parser'

it('keeps each citation chip tied to its original passage across papers', () => {
  const citations = ['First paper', 'Second paper'].map((title, index) => makeCitation(
    { id: String(index), title, sourceUrl: title, authors: ['Author'] },
    { text: title + ' excerpt.', locator: { page: index + 1 } }, [],
  ))
  const req = synthesisPrompt('Compare findings', citations)
  const sources = citations.map((c, i) => ({
    chipIndex: i + 1, citationId: c.id, citationKey: c.citationKey, paperTitle: c.paperTitle,
    authors: c.authors, locator: JSON.stringify(c.locator), quoteText: c.text,
  }))
  const result = { summary: 'First finding [1]. Second finding [2]. Both agree [1][2].', sources, keyThemes: [] }
  expect(req.responseSchema.safeParse(result).success).toBe(true)
  const swapped = sources.map((s, i) => ({ ...s, chipIndex: sources[1 - i].chipIndex }))
  expect(req.responseSchema.safeParse({ ...result, sources: swapped }).success).toBe(false)
})

it('requires verdict-specific fields and accepts at most 25 words in a probe', () => {
  const parse = (verdict: string, probe_question?: string, grounded_explanation?: string) =>
    SocraticEvaluationResponse.safeParse({ verdict, reasoning: 'Evidence', probe_question, grounded_explanation }).success
  expect(parse('mastered')).toBe(true)
  expect(parse('maybe')).toBe(false)
  expect(parse('missed')).toBe(false)
  expect(parse('missed', undefined, 'Grounded')).toBe(true)
  expect(parse('partial_probing')).toBe(false)
  expect(parse('partial_probing', 'why '.repeat(25))).toBe(true)
  expect(parse('partial_probing', 'why '.repeat(26))).toBe(false)
  expect(jsonConstraint(evaluationPrompt('quote', []).responseSchema).type).toBe('object')
})
it('rejects mismatched chips and fabricated source metadata', () => {
  const quote = makeCitation({ id: 'd', title: 'P', sourceUrl: 'p', authors: ['A'] }, { text: 'Excerpt', locator: { page: 1 } }, [])
  const req = synthesisPrompt('topic', [quote])
  const sources = JSON.parse(req.text.split('\n').at(-1)!).sources
  const result = { summary: 'Claim [1]', sources, keyThemes: [] }
  expect(req.responseSchema.parse(result)).toEqual(result)
  expect(req.responseSchema.safeParse({ ...result, summary: 'Claim [2]' }).success).toBe(false)
  expect(req.responseSchema.safeParse({ ...result, sources: [{ ...sources[0], quoteText: 'Invented' }] }).success).toBe(false)
  expect(() => synthesisPrompt('topic', [])).toThrow()
})
