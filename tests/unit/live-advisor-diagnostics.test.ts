import { describe, expect, it } from 'vitest'
import { summarizeAnalyzeResultForLog, summarizeSnapshotForLog } from '../../src/main/services/live-advisor/diagnostics.ts'
import { buildFallbackMatchSnapshot, buildSnapshotWithDiagnostics } from '../../src/main/services/live-advisor/live-snapshot.ts'
import { buildSafeDiagnosticReport } from '../../src/renderer/components/live-advisor/diagnostic-copy.ts'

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

  it('builds distinct offline sample enemy presets and sanitized clipboard diagnostic reports', () => {
    const roster = [{ championId: 81, alias: 'Ezreal', name: '伊泽瑞尔' }]
    const apPreset = buildFallbackMatchSnapshot({
      championId: 81,
      source: 'sample',
      roster,
      locale: 'zh-CN',
      useSampleEnemies: true,
      samplePreset: 'heavy-ap-cc',
    })
    const shieldPreset = buildFallbackMatchSnapshot({
      championId: 81,
      source: 'sample',
      roster,
      locale: 'zh-CN',
      useSampleEnemies: true,
      samplePreset: 'heavy-shield',
    })
    expect(apPreset.request.enemyChampions).toEqual([127, 32, 99, 63, 134])
    expect(shieldPreset.request.enemyChampions).toEqual([117, 43, 40, 223, 51])
    expect(apPreset.request.gold).toBe(1500)
    expect(shieldPreset.request.gold).toBe(1800)

    const reportText = buildSafeDiagnosticReport({
      keyStatus: {
        configured: true,
        maskedKey: 'hx_live_****9999',
        encryptionAvailable: true,
        storageMode: 'safeStorage',
        apiOrigin: 'https://data.dtodo.cn',
      },
      snapshot: apPreset,
      lastResult: {
        success: false,
        httpStatus: 503,
        errorCode: 'advisor_rate_limit_unavailable',
        error: 'advisor_rate_limit_unavailable',
      },
      samplePreset: 'heavy-ap-cc',
    })
    const parsed = JSON.parse(reportText)
    expect(parsed.samplePreset).toBe('heavy-ap-cc')
    expect(parsed.keyStatus.maskedKey).toBe('hx_live_****9999')
    expect(parsed.snapshot.request.enemyChampions).toEqual([127, 32, 99, 63, 134])
    expect(parsed.lastResult.errorCode).toBe('advisor_rate_limit_unavailable')
  })
})
