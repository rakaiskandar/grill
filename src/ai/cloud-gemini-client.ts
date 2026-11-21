import { getAI, getGenerativeModel, GoogleAIBackend } from 'firebase/ai'
import { firebaseApp } from '../firebase/config'
import { verifyAppCheck } from '../firebase/app-check'
import { jsonConstraint } from './prompts'
import type { ModelClient, ModelRequest } from './types'

export const cloudGeminiClient: ModelClient = {
  async generate<T>(request: ModelRequest<T>, model: string) {
    if (!navigator.onLine) throw new Error('Cloud inference requires an internet connection.')
    await verifyAppCheck()
    const ai = getAI(firebaseApp(), { backend: new GoogleAIBackend() })
    const client = getGenerativeModel(ai, { model, generationConfig: {
      responseMimeType: 'application/json', responseJsonSchema: jsonConstraint(request.responseSchema),
    } })
    const result = await client.generateContent(request.text)
    return request.responseSchema.parse(JSON.parse(result.response.text()))
  },
}
