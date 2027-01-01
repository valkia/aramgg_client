import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveAdvisorMatchSnapshot } from '../../src/shared/live-advisor-types.ts'
import { summarizeAnalyzeResultForLog } from '../../src/main/services/live-advisor/diagnostics.ts'

const demoLog = JSON.parse(
  readFileSync(path.resolve('docs/demos/live-match-advisor-2026-12-09.json'), 'utf8'),
) as {
  clientRuns: Array<{
    timestamp: string
    event: string
    snapshot: {
      source: string
      myChampionId: number
      myAugmentCount: number
      candidateAugmentCount: number
      gameTimeSeconds?: number
    }
    result: {
      ok: boolean
      errorCode?: string
      clientDurationMs?: number
      serverLatencyMs?: number
    } | null
  }>
}

const m = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  candidates: [] as number[],
  owned: [] as number[],
  listeners: new Set<(reason: string) => void>(),
  dead: false,
  clock: 93,
  championId: 119,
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
vi.mock('../../src/main/modules/window-manager.ts', () => ({ notifyAllWindows: m.notify, notifyLiveAdvisorSession: vi.fn() }))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({
  getLCUServiceInstance: () => ({
    getLiveClientAllGameData: async () => ({
      status: 200,
      data: {
        gameData: { gameMode: 'KIWI', gameTime: m.clock },
        activePlayer: { riotId: 'Local#TEST' },
        allPlayers: [
          { riotId: 'Local#TEST', isDead: m.dead, scores: { kills: 6, deaths: 3, assists: 11 }, items: [{ itemID: 3006 }] },
        ],
      },
    }),
  }),
}))
vi.mock('../../src/main/services/live-advisor/service.ts', () => ({
  analyzeLiveMatch: m.analyze,
  collectLiveAdvisorSnapshot: m.snapshot,
  hasLiveAdvisorApiKey: () => true,
}))

import { analyzeLiveAdvisorManually, getLiveAdvisorSession, setLiveAdvisorGameflow } from '../../src/main/services/live-advisor/session.ts'

