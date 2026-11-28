import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { editCard, removeCard } from '../../src/storage/db'

const sdk = vi.hoisted(() => ({
  transaction: vi.fn(),
  get: vi.fn(),
  put: vi.fn(),
  notify: vi.fn(),
}))
vi.mock('idb', () => ({ openDB: async () => ({ transaction: sdk.transaction }), unwrap: vi.fn() }))
afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage = sdk.notify
      close() {}
    },
  )
})

it('returns the committed card with trimmed edits and a newer timestamp only after the transaction completes', async () => {
  const card = {
    id: 'one',
    front: 'Question',
    back: 'Answer',
    updatedAt: '2099-01-01T00:00:00.000Z',
    archived: false,
  }
  sdk.get.mockResolvedValue(card)
  sdk.put.mockResolvedValue('one')
  let commit!: () => void
  sdk.transaction.mockReturnValue({
    store: { get: sdk.get, put: sdk.put },
    done: new Promise<void>(resolve => {
      commit = resolve
    }),
  })
  let complete = false
  const running = editCard('one', {
    front: '  New question  ',
    back: '  New answer\n\nSecond paragraph  ',
  }).then(value => {
    complete = true
    return value
  })
  await vi.waitFor(() => expect(sdk.put).toHaveBeenCalledOnce())
  expect(complete).toBe(false)
  expect(sdk.notify).not.toHaveBeenCalled()
  commit()
  const saved = await running
  expect(saved).toMatchObject({
    front: 'New question',
    back: 'New answer\n\nSecond paragraph',
    archived: false,
  })
  expect(saved.updatedAt).toBe('2099-01-01T00:00:00.001Z')
  expect(sdk.notify).toHaveBeenCalledWith('one')
})

it('rejects blank fields before accessing storage and reports a missing card', async () => {
  await expect(editCard('one', { back: ' \n ' })).rejects.toThrow('cannot be blank')
  expect(sdk.transaction).not.toHaveBeenCalled()
  sdk.transaction.mockReturnValue({
    store: { get: sdk.get, put: sdk.put },
    done: Promise.resolve(),
  })
  sdk.get.mockResolvedValue(undefined)
  await expect(editCard('missing', { front: 'Question' })).rejects.toThrow('unavailable')
  expect(sdk.put).not.toHaveBeenCalled()
  expect(sdk.notify).not.toHaveBeenCalled()
})

it('deletes the selected card and reviews and records a local dismissal before notifying', async () => {
  const cards = { delete: vi.fn() }
  const keys = vi.fn().mockResolvedValue([3, 7])
  const reviews = { index: () => ({ getAllKeys: keys }), delete: vi.fn() }
  const stores = { cards, reviews, settings: { put: vi.fn() } }
  let commit!: () => void
  sdk.transaction.mockReturnValue({
    objectStore: (key: keyof typeof stores) => stores[key],
    done: new Promise<void>(resolve => { commit = resolve }),
  })
  const removal = removeCard('one')
  await vi.waitFor(() => expect(cards.delete).toHaveBeenCalledWith('one'))
  expect(keys).toHaveBeenCalledWith('one')
  expect(reviews.delete.mock.calls).toEqual([[3], [7]])
  expect(stores.settings.put).toHaveBeenCalledWith('1', 'removed-card:one')
  expect(sdk.notify).not.toHaveBeenCalled()
  commit()
  await removal
  expect(sdk.notify).toHaveBeenCalledWith('one')
})
