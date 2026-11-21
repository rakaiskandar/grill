import type { z } from 'zod'
export type { SocraticEvaluationResponse, CrossQuoteSynthesisResponse } from './prompts'
export type { RoutingConfig } from '../firebase/remote-config'

export interface ModelRequest<T> {
  task: 'question' | 'evaluation' | 'flashcard' | 'synthesis'
  text: string
  responseSchema: z.ZodType<T>
}

export interface ModelClient {
  generate<T>(request: ModelRequest<T>, model: string): Promise<T>
}
