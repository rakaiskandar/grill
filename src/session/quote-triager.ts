import type { ExtractedQuote } from '../extraction/types'
import { normalizeText } from '../extraction/chunker'

export const studyFocusLabels = {
  contribution: 'Contribution',
  mechanism: 'Method or mechanism',
  evidence: 'Supporting evidence',
  limitation: 'Assumption or limitation',
  implication: 'Implication or trade-off',
  general: 'Specific passage',
} as const

export type StudyFocus = keyof typeof studyFocusLabels
type SpecificFocus = Exclude<StudyFocus, 'general'>

// These cues suggest a study focus; they do not establish the paper's scientific importance.
const focusCues: Record<SpecificFocus, { heading: RegExp; text: RegExp }> = {
  contribution: {
    heading: /\b(?:contributions?|abstract|overview)\b/i,
    text: /\b(?:(?:we|this (?:paper|study|work)) (?:propose|introduce|present|develop)|our (?:main |key )?contributions?|novel (?:method|approach|framework))\b/i,
  },
  mechanism: {
    heading: /\b(?:methods?|methodology|approach|architecture|algorithm|implementation)\b/i,
    text: /\b(?:we (?:use|train|optimi[sz]e)|(?:our|the) (?:method|algorithm|framework)|works by|consists of|computed (?:by|using))\b/i,
  },
  evidence: {
    heading: /\b(?:results?|experiments?|evaluation|findings|validation)\b/i,
    text: /\b(?:results? (?:show|indicate|suggest)|experiments?|measured|observed|accuracy|baseline|outperforms?|improves?|yields?|demonstrates?)\b/i,
  },
  limitation: {
    heading: /\b(?:limitations?|assumptions?|threats to validity)\b/i,
    text: /\b(?:limitations?|assumptions?|we assume|limited to|restricted to|does not generalize|cannot generalize|fails? (?:when|on))\b/i,
  },
  implication: {
    heading: /\b(?:implications?|applications?|future work|trade[- ]offs?)\b/i,
    text: /\b(?:these (?:results|findings) (?:suggest|imply)|implications?|trade[- ]offs?|in practice|practical applications?|future work|at the cost of)\b/i,
  },
}

interface Candidate {
  quote: ExtractedQuote
  score: number
  signals: Record<SpecificFocus, number>
  order: number
  terms: Set<string>
  location: string
}

function overlaps(a: Candidate, b: Candidate) {
  if (Math.min(a.terms.size, b.terms.size) < 8) return false
  const shared = [...a.terms].filter(term => b.terms.has(term)).length
  return shared / (a.terms.size + b.terms.size - shared) >= 0.8
}

// Capture acronyms explicitly defined in the paper when no external glossary is supplied.
function definedTerms(chunks: readonly ExtractedQuote[]) {
  return chunks.flatMap(({ text }) =>
    Array.from(text.matchAll(/\b[\p{L}-]+\s+\(([A-Z][A-Z0-9-]{1,12})\)/gu), match => match[1]),
  )
}

function scoringText(text: string) {
  return text
    .split('\n')
    .flatMap(line => {
      if (/^\s*\[\d+\]\s|(?:\bdoi:\s*|https?:\/\/doi\.org\/)/i.test(line)) return []
      const markers = /\[\d+(?:[-,]\s*\d+)*\]|\([^()]*\b(?:19|20)\d{2}[a-z]?\)|\bet al\./gi
      const references = [...line.matchAll(markers)].length
      if (references >= 2 && !/\b(?:because|demonstrates|yields|therefore)\b/i.test(line)) return []
      return [line.replace(markers, '')]
    })
    .join('\n')
    .trim()
}

