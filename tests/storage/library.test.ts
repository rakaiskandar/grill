import { expect, it, vi } from 'vitest'
import {
  deleteReference,
  ingest,
  loadReferences,
  rankCitations,
  searchCitations,
} from '../../src/storage/library'
import { makeCitation } from '../../src/extraction/metadata-parser'
import type { GroundedCitation, RawDocument } from '../../src/extraction/types'
import type { StoredDocument } from '../../src/storage/db'

const sdk = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('../../src/storage/db', () => ({ openGrillDB: sdk.open }))

it('carries study focus alongside the original citation identity and evidence', () => {
  const source = { id: 'paper', title: 'Paper', authors: [], sourceUrl: 'https://paper.test' }
  const citation = makeCitation(
    source,
    { text: 'We assume a fixed budget.', locator: { page: 4 } },
    [],
  )
  expect(rankCitations([citation])).toEqual([{ ...citation, score: 0, focus: 'limitation' }])
  expect(citation).not.toHaveProperty('focus')
})

function deletionStore(
  cards: { documentId: string; citationId: string; archived?: boolean }[] = [],
) {
  const base = { title: 'Paper', authors: [], chunks: [], pdfBytes: new Blob(['PDF']) }
  const documents = [
    { ...base, id: 'old', sourceUrl: 'https://paper.test/current#old' },
    { ...base, id: 'current', sourceUrl: 'https://paper.test/current' },
    { ...base, id: 'other', sourceUrl: 'https://paper.test/other' },
  ]
  const citations = documents.flatMap(doc =>
    Array.from({ length: 15 }, (_, i) =>
      makeCitation(doc, { text: 'Passage ' + i, locator: { paragraph: i + 1 } }, []),
    ),
  )
  const documentDelete = vi.fn(async () => undefined)
  const citationDelete = vi.fn(async () => undefined)
  const stores = {
    documents: { getAll: async () => documents, delete: documentDelete },
    citations: {
      index: () => ({
        getAll: async (id: string) => citations.filter(row => row.documentId === id),
      }),
      delete: citationDelete,
    },
    cards: { getAll: async () => cards },
  }
  let commit!: () => void
  const done = new Promise<void>(resolve => {
    commit = resolve
  })
  const transaction = vi.fn(() => ({
    objectStore: (name: keyof typeof stores) => stores[name],
    done,
  }))
  sdk.open.mockResolvedValue({ transaction })
  return { documentDelete, citationDelete, transaction, citations, commit }
}

it('deletes every capture and all passages for a grouped source and waits for commit', async () => {
  const store = deletionStore()
  let finished = false
  const running = deleteReference('current').then(() => {
    finished = true
  })
  await vi.waitFor(() => expect(store.citationDelete).toHaveBeenCalledTimes(30))
  expect(finished).toBe(false)
  expect(store.transaction).toHaveBeenCalledWith(['documents', 'citations', 'cards'], 'readwrite')
  expect(store.documentDelete.mock.calls).toEqual([['old'], ['current']])
  expect(store.citationDelete).not.toHaveBeenCalledWith(store.citations[30].id)
  store.commit()
  await running
  expect(finished).toBe(true)
})

it.each(['document', 'citation'])(
  'deletes the captured source while retaining an archived card citation linked by %s',
  async link => {
    const cards = [
      { documentId: link === 'document' ? 'old' : 'legacy', citationId: '', archived: true },
    ]
    const store = deletionStore(cards)
    cards[0].citationId = store.citations[0].id
    store.commit()
    await deleteReference('current')
    expect(store.documentDelete.mock.calls).toEqual([['old'], ['current']])
    expect(store.citationDelete).toHaveBeenCalledTimes(29)
    expect(store.citationDelete).not.toHaveBeenCalledWith(store.citations[0].id)
    expect(cards[0].archived).toBe(true)
  },
)

it('treats an already deleted reference as a no-op', async () => {
  const store = deletionStore()
  store.commit()
  await deleteReference('missing')
  expect(store.documentDelete).not.toHaveBeenCalled()
  expect(store.citationDelete).not.toHaveBeenCalled()
})

