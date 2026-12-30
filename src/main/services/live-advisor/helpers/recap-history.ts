import { RECAP_LIMITS, type LiveAdvisorRecap, type LiveAdvisorRecapHistory, type RecapLimit } from '../../../../shared/live-advisor-types.ts'
import store from '../../../modules/app-store.ts'
import logger from '../../../modules/logger.ts'

const KEY = 'liveAdvisor.recapHistory'
const LEGACY = 'liveAdvisor.lastRecap'

export function isRecapLimit(value: unknown): value is RecapLimit {
  return RECAP_LIMITS.some(limit => limit === value)
}

function isRecap(value: unknown): value is LiveAdvisorRecap {
  const entry = value as Partial<LiveAdvisorRecap> | undefined
  return !!entry && typeof entry.endedAt === 'number' && Number.isSafeInteger(entry.endedAt) &&
    entry.endedAt > 0 && entry.endedAt <= 8640000000000000 &&
    Number.isSafeInteger(entry.championId) && Array.isArray(entry.itemIds) && Array.isArray(entry.augments) &&
    (entry.decisions == null || Array.isArray(entry.decisions))
}

export function getLiveAdvisorRecapHistory(): LiveAdvisorRecapHistory {
  const saved = store.get(KEY) as Partial<LiveAdvisorRecapHistory> | undefined
  const limit = isRecapLimit(saved?.limit) ? saved.limit : 20
  const entries = saved == null ? [store.get(LEGACY)] : Array.isArray(saved.entries) ? saved.entries : []
  return { limit, entries: entries.filter(isRecap).slice(0, limit) }
}

export function sameRecaps(history: LiveAdvisorRecapHistory, expected: unknown) {
  return Array.isArray(expected) && expected.length === history.entries.length &&
    history.entries.every((entry, i) => entry.endedAt === expected[i])
}

export function persistRecaps(history: LiveAdvisorRecapHistory) {
  try {
    // Commit limit and entries together. An empty history takes precedence over legacy data.
    store.set(KEY, history)
    if (store.get(LEGACY) !== undefined) store.delete(LEGACY)
    return true
  } catch {
    logger.warn('[live-advisor] recap history save failed')
    return false
  }
}