describe('live-match-advisor-2026-12-09.json real log replay', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    m.store.clear()
    m.candidates = []
    m.owned = []
    m.listeners.clear()
    m.dead = false
    m.championId = 119
    m.clock = 93
    m.snapshot.mockImplementation(async () => ({
      data: {
        source: 'live-client',
        locale: 'zh-CN',
        capturedAt: Date.now(),
        request: { myChampion: m.championId, candidateAugments: [...m.candidates], myAugments: [...m.owned] },
        summary: {
          myChampionId: m.championId,
          myChampionName: m.championId === 119 ? '德莱文' : '亚索',
          allyCount: 4,
          enemyCount: 5,
          myItemCount: 6,
          enemyItemCount: 17,
          myAugmentCount: m.owned.length,
          candidateAugmentCount: m.candidates.length,
          gameTimeSeconds: m.clock,
        },
      },
    }))
    m.analyze.mockImplementation(async (_options: unknown, snapshot: LiveAdvisorMatchSnapshot) => ({
      success: true,
      httpStatus: 200,
      transport: 'configured-proxy',
      serverTiming: 'auth=21;rate=102;budget=32;data=0;compute=1;cache=mem',
      snapshot,
      data: {
        meta: { locale: 'zh-CN', gamePatch: '16.23', publicPatch: '26.23', dataVersion: '16.23.6', engineVersion: 'advisor-v1', confidence: 'high', phase: 'mid', advantage: 'even', latencyMs: 1 },
        champion: { id: m.championId, name: '德莱文', alias: 'Draven', damageType: 'ad' },
        matchSummary: {
          enemyProfile: { sampleSize: 5, adShare: 0.4, apShare: 0.6, tankCount: 2, highHealCount: 3, heavyShieldCount: 1, burstThreat: 0.4, pokeThreat: 0.5, hardCcCount: 2, threats: ['high_heal'] },
          allyProfile: { sampleSize: 5, adShare: 0.5, apShare: 0.5, tankCount: 1, gaps: [] },
        },
        augmentRecommendation: null,
        itemRecommendation: { nextItems: [{ id: 3036, name: '多米尼克领主的致意', score: 86, priority: 'core', tags: [], reasons: [] }], bootsRecommendation: null },
      },
    }))
  })

  afterEach(() => {
    setLiveAdvisorGameflow('GameStart')
    vi.useRealTimers()
  })

  it('preserves Draven owned augments across 93s -> 479s -> 656s even after None flicker and reconnect', async () => {
    const dravenRuns = demoLog.clientRuns.filter((run) => run.snapshot.myChampionId === 119)
    expect(dravenRuns.map((r) => r.snapshot.gameTimeSeconds)).toEqual([93, 479, 656])
    // 原日志缺陷：479s 时有 1 个海克斯，到 656s 时归零
    expect(dravenRuns[1].snapshot.myAugmentCount).toBe(1)
    expect(dravenRuns[2].snapshot.myAugmentCount).toBe(0)

    // 1) 20:42:33 (93s) 选中第 1 个海克斯（使用真实日志时间戳）
    vi.setSystemTime(Date.parse(dravenRuns[0].timestamp))
    m.clock = dravenRuns[0].snapshot.gameTimeSeconds!
    m.owned = [1007]
    setLiveAdvisorGameflow('InProgress')
    await vi.advanceTimersByTimeAsync(0)
    expect(getLiveAdvisorSession().snapshot?.summary.myAugmentCount).toBe(1)

    // 2) 20:49:10 (479s) 模拟客户端闪断回 None 并丢失内存 sessionSelectedAugmentIds，然后回到 InProgress
    setLiveAdvisorGameflow('None')
    m.owned = []
    vi.setSystemTime(Date.parse(dravenRuns[1].timestamp))
    m.clock = dravenRuns[1].snapshot.gameTimeSeconds!
    setLiveAdvisorGameflow('InProgress')
    await vi.advanceTimersByTimeAsync(0)
    expect(getLiveAdvisorSession().snapshot?.request.myAugments).toEqual([1007])
    expect(getLiveAdvisorSession().snapshot?.summary.myAugmentCount).toBe(1)

    // 3) 20:51:57 (656s，对应原日志 myAugmentCount 异常归零处) 再次清空内存态仍可精准恢复为 1 个已选海克斯
    m.owned = []
    vi.setSystemTime(Date.parse(dravenRuns[2].timestamp))
    m.clock = dravenRuns[2].snapshot.gameTimeSeconds!
    await vi.advanceTimersByTimeAsync(2000)
    expect(getLiveAdvisorSession().snapshot?.request.myAugments).toEqual([1007])
    expect(getLiveAdvisorSession().snapshot?.summary.myAugmentCount).toBe(1)
  })

  it('leaves a timeout visible until manual reanalysis and keeps timing in diagnostics', async () => {
    const failedRun = demoLog.clientRuns.find((run) => run.result?.errorCode === 'request_timeout')
    expect(failedRun?.snapshot.myChampionId).toBe(119)

    m.clock = failedRun!.snapshot.gameTimeSeconds!
    m.owned = [1007]
    setLiveAdvisorGameflow('InProgress')
    await vi.advanceTimersByTimeAsync(0)

    m.analyze.mockResolvedValueOnce({
      success: false,
      httpStatus: null,
      errorCode: 'request_timeout',
      error: 'Request timed out',
      transport: 'configured-proxy',
      serverTiming: null,
      snapshot: getLiveAdvisorSession().snapshot,
    })

    m.candidates = [1007, 1011, 1013]
    for (const listener of m.listeners) listener('ocr-detected')
    await vi.advanceTimersByTimeAsync(0)
    expect(m.analyze).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(m.analyze).toHaveBeenCalledTimes(1)
    expect(getLiveAdvisorSession().result?.errorCode).toBe('request_timeout')

    const finalResult = await analyzeLiveAdvisorManually({})
    expect(m.analyze).toHaveBeenCalledTimes(2)
    expect(finalResult.success).toBe(true)

    const diag = summarizeAnalyzeResultForLog({
      result: finalResult,
      endpointUrl: 'https://data.dtodo.cn/api/v1/zh-CN/advise',
      clientDurationMs: 185,
    })
    expect(diag).toMatchObject({
      ok: true,
      serverLatencyMs: 1,
      networkOverheadMs: 184,
      serverTiming: 'auth=21;rate=102;budget=32;data=0;compute=1;cache=mem',
    })
  })
})
