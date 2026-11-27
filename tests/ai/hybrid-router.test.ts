import { afterEach, expect, it, vi } from 'vitest'
import { infer } from '../../src/ai/hybrid-router'
import { questionPrompt } from '../../src/ai/prompts'
import { destroyNanoSession } from '../../src/ai/nano-client'
import { defaults } from '../../src/firebase/remote-config'

const cloud = vi.hoisted(() => vi.fn().mockResolvedValue({ question: 'Cloud?' }))
vi.mock('../../src/ai/cloud-gemini-client', () => ({ cloudGeminiClient: { generate: cloud } }))
afterEach(() => {
  destroyNanoSession()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function setup(status = 'available', count = 1200, config = defaults) {
  const session = { prompt: vi.fn().mockResolvedValue('{"question":"Local?"}'), destroy: vi.fn() }
  const base = {
    clone: vi.fn().mockResolvedValue(session),
    destroy: vi.fn(),
    countPromptTokens: vi.fn().mockResolvedValue(count),
  }
  const factory = {
    availability: vi.fn().mockResolvedValue(status),
    create: vi.fn().mockResolvedValue(base),
  }
  vi.stubGlobal('LanguageModel', factory)
  vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ routing_config: config }) } } })
  return { session, base, factory }
}
const request = questionPrompt('quote')
it('honors the cached local disable switch and configured fallback model', async () => {
  const config = { ...defaults, local_enabled: false, cloud_model: 'test-cloud-model' }
  const { factory } = setup('available', 1, config)
  await expect(infer(request)).rejects.toThrow('local_enabled')
  expect(cloud).not.toHaveBeenCalled()
  await infer(request, true)
  expect(cloud).toHaveBeenCalledExactlyOnceWith(request, config.cloud_model)
  expect(factory.availability).not.toHaveBeenCalled()
  expect(factory.create).not.toHaveBeenCalled()
})
it('handles local execution errors according to cloud consent', async () => {
  const { session } = setup()
  session.prompt.mockRejectedValue(Error('GPU unavailable'))
  await expect(infer(request)).rejects.toThrow('GPU unavailable')
  expect(cloud).not.toHaveBeenCalled()
  await infer(request, true)
  expect(cloud).toHaveBeenCalledOnce()
})
it('reuses an empty Nano context, counts tokens and destroys each working copy', async () => {
  const { factory, base, session } = setup()
  await expect(infer(request)).resolves.toEqual({ question: 'Local?' })
  await infer(request)
  expect(factory.create).toHaveBeenCalledTimes(1)
  const expectedOutputs = [{ type: 'text', languages: ['en'] }]
  for (const args of factory.availability.mock.calls) expect(args).toEqual([{ expectedOutputs }])
  expect(factory.create).toHaveBeenCalledWith(expect.objectContaining({ expectedOutputs }))
  expect(base.countPromptTokens).toHaveBeenCalledWith(request.text)
  expect(session.destroy).toHaveBeenCalledTimes(2)
  destroyNanoSession()
  expect(base.destroy).toHaveBeenCalledTimes(1)
})
it('honors cloud consent when available Nano lacks an execution configuration', async () => {
  const { factory } = setup()
  factory.create.mockRejectedValue(
    Error(
      'The model was available but there was not an execution config available for the feature.',
    ),
  )
  await expect(infer(request)).rejects.toThrow('could not start it')
  expect(cloud).not.toHaveBeenCalled()
  await infer(request, true)
  expect(cloud).toHaveBeenCalledExactlyOnceWith(request, 'gemini-3.5-flash-lite')
})
it.each(['unavailable', 'downloading', 'downloadable'])(
  'uses authorized fallback for %s',
  async status => {
    setup(status)
    await infer(request, true)
    expect(cloud).toHaveBeenCalledWith(request, 'gemini-3.5-flash-lite')
  },
)
it.each(['downloadable', 'downloading'])(
  'waits for Nano and answers locally when %s',
  async status => {
    const { factory } = setup(status)
    await expect(infer(request)).resolves.toEqual({ question: 'Local?' })
    expect(factory.create).toHaveBeenCalledOnce()
    expect(cloud).not.toHaveBeenCalled()
  },
)
it('reports local availability and estimated size failures without cloud access', async () => {
  const { factory } = setup('unavailable')
  await expect(infer(request)).rejects.toThrow('Chrome reports Gemini Nano is unavailable')
  await expect(infer(questionPrompt('x'.repeat(5000)))).rejects.toThrow(
    /Estimated prompt size.*local limit is 1200/,
  )
  expect(factory.create).not.toHaveBeenCalled()
  expect(cloud).not.toHaveBeenCalled()
})
it('checks exact and estimated limits and respects fallback consent', async () => {
  const { factory, session } = setup('available', 1201)
  await expect(infer(request)).rejects.toThrow('1201 tokens. The local limit is 1200')
  await infer(request, true)
  expect(session.prompt).not.toHaveBeenCalled()
  factory.availability.mockClear()
  await infer(questionPrompt('x'.repeat(5000)), true)
  expect(factory.availability).not.toHaveBeenCalled()
})
it('runs synthesis only when enabled, always in the cloud', async () => {
  const req = { ...request, task: 'synthesis' as const }
  const { factory } = setup()
  await infer(req)
  expect(factory.availability).not.toHaveBeenCalled()
  setup('available', 1, { ...defaults, enable_cross_quote_synthesis: false })
  await expect(infer(req)).rejects.toThrow('disabled')
})
