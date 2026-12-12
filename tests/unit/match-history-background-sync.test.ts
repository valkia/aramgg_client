import { describe, expect, it } from 'vitest'
import {
  BACKGROUND_INITIAL_CURRENT_MATCH_LIMIT,
  BACKGROUND_MATCHED_MATCH_LIMIT,
  BACKGROUND_MATCHED_PLAYER_LIMIT,
  BACKGROUND_REFRESH_CURRENT_MATCH_LIMIT,
  BACKGROUND_SYNC_INTERVAL_MS,
  getBackgroundCurrentMatchLimit,
  getBackgroundSyncCoalesceCause,
  getMatchHistoryCollectionPolicy,
  matchHistoryGamePatch,
} from '../../src/main/services/match-history/collection-policy.ts'

describe('match-history background sync scheduling', () => {
  it('coalesces concurrent and closely repeated startup/phase triggers', () => {
    expect(getBackgroundSyncCoalesceCause({
      inFlight: true,
      lastCompletedAt: 0,
      now: 100,
    })).toBe('in-flight')

    expect(getBackgroundSyncCoalesceCause({
      inFlight: false,
      lastCompletedAt: 1_000,
      now: 12_999,
      minimumGapMs: 60_000,
    })).toBe('minimum-gap')
  })

  it('allows a new batch after the minimum interval', () => {
    expect(getBackgroundSyncCoalesceCause({
      inFlight: false,
      lastCompletedAt: 1_000,
      now: 61_000,
      minimumGapMs: 60_000,
    })).toBeNull()
  })

  it('uses a shallow current-player refresh to spend the budget on player coverage', () => {
    expect(BACKGROUND_INITIAL_CURRENT_MATCH_LIMIT).toBe(200)
    expect(getBackgroundCurrentMatchLimit(null)).toBe(BACKGROUND_INITIAL_CURRENT_MATCH_LIMIT)
    expect(getBackgroundCurrentMatchLimit(50)).toBe(BACKGROUND_INITIAL_CURRENT_MATCH_LIMIT)
    expect(getBackgroundCurrentMatchLimit(199)).toBe(BACKGROUND_INITIAL_CURRENT_MATCH_LIMIT)
    expect(getBackgroundCurrentMatchLimit(200)).toBe(BACKGROUND_REFRESH_CURRENT_MATCH_LIMIT)
    expect(BACKGROUND_MATCHED_PLAYER_LIMIT).toBe(6)
    expect(BACKGROUND_MATCHED_MATCH_LIMIT).toBe(20)
    expect(BACKGROUND_SYNC_INTERVAL_MS).toBe(3 * 60 * 1000)
  })

  it('从游戏版本中读取补丁号，忽略热修复构建号，拒绝空值和非版本字段', () => {
    expect(matchHistoryGamePatch('16.24')).toBe('16.24')
    expect(matchHistoryGamePatch(' 17.1.123.456 ')).toBe('17.1')
    expect(matchHistoryGamePatch('16.10.1')).toBe('16.10')
    for (const value of [undefined, null, {}, 16.1, '0.0.0.0', '16.', '16.24.', '16.24-beta', '16.24.x']) {
      expect(matchHistoryGamePatch(value)).toBeNull()
    }
  })

  it('只读取有界的采集额度，不使用远端指定的补丁号', () => {
    expect(getMatchHistoryCollectionPolicy({
      matchHistoryUpload: {
        collectionPolicy: {
          refreshCurrentMatchLimit: 12,
          matchedPlayerLimit: 4,
          matchedMatchLimit: 30,
          maxBatchesPerSync: 6,
          targetGamePatch: '16.18',
        },
      },
    })).toEqual({
      refreshCurrentMatchLimit: 12,
      matchedPlayerLimit: 4,
      matchedMatchLimit: 30,
      maxBatchesPerSync: 6,
    })

    expect(getMatchHistoryCollectionPolicy({
      matchHistoryUpload: {
        collectionPolicy: {
          refreshCurrentMatchLimit: 1000,
          matchedPlayerLimit: 1000,
          matchedMatchLimit: 1000,
          maxBatchesPerSync: 1000,
          targetGamePatch: '../unsafe',
        },
      },
    })).toEqual({
      refreshCurrentMatchLimit: 10,
      matchedPlayerLimit: 6,
      matchedMatchLimit: 20,
      maxBatchesPerSync: 7,
    })
  })
})
