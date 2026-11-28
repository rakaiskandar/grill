import type { SocraticEvaluationResponse } from '../ai/types'

export type Verdict = SocraticEvaluationResponse['verdict']
export interface ProbeTurn {
  question: string
  answer: string
}
export interface SessionState {
  phase: 'questioning' | 'evaluating' | 'probing' | 'mastered' | 'missed' | 'cardGenerated'
  question: string
  turns: readonly ProbeTurn[]
  probes: number
  savedCardId?: string
  explanation?: string
}
