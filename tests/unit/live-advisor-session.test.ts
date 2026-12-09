import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveAdvisorMatchSnapshot } from '../../src/shared/live-advisor-types.ts'
import type { PostGameSharePosterData } from '../../src/main/services/post-game-share.ts'

const m = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  candidates: [] as number[],
  owned: [] as number[],
  dead: false,
  clock: 30,
  notify: vi.fn(),
  analyze: vi.fn(),
  snapshot: vi.fn(),
}))

vi.mock('../../src/main/data-loader.ts', () => ({ getDataLocale: () => 'zh-CN' }))
vi.mock('../../src/main/auto-screenshot-service.ts', () => ({
  default: { getLiveAdvisorAugmentState: () => ({ candidateAugments: m.candidates, myAugments: m.owned }) },
}))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: m.store }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { debug: vi.fn(), warn: vi.fn() } }))
vi.mock('../../src/main/modules/window-manager.ts', () => ({ notifyAllWindows: m.notify }))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({
  getLCUServiceInstance: () => ({ getLiveClientAllGameData: async () => ({ status: 200, data: {
    gameData: { gameMode: 'KIWI', gameTime: m.clock }, activePlayer: { riotId: 'Local#TEST' },
    allPlayers: [{ riotId: 'Local#TEST', isDead: m.dead, scores: { kills: 3, deaths: 1, assists: 7 }, items: [{ itemID: 3006 }] }],
  } }) }),
}))
vi.mock('../../src/main/services/live-advisor/service.ts', () => ({
  analyzeLiveMatch: m.analyze, collectLiveAdvisorSnapshot: m.snapshot, hasLiveAdvisorApiKey: () => true,
}))

import {
  applyLiveAdvisorFinalStats, getLiveAdvisorRecap, getLiveAdvisorRecapToken, getLiveAdvisorSession, setLiveAdvisorGameflow,
} from '../../src/main/services/live-advisor/session.ts'

const tick = (seconds = 2) => {
  m.clock += seconds
  return vi.advanceTimersByTimeAsync(seconds * 1000)
}

describe('live advisor match events', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    m.store.clear()
    m.candidates = []
    m.owned = []
    m.clock = 30
    m.dead = false
    m.snapshot.mockImplementation(async () => ({ data: {
      source: 'live-client', locale: 'zh-CN', capturedAt: Date.now(),
      request: { myChampion: 119, candidateAugments: m.candidates, myAugments: m.owned },
      summary: { myChampionId: 119, myChampionName: 'Draven' },
    } }))
    m.analyze.mockImplementation(async (_options: unknown, snapshot: LiveAdvisorMatchSnapshot) => ({
      success: true, snapshot, data: { itemRecommendation: { nextItems: [{ name: 'Bloodthirster' }] } },
    }))
  })

  afterEach(() => {
    setLiveAdvisorGameflow('GameStart')
    vi.useRealTimers()
  })

  it('refreshes at match start and when choices change without spending credits by default', async () => {
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(getLiveAdvisorSession().trigger).toBe('match-start')
    m.candidates = [1053, 2083, 1336]
    await tick()
    expect(getLiveAdvisorSession()).toMatchObject({ trigger: 'augments', snapshot: { request: { candidateAugments: m.candidates } } })
    m.owned = [2083]
    m.candidates = []
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request).toMatchObject({ candidateAugments: [], myAugments: [2083] })
    expect(m.analyze).not.toHaveBeenCalled()
  })

  it('coalesces death and a selection into one online request when enabled', async () => {
    m.store.set('liveAdvisor.autoAnalyze', true)
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    m.candidates = [1053, 2083, 1336]
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(m.analyze).toHaveBeenCalledWith({}, expect.objectContaining({ request: expect.objectContaining({ candidateAugments: m.candidates }) }))
    m.candidates = [2083, 1336, 1048]
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.candidateAugments).toEqual(m.candidates)
    expect(m.analyze).toHaveBeenCalledOnce()
    m.dead = false
    m.candidates = []
    await tick()
    expect(getLiveAdvisorSession().trigger).toBe('respawn')
    expect(m.analyze).toHaveBeenCalledOnce()
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('saves a recap when the game ends and updates it with the authoritative scoreboard', async () => {
    setLiveAdvisorGameflow('InProgress')
    m.owned = [1336]
    await tick(0)
    const token = getLiveAdvisorRecapToken()
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()).toMatchObject({ championId: 119, kills: 3, deaths: 1, assists: 7, itemIds: [3006], augments: [{ id: 1336 }] })
    applyLiveAdvisorFinalStats({ status: 'ready', champion: { id: 119 }, result: 'victory', durationSeconds: 927,
      stats: { kills: 11 }, augments: [{ id: 1336, name: 'Final augment' }],
    } as PostGameSharePosterData, token)
    expect(getLiveAdvisorRecap()).toMatchObject({ outcome: 'victory', durationSeconds: 927, kills: 11, augments: [{ id: 1336, name: 'Final augment' }] })
    expect(m.notify).toHaveBeenCalledWith('live-advisor-recap-ready', getLiveAdvisorRecap())
    await tick(4)
    expect(m.snapshot).toHaveBeenCalledOnce()
  })
})
