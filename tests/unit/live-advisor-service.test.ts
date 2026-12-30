import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { readLiveClient, requestAdvice } = vi.hoisted(() => ({
  readLiveClient: vi.fn(),
  requestAdvice: vi.fn(),
}))

vi.mock('electron', () => ({}))
vi.mock('../../src/main/auto-screenshot-service.ts', () => ({
  default: { getLiveAdvisorAugmentState: () => ({ myAugments: [1053], candidateAugments: [], observedAt: null }) },
}))
vi.mock('../../src/main/data-loader.ts', () => ({
  getDataLocale: () => 'zh-CN',
  loadChampionRoster: async () => [
    { championId: '157', alias: 'Yasuo', nameCN: '亚索' },
    { championId: '202', alias: 'Jhin', nameCN: '烬' },
  ],
}))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: new Map<string, unknown>() }))
vi.mock('../../src/main/modules/champion-monitor-state.ts', () => ({
  getChampionMonitorState: () => ({ phase: 'InProgress', selectedChampionId: 157, lastChampionId: 157 }),
}))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { info: vi.fn(), warn: vi.fn() } }))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({
  getLCUServiceInstance: () => ({ getLiveClientAllGameData: readLiveClient }),
}))
vi.mock('../../src/main/services/live-advisor/advisor-client.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/main/services/live-advisor/advisor-client.ts')>()
  return { ...original, requestLiveMatchAdvice: requestAdvice }
})

import { analyzeLiveMatch, clearLiveAdvisorApiKey, setLiveAdvisorApiKey } from '../../src/main/services/live-advisor/service.ts'
import { buildSnapshotFromLiveClientData } from '../../src/main/services/live-advisor/live-snapshot.ts'

describe('manual in-game advice', () => {
  beforeEach(() => {
    readLiveClient.mockReset()
    requestAdvice.mockReset()
    setLiveAdvisorApiKey('hx_live_local_unit_test_only')
  })

  afterEach(() => { clearLiveAdvisorApiKey() })

  it('sends a live snapshot with numeric IDs even when the roster stores strings', async () => {
    readLiveClient.mockResolvedValue({ status: 200, data: {
      activePlayer: { riotId: 'LocalPlayer#TEST', currentGold: 950, championStats: { critChance: 0.75, abilityHaste: 52, attackDamage: 155 } },
      gameData: { gameMode: 'KIWI', gameTime: 240 },
      allPlayers: [
        { riotId: 'LocalPlayer#TEST', team: 'CHAOS', rawChampionName: 'game_character_displayname_Yasuo', items: [
          { itemID: 1036, slot: 0 }, { itemID: 1036, slot: 1 }, { itemID: 1036, slot: 1 },
          { itemID: 2052 }, { itemID: 220013 }, { itemID: 9911, slot: 6 },
        ] },
        { team: 'ORDER', rawChampionName: 'game_character_displayname_Jhin', items: [{ itemID: 3165 }] },
        { team: 'CHAOS', items: [{ itemID: 3075 }, { itemID: 3076 }] },
        { team: 'CHAOS', items: [{ itemID: 3916 }, { itemID: 3165 }, { itemID: 6695 }] },
      ],
    } })
    requestAdvice.mockImplementation(async ({ snapshot }) => ({ success: false, errorCode: 'service_unavailable', snapshot }))

    const opening = buildSnapshotFromLiveClientData({
      allGameData: { activePlayer: { riotId: 'LocalPlayer#TEST' }, gameData: { gameMode: 'KIWI', gameTime: 23 },
        allPlayers: [{ riotId: 'LocalPlayer#TEST', team: 'CHAOS' }] },
      roster: [], locale: 'zh-CN', fallbackChampionId: 157,
      augmentState: { myAugments: [], candidateAugments: [1053, 1048] },
    })
    const result = await analyzeLiveMatch({ fallbackChampionId: 157 }, undefined, opening)
    expect(result.snapshot?.source).toBe('live-client')
    expect(result.snapshot?.inventory).toEqual({
      itemIds: [1036, 1036], alliesWithAntiHeal: 1, alliesWithThorns: 1, alliesWithShieldBreak: 1,
    })
    const body = requestAdvice.mock.calls[0][0].requestBody
    expect(body.myItems).toEqual([1036])
    expect(body.gameState).toMatchObject({ critChancePercent: 75, abilityHaste: 52, openingAugmentIds: [1053, 1048] })
    expect(JSON.stringify(body)).not.toMatch(/championStats|attackDamage/)
    expect(JSON.stringify(body)).not.toMatch(/inventory|alliesWith|3075|3076|3916|6695|LocalPlayer/)
    expect(requestAdvice).toHaveBeenCalledWith(expect.objectContaining({ requestBody: expect.objectContaining({
      myChampion: 157, enemyChampions: [202], gold: 950, myAugments: [1053],
    }) }))
  })

  it.each([
    [1, 0, { critChancePercent: 100, abilityHaste: 0 }],
    [100, 155.5, { critChancePercent: 100, abilityHaste: 155.5 }],
    [0, null, { critChancePercent: 0 }],
    [101, -1, {}], [null, '0', {}], [-1, 1001, {}], [NaN, Infinity, {}],
  ])('校验暴击和急速单位 %s / %s，缺失不补零', (critChance, abilityHaste, expected) => {
    const snapshot = buildSnapshotFromLiveClientData({
      allGameData: { activePlayer: { riotId: 'me', championStats: { critChance, abilityHaste } },
        gameData: { gameMode: 'KIWI', gameTime: null }, allPlayers: [{ riotId: 'me' }] },
      roster: [], locale: 'zh-CN', fallbackChampionId: 157,
      augmentState: { myAugments: [], candidateAugments: [1048, 1134] },
    })
    expect(snapshot?.request.gameState).toEqual({ phase: 'early', advantage: 'even', ...expected })
  })

  it('returns feedback before requesting paid advice when the match cannot be read', async () => {
    readLiveClient.mockResolvedValue(null)

    const result = await analyzeLiveMatch({ fallbackChampionId: 157 })
    expect(result).toMatchObject({ success: false, errorCode: 'live_match_unavailable', snapshot: { source: 'fallback' } })
    expect(requestAdvice).not.toHaveBeenCalled()
  })
})
