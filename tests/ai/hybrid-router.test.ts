import { afterEach, expect, it, vi } from 'vitest'
import { infer } from '../../src/ai/hybrid-router'
import { questionPrompt } from '../../src/ai/prompts'
import { destroyNanoSession } from '../../src/ai/nano-client'
import { defaults } from '../../src/firebase/remote-config'

const cloud = vi.hoisted(() => vi.fn().mockResolvedValue({ question: 'Cloud?' }))
const local = vi.hoisted(() => vi.fn())
vi.mock('../../src/ai/cloud-gemini-client', () => ({ cloudGeminiClient: { generate: cloud } }))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: () => ({}) }))
vi.mock('firebase/ai', async original => ({
  ...(await original<typeof import('firebase/ai')>()),
  getAI: vi.fn(),
  getGenerativeModel: () => ({ generateContent: local }),
}))
afterEach(() => {
  destroyNanoSession()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

function setup(status = 'available', count = 1200, config = defaults) {
  local.mockReset().mockResolvedValue({
    response: { inferenceSource: 'on_device', text: () => '{"question":"Local?"}' },
  })
  const base = {
    destroy: vi.fn(),
    countPromptTokens: vi.fn().mockResolvedValue(count),
  }
  const factory = {
    availability: vi.fn().mockResolvedValue(status),
    create: vi.fn().mockResolvedValue(base),
  }
  vi.stubGlobal('LanguageModel', factory)
  vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ routing_config: config }) } } })
  return { base, factory }
}
const request = questionPrompt('quote')
it('honors the cached local disable switch and configured fallback model', async () => {
  const config = { ...defaults, local_enabled: false, cloud_model: 'test-cloud-model' }
  const { factory } = setup('available', 1, config)
  await expect(infer(request)).rejects.toThrow('local_enabled')
  expect(cloud).not.toHaveBeenCalled()
  await infer(request, 'auto')
  expect(cloud).toHaveBeenCalledExactlyOnceWith(request, config.cloud_model)
  expect(factory.availability).not.toHaveBeenCalled()
  expect(factory.create).not.toHaveBeenCalled()
})
it('handles local execution errors according to cloud consent', async () => {
  setup()
  local.mockRejectedValue(Error('GPU unavailable'))
  const route = vi.fn()
  await expect(infer(request, 'nano', route)).rejects.toThrow('GPU unavailable')
  expect(cloud).not.toHaveBeenCalled()
  expect(route).not.toHaveBeenCalled()
  await infer(request, 'auto', route)
  expect(cloud).toHaveBeenCalledOnce()
  expect(route).toHaveBeenCalledExactlyOnceWith('Cloud Gemini')
})
it('counts tokens with a reused empty context and reports the verified local route', async () => {
  const { factory, base } = setup()
  const route = vi.fn()
  await expect(infer(request, 'nano', route)).resolves.toEqual({ question: 'Local?' })
  await infer(request)
  expect(factory.create).toHaveBeenCalledTimes(1)
  const expectedOutputs = [{ type: 'text', languages: ['en'] }]
  for (const args of factory.availability.mock.calls)
    expect(args).toEqual([{ expectedInputs: expectedOutputs, expectedOutputs }])
  expect(factory.create).toHaveBeenCalledWith(expect.objectContaining({ expectedOutputs }))
  expect(base.countPromptTokens).toHaveBeenCalledWith(request.text)
  expect(local).toHaveBeenCalledTimes(2)
  expect(route).toHaveBeenCalledExactlyOnceWith('Local Nano')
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
  await infer(request, 'auto')
  expect(cloud).toHaveBeenCalledExactlyOnceWith(request, 'gemini-3.5-flash-lite')
})
it.each(['unavailable', 'downloading', 'downloadable'])(
  'uses authorized fallback for %s',
  async status => {
    setup(status)
    await infer(request, 'auto')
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
  const { factory } = setup('available', 1201)
  await expect(infer(request)).rejects.toThrow('1201 tokens. The local limit is 1200')
  await infer(request, 'auto')
  expect(local).not.toHaveBeenCalled()
  factory.availability.mockClear()
  await infer(questionPrompt('x'.repeat(5000)), 'auto')
  expect(factory.availability).not.toHaveBeenCalled()
})
it('skips on-device checks when Cloud Gemini is selected and Nano is ready', async () => {
  const { factory } = setup()
  const route = vi.fn()
  await expect(infer(request, 'cloud', route)).resolves.toEqual({ question: 'Cloud?' })
  expect(factory.availability).not.toHaveBeenCalled()
  expect(factory.create).not.toHaveBeenCalled()
  expect(local).not.toHaveBeenCalled()
  expect(cloud).toHaveBeenCalledExactlyOnceWith(request, defaults.cloud_model)
  expect(route).toHaveBeenCalledExactlyOnceWith('Cloud Gemini')
})
it('runs synthesis only when enabled, always in the cloud', async () => {
  const req = { ...request, task: 'synthesis' as const }
  const { factory } = setup()
  await infer(req)
  expect(factory.availability).not.toHaveBeenCalled()
  setup('available', 1, { ...defaults, enable_cross_quote_synthesis: false })
  await expect(infer(req)).rejects.toThrow('disabled')
})

it('allows explicit text-only local synthesis and never falls back after cancellation', async () => {
  setup()
  const req = { ...request, task: 'synthesis' as const }
  await infer(req, 'nano')
  expect(local).toHaveBeenCalledOnce()
  expect(cloud).not.toHaveBeenCalled()
  const controller = new AbortController()
  controller.abort(new Error('Cancelled'))
  await expect(infer({ ...req, signal: controller.signal }, 'auto')).rejects.toThrow('Cancelled')
  expect(cloud).not.toHaveBeenCalled()
  await expect(infer({ ...req, document: { label: 'PDF', mimeType: 'application/pdf', data: 'pdf' } }, 'nano')).rejects.toThrow('requires Cloud')
})
