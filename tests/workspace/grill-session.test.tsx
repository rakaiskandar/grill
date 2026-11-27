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
          claims={[{ ...citation, score: 1, focus: 'mechanism' }]}
          active
        />,
      )
    })
    expect(container.querySelector('.claims')?.textContent).toContain('Method or mechanism')
    expect(container.querySelector('.claims')?.textContent).not.toContain('Score ')
    await act(async () => {
      container.querySelector<HTMLButtonElement>('.claims button')!.click()
    })
    expect(error()).toContain('enable Cloud Gemini fallback and retry')
    expect(cloud).not.toHaveBeenCalled()
    expect(button('Mark as Understood')).toBeDefined()
    expect(container.querySelector('blockquote')?.textContent).toBe(
      'Compression reduces network load [12].',
    )

    await act(async () => {
      container.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click()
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
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    vi.unstubAllGlobals()
  }
})
