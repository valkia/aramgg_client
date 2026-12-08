import { describe, expect, it } from 'vitest'
import { summarizeAnalyzeResultForLog, summarizeSnapshotForLog } from '../../src/main/services/live-advisor/diagnostics.ts'
import { buildSnapshotWithDiagnostics } from '../../src/main/services/live-advisor/live-snapshot.ts'

describe('live-advisor diagnostics logging', () => {
  it('captures match diagnostics and unresolved raw champion names without leaking player identity', () => {
    const { snapshot, diagnostics } = buildSnapshotWithDiagnostics({
      allGameData: {
        activePlayer: { riotId: 'PrivateName#NA1', currentGold: 950 },
        gameData: { gameMode: 'KIWI', gameTime: 180 },
        allPlayers: [
          { riotId: 'PrivateName#NA1', team: 'ORDER', rawChampionName: 'game_character_displayname_Ezreal', items: [{ itemID: 3070 }] },
          { riotId: 'UnknownEnemy#NA1', team: 'CHAOS', rawChampionName: 'game_character_displayname_FutureChamp999', items: [{ itemID: 3075 }] },
        ],
      },
      roster: [{ championId: 81, alias: 'Ezreal', name: '伊泽瑞尔' }],
      locale: 'zh-CN',
    })

    expect(snapshot).not.toBeNull()
    expect(diagnostics).toEqual({
      playerCount: 2,
      hasActivePlayer: true,
      matchedLocalBy: 'identity',
      myTeam: 'ORDER',
      gameMode: 'KIWI',
      unresolvedRawChampions: ['game_character_displayname_FutureChamp999'],
    })

    const logPayload = summarizeSnapshotForLog(snapshot!, diagnostics)
    const serialized = JSON.stringify(logPayload)
    expect(serialized).not.toContain('PrivateName')
    expect(serialized).not.toContain('UnknownEnemy')
    expect(serialized).toContain('FutureChamp999')
  })

  it('summarizes analyze success and failure payloads concisely for file logs', () => {
    const failed = summarizeAnalyzeResultForLog({
      endpointUrl: 'https://data.dtodo.cn/api/v1/zh-CN/advise',
      clientDurationMs: 120,
      result: {
        success: false,
        httpStatus: 429,
        errorCode: 'rate_limited',
        error: 'advisor_rate_limit_exceeded',
      },
    })
    expect(failed).toMatchObject({
      ok: false,
      clientDurationMs: 120,
      httpStatus: 429,
      errorCode: 'rate_limited',
    })
  })
})
