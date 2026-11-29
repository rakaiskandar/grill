import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { GrillSession } from '../../src/components/GrillSession'
import { makeCitation } from '../../src/extraction/metadata-parser'

const cloud = vi.hoisted(() => vi.fn())
vi.mock('../../src/ai/cloud-gemini-client', () => ({ cloudGeminiClient: { generate: cloud } }))
const storage = vi.hoisted(() => ({ open: vi.fn(), removed: vi.fn() }))
vi.mock('../../src/storage/db', async original => ({
  ...(await original<typeof import('../../src/storage/db')>()),
  openGrillDB: storage.open,
  removeCard: storage.removed,
  notifyDeckChange: vi.fn(),
}))

it('retries the selected question with cloud consent and displays provider errors', async () => {
  let finishQuestion!: (value: { question: string }) => void
  const question = new Promise<{ question: string }>(resolve => { finishQuestion = resolve })
  cloud
    .mockRejectedValueOnce(new Error('Cloud provider returned 503'))
    .mockReturnValueOnce(question)
  const availability = vi.fn().mockResolvedValue('unavailable')
  vi.stubGlobal('LanguageModel', { availability })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const storageState: Record<string, string> = { grill_engine_mode: 'nano' }
  const readSetting = vi.fn(async (key: string) => ({ [key]: storageState[key] }))
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: readSetting,
        set: vi.fn(async (items: Record<string, string>) => {
          Object.assign(storageState, items)
        }),
      },
    },
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const citation = makeCitation(
    { id: 'd', title: 'Paper', sourceUrl: 'https://paper.test', authors: [] },
    { text: 'Compression reduces\nnetwork load [12].', locator: { page: 1 } },
    [],
  )
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(el => el.textContent === label)!
  const error = () => container.querySelector('[role="alert"]')?.textContent

  try {
    await act(async () => {
      root.render(
        <GrillSession
          claims={[{ ...citation, score: 1, focus: 'mechanism' }, { ...citation, id: 'second', text: 'Caching avoids repeated work.', score: 0 }]}
          active
        />,
      )
    })
    const chooser = container.querySelector('.claims')!.closest('details')!
    expect(chooser.open).toBe(false)
    expect(container.querySelector('blockquote')!.closest('details')!.open).toBe(false)
    expect(error()).toContain('You can switch to Auto or Cloud in the engine selector in the toolbar popup')
    expect(cloud).not.toHaveBeenCalled()
    expect(button('Mark as Understood')).toBeDefined()
    expect(container.querySelector('blockquote')?.textContent).toBe(
      'Compression reduces network load [12].',
    )

    readSetting.mockRejectedValueOnce(new Error('Storage unavailable'))
    await act(async () => button('Retry question').click())
    expect(error()).toContain('Gemini Nano is unavailable')
    expect(cloud).not.toHaveBeenCalled()

    await act(async () => {
      storageState.grill_engine_mode = 'auto'
    })
    await act(async () => {
      button('Retry question').click()
    })
    expect(error()).toBe('Cloud provider returned 503')
    expect(cloud.mock.calls[0][0].text).toContain('Compression reduces network load.')
    expect(cloud.mock.calls[0][0].text).toContain('method or mechanism explicitly supported')
    expect(cloud.mock.calls[0][0].text).not.toContain('[12]')
    expect(cloud.mock.calls[0][1]).toBe('gemini-3.5-flash-lite')

    storageState.grill_engine_mode = 'cloud'
    availability.mockClear().mockResolvedValue('available')
    await act(async () => button('Retry question').click())
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Preparing your question…')
    expect(container.querySelector('textarea')).toBeNull()
    await act(async () => finishQuestion({ question: 'How does compression improve throughput?' }))
    expect(container.textContent).not.toContain('Preparing your question…')
    expect(container.querySelector('form')?.textContent).toContain(
      'How does compression improve throughput?',
    )
    expect(availability).not.toHaveBeenCalled()
    expect(cloud).toHaveBeenCalledTimes(2)
    expect(error()).toBeUndefined()
    expect(document.activeElement).toBe(container.querySelector('textarea'))
    expect(chooser.open).toBe(false)
    const field = container.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Less data to send.')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    expect(field.dispatchEvent(enter)).toBe(true)
    storageState.grill_engine_mode = 'nano'
    availability.mockResolvedValue('unavailable')
    await act(async () => button('Submit answer').click())
    expect(error()).toContain('Gemini Nano is unavailable')
    expect(cloud).toHaveBeenCalledTimes(2)
    expect(field.value).toBe('Less data to send.')

    storageState.grill_engine_mode = 'cloud'
    cloud.mockResolvedValueOnce({ verdict: 'partial_probing', reasoning: 'Explain the mechanism.', probe_question: 'Why does size matter?' })
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    expect(container.querySelector('form')?.textContent).toContain('Why does size matter?')
    expect(document.activeElement).toBe(field)
    await act(async () => chooser.querySelector('summary')!.click())
    expect(container.querySelector('form')?.textContent).toContain('Why does size matter?')
    cloud.mockResolvedValueOnce({ question: 'What does caching avoid?' })
    await act(async () => chooser.querySelectorAll('button')[1].click())
    expect(container.querySelector('form')?.textContent).toContain('What does caching avoid?')
    expect(chooser.open).toBe(false)
    expect(cloud.mock.lastCall?.[0].text).toContain('Caching avoids repeated work.')
    const target = { ...citation, id: 'target', text: 'Batching amortizes setup costs.' }
    cloud.mockResolvedValueOnce({ question: 'Why does batching reduce overhead?' })
    await act(async () => root.render(
      <GrillSession active claims={[{ ...citation, score: 1 }]} targetCitation={target}
        concept={{ heading: 'Batching', claim: 'Setup costs are shared.' }} />,
    ))
    expect(container.querySelector('form')?.textContent).toContain('Why does batching reduce overhead?')
    expect(container.querySelector('.claims')).toBeNull()
    expect(cloud.mock.lastCall?.[0].text).toContain(target.text)
    expect(cloud.mock.lastCall?.[0].text).toContain('Setup costs are shared.')
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  }
})

