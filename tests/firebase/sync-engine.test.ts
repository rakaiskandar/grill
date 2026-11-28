import { expect, it, vi } from 'vitest'
import { startSync } from '../../src/firebase/sync-engine'
import { type Card } from '../../src/storage/db'

const sdk = vi.hoisted(() => ({ open: vi.fn(), listen: vi.fn(), transact: vi.fn() }))
vi.mock('../../src/storage/db', async original => ({
  ...(await original<typeof import('../../src/storage/db')>()),
  openGrillDB: sdk.open,
}))
vi.mock('../../src/firebase/app-check', () => ({ verifyAppCheck: vi.fn() }))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: vi.fn() }))
vi.mock('../../src/firebase/auth', () => ({
  firebaseAuth: () => ({ currentUser: { uid: 'reader' } }),
}))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: (_: unknown, ...path: string[]) => path.join('/'),
  doc: (path: string, id: string) => path + '/' + id,
  onSnapshot: sdk.listen,
  runTransaction: sdk.transact,
}))

it('resolves card conflicts by timestamp on push and pull and detaches snapshot listeners on sign-out', async () => {
  const early = '2026-01-01T00:00:00.000Z'
  const late = '2026-01-02T00:00:00.000Z'
  const card: Card = {
    id: 'card',
    citationId: 'cite',
    documentId: 'paper',
    cachedQuote: 'Passage',
    front: 'Question',
    back: 'Answer',
    createdAt: late,
    updatedAt: late,
    archived: false,
  }
  const localCard = { get: vi.fn().mockResolvedValue(card), put: vi.fn() }
  const owner = { get: vi.fn().mockResolvedValue(undefined), put: vi.fn() }
  const reviews = { iterate: () => [], index: () => ({ iterate: () => [] }) }
  const db = {
    getAll: async () => [card],
    get: async () => card,
    transaction: (name: string | string[]) => ({
      objectStore: (store: string) => store === 'settings' ? owner : localCard,
      store: name === 'cards' ? localCard : name === 'settings' ? owner : reviews,
      done: Promise.resolve(),
    }),
  }
  sdk.open.mockResolvedValue(db)
  const stop = vi.fn()
  sdk.listen.mockReturnValue(stop)
  const remote = { exists: () => true, get: vi.fn().mockReturnValue(early) }
  const tx = { get: async () => remote, set: vi.fn() }
  sdk.transact.mockImplementation(async (_, callback) => callback(tx))
  const signal = new AbortController()
  const error = vi.fn()
  await startSync('reader', signal.signal, error)
  expect(tx.set).toHaveBeenCalledExactlyOnceWith('users/reader/cards/card', card)
  remote.get.mockReturnValue(late)
  window.dispatchEvent(new CustomEvent('grill-deck-change', { detail: 'card' }))
  await vi.waitFor(() => expect(sdk.transact).toHaveBeenCalledTimes(2))
  expect(tx.set).toHaveBeenCalledOnce()
  const pull = sdk.listen.mock.calls[0][1]
  const snapshot = (updatedAt: string) => ({
    docChanges: () => [
      { type: 'modified', doc: { id: 'card', data: () => ({ ...card, updatedAt }) } },
    ],
  })
  pull(snapshot(early))
  await vi.waitFor(() => expect(localCard.get).toHaveBeenCalledOnce())
  expect(localCard.put).not.toHaveBeenCalled()
  const newest = '2026-01-03T00:00:00.000Z'
  pull(snapshot(newest))
  await vi.waitFor(() => expect(localCard.put).toHaveBeenCalledWith({ ...card, updatedAt: newest }))
  owner.get.mockResolvedValue('1')
  pull(snapshot(newest))
  await vi.waitFor(() => expect(localCard.get).toHaveBeenCalledTimes(3))
  expect(localCard.put).toHaveBeenCalledTimes(1)
  signal.abort()
  expect(stop).toHaveBeenCalledTimes(2)
  expect(error).not.toHaveBeenCalled()
  owner.get.mockResolvedValue('other-reader')
  await expect(startSync('reader', new AbortController().signal, error)).rejects.toThrow(
    'different Google account',
  )
})
