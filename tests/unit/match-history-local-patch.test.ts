import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type LCUService from '../../src/main/services/lcu/lcu-service.ts'
import { LocalMatchHistoryService } from '../../src/main/services/match-history/local-match-history-service.ts'
import { SgpMatchHistoryService } from '../../src/main/services/match-history/sgp-match-history-service.ts'
import type { LocalMatchHistoryData } from '../../src/main/services/match-history/types.ts'

let directory: string
vi.mock('../../src/main/modules/app-paths.ts', () => ({ getMatchHistoryDataDir: () => directory }))
vi.mock('../../src/main/modules/logger.ts', () => ({
  default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
}))

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'aramgg-local-patch-'))
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(directory, { recursive: true, force: true })
})

function game(gameId: number, gameVersion: string) {
  return {
    gameId, gameVersion, gameMode: 'KIWI', mapId: 12, queueId: 2400,
    participants: [{ participantId: 1, championId: 1 }],
  }
}

function setup(platformId = 'HN10') {
  const read = vi.fn().mockResolvedValue({ status: 200, data: '16.24.900.1' })
  const pages = vi.spyOn(SgpMatchHistoryService.prototype, 'getHextechAramSummaries').mockResolvedValue([])
  const lcu = {
    getCurrentSummoner: async () => ({ platformId, puuid: 'synthetic-player' }),
    getGameflowPhase: async () => 'Lobby',
    getReadOnlyJsonEndpoint: read,
  } as unknown as LCUService
  return { read, pages, service: new LocalMatchHistoryService(lcu) }
}

async function records(): Promise<LocalMatchHistoryData> {
  return JSON.parse(await readFile(path.join(directory, 'records-v1.json'), 'utf8'))
}

describe('战绩跟随本机游戏补丁', () => {
  it('重读时缺失的推测首件不覆盖有效值，装备更正后不继承旧推断', async () => {
    const { pages, service } = setup()
    const original = game(1, '16.24')
    const player = { ...original.participants[0], playerAugment1: 3081, item0: 3031 }
    for (const participant of [{ ...player, firstLegendaryCandidateId: 3031 }, player, { ...player, item0: 3085 }]) {
      pages.mockResolvedValueOnce([{ ...original, participants: [participant] }])
      await service.runBackgroundBatch()
      const stored = (await records()).games['HN10:1'].participants[0]
      expect(stored.firstLegendaryCandidateId).toBe(participant.item0 === 3031 ? 3031 : undefined)
    }
  })

  it('每轮只读一次 LCU，同版热修复可上传，换版和重启都不会重新加入旧局', async () => {
    const { read, pages, service } = setup()
    pages.mockResolvedValueOnce([game(1, '16.23.1'), game(2, '16.24.800.2'), game(3, '16.240.1')])
    expect(await service.runBackgroundBatch()).toEqual({ targetGamePatch: '16.24' })
    expect(read).toHaveBeenCalledExactlyOnceWith('/lol-patch/v1/game-version')
    expect(Object.keys((await records()).uploadOutbox)).toEqual(['match-history:v1:HN10:2'])

    read.mockResolvedValueOnce({ status: 200, data: '17.1.2.3' })
    pages.mockResolvedValueOnce([game(4, '17.1'), game(2, '16.24.800.2')])
    const { targetGamePatch } = await service.runBackgroundBatch()
    expect(targetGamePatch).toBe('17.1')
    expect(await service.discardUploadEntriesOutsidePatch(targetGamePatch!)).toBe(1)
    const restarted = setup()
    restarted.read.mockResolvedValueOnce({ status: 200, data: '17.1' })
    await restarted.service.runBackgroundBatch()
    const data = await records()
    expect(Object.keys(data.games)).toHaveLength(4)
    expect(Object.keys(data.uploadOutbox)).toEqual(['match-history:v1:HN10:4'])
  })

  it('LCU 失败期间保留待传项，恢复时补入已离开本轮战绩窗口的同版对局', async () => {
    const { read, pages, service } = setup()
    pages.mockResolvedValueOnce([game(1, '16.24')])
    await service.runBackgroundBatch()
    const pending = (await records()).uploadOutbox
    read.mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({ status: 404, data: '16.23' })
      .mockResolvedValueOnce({ status: 200, data: null })
    pages.mockResolvedValueOnce([game(2, '16.24.100.2'), game(3, '16.23')])
    for (let i = 0; i < 3; i++) {
      expect(await service.runBackgroundBatch()).toEqual({ targetGamePatch: null })
      expect((await records()).uploadOutbox).toEqual(pending)
    }
    await service.runBackgroundBatch()
    const claimed = await service.claimUploadBatch('HN10', 20, Date.now(), '16.24')
    expect(claimed.map(({ sample }) => sample.game.gameId)).toEqual([1, 2])
  })

  it('测试服不参与正式服上传', async () => {
    const { read, pages, service } = setup('PBE1')
    pages.mockResolvedValueOnce([game(1, '17.1')])
    expect(await service.runBackgroundBatch()).toEqual({ targetGamePatch: null })
    expect(read).not.toHaveBeenCalled()
    expect((await records()).uploadOutbox).toEqual({})
  })
})