it('ranks topic evidence over partial matches and ignores title-only matches', async () => {
  const paper = {
    id: 'paper',
    title: 'Reinforcement learning',
    authors: [],
    sourceUrl: 'https://paper.test',
  }
  const row = (text: string, paragraph: number) =>
    makeCitation(paper, { text, locator: { paragraph } }, [])
  const unrelated = row('We describe the hardware configuration.', 1)
  const partial = row('Learning from examples improves accuracy.', 2)
  const relevant = row('Reinforcement learning optimizes rewards through interaction.', 3)
  const getAllFromIndex = vi.fn().mockResolvedValue([unrelated, partial, relevant])
  sdk.open.mockResolvedValue({ getAllFromIndex })
  expect(await searchCitations('what is reinforcement learning', paper.id)).toEqual([
    relevant,
    partial,
  ])
  expect(getAllFromIndex).toHaveBeenCalledWith('citations', 'documentId', paper.id)
})

it('uses capture order for shared locators in Deep Dive and References', async () => {
  const locator = { page: 1, paragraph: 2 }
  const paper = {
    id: 'paper',
    title: 'Paper',
    authors: [],
    sourceUrl: 'https://paper.test',
    chunks: [{ text: 'Zebra study first.', locator }, { text: 'Analysis comes second.', locator }],
  }
  const [first, second] = paper.chunks.map(chunk => makeCitation(paper, chunk, []))
  const legacy = makeCitation(paper, { text: 'Legacy passage.', locator: { page: 2 } }, [])
  const rows = [second, legacy, first]
  const order = [first, second, legacy]
  sdk.open.mockResolvedValue({
    getAllFromIndex: async () => [...rows],
    transaction: () => ({
      objectStore: (store: string) => ({ getAll: async () => store === 'documents' ? [paper] : rows }),
    }),
  })
  expect(await searchCitations('', paper.id, paper.chunks)).toEqual(order)
  expect((await loadReferences())[0].passages).toEqual(order)
})

function captureStore() {
  const documents = new Map<string, StoredDocument>()
  const citations = new Map<string, GroundedCitation>()
  const documentWrites = vi.fn(async (row: StoredDocument) => documents.set(row.sourceKey!, row))
  const citationWrites = vi.fn(async (row: GroundedCitation) => citations.set(row.id, row))
  const stores = {
    documents: {
      index: () => ({ get: async (key: string) => documents.get(key) }),
      put: documentWrites,
    },
    citations: {
      index: () => ({
        getAll: async (id: string) => [...citations.values()].filter(row => row.documentId === id),
      }),
      put: citationWrites,
    },
  }
  sdk.open.mockResolvedValue({
    transaction: () => ({
      objectStore: (name: keyof typeof stores) => stores[name],
      done: Promise.resolve(),
    }),
  })
  return { documents, citations, documentWrites, citationWrites }
}

it('reuses a committed document and citation when a tab reopens or switches fragments', async () => {
  const { documentWrites, citationWrites } = captureStore()
  const page = {
    metadata: { id: 'first', title: 'Paper', authors: [], sourceUrl: 'https://paper.test/#one' },
    chunks: [
      { text: 'Protocol yields 90%.', locator: { page: 1 } },
      { text: 'protocol  yields 90%.', locator: { page: 2 } },
    ],
  }
  const first = await ingest(page)
  const second = await ingest({
    ...page,
    metadata: { ...page.metadata, id: 'second', sourceUrl: 'https://paper.test/#two' },
  })
  expect(second).toEqual(first)
  expect(documentWrites).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ documentHash: expect.stringMatching(/^[a-f0-9]{64}$/) }),
  )
  expect(citationWrites).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      documentId: 'first',
      textHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      locator: { page: 1 },
    }),
  )
})

