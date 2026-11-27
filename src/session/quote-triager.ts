import type { ExtractedQuote } from '../extraction/types'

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
  return chunks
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
        const metrics =
          claim.match(/(?<![\p{L}\p{N}])[-+]?\d+(?:[.,]\d+)*(?:e[-+]?\d+)?%?/giu)?.length ?? 0
        const causal = claim.match(/\b(?:because|demonstrates|yields|therefore)\b/gi)?.length ?? 0
        const count = termPattern ? [...claim.matchAll(termPattern)].length : 0
        excerpts.push({ ...chunk, text, score: 2 * count + 3 * metrics + 1.5 * causal })
      }
      return excerpts
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
}