export function rankQuotes(
  chunks: readonly ExtractedQuote[],
  glossary: readonly string[] = definedTerms(chunks),
) {
  const terms = [...new Set(glossary.map(term => term.trim().toLowerCase()).filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  )
  const termPattern = terms.length
    ? new RegExp(
        '(?<![\\p{L}\\p{N}_])(?:' +
          terms.map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') +
          ')(?![\\p{L}\\p{N}_])',
        'giu',
      )
    : null
  const seen = new Set<string>()
  const candidates: Candidate[] = chunks
    .flatMap(chunk => {
      const words = [...chunk.text.matchAll(/\S+/g)]
      const groups = Math.ceil(words.length / 300)
      const excerpts = []
      for (let i = 0; i < groups; i++) {
        const start = words[Math.floor((i * words.length) / groups)].index
        const end = words[Math.floor(((i + 1) * words.length) / groups)]?.index
        const text = chunk.text.slice(start, end).trimEnd()
        const claim = scoringText(text)
        if (!claim) continue
        const key = normalizeText(text)
        if (seen.has(key)) continue
        seen.add(key)
        const metrics =
          claim.match(/(?<![\p{L}\p{N}])[-+]?\d+(?:[.,]\d+)*(?:e[-+]?\d+)?%?/giu)?.length ?? 0
        const causal = claim.match(/\b(?:because|demonstrates|yields|therefore)\b/gi)?.length ?? 0
        const count = termPattern ? [...claim.matchAll(termPattern)].length : 0
        const signals = Object.fromEntries(
          Object.entries(focusCues).map(([focus, cues]) => [
            focus,
            Number(cues.heading.test(chunk.locator.section ?? '')) + Number(cues.text.test(claim)),
          ]),
        ) as Record<SpecificFocus, number>
        excerpts.push({
          quote: { ...chunk, text },
          score: 2 * count + 3 * metrics + 1.5 * causal,
          signals,
          order: 0,
          terms: new Set(normalizeText(claim).match(/[\p{L}\p{N}]{4,}/gu) ?? []),
          location: chunk.locator.section
            ? 'section:' + normalizeText(chunk.locator.section)
            : chunk.locator.page !== undefined
              ? 'page:' + chunk.locator.page
              : '',
        })
      }
      return excerpts
    })
    .map((candidate, order) => ({ ...candidate, order }))

  const selected: Candidate[] = []
  const locations = new Set<string>()
  const result: (ExtractedQuote & { score: number; focus: StudyFocus })[] = []
  const available = (candidate: Candidate) =>
    !selected.includes(candidate) && !selected.some(prior => overlaps(prior, candidate))
  const novel = (candidate: Candidate) =>
    Number(!!candidate.location && !locations.has(candidate.location))
  const compare = (a: Candidate, b: Candidate) =>
    novel(b) - novel(a) || Math.min(b.score, 12) - Math.min(a.score, 12) || a.order - b.order
  const select = (candidate: Candidate, focus: StudyFocus) => {
    selected.push(candidate)
    if (candidate.location) locations.add(candidate.location)
    result.push({ ...candidate.quote, score: candidate.score, focus })
  }

  // Reserve a slot for each supported focus before filling gaps with general passages.
  const focuses = Object.keys(focusCues) as SpecificFocus[]
  for (const [index, focus] of focuses.entries()) {
    const pool = candidates.filter(available)
    const scarce = focuses
      .slice(index + 1)
      .filter(other => pool.filter(item => item.signals[other] > 0).length === 1)
    // Prefer an alternative before consuming another focus's only remaining passage.
    const reservations = (candidate: Candidate) =>
      scarce.filter(other => candidate.signals[other] > 0).length
    const candidate = pool
      .filter(item => item.signals[focus] > 0)
      .sort(
        (a, b) =>
          reservations(a) - reservations(b) || b.signals[focus] - a.signals[focus] || compare(a, b),
      )[0]
    if (candidate) select(candidate, focus)
  }
  while (result.length < 5) {
    const candidate = candidates.filter(available).sort(compare)[0]
    if (!candidate) break
    select(candidate, 'general')
  }
  return result
}
