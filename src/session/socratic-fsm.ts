import type { GroundedCitation } from '../extraction/types'
import { evaluationPrompt } from '../ai/prompts'
import { infer } from '../ai/hybrid-router'
import { notifyDeckChange, openGrillDB, type Card } from '../storage/db'
import type { SessionState } from './types'

export class SocraticSession {
  state: SessionState
  private version = 0
  private saving = false
  private readonly cardId = crypto.randomUUID()

  constructor(
    readonly citation: GroundedCitation,
    private readonly originalQuestion: string,
    private readonly changed: (state: SessionState) => void,
    private readonly generate: typeof infer = infer,
  ) {
    this.state = { phase: 'questioning', question: originalQuestion, turns: [], probes: 0 }
  }

  private set(state: SessionState) {
    this.state = state
    this.changed(state)
  }

  // Invalidate pending evaluations when the reader leaves or marks the claim understood.
  cancel() {
    this.version++
  }

  markUnderstood() {
    this.cancel()
    this.set({ ...this.state, phase: 'mastered' })
  }

  async answer(input: string) {
    const prior = this.state
    const answer = input.trim()
    if (!['questioning', 'probing'].includes(prior.phase) || !answer) return
    const version = ++this.version
    const turns = [...prior.turns, { question: prior.question, answer }]
    this.set({ ...prior, phase: 'evaluating' })
    let result
    try {
      result = await this.generate(evaluationPrompt(this.citation.text, turns))
    } catch (error) {
      if (version !== this.version) return
      this.set(prior)
      throw error
    }
    if (version !== this.version) return
    if (result.verdict === 'mastered') this.set({ ...prior, turns, phase: 'mastered' })
    else if (result.verdict === 'partial_probing' && prior.probes < 2 && result.probe_question) {
      const question = result.probe_question.trim().split(/\s+/).slice(0, 25).join(' ')
      this.set({ ...prior, turns, phase: 'probing', question, probes: prior.probes + 1 })
    } else {
      this.set({
        ...prior,
        turns,
        phase: 'missed',
        explanation: result.grounded_explanation ?? this.citation.text,
      })
      await this.saveFailure()
    }
  }

  async saveFailure() {
    if (this.state.phase !== 'missed' || this.saving) return
    const version = this.version
    const now = new Date().toISOString()
    const card: Card = {
      id: this.cardId,
      documentId: this.citation.documentId,
      citationId: this.citation.id,
      front: this.originalQuestion,
      back: this.state.explanation ?? this.citation.text,
      cachedQuote: this.citation.text,
      createdAt: now,
      updatedAt: now,
      archived: false,
    }
    this.saving = true
    try {
      const tx = (await openGrillDB()).transaction(['cards', 'citations'], 'readwrite')
      await Promise.all([
        tx.objectStore('citations').put(this.citation),
        tx.objectStore('cards').put(card),
        tx.done,
      ])
      // Notify listeners and show success only after the transaction commits.
      notifyDeckChange(card.id)
      if (this.version === version) this.set({ ...this.state, phase: 'cardGenerated', savedCardId: card.id })
    } catch (error) {
      if (this.version === version) throw error
    } finally {
      this.saving = false
    }
  }
}
