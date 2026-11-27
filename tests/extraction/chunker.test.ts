import { expect, it } from 'vitest'
import { chunkParagraphs, hashText, MAX_CHUNKS_PER_DOC } from '../../src/extraction/chunker'

it('advances in order, caps unique chunks at 60, and preserves the first locator', () => {
  const blocks = Array.from({ length: 85 }, (_, i) => ({
    text: Array.from({ length: 180 }, (_, j) => 'word' + i + '-' + j).join(' '),
    locator: { paragraph: i + 1 },
  }))
  const chunks = chunkParagraphs(blocks)
  expect(chunks).toHaveLength(MAX_CHUNKS_PER_DOC)
  expect(chunks.every(chunk => chunk.text.split(/\s+/).length === 180)).toBe(true)
  expect(chunks.map(chunk => chunk.locator.paragraph)).toEqual(
    Array.from({ length: 60 }, (_, i) => i + 1),
  )
})

it('preserves all words in a large paragraph with no overlap and bounds each chunk', () => {
  const text = Array.from({ length: 1000 }, (_, i) => 'word' + i).join(' ')
  const chunks = chunkParagraphs([{ text, locator: { page: 2 } }])
  expect(chunks.map(chunk => chunk.text).join(' ')).toBe(text)
  expect(
    chunks.every(
      chunk => chunk.text.split(/\s+/).length >= 150 && chunk.text.split(/\s+/).length <= 300,
    ),
  ).toBe(true)
})

it('deduplicates normalized text across locators and hashes equivalent strings identically', async () => {
  expect(
    chunkParagraphs([
      { text: 'A  repeat.', locator: { page: 2 } },
      { text: 'a repeat.', locator: { page: 3 } },
    ]),
  ).toEqual([{ text: 'A  repeat.', locator: { page: 2 } }])
  const hash = await hashText('  Ａ repeat. ')
  expect(hash).toMatch(/^[a-f0-9]{64}$/)
  expect(hash).toBe(await hashText('a  repeat.'))
})