it('shows temporary toasts after card writes and keeps removal available after the save toast', async () => {
  let finishSave!: () => void
  let finishRemoval!: () => void
  const saved = new Promise<void>(resolve => { finishSave = resolve })
  storage.open.mockResolvedValue({
    transaction: () => ({ objectStore: () => ({ put: vi.fn() }), done: saved }),
  })
  storage.removed.mockReturnValue(new Promise<void>(resolve => { finishRemoval = resolve }))
  cloud
    .mockResolvedValueOnce({ question: 'How does batching help?' })
    .mockResolvedValueOnce({
      verdict: 'missed',
      reasoning: 'The answer omits setup costs.',
      grounded_explanation: 'Batching shares setup costs.',
    })
  vi.stubGlobal('LanguageModel', { availability: async () => 'unavailable' })
  vi.stubGlobal('chrome', { storage: { local: { get: vi.fn().mockResolvedValue({}) } } })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const citation = makeCitation(
    { id: 'd', title: 'Paper', sourceUrl: 'https://paper.test', authors: [] },
    { text: 'Batching shares setup costs.', locator: { page: 1 } },
    [],
  )
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find(el => el.textContent === label)
  const toast = () => document.querySelector('.action-toast')?.textContent
  try {
    await act(async () => root.render(<GrillSession active claims={[{ ...citation, score: 1 }]} />))
    const answer = container.querySelector('textarea')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(answer, 'It helps.')
      answer.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => button('Submit answer')!.click())
    expect(toast()).toBe('')
    expect(button('Remove from deck')).toBeUndefined()
    await act(async () => finishSave())
    expect(toast()).toBe('Saved to deck.')
    await act(async () => vi.advanceTimersByTime(4000))
    expect(toast()).toBe('')

    await act(async () => button('Remove from deck')!.click())
    await act(async () => button('Remove card')!.click())
    expect(toast()).toBe('')
    await act(async () => finishRemoval())
    expect(toast()).toBe('Removed from deck.')
    expect(button('Remove from deck')).toBeUndefined()
    await act(async () => vi.advanceTimersByTime(4000))
    expect(toast()).toBe('')
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