it('repairs local PDF attribution on recapture while keeping the linked citation and passage', async () => {
  const { citations, documents } = captureStore()
  const pdfUrl = 'file:///old.pdf'
  const doc = {
    metadata: { id: 'original', sourceUrl: pdfUrl, title: 'old.pdf', authors: [] },
    pdfUrl,
    chunks: [{ text: 'The method reduces latency.', locator: { page: 2 } }],
  }
  await ingest(doc)
  const [original] = citations.keys()
  const result = await ingest({
    ...doc,
    metadata: { ...doc.metadata, id: 'new', title: 'Latency', authors: ['Ada Lovelace'] },
  })
  expect(result.documentId).toBe('original')
  expect([...documents.values()][0].title).toBe('Latency')
  expect([...citations.keys()]).toEqual([original])
  expect(citations.get(original)).toMatchObject({
    paperTitle: 'Latency', authors: ['Ada Lovelace'], citationKey: 'LovelaceND', ...doc.chunks[0],
  })
})

it('backfills reader blocks on same-hash recapture without changing citations, and maps split passages', async () => {
  const { citations, documents, documentWrites } = captureStore()
  const first = 'The study begins with local collection.'
  const long = Array.from({ length: 350 }, (_, index) => `observation${index}`).join(' ')
  const metadata = { id: 'original', sourceUrl: 'https://paper.test/html', title: 'Protocol', authors: [] }
  const raw: RawDocument = { metadata, chunks: [
    { text: first, locator: { paragraph: 1 } }, { text: long, locator: { paragraph: 2 } },
  ] }
  await ingest(raw)
  const ids = [...citations.keys()]
  const structured: RawDocument = { ...raw, metadata: { ...metadata, id: 'recapture' },
    htmlReader: { version: 1, blocks: raw.chunks.map((block, index) => ({
      id: `block-${index + 1}`, element: { tag: 'p', children: [block.text] },
    })) },
    chunks: raw.chunks.map((block, index) => ({ ...block, blockIds: [`block-${index + 1}`] })),
  }
  const mismatched = { ...structured, chunks: structured.chunks.map(block => ({
    ...block, locator: { ...block.locator, section: 'Different heading' },
  })) }
  await ingest(mismatched)
  expect(documentWrites).toHaveBeenCalledTimes(1)
  expect((await ingest(structured)).documentId).toBe('original')
  expect(documentWrites).toHaveBeenCalledTimes(2)
  const [stored] = documents.values()
  expect(stored.htmlReader).toEqual(structured.htmlReader)
  expect(stored.chunks.map(chunk => chunk.blockIds)).toEqual([['block-1', 'block-2'], ['block-2']])
  expect([...citations.keys()]).toEqual(ids)
  expect([...citations.values()].every(row => !('blockIds' in row))).toBe(true)
})

it('caps and deduplicates legacy References passages and prefers the bounded capture for a repeated source', async () => {
  const base = { title: 'Paper', authors: [], chunks: [] }
  const legacy = { ...base, id: 'legacy', sourceUrl: 'https://paper.test/old' }
  const earlier = { ...base, id: 'earlier', sourceUrl: 'https://paper.test/current#old' }
  const current = {
    ...base,
    id: 'current',
    sourceUrl: 'https://paper.test/current',
    sourceKey: 'bounded',
  }
  const row = (doc: StoredDocument, text: string, paragraph: number) =>
    makeCitation(doc, { text, locator: { paragraph } }, [])
  const original = row(legacy, 'Protocol results.', 1)
  const currentQuote = row(current, 'Updated results.', 1)
  const documents = [legacy, earlier, current]
  const citations = [
    original,
    row(legacy, 'protocol   results.', 2),
    row(earlier, 'Earlier results.', 1),
    currentQuote,
    ...Array.from({ length: 1100 }, (_, i) => row(legacy, 'Passage ' + i, i + 3)),
  ]
  sdk.open.mockResolvedValue({
    transaction: () => ({
      objectStore: (name: string) => ({
        getAll: async () => (name === 'documents' ? documents : citations),
      }),
    }),
  })

  const entries = await loadReferences()
  expect(entries).toHaveLength(2)
  expect(entries.find(entry => entry.source.id === 'current')?.passages).toEqual([currentQuote])
  const legacyPassages = entries.find(entry => entry.source.id === 'legacy')?.passages ?? []
  expect(legacyPassages).toHaveLength(60)
  expect(legacyPassages.slice(0, 2)).toEqual([original, citations[4]])
  expect(citations).toHaveLength(1104)
})
