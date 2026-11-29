import {
  AIError,
  AIErrorCode,
  getAI,
  getGenerativeModel,
  GoogleAIBackend,
  InferenceMode,
  type Part,
} from 'firebase/ai'
import { firebaseApp } from '../firebase/config'
import { verifyAppCheck } from '../firebase/app-check'
import { jsonConstraint } from './prompts'
import type { ModelClient, ModelRequest } from './types'

function isServerError(error: unknown) {
  if (!(error instanceof AIError) || error.code !== AIErrorCode.FETCH_ERROR) return false
  const status = error.customErrorData?.status
  return typeof status === 'number' && status >= 500 && status < 600
}

export const cloudGeminiClient: ModelClient = {
  async generate<T>(request: ModelRequest<T>, model: string) {
    if ((request.images?.length || request.document) && request.task !== 'synthesis')
      throw new Error('Page images are only supported for Deep Dive synthesis.')
    if (!navigator.onLine) throw new Error('Cloud inference requires an internet connection.')
    await verifyAppCheck()
    const ai = getAI(firebaseApp(), { backend: new GoogleAIBackend() })
    const generationConfig = {
      responseMimeType: 'application/json',
      responseJsonSchema: jsonConstraint(request.responseSchema, true),
    }
    const attachments = [...(request.images ?? []), ...(request.document ? [request.document] : [])]
    const input: string | Array<string | Part> = attachments.length
      ? [
          request.text,
          ...attachments.flatMap(image => [
            image.label,
            {
              type: 'inlineData' as const,
              inlineData: { mimeType: image.mimeType, data: image.data },
            },
          ]),
        ]
      : request.text
    if (new TextEncoder().encode(JSON.stringify(input)).byteLength > 18_000_000)
      throw new Error('The source exceeds the 18 MB request limit. Use a smaller document.')
    async function generate(name: string, timeout: number) {
      try {
        return await getGenerativeModel(ai, {
          mode: InferenceMode.ONLY_IN_CLOUD,
          inCloudParams: { model: name, generationConfig },
        }).generateContent(input, { timeout })
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError')
          throw new Error('Cloud Gemini timed out. Try again.', { cause: error })
        throw error
      }
    }
    let result
    try {
      result = await generate(model, request.task === 'synthesis' ? 30_000 : 20_000)
    } catch (error) {
      if (model !== 'gemini-3.5-flash-lite' || !isServerError(error)) throw error
      result = await generate('gemini-3.8-flash', 10_000)
    }
    return request.responseSchema.parse(JSON.parse(result.response.text()))
  },
}
