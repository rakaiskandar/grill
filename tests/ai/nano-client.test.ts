import { afterEach, expect, it, vi } from 'vitest'
import {
  prepareNano,
  countPromptTokens,
  destroyNanoSession,
  nanoClient,
} from '../../src/ai/nano-client'
import { questionPrompt } from '../../src/ai/prompts'

// Vitest normally resolves Firebase's Node build, which has no Chrome adapter.
vi.mock('firebase/ai', async () => {
  const { createRequire } = await import('node:module')
  const { dirname, resolve } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(resolve('package.json'))
  const metadata = require.resolve('@firebase/ai/package.json')
  const browserSdk = resolve(dirname(metadata), require(metadata).module)
  return import(/* @vite-ignore */ pathToFileURL(browserSdk).href)
})
vi.mock('../../src/firebase/config', async () => {
  const { initializeApp } = await import('firebase/app')
  const app = initializeApp({
    apiKey: 'test-key',
    projectId: 'demo-grill',
    appId: '1:123:web:test',
  }, 'nano-sdk-test')
  return { firebaseApp: () => app }
})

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
  vi.stubGlobal('LanguageModel', {
    availability: async () => 'available',
    create: async ({ signal }: { signal: AbortSignal }) => {
      signal.addEventListener('abort', working.destroy, { once: true })
      return working
    },
  })
  const result = nanoClient.generate(questionPrompt('Excerpt'))
  await vi.waitFor(() => expect(working.prompt).toHaveBeenCalledOnce())
  destroyNanoSession()
  await expect(result).rejects.toThrow('closed')
  expect(working.destroy).toHaveBeenCalledOnce()
})
it('uses heuristic estimates and modern Chrome measurement when available', async () => {
  expect(await countPromptTokens('12345')).toBe(2)
  await expect(prepareNano()).rejects.toThrow('unavailable')
  const session = { destroy: vi.fn(), measureInputUsage: vi.fn().mockResolvedValue(3) }
  const factory = {
    availability: async () => 'available',
    create: async () => session,
    countPromptTokens: async () => 4,
  }
  vi.stubGlobal('LanguageModel', factory)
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
    .mockImplementation(async ({ signal }: { signal: AbortSignal }) => {
      signal.addEventListener('abort', session.destroy, { once: true })
      return session
    })
  vi.stubGlobal('LanguageModel', { availability: async () => 'available', create })
  await expect(prepareNano()).rejects.toThrow('busy')
  await expect(nanoClient.generate(questionPrompt('x'))).rejects.toThrow()
  expect(session.destroy).toHaveBeenCalledOnce()
})

it('runs structured generation through the browser SDK without a network request', async () => {
  const request = questionPrompt('Excerpt')
  const fetch = vi.fn().mockRejectedValue(Error('Network disabled'))
  const prompt = vi.fn().mockResolvedValue('{"question":"Why?"}')
  const destroy = vi.fn()
  vi.stubGlobal('fetch', fetch)
  vi.stubGlobal('LanguageModel', {
    availability: async () => 'available',
    create: async ({ signal }: { signal: AbortSignal }) => {
      signal.addEventListener('abort', destroy, { once: true })
      return { prompt, destroy }
    },
  })
  await expect(nanoClient.generate(request)).resolves.toEqual({ question: 'Why?' })
  expect(prompt).toHaveBeenCalledExactlyOnceWith(
    [{ role: 'user', content: [{ type: 'text', value: request.text }] }],
    { responseConstraint: expect.objectContaining({ required: ['question'] }) },
  )
  expect(fetch).not.toHaveBeenCalled()
  expect(destroy).toHaveBeenCalledOnce()
})

it('blocks SDK dispatch when only the legacy Chrome factory is present', async () => {
  const create = vi.fn()
  const fetch = vi.fn().mockRejectedValue(Error('Network disabled'))
  vi.stubGlobal('ai', { languageModel: { availability: async () => 'available', create } })
  vi.stubGlobal('fetch', fetch)
  await expect(nanoClient.generate(questionPrompt('Excerpt'))).rejects.toThrow('unavailable')
  expect(create).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('cancels only the requesting operation and leaves another local request running', async () => {
  const sessions: { finish: (text: string) => void; destroy: ReturnType<typeof vi.fn> }[] = []
  vi.stubGlobal('LanguageModel', {
    availability: async () => 'available',
    create: async ({ signal }: { signal: AbortSignal }) => {
      let finish!: (text: string) => void
      const result = new Promise<string>(resolve => { finish = resolve })
      const destroy = vi.fn()
      signal.addEventListener('abort', destroy, { once: true })
      sessions.push({ finish, destroy })
      return { prompt: () => result, destroy }
    },
  })
  const controller = new AbortController()
  const first = nanoClient.generate({ ...questionPrompt('First'), signal: controller.signal })
  const rejection = expect(first).rejects.toThrow('Cancelled')
  const second = nanoClient.generate(questionPrompt('Second'))
  await vi.waitFor(() => expect(sessions).toHaveLength(2))
  controller.abort(new Error('Cancelled'))
  await rejection
  expect(sessions[0].destroy).toHaveBeenCalledOnce()
  expect(sessions[1].destroy).not.toHaveBeenCalled()
  sessions[1].finish('{"question":"Why?"}')
  await expect(second).resolves.toEqual({ question: 'Why?' })
  expect(sessions[1].destroy).toHaveBeenCalledOnce()
  sessions[0].finish('{"question":"Late"}')
})
