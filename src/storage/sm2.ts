export type Rating = 1 | 2 | 3 | 4

export interface Schedule {
  interval: number
  repetition: number
  easeFactor: number
  nextReviewDate: string
}

export function calculateNextReview(card: { sm2: Schedule }, rating: Rating, reviewedAt = new Date()): Schedule {
  const previous = card.sm2
  const difference = 5 - (rating + 1)
  const easeFactor = Math.max(1.3, previous.easeFactor + 0.1 - difference * (0.08 + difference * 0.02))
  const repetition = rating === 1 ? 0 : previous.repetition + 1
  let interval = 1
  if (repetition === 2) interval = 6
  if (repetition > 2) interval = Math.max(1, Math.round(previous.interval * easeFactor))
  const due = new Date(reviewedAt)
  due.setDate(due.getDate() + interval)
  return { interval, repetition, easeFactor, nextReviewDate: due.toISOString() }
}
