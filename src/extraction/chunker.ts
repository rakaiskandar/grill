import type { ExtractedQuote } from './types'

export const MAX_CHUNKS_PER_DOC = 60
const MIN_WORDS = 150
const MAX_WORDS = 300

export function normalizeText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

export async function hashText(text: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(normalizeText(text)),
  )
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function chunkParagraphs(blocks: readonly ExtractedQuote[]) {
  const chunks: ExtractedQuote[] = []
  const seen = new Set<string>()
  let pieces: string[] = []
  let count = 0
  let locator: ExtractedQuote['locator'] = {}

  function flush() {
    if (!count) return
    const text = pieces.join('\n\n')
    const key = normalizeText(text)
    if (!seen.has(key)) {
      chunks.push({ text, locator })
      seen.add(key)
    }
    pieces = []
    count = 0
  }

  for (const block of blocks) {
    if (chunks.length === MAX_CHUNKS_PER_DOC) break
    const words = [...block.text.matchAll(/\S+/g)]
    if (!words.length) continue
    if (
      locator.page !== block.locator.page ||
      locator.section !== block.locator.section ||
      (count >= MIN_WORDS && count + words.length > MAX_WORDS)
    )
      flush()
    let cursor = 0
    while (cursor < words.length && chunks.length < MAX_CHUNKS_PER_DOC) {
      if (!count) locator = block.locator
      const remaining = words.length - cursor
      const capacity = MAX_WORDS - count
      // Divide long blocks evenly so a small tail can join the following paragraph.
      const take =
        remaining > capacity && count === 0
          ? Math.ceil(remaining / Math.ceil(remaining / MAX_WORDS))
          : Math.min(remaining, capacity)
      const next = cursor + take
      pieces.push(block.text.slice(words[cursor].index, words[next]?.index).trimEnd())
      count += take
      cursor = next
      if (cursor < words.length || count === MAX_WORDS) flush()
    }
  }
  if (chunks.length < MAX_CHUNKS_PER_DOC) flush()
  return chunks
}
