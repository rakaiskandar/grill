import type { z } from 'zod'
export type { SocraticEvaluationResponse } from './prompts'

export interface ModelRequest<T> {
  task: 'question' | 'evaluation' | 'synthesis'
  text: string
  responseSchema: z.ZodType<T>
  signal?: AbortSignal
  images?: { label: string; mimeType: 'image/jpeg'; data: string }[]
  document?: { label: string; mimeType: 'application/pdf'; data: string }
}

export interface ModelClient {
  generate<T>(request: ModelRequest<T>, model: string): Promise<T>
}
