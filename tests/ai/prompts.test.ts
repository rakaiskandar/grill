import { expect, it } from 'vitest'
import {
  evaluationPrompt,
  questionPrompt,
  jsonConstraint,
  SocraticEvaluationResponse,
} from '../../src/ai/prompts'

it('targets the selected study focus without changing the source quote or inventing whole-paper coverage', () => {
  const quote = 'We assume access to consistent feedback.'
  const focused = questionPrompt(quote, 'limitation')
  expect(focused.text).toContain('assumption or limitation explicitly supported by this excerpt')
  expect(focused.text).toContain('Do not assume this passage represents the entire paper')
  expect(JSON.parse(focused.text.split('\n').at(-1)!).quote).toBe(quote)
  expect(questionPrompt(quote).text).toContain('specific mechanism or constraint')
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
