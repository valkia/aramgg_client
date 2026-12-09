import type {
  LiveAdvisorAnalyzeResult,
  LiveAdvisorKeyStatus,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorSamplePreset,
} from '../../../shared/live-advisor-types.ts'

export interface DiagnosticCopyInput {
  keyStatus: LiveAdvisorKeyStatus
  snapshot: LiveAdvisorMatchSnapshot | null
  lastResult: LiveAdvisorAnalyzeResult | null
  samplePreset?: LiveAdvisorSamplePreset | null
}

/**
 * 组装严格脱敏的诊断 JSON 字符串，供实机测试时一键复制排障。
 * 绝不包含明文 API Key、召唤师名、Riot ID、PUUID 或 gameId。
 */
export function buildSafeDiagnosticReport(input: DiagnosticCopyInput): string {
  const { keyStatus, snapshot, lastResult, samplePreset } = input
  const data = lastResult?.data ?? null

  const payload = {
    generatedAt: new Date().toISOString(),
    keyStatus: {
      configured: keyStatus.configured,
      storageMode: keyStatus.storageMode,
      encryptionAvailable: keyStatus.encryptionAvailable,
      maskedKey: keyStatus.maskedKey,
      apiOrigin: keyStatus.apiOrigin,
    },
    ...(samplePreset && snapshot?.source === 'sample' ? { samplePreset } : {}),
    snapshot: snapshot
      ? {
          source: snapshot.source,
          locale: snapshot.locale,
          capturedAt: snapshot.capturedAt,
          summary: snapshot.summary,
          request: snapshot.request,
        }
      : null,
    lastResult: lastResult
      ? {
          success: lastResult.success,
          httpStatus: lastResult.httpStatus ?? null,
          transport: lastResult.transport ?? null,
          serverTiming: lastResult.serverTiming ?? null,
          errorCode: lastResult.errorCode ?? null,
          error: lastResult.error ?? null,
          quota: lastResult.quota ?? null,
          ...(data
            ? {
                meta: data.meta,
                champion: data.champion,
                enemyProfile: data.matchSummary.enemyProfile,
                allyProfile: data.matchSummary.allyProfile,
                augments: (data.augmentRecommendation?.candidates ?? []).map((item) => ({
                  id: item.id,
                  name: item.name,
                  verdict: item.verdict,
                  totalScore: item.totalScore,
                })),
                nextItems: (data.itemRecommendation?.nextItems ?? []).map((item) => ({
                  id: item.id,
                  name: item.name,
                  priority: item.priority,
                  score: item.score,
                  componentTipId: item.componentTip?.id ?? null,
                })),
                boots: data.itemRecommendation?.bootsRecommendation
                  ? {
                      id: data.itemRecommendation.bootsRecommendation.id,
                      name: data.itemRecommendation.bootsRecommendation.name,
                      alreadyOwned: data.itemRecommendation.bootsRecommendation.alreadyOwned,
                    }
                  : null,
              }
            : {}),
        }
      : null,
  }

  return JSON.stringify(payload, null, 2)
}
