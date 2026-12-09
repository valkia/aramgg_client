import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveAdvisorMatchSnapshot } from '../../src/shared/live-advisor-types.ts'
import type { PostGameSharePosterData } from '../../src/main/services/post-game-share.ts'

const m = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  candidates: [] as number[],
  owned: [] as number[],
  listeners: new Set<(reason: string) => void>(),
  dead: false,
  keyConfigured: true,
  clock: 30,
  notify: vi.fn(),
  analyze: vi.fn(),
  snapshot: vi.fn(),
}))

vi.mock('../../src/main/data-loader.ts', () => ({ getDataLocale: () => 'zh-CN' }))
vi.mock('../../src/main/auto-screenshot-service.ts', () => ({
  default: {
    getLiveAdvisorAugmentState: () => ({ candidateAugments: m.candidates, myAugments: m.owned }),
    onLiveAdvisorAugmentChange: (fn: (reason: string) => void) => {
      m.listeners.add(fn)
      return () => m.listeners.delete(fn)
    },
    restoreSessionSelectedAugments: (ids: number[]) => {
      m.owned = [...ids]
      return true
    },
  },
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
  analyzeLiveMatch: m.analyze, collectLiveAdvisorSnapshot: m.snapshot, hasLiveAdvisorApiKey: () => m.keyConfigured,
}))

