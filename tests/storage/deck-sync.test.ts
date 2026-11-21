import { expect, it, vi } from 'vitest'
import { openGrillDB, recordReview } from '../../src/storage/db'
const open = vi.hoisted(() => vi.fn())
vi.mock('idb', () => ({ openDB: open }))

it('upgrades existing decks without recreating stores and assigns stable sync identities to reviews', async () => {
  const card = { id: 'card1', updatedAt: '2099-01-01T00:00:00.000Z',
    sm2: { interval: 1, repetition: 1, easeFactor: 2.5, nextReviewDate: '2099-01-01' } }
  const store = { createIndex: vi.fn(), get: vi.fn().mockResolvedValue(card), put: vi.fn(), add: vi.fn() }
  const db = { createObjectStore: vi.fn(() => store), transaction: () => ({ objectStore: () => store, done: Promise.resolve() }) }
  open.mockRejectedValueOnce(Error('busy')).mockResolvedValue(db)
  await expect(openGrillDB()).rejects.toThrow('busy')
  await openGrillDB()
  const { upgrade } = open.mock.calls[1][2]
  upgrade(db, 1, 2, db.transaction())
  expect(db.createObjectStore.mock.calls).toEqual([['settings']])
  expect(store.createIndex).toHaveBeenCalledWith('syncId', 'syncId', { unique: true })
  upgrade(db, 0, 2, db.transaction())
  expect(db.createObjectStore).toHaveBeenCalledWith('reviews', { autoIncrement: true })
  const onChange = vi.fn()
  window.addEventListener('grill-deck-change', onChange, { once: true })
  await recordReview('card1', 3, 200)
  expect(store.put).toHaveBeenCalledWith(expect.objectContaining({ updatedAt: '2099-01-01T00:00:00.001Z' }))
  expect(store.add).toHaveBeenCalledWith(expect.objectContaining({ syncId: expect.any(String), cardId: 'card1' }))
  expect(onChange).toHaveBeenCalledOnce()
  store.get.mockResolvedValueOnce(undefined)
  await expect(recordReview('missing', 2, 200)).rejects.toThrow('Unknown card')
})
