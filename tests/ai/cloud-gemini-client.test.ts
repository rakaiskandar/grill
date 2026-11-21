import { expect, it, vi } from 'vitest'
import { cloudGeminiClient } from '../../src/ai/cloud-gemini-client'
import { questionPrompt } from '../../src/ai/prompts'
const sdk = vi.hoisted(() => ({ check: vi.fn(), model: vi.fn(), generate: vi.fn() }))
vi.mock('../../src/firebase/config', () => ({ firebaseApp: () => ({}) }))
vi.mock('../../src/firebase/app-check', () => ({ verifyAppCheck: sdk.check }))
vi.mock('firebase/ai', () => ({ getAI: vi.fn(), GoogleAIBackend: class {}, getGenerativeModel: sdk.model }))
it('requires connectivity and App Check before sending a structured Firebase AI Logic request', async () => {
  const req = questionPrompt('excerpt')
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow('internet')
  online.mockReturnValue(true)
  sdk.check.mockRejectedValueOnce(Error('unverified'))
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).rejects.toThrow('unverified')
  expect(sdk.model).not.toHaveBeenCalled()
  sdk.model.mockReturnValue({ generateContent: sdk.generate })
  sdk.generate.mockResolvedValue({ response: { text: () => '{"question":"What changes?"}' } })
  await expect(cloudGeminiClient.generate(req, 'gemini-3.5-flash-lite')).resolves.toEqual({ question: 'What changes?' })
  expect(sdk.model).toHaveBeenCalledWith(undefined, { model: 'gemini-3.5-flash-lite', generationConfig: {
    responseMimeType: 'application/json', responseJsonSchema: expect.objectContaining({ required: ['question'] }),
  } })
  online.mockRestore()
})
