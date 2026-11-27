import { expect, it } from 'vitest'
import {
  evaluationPrompt,
  questionPrompt,
  jsonConstraint,
  SocraticEvaluationResponse,
  synthesisPrompt,
} from '../../src/ai/prompts'
import { makeCitation } from '../../src/extraction/metadata-parser'

it('targets the selected study focus without changing the source quote or inventing whole-paper coverage', () => {
  const quote = 'We assume access to consistent feedback.'
  const focused = questionPrompt(quote, 'limitation')
  expect(focused.text).toContain('assumption or limitation explicitly supported by this excerpt')
  expect(focused.text).toContain('Do not assume this passage represents the entire paper')
  expect(JSON.parse(focused.text.split('\n').at(-1)!).quote).toBe(quote)
  expect(questionPrompt(quote).text).toContain('specific mechanism or constraint')
})

it('resolves grouped, ranged, and repeated chips against the supplied passages', () => {
  const citations = ['First paper', 'Second paper', 'Third paper'].map((title, index) =>
    makeCitation(
      { id: String(index), title, sourceUrl: title, authors: ['Author'] },
      { text: title + ' excerpt.', locator: { page: index + 1 } },
      [],
    ),
  )
  const req = synthesisPrompt('Compare findings', citations)
  const result = req.responseSchema.parse({
    summary: 'The findings agree [1, 2]. A second comparison [2–3] confirms this [1].',
    sources: [{ chipIndex: 1, citationId: 'invented' }],
  })
  expect(result).toEqual({
    summary: 'The findings agree [1][2]. A second comparison [2][3] confirms this [1].',
    sources: citations.map((citation, i) => ({ chipIndex: i + 1, citationId: citation.id })),
    keyThemes: [],
  })
  expect(jsonConstraint(req.responseSchema).properties).not.toHaveProperty('sources')
})

it('requires verdict-specific fields and accepts at most 25 words in a probe', () => {
  const parse = (verdict: string, probe_question?: string, grounded_explanation?: string) =>
    SocraticEvaluationResponse.safeParse({
      verdict,
      reasoning: 'Evidence',
      probe_question,
      grounded_explanation,
    }).success
  expect(parse('mastered')).toBe(true)
  expect(parse('maybe')).toBe(false)
  expect(parse('missed')).toBe(false)
  expect(parse('missed', undefined, 'Grounded')).toBe(true)
  expect(parse('partial_probing')).toBe(false)
  expect(parse('partial_probing', 'why '.repeat(25))).toBe(true)
  expect(parse('partial_probing', 'why '.repeat(26))).toBe(false)
  expect(jsonConstraint(evaluationPrompt('quote', []).responseSchema).type).toBe('object')
})
it('rejects missing and out-of-range passage numbers', () => {
  const quote = makeCitation(
    { id: 'd', title: 'P', sourceUrl: 'p', authors: ['A'] },
    { text: 'Excerpt', locator: { page: 1 } },
    [],
  )
  const req = synthesisPrompt('topic', [quote])
  expect(req.responseSchema.parse({ summary: 'Claim [1]' }).sources).toEqual([
    { chipIndex: 1, citationId: quote.id },
  ])
  expect(() => req.responseSchema.parse({ summary: 'Claim [1–99999999999999999999]' })).toThrow(
    'outside the supplied sources',
  )
  expect(() => req.responseSchema.parse({ summary: 'Claim without a source' })).toThrow(
    'without passage citations',
  )
  expect(() => synthesisPrompt('topic', [])).toThrow()
})
