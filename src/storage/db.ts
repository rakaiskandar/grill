import { openDB, unwrap, type DBSchema } from 'idb'
import type { RawDocument, Paper, GroundedCitation } from '../extraction/types'

export interface Card {
  id: string
  documentId: string
  citationId: string
  cachedQuote: string
  front: string
  back: string
  createdAt: string
  archived: boolean
  updatedAt: string
}

export interface Review {
  syncId?: string
  cardId: string
  reviewedAt: string
  rating: 1 | 2 | 3 | 4
  latencyMs: number
}

export type StoredDocument = Paper & Omit<RawDocument, 'metadata' | 'captureIssue'> & { sourceKey?: string }
type CardRecord = Omit<Card, 'createdAt' | 'archived'> &
  Partial<Pick<Card, 'createdAt' | 'archived'>> & { sm2?: unknown }

interface GrillDB extends DBSchema {
  settings: { key: string; value: string }
  documents: { key: string; value: StoredDocument; indexes: { sourceKey: string } }
  citations: {
    key: string
    value: GroundedCitation
    indexes: { topics: string; paperTitle: string; documentId: string }
  }
  cards: { key: string; value: Card }
  reviews: { key: number; value: Review; indexes: { cardId: string; syncId: string } }
}

export function normalizeCard(record: CardRecord): Card {
  const card = {
    ...record,
    createdAt: record.createdAt ?? record.updatedAt,
    archived: record.archived ?? false,
  }
  delete card.sm2
  return card
}

function connect() {
  void navigator.storage?.persist?.().catch(() => false)
  return openDB<GrillDB>('grill_db', 3, {
    upgrade(db, oldVersion, _, tx) {
      if (oldVersion < 1) {
        db.createObjectStore('documents', { keyPath: 'id' })
        const citations = db.createObjectStore('citations', { keyPath: 'id' })
        citations.createIndex('topics', 'topics', { multiEntry: true })
        citations.createIndex('paperTitle', 'paperTitle')
        db.createObjectStore('cards', { keyPath: 'id' })
        db.createObjectStore('reviews', { autoIncrement: true }).createIndex('cardId', 'cardId')
      }
      if (oldVersion < 2) {
        db.createObjectStore('settings')
        tx.objectStore('reviews').createIndex('syncId', 'syncId', { unique: true })
      }
      tx.objectStore('documents').createIndex('sourceKey', 'sourceKey', { unique: true })
      tx.objectStore('citations').createIndex('documentId', 'documentId')
      const cards = tx.objectStore('cards')
      const legacyCards: IDBObjectStore = unwrap(cards)
      if (legacyCards.indexNames.contains('due')) legacyCards.deleteIndex('due')
      if (oldVersion > 0) {
        void (async () => {
          for await (const cursor of cards.iterate())
            await cursor.update(normalizeCard(cursor.value))
        })().catch(() => tx.abort())
      }
    },
    blocking() {
      void connection?.then(db => db.close())
      connection = undefined
    },
  })
}

let connection: ReturnType<typeof connect> | undefined
export function openGrillDB() {
  return (connection ??= connect().catch(error => {
    connection = undefined
    throw error
  }))
}

export function notifyDeckChange(id: string) {
  try {
    const channel = new BroadcastChannel('grill-deck')
    channel.postMessage(id)
    channel.close()
  } catch {
    window.dispatchEvent(new CustomEvent('grill-deck-change', { detail: id }))
  }
}

export async function editCard(
  id: string,
  patch: Partial<Pick<Card, 'front' | 'back' | 'archived'>>,
) {
  const clean = { ...patch }
  for (const field of ['front', 'back'] as const) {
    if (clean[field] !== undefined) {
      clean[field] = clean[field].trim()
      if (!clean[field]) throw new Error('Question and answer cannot be blank.')
    }
  }
  const tx = (await openGrillDB()).transaction('cards', 'readwrite')
  const card = await tx.store.get(id)
  if (!card) throw new Error('This card is unavailable.')
  const updatedAt = new Date(Math.max(Date.now(), Date.parse(card.updatedAt) + 1)).toISOString()
  const updated = { ...card, ...clean, updatedAt }
  await Promise.all([tx.store.put(updated), tx.done])
  notifyDeckChange(id)
  return updated
}

export const removedCardKey = (id: string) => 'removed-card:' + id

export async function removeCard(id: string) {
  const tx = (await openGrillDB()).transaction(['cards', 'reviews', 'settings'], 'readwrite')
  const reviews = tx.objectStore('reviews')
  const keys = await reviews.index('cardId').getAllKeys(id)
  await Promise.all([
    tx.objectStore('cards').delete(id),
    tx.objectStore('settings').put('1', removedCardKey(id)),
    ...keys.map(key => reviews.delete(key)),
    tx.done,
  ])
  notifyDeckChange(id)
}
