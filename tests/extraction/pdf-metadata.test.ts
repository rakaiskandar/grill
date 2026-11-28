import { expect, it } from 'vitest'
import { pdfMetadata } from '../../src/extraction/metadata-parser'

const url = 'file:///downloads/Conference%20Paper.pdf'
const item = (str: string, height: number, y: number, x = 20) => ({
  str, height, y, x, width: str.length * height / 2,
})

it('matches stale properties to a printed multiline title and separated author columns', () => {
  const page = [
    item('Proceedings of Example', 9, 790),
    item('Measuring Latency', 20, 740),
    item('in Distributed Systems', 20, 716),
    item('Ada Lovelace', 12, 681), item('Grace Hopper', 12, 681, 220),
    item('Department of Engineering', 10, 650),
    item('Abstract', 12, 600), item('We measured latency.', 10, 580),
  ]
  expect(pdfMetadata({ Title: 'Previous draft', Author: 'Editor' }, url, 'paper.pdf', null, page))
    .toMatchObject({ title: 'Measuring Latency in Distributed Systems', authors: ['Ada Lovelace', 'Grace Hopper'] })
})

it('reads XMP creator lists and preserves an inverted name', () => {
  const fields: Record<string, unknown> = { 'dc:title': 'Published Title', 'dc:creator': ['Lovelace, Ada', 'Grace Hopper'] }
  const xmp = { get: (key: string) => fields[key] }
  expect(pdfMetadata({ Title: 'Untitled' }, url, 'paper.pdf', xmp))
    .toMatchObject({ title: 'Published Title', authors: ['Lovelace, Ada', 'Grace Hopper'] })
})

it('uses a decoded filename when the page lacks a title block and properties are placeholders', () => {
  expect(pdfMetadata({ Title: 'Untitled', Author: 'admin' }, url, 'Conference%20Paper.pdf', null, [
    item('Abstract', 14, 720), item('This text is content.', 10, 700),
  ])).toMatchObject({ title: 'Conference Paper.pdf', authors: [] })
})

it('chooses the bylined article below a larger journal masthead and an issue label', () => {
  const page = [
    item('Nature Medicine', 36, 780), item('Volume 32, Issue 1', 11, 740),
    item('Predicting treatment outcomes', 18, 690), item('Ada Lovelace', 12, 655),
    item('University of Example', 10, 630), item('Abstract', 12, 590),
    item('The study measured outcomes.', 10, 570),
  ]
  expect(pdfMetadata({ Title: 'Nature Medicine' }, url, 'issue.pdf', null, page).title)
    .toBe('Predicting treatment outcomes')
})
