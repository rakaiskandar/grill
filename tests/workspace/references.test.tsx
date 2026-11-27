import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { References } from '../../src/components/ResearchCitations'

const mocks = vi.hoisted(() => ({ load: vi.fn(), remove: vi.fn() }))
vi.mock('../../src/storage/library', async original => ({
  ...(await original<typeof import('../../src/storage/library')>()),
  loadReferences: mocks.load,
  deleteReference: mocks.remove,
}))
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

it('confirms deletion in the workspace without a native dialog and keeps failed deletions available for retry', async () => {
  const entry = (id: string) => ({
    source: { id, title: 'Paper ' + id, sourceUrl: 'https://paper.test/' + id, authors: [] },
    passages: [],
  })
  const first = entry('one'),
    second = entry('two')
  mocks.load.mockResolvedValueOnce([first, second]).mockResolvedValueOnce([second])
  const confirm = vi.fn(() => {
    throw new Error('Native dialogs unavailable')
  })
  vi.stubGlobal('confirm', confirm)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const deleteButton = () =>
    [...container.querySelectorAll('button')].find(button =>
      /Delet.*reference/.test(button.textContent ?? ''),
    )!
  const button = (text: string) =>
    [...container.querySelectorAll('button')].find(node => node.textContent === text)!
  try {
    await act(async () => {
      root.render(<References />)
    })
    await act(async () => {
      deleteButton().click()
    })
    expect(mocks.remove).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(
      container.querySelector('[aria-label="Confirm reference deletion"]')?.textContent,
    ).toContain(first.source.title)
    expect(container.textContent).toContain(
      'Saved cards and their source citations stay available.',
    )
    await act(async () => {
      button('Cancel').click()
    })
    expect(container.querySelector('[aria-label="Confirm reference deletion"]')).toBeNull()
    let commit!: () => void
    mocks.remove.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          commit = resolve
        }),
    )
    await act(async () => {
      deleteButton().click()
    })
    await act(async () => {
      button('Delete saved reference').click()
    })
    expect(mocks.remove).toHaveBeenCalledWith(first.source.id)
    expect(button('Deleting…').disabled).toBe(true)
    expect(container.querySelector('.item-list button')?.hasAttribute('disabled')).toBe(true)
    expect(container.textContent).not.toContain('Reference deleted.')
    await act(async () => {
      commit()
    })
    expect(container.querySelector('.detail-pane h2')?.textContent).toBe(second.source.title)
    expect(container.querySelector('.item-list')?.textContent).not.toContain(first.source.title)
    expect(container.textContent).toContain('Reference deleted.')
    mocks.remove.mockRejectedValueOnce(new Error('Storage unavailable.'))
    await act(async () => {
      deleteButton().click()
    })
    await act(async () => {
      button('Delete saved reference').click()
    })
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Storage unavailable.')
    expect(container.querySelector('.detail-pane h2')?.textContent).toBe(second.source.title)
    expect(deleteButton().disabled).toBe(false)
    expect(mocks.load).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
})
