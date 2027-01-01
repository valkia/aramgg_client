import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveAdvisorMatchSnapshot } from '../../src/shared/live-advisor-types.ts'
import { buildSnapshotFromLiveClientData } from '../../src/main/services/live-advisor/live-snapshot.ts'
import type { PostGameSharePosterData } from '../../src/main/services/post-game-share.ts'

const m = vi.hoisted(() => ({
  store: Object.assign(new Map<string, unknown>(), {
    onDidChange: vi.fn((_key: string, _listener: (enabled: boolean) => void) => vi.fn()),
  }),
  candidates: [] as number[],
  owned: [] as number[],
  items: [3006],
  gold: 700,
  deaths: 1,
  allyItem: 0,
  enemyItems: [] as number[],
  reported: undefined as unknown,
  listeners: new Set<(reason: string) => void>(),
  dead: false,
  keyConfigured: true,
  clock: 30,
  notify: vi.fn(),
  showGuide: vi.fn(async () => ({ success: true })),
  analyze: vi.fn(),
  credits: vi.fn(),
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
vi.mock('../../src/main/modules/window-manager.ts', () => ({ notifyAllWindows: m.notify, notifyLiveAdvisorSession: vi.fn() }))
vi.mock('../../src/main/modules/champion-guide.ts', () => ({ showCurrentChampionGuide: m.showGuide }))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({
  getLCUServiceInstance: () => ({ getLiveClientAllGameData: async () => ({ status: 200, data: {
    gameData: { gameMode: 'KIWI', gameTime: m.clock }, activePlayer: { riotId: 'Local#TEST', myAugments: m.reported, currentGold: m.gold },
    allPlayers: [
      { team: 'ORDER', riotId: 'Local#TEST', isDead: m.dead, scores: { kills: 3, deaths: m.deaths, assists: 7 }, items: m.items.map(itemID => ({ itemID })) },
      { team: 'ORDER', items: [{ itemID: m.allyItem }] },
      { team: 'CHAOS', items: m.enemyItems.map(itemID => ({ itemID })) },
    ],
  } }) }),
}))
vi.mock('../../src/main/services/live-advisor/service.ts', () => ({
  analyzeLiveMatch: m.analyze, collectLiveAdvisorSnapshot: m.snapshot, hasLiveAdvisorApiKey: () => m.keyConfigured,
  checkLiveAdvisorCredits: m.credits,
}))

import {
  analyzeLiveAdvisorManually, onLiveAdvisorKeyChanged, refreshLiveAdvisorQuota,
  clearLiveAdvisorRecaps, getLiveAdvisorRecapHistory, setLiveAdvisorRecapLimit,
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
    m.items = [3006]
    m.gold = 700
    m.deaths = 1
    m.allyItem = 0
    m.enemyItems = []
    m.reported = undefined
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
    onLiveAdvisorKeyChanged()
    vi.useRealTimers()
  })

  const exhausted = { success: false, httpStatus: 429, errorCode: 'quota_exceeded' }

  function useLiveSnapshot() {
    m.snapshot.mockImplementation(async (_options, live) => ({ data: buildSnapshotFromLiveClientData({
      allGameData: live.data, locale: 'zh-CN', fallbackChampionId: 119, roster: [],
      augmentState: { candidateAugments: m.candidates, myAugments: m.owned },
    }) }))
  }

  it('仅在本局保留首轮同屏候选，漏读、重复槽和中途加入不补猜', async () => {
    useLiveSnapshot()
    m.store.set('liveAdvisor.autoRequests', false)
    m.candidates = [1048, 1048]
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    const opening = () => getLiveAdvisorSession().snapshot?.request.gameState?.openingAugmentIds
    expect(opening()).toBeUndefined()
    m.candidates = [1048, 1134]
    await tick()
    expect(opening()).toEqual([1048, 1134])
    m.owned = [1134]
    m.candidates = [1047, 1098]
    await tick()
    expect(opening()).toEqual([1048, 1134])
    setLiveAdvisorGameflow('GameStart')
    m.owned = []
    m.clock = 200
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(opening()).toBeUndefined()
    expect(m.analyze).not.toHaveBeenCalled()
  })

  it('关闭自动请求时仍采集快照，手动可用，重新启用不补扣已发生的事件', async () => {
    m.store.set('liveAdvisor.autoRequests', false)
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    m.candidates = [3081, 1004]
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.candidateAugments).toEqual([3081, 1004])
    m.owned = [3081]
    m.candidates = []
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    m.store.set('liveAdvisor.autoRequests', true)
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    m.store.set('liveAdvisor.autoRequests', false)
    await analyzeLiveAdvisorManually({})
    expect(m.analyze).toHaveBeenCalledOnce()
    m.store.set('liveAdvisor.autoRequests', true)
    m.dead = false
    m.candidates = [1413, 3055]
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('关闭后立即重开也不重试之前已发出的请求', async () => {
    let resolve!: (value: unknown) => void
    m.analyze.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    m.candidates = [1004, 1058]
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    const [key, changed] = m.store.onDidChange.mock.calls[0]
    expect(key).toBe('liveAdvisor.autoRequests')
    changed(false)
    changed(true)
    resolve({ success: false, errorCode: 'advisor_rate_limit_unavailable' })
    await tick(10)
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(m.showGuide).not.toHaveBeenCalled()
  })

  it('refreshes the local guide on purchases and sales without extra analyses or slot reorder events', async () => {
    useLiveSnapshot()
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.items = [3006, 6697]
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.myItems).toEqual([3006, 6697])
    m.items = [6697, 3006]
    await tick()
    expect(m.snapshot).toHaveBeenCalledTimes(2)
    m.items = []
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.myItems).toBeUndefined()
    expect(m.analyze).not.toHaveBeenCalled()
  })

  it('updates duplicate components and teammate effects, and refreshes gold while dead without analyzing again', async () => {
    useLiveSnapshot()
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    m.items = [1036, 1036, 1018]
    await tick()
    m.items = [1036, 1018, 1018]
    await tick()
    expect(getLiveAdvisorSession().snapshot?.inventory?.itemIds).toEqual([1036, 1018, 1018])
    const reads = m.snapshot.mock.calls.length
    m.allyItem = 3916
    m.gold = 890
    await tick()
    expect(getLiveAdvisorSession().snapshot).toMatchObject({
      summary: { gold: 890 }, inventory: { alliesWithAntiHeal: 1 }, request: { myItems: [1036, 1018] },
    })
    m.allyItem = 0
    await tick()
    expect(getLiveAdvisorSession().snapshot?.inventory?.alliesWithAntiHeal).toBe(0)
    expect(m.snapshot).toHaveBeenCalledTimes(reads)
    expect(m.analyze).toHaveBeenCalledOnce()
  })

  it.each(['same', 'new-death', 'enemy-item', 'purchase', 'gold-spent', 'later'] as const)(
    'replays death jitter and preserves meaningful changes (%s)', async scenario => {
      useLiveSnapshot()
      m.items = [3006, 1036]
      m.enemyItems = [3031, 3004]
      setLiveAdvisorGameflow('InProgress')
      await tick(0)
      m.dead = true
      await tick()
      m.dead = false
      await tick(scenario === 'later' ? 12 : 2)
      m.items.reverse()
      m.enemyItems.reverse()
      m.gold += 18
      if (scenario === 'new-death') m.deaths++
      if (scenario === 'enemy-item') m.enemyItems.push(3075)
      if (scenario === 'purchase') m.items.push(1036)
      if (scenario === 'gold-spent') m.gold = 300
      m.dead = true
      await tick()
      expect(m.analyze).toHaveBeenCalledTimes(scenario === 'same' ? 1 : 2)
    })

  it('clears a vanished offer immediately, resumes it without billing twice, and records a delayed pick', async () => {
    m.analyze.mockImplementation(async (_options, snapshot) => ({
      success: true, snapshot, data: { augmentRecommendation: { candidates: [{ found: true, id: 1053, name: 'Offer' }] } },
    }))
    setLiveAdvisorGameflow('InProgress')
    const offer = [1053, 2083, 1336]
    m.candidates = offer
    await tick(0)
    m.candidates = []
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.candidateAugments).toEqual([])
    m.candidates = offer
    await tick()
    expect(getLiveAdvisorSession().snapshot?.request.candidateAugments).toEqual(offer)
    m.candidates = []
    await tick()
    await confirmPick(1053)
    expect(m.analyze).toHaveBeenCalledOnce()
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()?.decisions?.[0]?.pickedAugmentId).toBe(1053)
  })

  it.each(['expired', 'different', 'picked'] as const)('keeps a new selection eligible after a gap (%s)', async scenario => {
    setLiveAdvisorGameflow('InProgress')
    m.candidates = [1053, 2083, 1336]
    await tick(0)
    m.candidates = []
    await tick()
    if (scenario === 'picked') await confirmPick(2083)
    if (scenario === 'expired') await tick(4)
    m.candidates = [1053, 2083, scenario === 'different' ? 1107 : 1336]
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('does not pop up a delayed death recommendation for an item just purchased', async () => {
    useLiveSnapshot()
    let finish!: () => void
    m.analyze.mockImplementationOnce((_options, snapshot) => new Promise(resolve => {
      finish = () => resolve({ success: true, snapshot, data: { itemRecommendation: { nextItems: [{ id: 126697, name: 'Hubris' }] } } })
    }))
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    m.items = [3006, 6697]
    await tick()
    finish()
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(m.showGuide).not.toHaveBeenCalled()
    expect(getLiveAdvisorSession().snapshot?.request.myItems).toEqual([3006, 6697])
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()?.decisions).toEqual([])
  })

  it.each([true, false])('records a recommended item through resale only after stable ownership (stable=%s)', async stable => {
    useLiveSnapshot()
    m.analyze.mockImplementationOnce(async (_options, snapshot) => ({
      success: true, snapshot, data: { itemRecommendation: { nextItems: [{ id: 126697, name: 'Hubris' }] } },
    }))
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    m.items = [3006, 6697]
    await tick()
    if (stable) await tick()
    m.items = [3006]
    await tick()
    const token = getLiveAdvisorRecapToken()
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()?.decisions?.[0]?.item?.observedAtSeconds).toBe(stable ? 34 : undefined)
    applyLiveAdvisorFinalStats({ status: 'partial', champion: { id: 119 }, finalItemIds: [3006, 3031] } as PostGameSharePosterData, token)
    expect(getLiveAdvisorRecap()?.itemIds).toEqual([3006, 3031])
    expect(m.analyze).toHaveBeenCalledOnce()
  })

  it('does not attribute an unrelated newly reported augment to the current offer', async () => {
    m.analyze.mockImplementationOnce(async (_options, snapshot) => ({
      success: true, snapshot, data: { augmentRecommendation: { candidates: [{ found: true, id: 1053, name: 'Offer' }] } },
    }))
    setLiveAdvisorGameflow('InProgress')
    m.candidates = [1053, 2083, 1336]
    await tick(0)
    await confirmPick(1107)
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()?.decisions?.[0]?.pickedAugmentId).toBeNull()
    expect(getLiveAdvisorRecap()?.augments).toMatchObject([{ id: 1107 }])
  })

  async function confirmPick(id: number) {
    m.owned = [...new Set([...m.owned, id])]
    for (const listener of m.listeners) listener('selection-completed')
    m.candidates = []
    for (const listener of m.listeners) listener('tencent-selection-completed')
    await vi.advanceTimersByTimeAsync(10)
  }

  it('空列表的选卡通知不触发，无腾讯通知的新持有也能触发', async () => {
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    for (const listener of m.listeners) listener('selection-completed')
    await tick()
    m.owned = [1053]
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    m.owned = [1053, 3081]
    await tick()
    expect(m.showGuide).toHaveBeenCalledExactlyOnceWith('advisor-destiny', expect.any(Function), 119)
    expect(m.analyze).toHaveBeenCalledWith({ mode: 'items' }, expect.objectContaining({
      request: expect.objectContaining({ myAugments: [1053, 3081] }),
    }))
    await tick(8)
    expect(m.analyze).toHaveBeenCalledOnce()
  })

  it('模拟 2999 仅返回本人 myAugments，等候选消失后触发，双来源去重', async () => {
    useLiveSnapshot()
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    for (const value of [null, [], '', '3081', [null, 0, {}, [3081]], [1053]]) {
      m.reported = value
      await tick()
    }
    expect(m.analyze).not.toHaveBeenCalled()
    m.analyze.mockImplementationOnce(async (_options, snapshot) => ({
      success: true, snapshot, data: { augmentRecommendation: { candidates: [{ found: true, id: 3081, name: '命运之武器' }] } },
    }))
    m.candidates = [3081, 1107, 2083]
    await tick()
    expect(m.showGuide).toHaveBeenCalledWith('advisor', expect.any(Function), 119)
    m.reported = [1053, 3081, '3081']
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    m.candidates = []
    await tick()
    expect(m.analyze).toHaveBeenLastCalledWith({ mode: 'items' }, expect.objectContaining({
      request: expect.objectContaining({ myAugments: [1053, 3081] }),
      summary: expect.objectContaining({ myAugmentCount: 2 }),
    }))
    expect(m.showGuide).toHaveBeenLastCalledWith('advisor-destiny', expect.any(Function), 119)
    expect(m.showGuide.mock.lastCall![1]()).toBe(true)
    await confirmPick(3081)
    await tick(6)
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(m.showGuide).toHaveBeenCalledTimes(2)
    setLiveAdvisorGameflow('None')
    expect(getLiveAdvisorRecap()?.decisions?.[0].pickedAugmentId).toBe(3081)
  })

  it('候选和选中命运之武器各分析一次，第二次只推荐出装，连发事件和重连不补扣', async () => {
    m.candidates = [1053, 3081, 1336]
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(m.showGuide).toHaveBeenCalledExactlyOnceWith('advisor', expect.any(Function), 119)
    await confirmPick(3081)
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(m.analyze).toHaveBeenLastCalledWith({ mode: 'items' }, expect.objectContaining({
      request: { myChampion: 119, myAugments: [3081], candidateAugments: [] },
    }))
    expect(m.showGuide).toHaveBeenLastCalledWith('advisor-destiny', expect.any(Function), 119)
    const allowed = m.showGuide.mock.lastCall![1]
    expect(allowed()).toBe(true)
    expect(getLiveAdvisorSession().trigger).toBe('destiny')
    expect(getLiveAdvisorSession().result?.trigger).toBe('destiny')
    await confirmPick(3081)
    await tick(10)
    expect(m.showGuide).toHaveBeenCalledTimes(2)
    setLiveAdvisorGameflow('None')
    expect(allowed()).toBe(false)
    expect(getLiveAdvisorRecap()?.decisions?.map(d => d.trigger)).toEqual(['augments', 'destiny'])
    expect(getLiveAdvisorRecap()?.timeline.filter(e => e.trigger === 'destiny')).toHaveLength(1)
    m.owned = []
    setLiveAdvisorGameflow('InProgress')
    await tick()
    expect(m.owned).toEqual([3081])
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('选卡请求未完成时记住命运之武器，旧结果不抢弹，和同时阵亡合并', async () => {
    let finish!: () => void
    m.analyze.mockImplementationOnce((_options, snapshot) => new Promise(resolve => {
      finish = () => resolve({ success: true, snapshot, data: { itemRecommendation: { nextItems: [{ name: 'old' }] } } })
    }))
    m.candidates = [3081, 2083, 1336]
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await confirmPick(3081)
    expect(m.analyze).toHaveBeenCalledOnce()
    finish()
    await vi.advanceTimersByTimeAsync(20)
    expect(m.showGuide).toHaveBeenCalledExactlyOnceWith('advisor-destiny', expect.any(Function), 119)
    await tick(6)
    expect(m.analyze).toHaveBeenCalledTimes(2)
    m.candidates = [3010, 3011, 3012]
    expect(m.showGuide.mock.lastCall![1]()).toBe(false)
  })

  it('阵亡快照采集期间确认选中时只发一次出装分析，复活后保留原推荐来源', async () => {
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    let finish!: () => void
    const oldSnapshot = getLiveAdvisorSession().snapshot
    m.snapshot.mockImplementationOnce(() => new Promise(resolve => {
      finish = () => resolve({ data: oldSnapshot })
    }))
    m.dead = true
    await tick()
    await confirmPick(3081)
    finish()
    await vi.advanceTimersByTimeAsync(20)
    expect(m.showGuide).toHaveBeenCalledExactlyOnceWith('advisor-destiny', expect.any(Function), 119)
    m.dead = false
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(getLiveAdvisorSession()).toMatchObject({ trigger: 'respawn', result: { trigger: 'destiny' } })
  })

  it('普通选择、初始持有或缺少 Key 不触发，额度不足不弹窗', async () => {
    m.owned = [3081]
    setLiveAdvisorGameflow('InProgress')
    await tick()
    await confirmPick(1053)
    expect(m.analyze).not.toHaveBeenCalled()
    setLiveAdvisorGameflow('GameStart')
    m.owned = []
    m.keyConfigured = false
    setLiveAdvisorGameflow('InProgress')
    await confirmPick(3081)
    m.keyConfigured = true
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    setLiveAdvisorGameflow('GameStart')
    m.owned = []
    setLiveAdvisorGameflow('InProgress')
    m.analyze.mockResolvedValueOnce(exhausted)
    await confirmPick(3081)
    await tick(4)
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(m.showGuide).not.toHaveBeenCalled()
    expect(getLiveAdvisorSession().quotaResetAt).toBeTruthy()
  })

  it('仅在自动分析成功时打开速查，不为展示额外请求或在 429 时弹出', async () => {
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    expect(m.showGuide).not.toHaveBeenCalled()
    m.dead = true
    await tick()
    expect(m.showGuide).toHaveBeenCalledExactlyOnceWith('advisor', expect.any(Function), 119)
    const allowed = m.showGuide.mock.calls[0][1]
    expect(allowed()).toBe(true)
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    m.dead = false
    await tick()
    expect(allowed()).toBe(false)
    m.analyze.mockResolvedValueOnce(exhausted)
    m.candidates = [1, 2, 3]
    await tick()
    expect(m.showGuide).toHaveBeenCalledOnce()
  })

  it('选卡分析过期、重随或对局结束后不能抢出旧建议', async () => {
    setLiveAdvisorGameflow('InProgress')
    m.candidates = [11, 12, 13]
    await tick(0)
    expect(m.showGuide).toHaveBeenCalledOnce()
    const allowed = m.showGuide.mock.calls[0][1]
    expect(allowed()).toBe(true)
    m.candidates = [11, 12, 14]
    expect(allowed()).toBe(false)
    await tick()
    expect(m.showGuide).toHaveBeenCalledOnce()
    setLiveAdvisorGameflow('EndOfGame')
    expect(allowed()).toBe(false)
  })

  it('额度不足跨局暂停，继续更新本地候选，在北京时间 08:00 只分析当前仍有效的选择', async () => {
    vi.setSystemTime(new Date('2026-12-20T07:59:30+08:00'))
    m.analyze.mockResolvedValueOnce(exhausted)
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    const reset = Date.parse('2026-12-20T08:00:00+08:00')
    expect(getLiveAdvisorSession().quotaResetAt).toBe(reset)
    expect(m.store.get('liveAdvisor.quotaResetAt')).toBe(reset)
    m.dead = false
    await tick()
    m.dead = true
    await tick()
    setLiveAdvisorGameflow('GameStart')
    m.dead = false
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.candidates = [1053, 2083, 1336]
    await tick(10)
    m.candidates = [2083, 1336, 1048]
    await tick(13)
    expect(getLiveAdvisorSession().snapshot?.request.candidateAugments).toEqual(m.candidates)
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(m.credits).not.toHaveBeenCalled()
    await tick(1.01)
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
    expect(m.store.has('liveAdvisor.quotaResetAt')).toBe(false)
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(m.analyze).toHaveBeenLastCalledWith({}, expect.objectContaining({
      request: expect.objectContaining({ candidateAugments: m.candidates }),
    }))
    await tick(8)
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('重启恢复暂停，刷新合并并发请求，失败时保持暂停，充值后取消且不补跑已结束的事件', async () => {
    vi.setSystemTime(new Date('2026-12-19T23:00:00Z'))
    m.store.set('liveAdvisor.quotaResetAt', Date.parse('2026-12-20T00:00:00Z'))
    vi.resetModules()
    const next = await import('../../src/main/services/live-advisor/session.ts')
    next.setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    m.dead = false
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    m.credits.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    expect((await next.refreshLiveAdvisorQuota()).success).toBe(false)
    expect((await next.refreshLiveAdvisorQuota()).error).toBe('quota_exceeded')
    expect(next.getLiveAdvisorSession().quotaResetAt).toBeTruthy()
    const checks = await Promise.all([next.refreshLiveAdvisorQuota(), next.refreshLiveAdvisorQuota()])
    expect(checks.every(x => x.success)).toBe(true)
    expect(m.credits).toHaveBeenCalledTimes(3)
    await tick()
    expect(m.analyze).not.toHaveBeenCalled()
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledOnce()
    next.setLiveAdvisorGameflow('GameStart')
  })

  it('手动分析仍可用，成功时取消暂停，网络报错不解除暂停', async () => {
    m.analyze.mockResolvedValueOnce(exhausted).mockResolvedValueOnce({ success: false, errorCode: 'network_error' })
    await analyzeLiveAdvisorManually({ useSampleMatch: true })
    expect(getLiveAdvisorSession().quotaResetAt).toBeTruthy()
    await analyzeLiveAdvisorManually({ useSampleMatch: true })
    expect(getLiveAdvisorSession().quotaResetAt).toBeTruthy()
    await analyzeLiveAdvisorManually({ useSampleMatch: true })
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
  })

  it('旧 Key 的迟到拒绝不会暂停新 Key，清除 Key 后删除旧暂停', async () => {
    let complete!: () => void
    m.analyze.mockImplementationOnce(() => new Promise(resolve => { complete = () => resolve(exhausted) }))
    const pending = analyzeLiveAdvisorManually({ useSampleMatch: true })
    onLiveAdvisorKeyChanged()
    complete()
    await pending
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
    m.analyze.mockResolvedValueOnce(exhausted)
    await analyzeLiveAdvisorManually({ useSampleMatch: true })
    onLiveAdvisorKeyChanged()
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
    expect(m.store.has('liveAdvisor.quotaResetAt')).toBe(false)
  })

  it('换 Key 时免费核对新额度，旧查询不能错误解除暂停', async () => {
    m.analyze.mockResolvedValueOnce(exhausted)
    await analyzeLiveAdvisorManually({ useSampleMatch: true })
    let resolveOld!: (result: boolean) => void
    m.credits.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
      .mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const oldCheck = refreshLiveAdvisorQuota()
    onLiveAdvisorKeyChanged(true)
    resolveOld(true)
    await oldCheck
    expect(getLiveAdvisorSession().quotaResetAt).toBeTruthy()
    onLiveAdvisorKeyChanged(true)
    await tick()
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
    expect(m.credits).toHaveBeenCalledTimes(3)
    expect(m.analyze).toHaveBeenCalledOnce()
  })

  it('普通 429 仅按服务器冷却，候选到期后继续分析', async () => {
    m.analyze.mockResolvedValueOnce({ success: false, httpStatus: 429, errorCode: 'rate_limited', quota: { retryAfterSeconds: 6 } })
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    m.candidates = [1053, 2083, 1336]
    await tick(4)
    expect(m.analyze).toHaveBeenCalledOnce()
    expect(getLiveAdvisorSession().quotaResetAt).toBeNull()
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
  })

  it('短时间死亡状态抖动只合并完全相同的输入，装备变化、新候选和后续死亡不受影响', async () => {
    let items = [3006]
    m.snapshot.mockImplementation(async () => ({ data: {
      source: 'live-client', locale: 'zh-CN', capturedAt: Date.now(), summary: { myChampionId: 119 },
      request: { myChampion: 119, myItems: items, myAugments: [], candidateAugments: m.candidates, gameState: { gameTimeSeconds: m.clock } },
    } }))
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    for (let i = 0; i < 2; i++) {
      m.dead = true
      await tick()
      m.dead = false
      await tick()
    }
    expect(m.analyze).toHaveBeenCalledOnce()
    items = [3006, 1036]
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(2)
    m.dead = false
    await tick(12)
    m.dead = true
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(3)
    m.candidates = [1053, 2083, 1336]
    await tick()
    expect(m.analyze).toHaveBeenCalledTimes(4)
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

  it('crosses the late shop boundary without a paid trigger and records only a legal recommendation', async () => {
    useLiveSnapshot()
    m.clock = 719
    m.items = [3036]
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    await tick()
    expect(getLiveAdvisorSession().snapshot?.summary.gameTimeSeconds).toBe(721)
    expect(m.analyze).not.toHaveBeenCalled()
    m.dead = true
    m.analyze.mockImplementationOnce(async (_options, snapshot) => ({
      success: true, snapshot, data: { meta: { dataVersion: '16.24.4' },
        itemRecommendation: { nextItems: [{ id: 3033, name: 'Blocked' }, { id: 6609, name: 'Legal' }] } },
    }))
    await tick()
    setLiveAdvisorGameflow('WaitingForStats')
    expect(getLiveAdvisorRecap()?.decisions?.[0].item?.id).toBe(6609)
    expect(getLiveAdvisorRecap()?.lastAdvice?.item).toBe('Legal')
  })

  async function completeMatch() {
    setLiveAdvisorGameflow('InProgress')
    await tick()
    const token = getLiveAdvisorRecapToken()
    setLiveAdvisorGameflow('WaitingForStats')
    return { token, endedAt: getLiveAdvisorRecap()!.endedAt }
  }

  it('migrates one legacy recap, replaces provisional results and never resurrects a deletion', async () => {
    const legacy = { championId: 88, endedAt: 1000, itemIds: [], augments: [] }
    m.store.set('liveAdvisor.lastRecap', legacy)
    expect(getLiveAdvisorRecapHistory()).toEqual({ limit: 20, entries: [legacy] })
    const { token, endedAt } = await completeMatch()
    expect(m.store.has('liveAdvisor.lastRecap')).toBe(false)
    const stats = { status: 'ready', champion: { id: 119 }, result: 'victory', stats: { kills: 12 }, augments: [] } as PostGameSharePosterData
    applyLiveAdvisorFinalStats(stats, token)
    applyLiveAdvisorFinalStats(stats, token)
    expect(getLiveAdvisorRecapHistory().entries).toMatchObject([{ endedAt, outcome: 'victory', kills: 12 }, legacy])
    expect(deleteLiveAdvisorRecap(legacy.endedAt).success).toBe(true)
    expect(getLiveAdvisorRecap()?.endedAt).toBe(endedAt)
    expect(clearLiveAdvisorRecaps([endedAt]).success).toBe(true)
    applyLiveAdvisorFinalStats(stats, token)
    expect(getLiveAdvisorRecapHistory().entries).toEqual([])
    expect(getLiveAdvisorRecap()).toBeNull()
  })

  it('keeps the latest 20 separate matches and rejects stale destructive operations', async () => {
    const ids: number[] = []
    for (let i = 0; i < 21; i++) ids.unshift((await completeMatch()).endedAt)
    expect(getLiveAdvisorRecapHistory().entries.map(entry => entry.endedAt)).toEqual(ids.slice(0, 20))
    expect(clearLiveAdvisorRecaps(ids.slice(1)).success).toBe(false)
    expect(setLiveAdvisorRecapLimit(1, ids.slice(1)).success).toBe(false)
    expect(setLiveAdvisorRecapLimit(0, ids.slice(0, 20)).success).toBe(false)
    expect(setLiveAdvisorRecapLimit('1', ids.slice(0, 20)).success).toBe(false)
    expect(setLiveAdvisorRecapLimit(5, ids.slice(0, 20)).success).toBe(true)
    const added = await completeMatch()
    expect(getLiveAdvisorRecapHistory().entries.map(entry => entry.endedAt)).toEqual([added.endedAt, ...ids.slice(0, 4)])
    expect(deleteLiveAdvisorRecap(added.endedAt).success).toBe(true)
    expect(getLiveAdvisorRecap()?.endedAt).toBe(ids[0])
    expect(clearLiveAdvisorRecaps(ids.slice(0, 4)).success).toBe(true)
    expect(getLiveAdvisorRecapHistory()).toEqual({ limit: 5, entries: [] })
    expect(JSON.stringify([...m.store.values()])).not.toContain('Local#TEST')
    expect(m.analyze).not.toHaveBeenCalled()
  })

  it.each([true, false])('only joins an interrupted review when the same champion and live clock resume (%s)', async resumed => {
    useLiveSnapshot()
    m.clock = 420
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    setLiveAdvisorGameflow('None')
    vi.advanceTimersByTime(90_000)
    m.clock = resumed ? 512 : 20
    m.dead = false
    setLiveAdvisorGameflow('InProgress')
    await tick(0)
    m.dead = true
    await tick()
    setLiveAdvisorGameflow('WaitingForStats')
    const { entries } = getLiveAdvisorRecapHistory()
    expect(entries).toHaveLength(resumed ? 1 : 2)
    expect(entries[0].decisions?.map(d => d.gameTimeSeconds)).toEqual(resumed ? [422, 514] : [22])
    expect(entries[0].timeline.filter(event => event.trigger === 'match-start')).toHaveLength(1)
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
