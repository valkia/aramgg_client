import type { SupportedDataLocale } from './ipc-contract.ts'

export const MAX_LIVE_ADVISOR_OWNED_AUGMENTS = 5

export type LiveAdvisorStorageMode = 'safeStorage' | 'plain-fallback' | 'none'

export interface LiveAdvisorKeyStatus {
  configured: boolean
  maskedKey: string | null
  /** 未访问系统钥匙串时为 null。 */
  encryptionAvailable: boolean | null
  storageMode: LiveAdvisorStorageMode
  apiOrigin: string
}

export interface LiveAdvisorKeyStatusResult {
  success: boolean
  data?: LiveAdvisorKeyStatus
  error?: string
  errorCode?: LiveAdvisorErrorCode
}

export type LiveAdvisorPhase = 'early' | 'mid' | 'late'
export type LiveAdvisorAdvantage = 'ahead' | 'even' | 'behind'
export type LiveAdvisorMode = 'both' | 'augments' | 'items'
export type LiveAdvisorSnapshotSource = 'live-client' | 'champ-select' | 'fallback' | 'sample'
export type LiveAdvisorSamplePreset = 'high-heal' | 'heavy-ap-cc' | 'heavy-shield' | 'heavy-frontline'

export interface LiveAdvisorGameState {
  gameTimeSeconds?: number
  critChancePercent?: number
  abilityHaste?: number
  /** 本场开局同屏识别到的候选，品级由 API 按当期图鉴判断。 */
  openingAugmentIds?: number[]
  phase?: LiveAdvisorPhase
  advantage?: LiveAdvisorAdvantage
  killsDiff?: number
}

export interface LiveAdvisorRequestInput {
  myChampion: number
  allyChampions?: number[]
  enemyChampions?: number[]
  myAugments?: number[]
  candidateAugments?: number[]
  myItems?: number[]
  enemyKeyItems?: number[]
  gold?: number
  gameState?: LiveAdvisorGameState
  options?: {
    mode?: LiveAdvisorMode
    maxNextItems?: number
  }
}

export interface LiveAdvisorMatchSnapshot {
  source: LiveAdvisorSnapshotSource
  capturedAt: number
  locale: SupportedDataLocale
  request: LiveAdvisorRequestInput
  /** Local only. Preserve duplicate components without changing the advisor request. */
  inventory?: {
    itemIds: number[]
    alliesWithAntiHeal: number
    alliesWithThorns: number
    alliesWithShieldBreak: number
  }
  summary: {
    myChampionId: number
    myChampionName: string | null
    allyCount: number
    enemyCount: number
    myItemCount: number
    enemyItemCount: number
    myAugmentCount: number
    candidateAugmentCount: number
    gold: number | null
    gameTimeSeconds: number | null
    killsDiff: number | null
  }
}

export interface LiveAdvisorSnapshotResult {
  success: boolean
  data?: LiveAdvisorMatchSnapshot | null
  error?: string
}

export interface LiveAdvisorAnalyzeOptions {
  fallbackChampionId?: number | null
  useSampleMatch?: boolean
  samplePreset?: LiveAdvisorSamplePreset
  mode?: LiveAdvisorMode
  maxNextItems?: number
  candidateAugmentsOverride?: number[]
}

export type LiveAdvisorTrigger = 'match-start' | 'death' | 'respawn' | 'augments' | 'destiny' | 'manual'

export interface LiveAdvisorSessionUpdate {
  revision: number
  quotaResetAt: number | null
  snapshot: LiveAdvisorMatchSnapshot | null
  trigger: LiveAdvisorTrigger | null
  analyzing: boolean
  result: LiveAdvisorAnalyzeResult | null
}

export interface LiveAdvisorRecapDecision {
  trigger: 'death' | 'augments' | 'destiny' | 'manual'
  gameTimeSeconds: number | null
  gold: number | null
  killsDiff: number | null
  item: { id?: number | null; name: string; reason: string | null; observedAtSeconds?: number } | null
  augment: { id?: number | null; name: string; iconUrl?: string | null; rarity?: string | null; reason: string | null } | null
  pickedAugmentId: number | null
}

export interface LiveAdvisorRecap {
  championId: number
  championName: string | null
  endedAt: number
  durationSeconds: number | null
  outcome: 'victory' | 'defeat' | 'unknown'
  kills: number | null
  deaths: number | null
  assists: number | null
  itemIds: number[]
  augments: { id: number; name: string | null; iconUrl?: string | null; rarity?: string | null }[]
  enemyThreats?: string[]
  enemyAdShare?: number | null
  enemyApShare?: number | null
  timeline: { trigger: Exclude<LiveAdvisorTrigger, 'manual'>; gameTimeSeconds: number; candidateCount: number }[]
  lastAdvice: { item: string | null; augment: string | null } | null
  decisions?: LiveAdvisorRecapDecision[]
}

