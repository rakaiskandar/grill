import type { GroundedCitation } from '../extraction/types'
import { evaluationPrompt, flashcardPrompt } from '../ai/prompts'
import { infer } from '../ai/hybrid-router'
import { openGrillDB } from '../storage/db'
import type { SessionState } from './types'

export class SocraticSession {
  state: SessionState
  private version = 0
  private saving = false
  private abortSave?: () => void
  private readonly cardId = crypto.randomUUID()

  constructor(readonly citation: GroundedCitation, question: string,
    private readonly changed: (state: SessionState) => void,
    private readonly generate: typeof infer = infer) {
    this.state = { phase: 'questioning', question, turns: [], probes: 0 }
  }

  private set(state: SessionState) { this.state = state; this.changed(state) }
  cancel() {
    this.version++
    this.abortSave?.()
  }
  markUnderstood() {
    this.cancel()
    this.set({ ...this.state, phase: 'mastered' })
  }

  async answer(input: string) {
    const prior = this.state
    if (!['questioning', 'probing'].includes(prior.phase) || !input.trim()) return
    const version = ++this.version
    const turns = [...prior.turns, { question: prior.question, answer: input.trim() }]
    this.set({ ...prior, phase: 'evaluating' })
    let result
    try { result = await this.generate(evaluationPrompt(this.citation.text, turns)) }
    catch (error) { if (version !== this.version) return; this.set(prior); throw error }
    if (version !== this.version) return
    if (result.verdict === 'mastered') this.set({ ...prior, turns, phase: 'mastered' })
    else if (result.verdict === 'partial_probing' && prior.probes < 2)
      this.set({ ...prior, turns, phase: 'probing', question: result.probe_question!, probes: prior.probes + 1 })
    else {
      this.set({ ...prior, turns, phase: 'missed', explanation: result.grounded_explanation ?? this.citation.text })
      await this.saveFailure()
    }
  }

  async saveFailure() {
    if (this.state.phase !== 'missed' || this.saving) return
    const version = this.version
    this.saving = true
    try {
      const content = await this.generate(flashcardPrompt(this.citation.text, this.state.explanation!))
      const db = await openGrillDB()
      if (this.version !== version) return
      const now = new Date().toISOString()
      const tx = db.transaction(['cards', 'citations'], 'readwrite')
      this.abortSave = () => {
        try { tx.abort() } catch { /* The write already committed. */ }
      }
      const card = { ...content, id: this.cardId, citationId: this.citation.id, documentId: this.citation.documentId,
        cachedQuote: this.citation.text, updatedAt: now, sm2: { easeFactor: 2.5, repetition: 0, interval: 0, nextReviewDate: now } }
      await Promise.all([tx.objectStore('citations').put(this.citation), tx.objectStore('cards').put(card), tx.done])
      window.dispatchEvent(new CustomEvent('grill-deck-change', { detail: card.id }))
      if (this.version === version) this.set({ ...this.state, phase: 'cardGenerated' })
    } catch (error) { if (this.version === version) throw error }
    finally { this.abortSave = undefined; this.saving = false }
  }
}