import {
  applyLiveAdvisorFinalStats, deleteLiveAdvisorRecap, getLiveAdvisorRecap, getLiveAdvisorRecapToken, getLiveAdvisorSession, setLiveAdvisorGameflow,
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
    m.listeners.clear()
    m.clock = 30
    m.dead = false
    m.keyConfigured = true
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

  it('refreshes locally until a key is saved and then analyzes the active choices', async () => {
    m.keyConfigured = false
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(getLiveAdvisorSession().trigger).toBe('match-start')
    m.candidates = [1053, 2083, 1336]
    await tick()
    expect(getLiveAdvisorSession()).toMatchObject({ trigger: 'augments', snapshot: { request: { candidateAugments: m.candidates } } })
    expect(m.analyze).not.toHaveBeenCalled()
    m.keyConfigured = true
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()

    m.owned = [2083]
    m.candidates = []
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request).toMatchObject({ candidateAugments: [], myAugments: [2083] })
    expect(m.analyze).toHaveBeenCalledOnce()
  })

  it('automatically coalesces death and a selection with a previously unchecked setting', async () => {
    m.store.set('liveAdvisor.autoAnalyze', false)
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(m.analyze).not.toHaveBeenCalled()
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

  it('honors Retry-After and retries a rejected selection only once', async () => {
    const rejected = {
      success: false,
      httpStatus: 503,
      errorCode: 'advisor_rate_limit_unavailable',
      quota: { retryAfterSeconds: 5 },
    }
    m.analyze.mockResolvedValueOnce(rejected).mockResolvedValueOnce(rejected)
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.candidates = [1053, 2083, 1336]
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(getLiveAdvisorSession().result).toEqual(rejected)

    m.candidates = [2083, 1336, 1048]
    await tick(4)
    expect(m.analyze).toHaveBeenCalledOnce()
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(m.analyze).toHaveBeenLastCalledWith({}, expect.objectContaining({
      request: expect.objectContaining({ candidateAugments: m.candidates }),
    }))
    await tick(20)
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('drops an automatic death retry when the player respawns', async () => {
    m.analyze.mockResolvedValueOnce({
      success: false,
      httpStatus: 503,
      errorCode: 'advisor_rate_limit_unavailable',
      quota: { retryAfterSeconds: 5 },
    })
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    m.dead = false
    await tick(10)
    expect(getLiveAdvisorSession().trigger).toBe('respawn')
    expect(m.analyze).toHaveBeenCalledOnce()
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

  it('records situational advice and the actual pick, and ignores late scoreboard updates after deletion', async () => {
    m.analyze.mockImplementationOnce(async (_options: unknown, snapshot: LiveAdvisorMatchSnapshot) => ({
      success: true,
      snapshot: { ...snapshot, summary: { ...snapshot.summary, gameTimeSeconds: 45, gold: 900, killsDiff: -2 } },
      data: { augmentRecommendation: { candidates: [{ found: true, name: 'Suggested augment', reasons: ['Works with the current build'] }] } },
    }))
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.candidates = [1336, 2083, 1053]
    await tick()
    m.owned = [2083]
    m.candidates = []
    await tick()
    const token = getLiveAdvisorRecapToken()
    setLiveAdvisorGameflow('WaitingForStats')
    const recap = getLiveAdvisorRecap()!
    expect(recap.decisions).toEqual([{
      trigger: 'augments', gameTimeSeconds: 45, gold: 900, killsDiff: -2, item: null,
      augment: { name: 'Suggested augment', reason: 'Works with the current build' }, pickedAugmentId: 2083,
    }])
    expect(deleteLiveAdvisorRecap(recap.endedAt - 1).success).toBe(false)
    expect(getLiveAdvisorRecap()).toBeTruthy()
    expect(deleteLiveAdvisorRecap(recap.endedAt).success).toBe(true)
    applyLiveAdvisorFinalStats({ status: 'ready', champion: { id: 119 }, result: 'victory',
      stats: { kills: 11 }, augments: [],
    } as PostGameSharePosterData, token)
    expect(getLiveAdvisorRecap()).toBeNull()
    expect(m.notify).toHaveBeenLastCalledWith('live-advisor-recap-ready', null)
  })

  it('wakes up immediately on augment events without waiting for the 2s poll interval', async () => {
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.candidates = [1053, 2083, 1336]
    for (const listener of m.listeners) listener('candidates-detected')
    await vi.advanceTimersByTimeAsync(10)
    expect(getLiveAdvisorSession()).toMatchObject({
      trigger: 'augments',
      snapshot: { request: { candidateAugments: [1053, 2083, 1336] } },
    })
  })

  it('persists and restores owned augments within the same match after restart, and clears on new match', async () => {
    setLiveAdvisorGameflow('InProgress')
    m.clock = 480
    m.owned = [1390, 3051]
    await tick(0)
    expect(m.store.get('liveAdvisor.sessionAugments')).toBeTruthy()

    // 模拟同局进程/LCU 闪断重连，内存 myAugments 丢失，但本地持久化仍保留
    setLiveAdvisorGameflow('None')
    m.owned = []
    vi.advanceTimersByTime(90_000)
    m.clock = 570
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(m.owned).toEqual([1390, 3051])
    expect(getLiveAdvisorSession().snapshot?.request.myAugments).toEqual([1390, 3051])

    setLiveAdvisorGameflow('ChampSelect')
    expect(m.store.get('liveAdvisor.sessionAugments')).toBeUndefined()
  })

  it('runs augment analysis immediately after an in-flight death analysis finishes', async () => {
    let releaseFirst!: () => void
    m.analyze.mockImplementationOnce(
      (_options: unknown, snapshot: LiveAdvisorMatchSnapshot) =>
        new Promise((resolve) => {
          releaseFirst = () => resolve({ success: true, snapshot, data: { itemRecommendation: { nextItems: [{ name: 'BT' }] } } })
        }),
    )
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(1)

    // 死亡分析仍在飞行时，弹出三选一海克斯
    m.candidates = [1053, 2083, 1336]
    for (const listener of m.listeners) listener('candidates-detected')
    await vi.advanceTimersByTimeAsync(10)
    expect(m.analyze).toHaveBeenCalledTimes(1)

    // 前序死亡分析结束后，立即补跑候选海克斯分析
    releaseFirst()
    await vi.advanceTimersByTimeAsync(20)
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(m.analyze).toHaveBeenLastCalledWith(
      {},
      expect.objectContaining({ request: expect.objectContaining({ candidateAugments: [1053, 2083, 1336] }) }),
    )
  })
})
