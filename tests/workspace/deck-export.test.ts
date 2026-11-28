// @vitest-environment node
import { expect, it } from 'vitest'
import { exportTsv } from '../../src/storage/export-anki'
import { exportMarkdown } from '../../src/storage/export-markdown'
import type { ExportRow } from '../../src/storage/export-fields'

it('retains the grounded passage and source in Anki TSV and Markdown exports', () => {
  const row: ExportRow = {
    card: {
      id: 'card',
      documentId: 'paper',
      citationId: 'source',
      front: 'Why?',
      back: 'Explanation',
      cachedQuote: 'Source text.',
      createdAt: '2026-11-01',
      updatedAt: '2026-11-01',
      archived: false,
    },
    citation: {
      id: 'source',
      documentId: 'paper',
      citationKey: 'Author2026',
      paperTitle: 'Study',
      authors: ['Author'],
      text: 'Source text.',
      locator: { page: 3 },
      topics: [],
      createdAt: '',
      sourceUrl: 'https://example.org',
    },
  }
  const tsv = exportTsv([row])
  expect(tsv).toContain('#separator:Tab\n#html:false\n')
  for (const text of [tsv, exportMarkdown([row])]) {
    expect(text).toContain(row.citation.text)
    expect(text).toContain('Author2026')
    expect(text).toContain('p. 3')
  }
})