export const RECAP_LIMITS = [1, 5, 10, 20] as const
export type RecapLimit = typeof RECAP_LIMITS[number]
export interface LiveAdvisorRecapHistory {
  limit: RecapLimit
  entries: LiveAdvisorRecap[]
}

export interface LiveAdvisorQuotaInfo {
  creditsCost: number | null
  creditsUsedToday: number | null
  creditsDaily: number | null
  creditsRemaining: number | null
  bonusCreditsRemaining: number | null
  creditSource: string | null
  advisorTier: 'personal_limited' | 'paid_unlocked' | string | null
  remaining1m: number | null
  remaining10m: number | null
  retryAfterSeconds: number | null
}

export interface LiveAdvisorAugmentCandidate {
  query?: string
  found: boolean
  id: number | null
  name: string
  rarity: string | null
  iconUrl: string | null
  totalScore: number
  verdict: 'best' | 'strong' | 'situational' | 'skip' | 'unknown'
  stats: {
    rank: number | null
    tier: number | null
    winRateGroup?: 'prismatic' | 'standard' | 'overall'
    winRatePercent: number | null
    games: number | null
  } | null
  breakdown: {
    baseline: number
    synergyWithOwned: number
    matchupAdjustment: number
  }
  matchedTrios: Array<{
    augments: string[]
    winRatePercent: number | null
    games: number
  }>
  reasons: string[]
  warnings: string[]
}

export interface LiveAdvisorNextItem {
  id: number
  name: string
  iconUrl: string | null
  priceTotal: number | null
  priority: 'urgent_counter' | 'counter' | 'core' | 'situational'
  score: number
  tags: string[]
  reasons: string[]
  componentTip?: {
    id: number
    name: string
    iconUrl: string | null
    priceTotal: number | null
    reason: string
  }
}

export interface LiveAdvisorBootsRecommendation {
  id: number
  name: string
  iconUrl: string | null
  alreadyOwned: boolean
  ownedBootsId: number | null
  note: string
}

export interface LiveAdvisorResponse {
  meta: {
    locale: string
    gamePatch: string | null
    publicPatch: string | null
    dataVersion: string | null
    engineVersion: string
    confidence: 'high' | 'medium' | 'low'
    phase: LiveAdvisorPhase
    advantage: LiveAdvisorAdvantage
    latencyMs: number
    unresolvedChampions?: string[]
  }
  champion: {
    id: number
    name: string
    alias: string
    damageType: 'ad' | 'ap' | 'hybrid' | 'tank'
  }
  matchSummary: {
    enemyProfile: {
      sampleSize: number
      adShare: number
      apShare: number
      tankCount: number
      highHealCount: number
      heavyShieldCount: number
      burstThreat: 'high' | 'medium' | 'low'
      threats: string[]
    }
    allyProfile: {
      sampleSize: number
      hasFrontline: boolean
      adShare: number
      apShare: number
      gaps: string[]
    }
    matchedBuildPath: {
      tag: string
      winRatePercent: number | null
      games: number | null
      fitReason: string
    } | null
  }
  augmentRecommendation?: {
    bestId: number | null
    candidates: LiveAdvisorAugmentCandidate[]
  }
  itemRecommendation?: {
    nextItems: LiveAdvisorNextItem[]
    bootsRecommendation: LiveAdvisorBootsRecommendation | null
  }
  sourceUrl: string
}

export type LiveAdvisorErrorCode =
  | 'missing_api_key'
  | 'invalid_api_key_format'
  | 'invalid_api_key'
  | 'missing_champion'
  | 'live_match_unavailable'
  | 'analysis_in_progress'
  | 'quota_exceeded'
  | 'rate_limited'
  | 'advisor_rate_limit_unavailable'
  | 'service_unavailable'
  | 'bad_request'
  | 'network_error'
  | 'request_timeout'
  | 'upstream_error'

export interface LiveAdvisorAnalyzeResult {
  // 记录发起这次分析的原因，之后的复活等快照事件不会改变它。
  trigger?: LiveAdvisorRecapDecision['trigger']
  observationId?: string
  displayPending?: boolean
  durationMs?: number
  success: boolean
  data?: LiveAdvisorResponse
  snapshot?: LiveAdvisorMatchSnapshot
  quota?: LiveAdvisorQuotaInfo
  httpStatus?: number
  transport?: 'configured-proxy' | 'environment-settings' | 'system-network' | 'direct' | 'injected'
  serverTiming?: string | null
  errorCode?: LiveAdvisorErrorCode
  error?: string
}
