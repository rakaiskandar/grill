import { expect, it } from 'vitest'
import { rankQuotes } from '../../src/session/quote-triager'
import type { ExtractedQuote } from '../../src/extraction/types'

function passage(text: string, page = 1, section?: string): ExtractedQuote {
  return { text, locator: { page, section } }
}

it('reserves qualitative study targets despite numeric-heavy results', () => {
  const contribution = passage('We propose a framework for learning from scarce feedback.', 1)
  const mechanism = passage('The algorithm consists of a search stage and a refinement stage.', 2)
  const limitation = passage('We assume access to consistent feedback from a single evaluator.', 4)
  const implication = passage(
    'In practice, this introduces a trade-off between cost and coverage.',
    5,
  )
  const results = Array.from({ length: 7 }, (_, i) =>
    passage('Experiments measured trial ' + i + ': 90% 80% 70% 60% 50% 40%.', 3),
  )
  const ranked = rankQuotes([...results, contribution, mechanism, limitation, implication])
  expect(ranked.map(row => row.focus)).toEqual([
    'contribution',
    'mechanism',
    'evidence',
    'limitation',
    'implication',
  ])
  expect(ranked.map(row => row.text)).toEqual([
    contribution.text,
    mechanism.text,
    results[0].text,
    limitation.text,
    implication.text,
  ])
  expect(ranked[0].score).toBeLessThan(ranked[2].score)
  expect(ranked[3].locator).toBe(limitation.locator)
})

it('fills unsupported focuses with general passages without inventing categories', () => {
  const ranked = rankQuotes([
    passage('Experiments measured accuracy against a baseline.'),
    passage('Readers discuss the terminology of the subject.'),
    passage('A separate paragraph describes a historical setting.'),
  ])
  expect(ranked.map(row => row.focus)).toEqual(['evidence', 'general', 'general'])
  expect(ranked).toHaveLength(3)
  expect(rankQuotes([])).toEqual([])
})

it('preserves the only limitation candidate when another mechanism passage is available', () => {
  const limitation = passage('The algorithm is limited to one operating condition.')
  const mechanism = passage('The algorithm consists of a sampling stage and a ranking stage.')
  const ranked = rankQuotes([limitation, mechanism])
  expect(ranked.map(row => ({ text: row.text, focus: row.focus }))).toEqual([
    { text: mechanism.text, focus: 'mechanism' },
    { text: limitation.text, focus: 'limitation' },
  ])
})

it('uses section headings as focus cues and prefers another page for comparable candidates', () => {
  const contribution = passage('We introduce an alternative objective.', 1)
  const samePage = passage('The algorithm uses a lookup operation.', 1)
  const anotherPage = passage('The algorithm uses an iterative search operation.', 2)
  const assumption = passage(
    'The evaluated setting excludes external interventions.',
    3,
    'Assumptions',
  )
  const ranked = rankQuotes([contribution, samePage, anotherPage, assumption])
  expect(ranked.find(row => row.focus === 'mechanism')?.text).toBe(anotherPage.text)
  expect(ranked.find(row => row.focus === 'limitation')?.text).toBe(assumption.text)
})

it('preserves input order for tied general passages and never returns more than five', () => {
  const input = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta'].map(text => passage(text))
  expect(rankQuotes(input).map(row => row.text)).toEqual(input.slice(0, 5).map(row => row.text))
})

it('deduplicates normalized text while preserving the first original passage', () => {
  const original = passage('We propose a compact representation.', 2)
  const duplicate = passage('  WE PROPOSE   A COMPACT REPRESENTATION. ', 9)
  expect(rankQuotes([original, duplicate])).toEqual([
    { ...original, score: 0, focus: 'contribution' },
  ])
})

it('does not spend multiple slots on strongly overlapping passages', () => {
  const text =
    'A detailed account describes independent components operating across distributed systems with explicit boundaries between separate processing stages.'
  const ranked = rankQuotes([
    passage(text),
    passage(text + ' Additional context.'),
    passage('An unrelated paragraph considers language learning in childhood.'),
  ])
  expect(ranked).toHaveLength(2)
  expect(ranked[0].text).toBe(text)
})

it('keeps stored excerpts and locators unchanged while filtering reference-only candidates', () => {
  const quote = passage('We assume a fixed budget [12].\nThe setting is limited to one task.', 4)
  const input = [passage('[22] Author. DOI: 10.1234/example'), quote]
  const original = structuredClone(input)
  expect(rankQuotes(input)).toEqual([{ ...quote, score: 0, focus: 'limitation' }])
  expect(input).toEqual(original)
})
