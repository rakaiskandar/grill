import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { DeckReview } from '../../src/components/DeckReview'
import type { Card } from '../../src/storage/db'
import { makeCitation } from '../../src/extraction/metadata-parser'

const mocks = vi.hoisted(() => ({ open: vi.fn(), edit: vi.fn(), remove: vi.fn() }))
vi.mock('../../src/storage/db', () => ({ openGrillDB: mocks.open, editCard: mocks.edit, removeCard: mocks.remove }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

async function setup() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      addEventListener() {}
      close() {}
    },
  )
  const confirm = vi.fn().mockReturnValue(false)
  vi.stubGlobal('confirm', confirm)
  const paper = {
    id: 'paper',
    title: 'Research source',
    authors: [],
    sourceUrl: 'https://paper.test',
    chunks: [],
  }
  const citation = makeCitation(
    paper,
    { text: 'An unchanged original source.', locator: { page: 2 } },
    [],
  )
  const cards: Card[] = ['one', 'two'].map(id => ({
    id,
    documentId: paper.id,
    citationId: citation.id,
    front: 'Question ' + id,
    back: 'Answer ' + id,
    cachedQuote: citation.text,
    archived: false,
    createdAt: '2026-11-25',
    updatedAt: '2026-11-25',
  }))
  const read = vi.fn((name: string) =>
    Promise.resolve(
      name === 'cards'
        ? cards.map(card => ({ ...card }))
        : name === 'documents'
          ? [paper]
          : [citation],
    ),
  )
  mocks.open.mockResolvedValue({
    transaction: () => ({ objectStore: (name: string) => ({ getAll: () => read(name) }) }),
  })
  mocks.edit.mockImplementation(async (id: string, patch: Partial<Card>) => {
    const index = cards.findIndex(card => card.id === id)
    cards[index] = { ...cards[index], ...patch, updatedAt: '2026-11-26' }
    return cards[index]
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(<DeckReview />)
  })
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(node => node.textContent?.trim() === label)!
  const click = async (label: string) => {
    await act(async () => {
      button(label).click()
    })
  }
  const type = async (index: number, value: string) => {
    await act(async () => {
      const input = container.querySelectorAll('textarea')[index]
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        input,
        value,
      )
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const submit = async () => {
    await act(async () => {
      container
        .querySelector('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
  }
  const close = async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
  return { container, button, click, type, submit, close, cards, read, confirm }
}

it('waits for persistence, prevents repeated submissions, and displays saved edits without a broadcast', async () => {
  const ui = await setup()
  try {
    await ui.click('Edit card')
    await ui.type(0, '  A revised question?  ')
    await ui.type(1, 'A revised answer.\n\nWith a second paragraph.')
    const staleCards = ui.cards.map(card => ({ ...card }))
    let finishRefresh!: (cards: Card[]) => void
    ui.read.mockImplementationOnce(
      () =>
        new Promise<Card[]>(resolve => {
          finishRefresh = resolve
        }),
    )
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    let commit!: (card: Card) => void
    mocks.edit.mockImplementationOnce(
      () =>
        new Promise<Card>(resolve => {
          commit = resolve
        }),
    )
    await ui.submit()
    expect(ui.container.querySelector('textarea')?.disabled).toBe(true)
    expect(ui.button('Cancel').disabled).toBe(true)
    expect(ui.container.querySelector('.item-list button')?.hasAttribute('disabled')).toBe(true)
    expect(ui.container.textContent).not.toContain('Changes saved.')
    await ui.submit()
    expect(mocks.edit).toHaveBeenCalledExactlyOnceWith('one', {
      front: 'A revised question?',
      back: 'A revised answer.\n\nWith a second paragraph.',
    })
    await act(async () => {
      commit({
        ...ui.cards[0],
        front: 'A revised question?',
        back: 'A revised answer.\n\nWith a second paragraph.',
      })
    })
    expect(ui.container.querySelector('form')).toBeNull()
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('A revised question?')
    expect(ui.container.querySelector('.item-list')?.textContent).toContain('A revised question?')
    await act(async () => {
      finishRefresh(staleCards)
    })
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('A revised question?')
    expect(ui.container.textContent).toContain('Changes saved.')
    const flip = [...ui.container.querySelectorAll('button')].find(node =>
      node.textContent?.includes('Show answer'),
    )!
    await act(async () => {
      flip.click()
    })
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe(
      'A revised answer.\n\nWith a second paragraph.',
    )
    expect(ui.container.querySelector('.source-detail blockquote')?.textContent).toBe(
      'An unchanged original source.',
    )
  } finally {
    await ui.close()
  }
})

it('retains failed drafts across focus refresh, protects navigation, and lets Cancel discard changes', async () => {
  const ui = await setup()
  try {
    await ui.click('Edit card')
    await ui.type(0, 'A draft to preserve')
    mocks.edit.mockRejectedValueOnce(new Error('Storage unavailable'))
    await ui.submit()
    expect(ui.container.querySelector('[role="alert"]')?.textContent).toBe('Storage unavailable')
    expect(ui.container.querySelector('textarea')?.value).toBe('A draft to preserve')
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(ui.container.querySelector('textarea')?.value).toBe('A draft to preserve')
    await act(async () => {
      ui.container.querySelectorAll<HTMLButtonElement>('.item-list button')[1].click()
    })
    expect(ui.confirm).toHaveBeenCalledOnce()
    expect(ui.container.querySelector('textarea')?.value).toBe('A draft to preserve')
    await ui.click('Cancel')
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('Question one')
    await ui.click('Edit card')
    await ui.type(0, '   ')
    expect(ui.button('Save changes').disabled).toBe(true)
    await ui.click('Cancel')
    await ui.click('Archive card')
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('Question two')
    await ui.click('Archived')
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('Question one')
    await ui.click('Restore card')
    expect(ui.container.textContent).toContain('Card restored.')
  } finally {
    await ui.close()
  }
})

it('never saves an edit into another card if the edited card disappears during refresh', async () => {
  const ui = await setup()
  try {
    await ui.click('Edit card')
    await ui.type(0, 'Draft for card one')
    ui.cards.splice(0, 1)
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(ui.container.textContent).toContain('This card is no longer available')
    expect(mocks.edit).not.toHaveBeenCalled()
    await ui.click('Cancel edit')
    expect(ui.container.querySelector('.flashcard-text')?.textContent).toBe('Question two')
  } finally {
    await ui.close()
  }
})

it('removes only the confirmed card and keeps the other card available', async () => {
  const ui = await setup()
  try {
    const initial = ui.container.querySelector('.flashcard-text')!.textContent
    const id = ui.cards.find(card => card.front === initial)!.id
    await ui.click('Remove from deck')
    expect(ui.container.querySelector('dialog[open]')).toBeTruthy()
    await ui.click('Cancel')
    expect(ui.container.querySelector('dialog')).toBeNull()
    expect(mocks.remove).not.toHaveBeenCalled()
    await ui.click('Remove from deck')
    await ui.click('Remove card')
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith(id)
    expect(ui.container.querySelector('.flashcard-text')?.textContent).not.toBe(initial)
    expect(ui.container.querySelectorAll('.item-list li')).toHaveLength(1)
  } finally {
    await ui.close()
  }
})
