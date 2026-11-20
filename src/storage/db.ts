import { openDB, type DBSchema } from 'idb'
import type { RawDocument, Paper, GroundedCitation } from '../extraction/types'
import { calculateNextReview, type Rating, type Schedule } from './sm2'

export interface Card {
  id: string
  documentId: string
  citationId: string
  cachedQuote: string
  front: string
  back: string
  sm2: Schedule
  updatedAt: string
}

interface Review {
  cardId: string
  reviewedAt: string
  rating: Rating
  latencyMs: number
}

interface GrillDB extends DBSchema {
  documents: { key: string; value: Paper & Pick<RawDocument, 'chunks'> }
  citations: { key: string; value: GroundedCitation; indexes: { topics: string; paperTitle: string } }
  cards: { key: string; value: Card; indexes: { due: string } }
  reviews: { key: number; value: Review; indexes: { cardId: string } }
}

function connect() {
  void navigator.storage?.persist?.().catch(() => false)
  return openDB<GrillDB>('grill_db', 1, {
    upgrade(db) {
      db.createObjectStore('documents', { keyPath: 'id' })
      const citations = db.createObjectStore('citations', { keyPath: 'id' })
      citations.createIndex('topics', 'topics', { multiEntry: true })
      citations.createIndex('paperTitle', 'paperTitle')
      db.createObjectStore('cards', { keyPath: 'id' }).createIndex('due', 'sm2.nextReviewDate')
      db.createObjectStore('reviews', { autoIncrement: true }).createIndex('cardId', 'cardId')
    },
  })
}
let connection: ReturnType<typeof connect> | undefined
export function openGrillDB() {
  return connection ??= connect().catch(error => { connection = undefined; throw error })
}

export async function saveDocument(doc: RawDocument) {
  return (await openGrillDB()).put('documents', { ...doc.metadata, chunks: doc.chunks })
}

export async function recordReview(cardId: string, rating: Rating, latencyMs: number) {
  const tx = (await openGrillDB()).transaction(['cards', 'reviews'], 'readwrite')
  const cards = tx.objectStore('cards')
  const card = await cards.get(cardId)
  if (!card) throw new Error('Unknown card')
  const now = new Date()
  const sm2 = calculateNextReview(card, rating, now)
  const updatedAt = new Date(Math.max(now.getTime(), Date.parse(card.updatedAt) + 1)).toISOString()
  await Promise.all([cards.put({ ...card, sm2, updatedAt }),
    tx.objectStore('reviews').add({ cardId, rating, latencyMs, reviewedAt: now.toISOString() }), tx.done])
  return sm2
}
