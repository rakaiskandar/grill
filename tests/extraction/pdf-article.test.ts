import { expect, it } from 'vitest'
import { articleExcerpts, articlePage } from '../../src/extraction/pdf-article'
import { chunkArticleParagraphs } from '../../src/extraction/chunker'

const paper = { id: 'p', title: 'Clinical outcomes', authors: ['Ada Lovelace'], sourceUrl: 'file:///paper.pdf' }
const line = (str: string, y: number) => ({ str, y, x: 50, width: 300, height: 10 })

it('extracts grounded paragraphs without running titles, publisher notices or partial edge sentences', () => {
  const pages = [
    [line('Nature Medicine', 780), line('Clinical outcomes', 690), line('Ada Lovelace', 650),
     line('Abstract', 620), line('The first finding was replicated.', 600),
     line('Participants reported', 570), line('better outcomes. The estimate was', 557),
     line('Copyright 2025. All rights reserved.', 20)],
    [line('Nature Medicine', 780), line('consistent across sites. Follow-up confirmed the result.', 720),
     line('Results', 685), line('The effect persisted.', 660), line('References', 400)],
  ].map(items => articlePage(items, 0, 800))
  const excerpts = chunkArticleParagraphs(articleExcerpts(pages, paper))
  expect(excerpts.map(row => row.text)).toEqual([
    'The first finding was replicated.', 'Participants reported\nbetter outcomes.',
    'Follow-up confirmed the result.', 'The effect persisted.',
  ])
  expect(excerpts.at(-1)?.locator).toEqual({ page: 2, section: 'Results' })
})

it('splits long paragraphs at whole sentences and preserves meaningful lowercase terms', () => {
  const sentence = (first: string) => first + ' ' + 'word '.repeat(118) + 'ends.'
  const parts = ['mRNA', 'Measurements', 'Follow-up'].map(sentence)
  const rows = chunkArticleParagraphs([{ text: parts.join(' '), locator: { page: 4 } }])
  expect(rows.map(row => row.text)).toEqual([parts.slice(0, 2).join(' '), parts[2]])
})
