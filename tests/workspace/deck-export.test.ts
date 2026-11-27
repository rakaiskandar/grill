// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { exportAnki, exportTsv } from '../../src/storage/export-anki'
import { exportMarkdown } from '../../src/storage/export-markdown'
import type { ExportRow } from '../../src/storage/export-fields'

it('packages the deck as an Anki SQLite collection and retains its passage in text exports', async () => {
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
  const getURL = vi.fn((name: string) => resolve('node_modules/sql.js/dist', name))
  vi.stubGlobal('chrome', { runtime: { getURL } })
  try {
    const archive = await JSZip.loadAsync(await (await exportAnki([row])).arrayBuffer())
    const collection = await archive.file('collection.anki2')!.async('uint8array')
    expect(new TextDecoder().decode(collection.slice(0, 15))).toBe('SQLite format 3')
    expect(getURL).toHaveBeenCalledWith('sql-wasm.wasm')
    for (const text of [exportTsv([row]), exportMarkdown([row])]) {
      expect(text).toContain(row.citation.text)
      expect(text).toContain('Author2026')
      expect(text).toContain('p. 3')
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
