import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { GrillSession } from '../../src/components/GrillSession'
import { makeCitation } from '../../src/extraction/metadata-parser'

const cloud = vi.hoisted(() => vi.fn())
vi.mock('../../src/ai/cloud-gemini-client', () => ({ cloudGeminiClient: { generate: cloud } }))

it('retries the selected question with cloud consent and displays provider errors', async () => {
  cloud
    .mockRejectedValueOnce(new Error('Cloud provider returned 503'))
    .mockResolvedValueOnce({ question: 'How does compression improve throughput?' })
  vi.stubGlobal('LanguageModel', { availability: async () => 'unavailable' })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const storageState: Record<string, string> = { grill_engine_mode: 'nano' }
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async (key: string) => ({ [key]: storageState[key] })),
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

    await act(async () => {
      button('Retry question').click()
    })
    expect(container.querySelector('form')?.textContent).toContain(
      'How does compression improve throughput?',
    )
    expect(container.querySelector('.sheet .meta')?.textContent).toBe('Cloud Gemini')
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
