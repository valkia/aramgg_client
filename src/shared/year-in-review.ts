import type { YearInReviewStats } from './ipc-contract.ts'

// Keep the just-finished season available through January.
export function getReviewYear(today = new Date()) {
  return today.getFullYear() - (today.getMonth() === 0 ? 1 : 0)
}

export function shouldShowMushrooms(counters: YearInReviewStats['funStats']) {
  return counters.some(row => row.key === 'teemoRCasts' && row.total > 50)
}
