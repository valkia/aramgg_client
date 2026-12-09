import type {
  LiveAdvisorAnalyzeResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRequestInput,
} from '../../../shared/live-advisor-types.ts'
import type { LiveSnapshotDiagnostics } from './live-snapshot.ts'

export function summarizeRequestForLog(request: LiveAdvisorRequestInput) {
  return {
    myChampion: request.myChampion,
    allyChampions: request.allyChampions ?? [],
    enemyChampions: request.enemyChampions ?? [],
    myAugments: request.myAugments ?? [],
    candidateAugments: request.candidateAugments ?? [],
    myItems: request.myItems ?? [],
    enemyKeyItems: request.enemyKeyItems ?? [],
    gold: request.gold ?? null,
    gameState: request.gameState ?? null,
    options: request.options ?? null,
  }
}

export function summarizeSnapshotForLog(
  snapshot: LiveAdvisorMatchSnapshot,
  diagnostics?: LiveSnapshotDiagnostics | null,
) {
  return {
    source: snapshot.source,
    locale: snapshot.locale,
    summary: snapshot.summary,
    request: summarizeRequestForLog(snapshot.request),
    ...(diagnostics ? { diagnostics } : {}),
  }
}

export function summarizeAnalyzeResultForLog(params: {
  result: LiveAdvisorAnalyzeResult
  endpointUrl: string
  clientDurationMs: number
}) {
  const { result, endpointUrl, clientDurationMs } = params
  if (!result.success || !result.data) {
    return {
      ok: false,
      endpointUrl,
      clientDurationMs,
      transport: result.transport ?? null,
      serverTiming: result.serverTiming ?? null,
      source: result.snapshot?.source ?? null,
      httpStatus: result.httpStatus ?? null,
      errorCode: result.errorCode ?? null,
      error: result.error ?? null,
      quota: result.quota ?? null,
    }
  }

  const data = result.data
  return {
    ok: true,
    endpointUrl,
    clientDurationMs,
    transport: result.transport ?? null,
    serverLatencyMs: data.meta.latencyMs,
    networkOverheadMs: Math.max(0, clientDurationMs - data.meta.latencyMs),
    serverTiming: result.serverTiming ?? null,
    source: result.snapshot?.source ?? null,
    locale: data.meta.locale,
    dataVersion: data.meta.dataVersion,
    publicPatch: data.meta.publicPatch,
    confidence: data.meta.confidence,
    phase: data.meta.phase,
    advantage: data.meta.advantage,
    champion: {
      id: data.champion.id,
      name: data.champion.name,
      damageType: data.champion.damageType,
    },
    enemyProfile: {
      sampleSize: data.matchSummary.enemyProfile.sampleSize,
      adShare: data.matchSummary.enemyProfile.adShare,
      apShare: data.matchSummary.enemyProfile.apShare,
      tankCount: data.matchSummary.enemyProfile.tankCount,
      highHealCount: data.matchSummary.enemyProfile.highHealCount,
      heavyShieldCount: data.matchSummary.enemyProfile.heavyShieldCount,
      threats: data.matchSummary.enemyProfile.threats,
    },
    allyGaps: data.matchSummary.allyProfile.gaps,
    augments: (data.augmentRecommendation?.candidates ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      score: item.totalScore,
      verdict: item.verdict,
      found: item.found,
    })),
    nextItems: (data.itemRecommendation?.nextItems ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      score: item.score,
      priority: item.priority,
      subId: item.componentTip?.id ?? null,
    })),
    boots: data.itemRecommendation?.bootsRecommendation
      ? {
          id: data.itemRecommendation.bootsRecommendation.id,
          name: data.itemRecommendation.bootsRecommendation.name,
          alreadyOwned: data.itemRecommendation.bootsRecommendation.alreadyOwned,
        }
      : null,
    quota: result.quota ?? null,
  }
}
