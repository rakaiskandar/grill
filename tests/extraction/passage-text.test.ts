import { expect, it } from 'vitest'
import { formatPassage, reducePassageContext } from '../../src/extraction/passage-text'
import { evaluationPrompt, questionPrompt } from '../../src/ai/prompts'
import { deepDivePrompt, documentEvidence } from '../../src/ai/deep-dive'
import { makeCitation } from '../../src/extraction/metadata-parser'

it('joins wrapped prose while keeping paragraphs, ligatures, and literal layout readable', () => {
  const text =
    'The  e\ufb03ciency\u00a0increased\r\nwhen data were com\u00ad\r\npressed.\r\n\r\n' +
    '- first step\n- second step\n\n~~~py\nif ready:\n    start()\n\n    finish()\n~~~\n\n' +
    '| Value | Meaning |\n| --- | --- |\n| 5 | Count |\n\n$$\na  = b\n$$'
  expect(formatPassage(text)).toBe(
    'The efficiency increased when data were compressed.\n\n' +
      '- first step\n- second step\n\n~~~py\nif ready:\n    start()\n\n    finish()\n~~~\n\n' +
      '| Value | Meaning |\n| --- | --- |\n| 5 | Count |\n\n$$\na  = b\n$$',
  )
})

it('compacts known citation and navigation patterns in prompts while preserving technical meaning', () => {
  const raw =
    'Skip to main content\nEfficiency improved by 12% [3–5] (Smith et al., 2020).\n' +
    'The vector [1, 2] is the baseline.\nDOI: 10.1000/example\n\n~~~js\n  const v = data[3];\n~~~'
  const reduced =
    'Efficiency improved by 12%. The vector [1, 2] is the baseline.\n\n~~~js\n  const v = data[3];\n~~~'
  expect(formatPassage(raw)).toContain('12% [3–5]')
  expect(reducePassageContext(raw)).toBe(reduced)
  const quote = makeCitation(
    { id: 'd', title: 'P', authors: [], sourceUrl: 'https://paper.test' },
    { text: raw, locator: { page: 2 } },
    [],
  )
  const payload = (prompt: { text: string }) => JSON.parse(prompt.text.split('\n').at(-1)!)
  expect(payload(questionPrompt(raw)).quote).toBe(reduced)
  expect(payload(evaluationPrompt(raw, [])).quote).toBe(reduced)
  const deepDive = deepDivePrompt('Efficiency', quote.paperTitle, documentEvidence([quote], quote.documentId))
  expect(payload(deepDive).evidence[0]).toMatchObject({ number: 1, text: reduced })
  expect(quote.text).toBe(raw)
})
