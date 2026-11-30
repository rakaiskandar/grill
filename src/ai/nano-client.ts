import type { LanguageModelExpected } from 'firebase/ai'
import { firebaseApp } from '../firebase/config'
import { jsonConstraint } from './prompts'
import type { ModelRequest } from './types'
import { abortable } from './abort'

interface Session {
  destroy(): void
  countPromptTokens?(text: string): Promise<number>
  measureInputUsage?(text: string): Promise<number>
}
const englishText: LanguageModelExpected[] = [{ type: 'text', languages: ['en'] }]
const languageOptions = { expectedInputs: englishText, expectedOutputs: englishText }
interface Factory {
  availability(options: typeof languageOptions): Promise<string>
  create(
    options: typeof languageOptions & { monitor: (monitor: EventTarget) => void },
  ): Promise<Session>
  countPromptTokens?(text: string): Promise<number>
}

export function languageModel() {
  return (window as Window & { LanguageModel?: Factory }).LanguageModel
}

export function nanoAvailability(factory = languageModel()) {
  return factory?.availability(languageOptions) ?? Promise.resolve('unavailable')
}

let pending: Promise<Session> | undefined
let active: Session | undefined
let generation = 0
const requests = new Set<AbortController>()

export function destroyNanoSession() {
  generation++
  pending = undefined
  active?.destroy()
  active = undefined
  for (const controller of requests) controller.abort(new Error('The local session was closed.'))
  requests.clear()
}

export async function prepareNano() {
  const version = generation
  const factory = languageModel()
  if (!factory || (await nanoAvailability(factory)) === 'unavailable')
    throw new Error('Local model unavailable.')
  if (version !== generation) throw new Error('The local session was closed.')
  if (!pending) {
    const creating = factory
      .create({
        ...languageOptions,
        monitor(monitor) {
          monitor.addEventListener('downloadprogress', event => {
            if (version === generation)
              window.dispatchEvent(
                new CustomEvent('grill-model-download', {
                  detail: Math.round((event as ProgressEvent).loaded * 100),
                }),
              )
          })
        },
      })
      .then(session => {
        if (pending !== creating) {
          session.destroy()
          throw new Error('The local session was closed.')
        }
        active = session
        return session
      })
      .catch(error => {
        if (pending === creating) pending = undefined
        throw error
      })
      .finally(() => window.dispatchEvent(new Event('grill-model-ready')))
    pending = creating
  }
  return pending
}

export async function countPromptTokens(text: string) {
  return (
    (await (active?.countPromptTokens?.(text) ??
      active?.measureInputUsage?.(text) ??
      languageModel()?.countPromptTokens?.(text))) ?? Math.ceil(text.length / 4)
  )
}

export const nanoClient = {
  async generate<T>(request: ModelRequest<T>): Promise<T> {
    request.signal?.throwIfAborted()
    if (request.document || request.images?.length)
      throw new Error('Original PDF and image analysis requires Cloud Gemini.')
    const version = generation
    const { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, InferenceSource } =
      await import('firebase/ai')
    if (version !== generation) throw new Error('The local session was closed.')
    // The SDK can dispatch to cloud if its browser adapter is absent.
    if (!languageModel()) throw new Error('Local model unavailable in this Chrome context.')
    if ((await nanoAvailability()) === 'unavailable') throw new Error('Local model unavailable.')
    if (version !== generation) throw new Error('The local session was closed.')
    request.signal?.throwIfAborted()
    const ai = getAI(firebaseApp(), { backend: new GoogleAIBackend() })
    const controller = new AbortController()
    const abort = () => controller.abort(request.signal?.reason)
    request.signal?.addEventListener('abort', abort, { once: true })
    if (request.signal?.aborted) abort()
    requests.add(controller)
    try {
      const model = getGenerativeModel(ai, {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: {
          createOptions: { ...languageOptions, signal: controller.signal },
          promptOptions: { responseConstraint: jsonConstraint(request.responseSchema) },
        },
      })
      const { response } = await abortable(model.generateContent(request.text), controller.signal)
      controller.signal.throwIfAborted()
      if (response.inferenceSource !== InferenceSource.ON_DEVICE)
        throw new Error('Firebase AI Logic did not report an on-device response.')
      return request.responseSchema.parse(JSON.parse(response.text()))
    } finally {
      requests.delete(controller)
      request.signal?.removeEventListener('abort', abort)
      controller.abort()
    }
  },
}
