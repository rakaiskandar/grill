import { routingConfig } from '../firebase/remote-config'
import { countPromptTokens, nanoAvailability, nanoClient, prepareNano } from './nano-client'
import type { ModelRequest } from './types'

export type EngineMode = 'auto' | 'nano' | 'cloud'

export async function infer<T>(
  request: ModelRequest<T>,
  mode: EngineMode = request.task === 'synthesis' ? 'cloud' : 'nano',
  onRoute?: (route: 'Local Nano' | 'Cloud Gemini') => void,
): Promise<T> {
  request.signal?.throwIfAborted()
  const attachments = !!(request.images?.length || request.document)
  if (mode === 'nano' && attachments) throw new Error('Original PDF and image analysis requires Cloud Gemini.')
  if ((request.images?.length || request.document) && request.task !== 'synthesis')
    throw new Error('Page images are only supported for Deep Dive synthesis.')
  const config = await routingConfig()
  if (request.task === 'synthesis' && !config.enable_cross_quote_synthesis)
    throw new Error('Cross-quote synthesis is disabled.')
  if (!attachments && mode !== 'cloud') {
    try {
      if (!config.local_enabled)
        throw new Error('Local AI is disabled by the routing_config.local_enabled setting.')
      const limit = config.max_local_tokens
      const estimate = Math.ceil(request.text.length / 4)
      if (estimate > limit)
        throw new Error(
          `Estimated prompt size is ${estimate} tokens. The local limit is ${limit}. Try a shorter claim or answer.`,
        )
      const availability = await nanoAvailability()
      const needsDownload = availability === 'downloadable' || availability === 'downloading'
      if (needsDownload && mode === 'auto') {
        void prepareNano().catch(() => undefined)
      } else {
        if (!needsDownload && availability !== 'available')
          throw new Error(
            'Chrome reports Gemini Nano is unavailable in this browser context. Check the model status in chrome://on-device-internals.',
          )
        // In local-only mode, let Chrome finish installing the model for this request.
        await prepareNano()
        const count = await countPromptTokens(request.text)
        if (count > limit)
          throw new Error(
            `This prompt uses ${count} tokens. The local limit is ${limit}. Try a shorter claim or answer.`,
          )
        const result = await nanoClient.generate(request)
        onRoute?.('Local Nano')
        return result
      }
    } catch (error) {
      request.signal?.throwIfAborted()
      if (mode === 'nano') {
        if (error instanceof Error && /execution config/i.test(error.message))
          throw new Error(
            'Chrome found Gemini Nano but could not start it. Check the model status in chrome://on-device-internals and retry.',
            { cause: error },
          )
        throw error
      }
    }
  }
  if (mode === 'nano') throw new Error('Cross-quote synthesis requires cloud inference.')
  request.signal?.throwIfAborted()
  const { cloudGeminiClient } = await import('./cloud-gemini-client')
  const result = await cloudGeminiClient.generate(request, config.cloud_model)
  onRoute?.('Cloud Gemini')
  return result
}
