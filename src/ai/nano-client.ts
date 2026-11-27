import { jsonConstraint } from './prompts'
import type { ModelRequest } from './types'

interface Session {
  destroy(): void
  clone(): Promise<Session>
  prompt(text: string, options: { responseConstraint: object }): Promise<string>
  countPromptTokens?(text: string): Promise<number>
  measureInputUsage?(text: string): Promise<number>
}
const languageOptions = { expectedOutputs: [{ type: 'text', languages: ['en'] }] }
interface Factory {
  availability(options: typeof languageOptions): Promise<string>
  create(
    options: typeof languageOptions & { monitor: (monitor: EventTarget) => void },
  ): Promise<Session>
  countPromptTokens?(text: string): Promise<number>
}

export function languageModel() {
  const host = globalThis as typeof globalThis & {
    LanguageModel?: Factory
    ai?: { languageModel?: Factory }
  }
  return host.LanguageModel ?? host.ai?.languageModel
}

export function nanoAvailability(factory = languageModel()) {
  return factory?.availability(languageOptions) ?? Promise.resolve('unavailable')
}

let pending: Promise<Session> | undefined
let active: Session | undefined
let generation = 0
const clones = new Set<Session>()

export function destroyNanoSession() {
  generation++
  pending = undefined
  active?.destroy()
  active = undefined
  for (const session of clones) session.destroy()
  clones.clear()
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
    const base = await prepareNano()
    const session = await base.clone()
    if (base !== active) {
      session.destroy()
      throw new Error('The local session was closed.')
    }
    clones.add(session)
    try {
      const raw = await session.prompt(request.text, {
        responseConstraint: jsonConstraint(request.responseSchema),
      })
      return request.responseSchema.parse(JSON.parse(raw))
    } finally {
      if (clones.delete(session)) session.destroy()
    }
  },
}
