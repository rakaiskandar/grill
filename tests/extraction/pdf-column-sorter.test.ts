import { expect, it } from 'vitest'
import { pdfBodyPage, sortPdfColumns } from '../../src/extraction/pdf-column-sorter'

const box = (str: string, x: number, y: number, width = 80) => ({ str, x, y, width, height: 10 })
it('reads columns independently between spanning headings', () => {
  expect(
    sortPdfColumns([
      box('R2', 140, 60),
      box('L1', 0, 80),
      box('Title', 0, 100, 220),
      box('L2', 0, 60),
      box('R1', 140, 79),
      box('Footer', 0, 20, 220),
    ]),
  ).toBe('Title\nL1\nL2\nR1\nR2\nFooter')
})
it('joins fragments in a single column by baseline', () => {
  expect(
    sortPdfColumns([box('line', 43, 80, 25), box('First', 0, 81, 40), box('Second', 0, 60)]),
  ).toBe('First line\nSecond')
  expect(sortPdfColumns([])).toBe('')
})

it('keeps sequential left- and right-aligned single-column blocks in top-to-bottom order', () => {
  expect(
    sortPdfColumns([
      box('Top left 1', 0, 100),
      box('Top left 2', 0, 90),
      box('Middle right 1', 140, 80),
      box('Middle right 2', 140, 70),
      box('Bottom left 1', 0, 60),
      box('Bottom left 2', 0, 50),
    ]),
  ).toBe('Top left 1\nTop left 2\nMiddle right 1\nMiddle right 2\nBottom left 1\nBottom left 2')
})

it('detects body columns below multiple full-width title and abstract rows', () => {
  expect(
    sortPdfColumns([
      box('Title', 0, 150, 220),
      box('Authors', 0, 140, 220),
      box('Abstract line 1', 0, 130, 220),
      box('Abstract line 2', 0, 120, 220),
      box('L1', 0, 100),
      box('R1', 140, 100),
      box('L2', 0, 80),
      box('R2', 140, 80),
    ]),
  ).toBe('Title\nAuthors\nAbstract line 1\nAbstract line 2\nL1\nL2\nR1\nR2')
})

it('treats a full-width heading made of word fragments as a column-region boundary', () => {
  expect(
    sortPdfColumns([
      box('L1', 0, 100),
      box('R1', 140, 100),
      box('L2', 0, 90),
      box('R2', 140, 90),
      box('Section', 0, 80, 106),
      box('heading', 110, 80, 110),
      box('L3', 0, 70),
      box('R3', 140, 70),
      box('L4', 0, 60),
      box('R4', 140, 60),
    ]),
  ).toBe('L1\nL2\nR1\nR2\nSection heading\nL3\nL4\nR3\nR4')
})

it('ignores whitespace-only items when locating the column gutter', () => {
  expect(
    sortPdfColumns([
      box(' ', -1000, 110, 3000),
      box('L1', 0, 100),
      box('R1', 140, 100),
      box('L2', 0, 80),
      box('R2', 140, 80),
    ]),
  ).toBe('L1\nL2\nR1\nR2')
})

it('reads staggered column baselines independently and detects the next page afresh', () => {
  expect(
    sortPdfColumns([
      box('Right second', 140, 54),
      box('Left first', 0, 80),
      box('Right first', 140, 74),
      box('Left second', 0, 60),
    ]),
  ).toBe('Left first\nLeft second\nRight first\nRight second')
  expect(sortPdfColumns([box('Second line', 0, 60, 220), box('First line', 0, 80, 220)])).toBe(
    'First line\nSecond line',
  )
})

it('keeps ordinary word fragments in single-column line order', () => {
  const lines = [100, 80, 60].flatMap((y, i) => [
    box('Line ' + (i + 1), 0, y, 50),
    box('continues', 54, y, 50),
    box('across', 108, y, 50),
    box('the page.', 162, y, 58),
  ])
  expect(sortPdfColumns(lines)).toBe(
    'Line 1 continues across the page.\nLine 2 continues across the page.\nLine 3 continues across the page.',
  )
})

it('drops front matter and ends at the bibliography within the second column', () => {
  const items = [
    box('Paper title', 0, 100, 220),
    box('Authors and emails', 0, 93, 220),
    box('Abstract: Core finding.', 0, 80, 100),
    box('Right column body.', 140, 80),
    box('Left column body.', 0, 68),
    box('References', 140, 68),
    box('Left column final claim.', 0, 56, 100),
    box('[12] Author, 2020', 140, 56),
  ]
  const page = pdfBodyPage(sortPdfColumns(items), 1)
  expect(page).toEqual({
    done: true,
    section: 'Abstract',
    chunks: [
      {
        text: 'Core finding.\nLeft column body.\nLeft column final claim.\nRight column body.',
        locator: { section: 'Abstract', page: 1 },
      },
    ],
  })
})
