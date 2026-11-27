import { afterEach, expect, it, vi } from 'vitest'
import {
  prepareNano,
  countPromptTokens,
  destroyNanoSession,
  nanoClient,
} from '../../src/ai/nano-client'
import { questionPrompt } from '../../src/ai/prompts'

afterEach(() => {
  destroyNanoSession()
  vi.unstubAllGlobals()
})
it('does not allocate a new context after a pending capability check is cancelled', async () => {
  const create = vi.fn()
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create })
  const checking = prepareNano()
  destroyNanoSession()
  await expect(checking).rejects.toThrow('closed')
  expect(create).not.toHaveBeenCalled()
})
it('releases an in-flight prompt exactly once when the panel closes', async () => {
  let fail!: () => void
  const working = {
    prompt: vi.fn(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(Error('closed'))
        }),
    ),
    destroy: vi.fn(() => fail()),
  }
  const base = { destroy: vi.fn(), clone: async () => working }
  vi.stubGlobal('LanguageModel', {
    availability: async () => 'available',
    create: async () => base,
  })
  const result = nanoClient.generate(questionPrompt('Excerpt'))
  await vi.waitFor(() => expect(working.prompt).toHaveBeenCalledOnce())
  destroyNanoSession()
  await expect(result).rejects.toThrow('closed')
  expect(working.destroy).toHaveBeenCalledOnce()
})
it('supports legacy factory discovery, heuristic estimates and newer measurement methods', async () => {
  expect(await countPromptTokens('12345')).toBe(2)
  await expect(prepareNano()).rejects.toThrow('unavailable')
  const session = { destroy: vi.fn(), measureInputUsage: vi.fn().mockResolvedValue(3) }
  const factory = {
    availability: async () => 'available',
    create: async () => session,
    countPromptTokens: async () => 4,
  }
  vi.stubGlobal('ai', { languageModel: factory })
  expect(await countPromptTokens('12345')).toBe(4)
  await prepareNano()
  expect(await countPromptTokens('12345')).toBe(3)
})
it('destroys a context that finishes loading after the panel closes', async () => {
  const session = { destroy: vi.fn() }
  let finish!: (value: typeof session) => void
  const create = vi.fn(
    () =>
      new Promise<typeof session>(resolve => {
        finish = resolve
      }),
  )
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create })
  const loading = prepareNano()
  await vi.waitFor(() => expect(create).toHaveBeenCalled())
  destroyNanoSession()
  finish(session)
  await expect(loading).rejects.toThrow('closed')
  expect(session.destroy).toHaveBeenCalledOnce()
})
it('recovers after creation fails and releases an invalid JSON response context', async () => {
  const session = { prompt: async () => 'bad json', destroy: vi.fn() }
  const create = vi
    .fn()
    .mockRejectedValueOnce(Error('busy'))
    .mockResolvedValue({ clone: async () => session, destroy: vi.fn() })
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create })
  await expect(prepareNano()).rejects.toThrow('busy')
  await expect(nanoClient.generate(questionPrompt('x'))).rejects.toThrow()
  expect(session.destroy).toHaveBeenCalledOnce()
})
