import { it, expect } from 'vitest'
import { calculateNextReview } from '../../src/storage/sm2'

const sm2 = { interval: 6, repetition: 2, easeFactor: 2.5, nextReviewDate: '2025-01-01' }
it.each([[1, 0, 1, 2.18], [2, 3, 14, 2.36], [3, 3, 15, 2.5], [4, 3, 16, 2.6]] as const)(
  'maps rating %i', (rating, repetition, interval, ease) => {
    const result = calculateNextReview({ sm2 }, rating)
    expect(result).toMatchObject({ repetition, interval })
    expect(result.easeFactor).toBeCloseTo(ease)
  })
it('clamps repeated failures and schedules passes one and six calendar days from review', () => {
  const date = new Date(2024, 1, 28, 9)
  const failed = calculateNextReview({ sm2: { ...sm2, easeFactor: 1.31 } }, 1, date)
  expect(failed.easeFactor).toBe(1.3)
  const first = calculateNextReview({ sm2: failed }, 3, date)
  expect(first.nextReviewDate).toBe(new Date(2024, 1, 29, 9).toISOString())
  expect(calculateNextReview({ sm2: first }, 3, date).nextReviewDate).toBe(new Date(2024, 2, 5, 9).toISOString())
})
