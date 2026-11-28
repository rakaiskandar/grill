import { collection, doc, getFirestore, onSnapshot, runTransaction } from 'firebase/firestore'
import { z } from 'zod'
import { normalizeCard, removedCardKey, openGrillDB, type Review } from '../storage/db'
import { firebaseApp } from './config'
import { firebaseAuth } from './auth'
import { verifyAppCheck } from './app-check'

const cardSchema = z.object({
  id: z.string(),
  documentId: z.string(),
  citationId: z.string(),
  cachedQuote: z.string(),
  front: z.string(),
  back: z.string(),
  updatedAt: z.iso.datetime(),
  createdAt: z.iso.datetime().optional(),
  archived: z.boolean().optional(),
})
const reviewSchema = z.object({
  cardId: z.string(),
  reviewedAt: z.iso.datetime(),
  latencyMs: z.number(),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
})

export async function startSync(uid: string, signal: AbortSignal, onError: (error: Error) => void) {
  await verifyAppCheck()
  const local = await openGrillDB()
  const active = () => !signal.aborted && firebaseAuth().currentUser?.uid === uid
  if (!active()) return
  // A profile has one local deck. Bind it atomically before allowing any uploads.
  const settings = local.transaction('settings', 'readwrite')
  const owner = await settings.store.get('deckOwner')
  if (owner && owner !== uid)
    throw new Error('This local deck is linked to a different Google account.')

  await settings.store.put(uid, 'deckOwner')
  await settings.done
  const db = getFirestore(firebaseApp())
  const cards = collection(db, 'users', uid, 'cards')
  const reviews = collection(db, 'users', uid, 'reviews')
  async function push(id?: string) {
    const records = id ? [await local.get('cards', id)] : await local.getAll('cards')
    for (const card of records) {
      if (!active()) return
      if (!card) continue
      const ref = doc(cards, card.id)
      await runTransaction(db, async tx => {
        const remote = await tx.get(ref)
        if (
          active() &&
          (!remote.exists() || Date.parse(remote.get('updatedAt')) < Date.parse(card.updatedAt))
        )
          tx.set(ref, card)
      })
    }
    // Assign persistent identities to review rows created before schema version 2.
    const tx = local.transaction('reviews', 'readwrite')
    const rows: (Review & { syncId: string })[] = []
    for await (const cursor of id ? tx.store.index('cardId').iterate(id) : tx.store.iterate()) {
      const row = cursor.value
      const syncId = row.syncId ?? crypto.randomUUID()
      if (!row.syncId) await cursor.update({ ...row, syncId })
      rows.push({ ...row, syncId })
    }
    await tx.done
    for (const row of rows) {
      if (!active()) return
      const ref = doc(reviews, row.syncId)
      await runTransaction(db, async transaction => {
        const remote = await transaction.get(ref)
        if (active() && !remote.exists()) transaction.set(ref, row)
      })
    }
  }
  if (!active()) return
  const stopCards = onSnapshot(
    cards,
    snapshot => {
      void (async () => {
        let restored = false
        for (const change of snapshot.docChanges()) {
          if (!active() || change.type === 'removed') continue
          const remote = normalizeCard(cardSchema.parse(change.doc.data()))
          if (remote.id !== change.doc.id) throw new Error('Invalid cloud card identity.')
          const tx = local.transaction(['cards', 'settings'], 'readwrite')
          const store = tx.objectStore('cards')
          const dismissed = await tx.objectStore('settings').get(removedCardKey(remote.id))
          const current = await store.get(remote.id)
          if (
            !dismissed && active() &&
            (!current || Date.parse(current.updatedAt) <= Date.parse(remote.updatedAt))
          ) {
            await store.put(remote)
            restored = true
          }
          await tx.done
        }
        if (restored && active()) window.dispatchEvent(new Event('grill-deck-restored'))
      })().catch(onError)
    },
    onError,
  )
  const stopReviews = onSnapshot(
    reviews,
    snapshot => {
      void (async () => {
        for (const change of snapshot.docChanges()) {
          if (!active() || change.type === 'removed') continue
          const syncId = change.doc.id
          const row = reviewSchema.parse(change.doc.data())
          const tx = local.transaction(['reviews', 'settings'], 'readwrite')
          const store = tx.objectStore('reviews')
          const dismissed = await tx.objectStore('settings').get(removedCardKey(row.cardId))
          if (!dismissed && (await store.index('syncId').getKey(syncId)) === undefined && active())
            await store.add({ ...row, syncId })
          await tx.done
        }
      })().catch(onError)
    },
    onError,
  )
  const changed = (event: Event) => {
    void push((event as CustomEvent<string>).detail).catch(onError)
  }
  const channel =
    typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('grill-deck') : undefined
  channel?.addEventListener(
    'message',
    event => {
      if (typeof event.data === 'string') void push(event.data).catch(onError)
    },
    { signal },
  )
  window.addEventListener('grill-deck-change', changed, { signal })
  signal.addEventListener(
    'abort',
    () => {
      stopCards()
      stopReviews()
      channel?.close()
    },
    { once: true },
  )
  await push()
}
