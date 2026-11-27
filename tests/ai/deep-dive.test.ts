import { expect, it } from 'vitest'
import { deepDivePrompt, documentEvidence, type DiveEvidence } from '../../src/ai/deep-dive'
import { makeCitation } from '../../src/extraction/metadata-parser'
import { rankQuotes } from '../../src/session/quote-triager'

const paper = { id: 'doc', title: 'Policy learning', authors: [], sourceUrl: 'https://paper.test' }
const quote = makeCitation(
  paper,
  { text: 'Sparse rewards leave more policies available.', locator: { page: 2 } },
  [],
)
const evidence: DiveEvidence[] = [
  { kind: 'passage', citation: quote },
  { kind: 'page', page: 4, data: 'base64' },
]
const insight = {
  heading: 'Policy constraints',
  claims: [{ text: 'Sparse rewards can leave more policies available.', sources: [1, 2] }],
}

it('accepts supported claims and exposes separately labeled PDF image evidence', () => {
  const prompt = deepDivePrompt('reinforcement learning', paper.title, evidence)
  expect(
    prompt.responseSchema.parse({ status: 'sufficient', message: '', insights: [insight] })
      .insights,
  ).toEqual([insight])
  expect(prompt.text).toContain(quote.text)
  expect(prompt.images).toEqual([
    { label: 'Evidence [2]: PDF page 4', mimeType: 'image/jpeg', data: 'base64' },
  ])
  expect(prompt.text).not.toContain('base64')
})

it.each([[], [0], [-1], [1.5], [3]].map(sources => ({ sources })))(
  'rejects uncited or out-of-range claim references $sources',
  ({ sources }) => {
    const prompt = deepDivePrompt('topic', paper.title, evidence)
    expect(
      prompt.responseSchema.safeParse({
        status: 'sufficient',
        message: '',
        insights: [{ ...insight, claims: [{ text: 'A claim.', sources }] }],
      }).success,
    ).toBe(false)
  },
)

it('requires a meaningful insufficient-evidence response without fabricated insights', () => {
  const { responseSchema } = deepDivePrompt('unknown topic', paper.title, evidence)
  expect(
    responseSchema.parse({
      status: 'insufficient',
      message: 'The supplied pages do not address the topic.',
      insights: [],
    }).status,
  ).toBe('insufficient')
  expect(
    responseSchema.safeParse({ status: 'insufficient', message: '', insights: [] }).success,
  ).toBe(false)
  expect(
    responseSchema.safeParse({ status: 'insufficient', message: 'Unclear.', insights: [insight] })
      .success,
  ).toBe(false)
  expect(
    responseSchema.safeParse({ status: 'sufficient', message: '', insights: [] }).success,
  ).toBe(false)
})

it('includes every captured passage, including ones the former sampler skipped, and excludes other documents', () => {
  const all = Array.from({ length: 60 }, (_, i) => ({ ...quote, id: String(i) }))
  // Grill deduplicates these passages; Deep Dive must still retain all distinct citations.
  expect(rankQuotes(all)).toHaveLength(1)
  const foreign = { ...quote, id: 'foreign', documentId: 'other' }
  const selected = documentEvidence([...all, foreign, all[0]], paper.id)
  expect(selected).toHaveLength(60)
  expect(selected).toEqual(all.map(citation => ({ kind: 'passage', citation })))
  const request = deepDivePrompt('a question with no shared words', paper.title, selected)
  expect(JSON.parse(request.text.slice(request.text.indexOf('\n') + 1)).evidence).toHaveLength(60)
  expect(
    request.responseSchema.parse({
      status: 'sufficient',
      message: '',
      insights: [
        {
          heading: 'Late evidence',
          claims: [{ text: 'A finding near the end of the source.', sources: [59] }],
        },
      ],
    }).insights,
  ).toHaveLength(1)
  expect(() => deepDivePrompt('topic', paper.title, [])).toThrow('evidence')
})

it('maps every original PDF page including those absent from text capture', () => {
  const pdf = { pageCount: 80, data: 'original-pdf' }
  const sources = documentEvidence([quote], paper.id, pdf)
  expect(sources).toHaveLength(81)
  expect(sources[75]).toEqual({ kind: 'page', page: 75 })
  const request = deepDivePrompt('What do the later figures show?', paper.title, sources, pdf)
  expect(request.document).toMatchObject({ data: pdf.data, mimeType: 'application/pdf' })
  expect(request.images).toEqual([])
  expect(
    request.responseSchema.safeParse({
      status: 'sufficient',
      message: '',
      insights: [
        { heading: 'Later figures', claims: [{ text: 'A visual finding.', sources: [81] }] },
      ],
    }).success,
  ).toBe(true)
  expect(() => deepDivePrompt('topic', paper.title, sources)).toThrow('no supplied PDF')
})

it('rejects excessive text instead of silently dropping the end of the source', () => {
  const long = { ...quote, text: 'a'.repeat(160_001) }
  expect(() => deepDivePrompt('topic', paper.title, documentEvidence([long], paper.id))).toThrow(
    '160,000',
  )
})
