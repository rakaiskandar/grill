import { expect, it } from 'vitest'
import { sortPdfColumns } from '../../src/extraction/pdf-column-sorter'

const box = (str: string, x: number, y: number, width = 80) => ({ str, x, y, width, height: 10 })
it('reads columns independently between spanning headings', () => {
  expect(sortPdfColumns([box('R2', 140, 60), box('L1', 0, 80), box('Title', 0, 100, 220),
    box('L2', 0, 60), box('R1', 140, 79), box('Footer', 0, 20, 220)])).toBe('Title\nL1\nL2\nR1\nR2\nFooter')
})
it('joins fragments in a single column by baseline', () => {
  expect(sortPdfColumns([box('line', 43, 80, 25), box('First', 0, 81, 40), box('Second', 0, 60)]))
    .toBe('First line\nSecond')
  expect(sortPdfColumns([])).toBe('')
})
