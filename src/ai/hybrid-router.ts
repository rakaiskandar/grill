import { routingConfig } from '../firebase/remote-config'
import { countPromptTokens, nanoAvailability, nanoClient, prepareNano } from './nano-client'
import type { ModelRequest } from './types'

export async function infer<T>(
  request: ModelRequest<T>,
  allowCloud = request.task === 'synthesis',
): Promise<T> {
  if ((request.images?.length || request.document) && request.task !== 'synthesis')
    throw new Error('Page images are only supported for Deep Dive synthesis.')
  const config = await routingConfig()
  if (request.task === 'synthesis' && !config.enable_cross_quote_synthesis)
    throw new Error('Cross-quote synthesis is disabled.')
  if (request.task !== 'synthesis') {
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
      if (needsDownload && allowCloud) {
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
        window.dispatchEvent(new CustomEvent('grill-inference-route', { detail: 'Local Nano' }))
        return await nanoClient.generate(request)
      }
    } catch (error) {
      if (!allowCloud) {
        if (error instanceof Error && /execution config/i.test(error.message))
          throw new Error(
            'Chrome found Gemini Nano but could not start it. Check the model status in chrome://on-device-internals and retry.',
            { cause: error },
          )
        throw error
      }
    }
  }
  if (!allowCloud) throw new Error('Cross-quote synthesis requires cloud inference.')
  const { cloudGeminiClient } = await import('./cloud-gemini-client')
  window.dispatchEvent(new CustomEvent('grill-inference-route', { detail: 'Cloud Gemini' }))
  return cloudGeminiClient.generate(request, config.cloud_model)
}
