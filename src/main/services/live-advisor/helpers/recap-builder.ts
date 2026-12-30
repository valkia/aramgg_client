import type {
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRecap,
  LiveAdvisorRecapDecision,
  LiveAdvisorResponse,
} from '../../../../shared/live-advisor-types.ts'
import type { PostGameSharePosterData } from '../../post-game-share.ts'
import { itemFamily } from '../../../../shared/owned-items.ts'

export interface RecapAugmentMeta {
  name: string | null
  iconUrl?: string | null
  rarity?: string | null
}

type InventorySample = { gameTimeSeconds: number; itemIds: number[] }

// Ignore an immediate undo. Keep the first confirmed observation even if the item is sold later.
export function observeRecommendedItems(
  decisions: LiveAdvisorRecapDecision[],
  previous: InventorySample | null,
  current: InventorySample,
) {
  if (!decisions.length || !previous || current.gameTimeSeconds - previous.gameTimeSeconds < 2) return
  const before = new Set(previous.itemIds.map(itemFamily))
  const after = new Set(current.itemIds.map(itemFamily))
  for (const { item, gameTimeSeconds } of decisions) {
    if (!item?.id || item.observedAtSeconds != null || gameTimeSeconds == null || previous.gameTimeSeconds <= gameTimeSeconds) continue
    const id = itemFamily(item.id)
    if (before.has(id) && after.has(id)) item.observedAtSeconds = previous.gameTimeSeconds
  }
}

export function collectAugmentMetaFromAdvice(
  data: LiveAdvisorResponse,
  cache: Map<number, RecapAugmentMeta>,
) {
  for (const cand of data.augmentRecommendation?.candidates ?? []) {
    if (typeof cand.id === 'number' && cand.id > 0 && cand.name) {
      cache.set(cand.id, {
        name: cand.name,
        iconUrl: cand.iconUrl ?? null,
        rarity: cand.rarity ?? null,
      })
    }
  }
}

export function buildDecisionFromAdvice(params: {
  trigger: LiveAdvisorRecapDecision['trigger']
  snapshot: LiveAdvisorMatchSnapshot
  data: LiveAdvisorResponse
}): LiveAdvisorRecapDecision | null {
  const { trigger, snapshot, data } = params
  const item = data.itemRecommendation?.nextItems[0]
  const augment = data.augmentRecommendation?.candidates.find(candidate => candidate.found && candidate.verdict !== 'skip')
  if (!item && !augment) return null

  return {
    trigger,
    gameTimeSeconds: snapshot.summary.gameTimeSeconds ?? null,
    gold: snapshot.summary.gold ?? null,
    killsDiff: snapshot.summary.killsDiff ?? null,
    item: item
      ? {
          ...(typeof item.id === 'number' && item.id > 0 ? { id: item.id } : {}),
          name: item.name,
          reason: item.reasons?.[0] ?? null,
        }
      : null,
    augment: augment
      ? {
          ...(typeof augment.id === 'number' && augment.id > 0 ? { id: augment.id } : {}),
          name: augment.name,
          ...(augment.iconUrl ? { iconUrl: augment.iconUrl } : {}),
          ...(augment.rarity ? { rarity: augment.rarity } : {}),
          reason: augment.reasons?.[0] ?? null,
        }
      : null,
    pickedAugmentId: null,
  }
}

export function buildMatchRecap(params: {
  snapshot: LiveAdvisorMatchSnapshot
  player: { gameTimeSeconds: number; kills: number | null; deaths: number | null; assists: number | null; itemIds: number[] }
  timeline: LiveAdvisorRecap['timeline']
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  decisions: LiveAdvisorRecapDecision[]
  enemyThreats: string[]
  enemyAdShare: number | null
  enemyApShare: number | null
  augmentMeta: Map<number, RecapAugmentMeta>
}): LiveAdvisorRecap {
  const { snapshot, player, timeline, lastAdvice, decisions, enemyThreats, enemyAdShare, enemyApShare, augmentMeta } = params
  return {
    championId: snapshot.summary.myChampionId,
    championName: snapshot.summary.myChampionName,
    endedAt: Date.now(),
    outcome: 'unknown',
    durationSeconds: player.gameTimeSeconds,
    kills: player.kills,
    deaths: player.deaths,
    assists: player.assists,
    itemIds: player.itemIds,
    augments: (snapshot.request.myAugments ?? []).map(id => {
      const meta = augmentMeta.get(id)
      return {
        id,
        name: meta?.name ?? null,
        ...(meta?.iconUrl ? { iconUrl: meta.iconUrl } : {}),
        ...(meta?.rarity ? { rarity: meta.rarity } : {}),
      }
    }),
    ...(enemyThreats.length ? { enemyThreats } : {}),
    ...(enemyAdShare != null ? { enemyAdShare } : {}),
    ...(enemyApShare != null ? { enemyApShare } : {}),
    timeline,
    lastAdvice,
    decisions: decisions.slice(),
  }
}

export interface MatchAdviceAccumulator {
  augmentMeta: Map<number, RecapAugmentMeta>
  enemyThreats: string[]
  enemyAdShare: number | null
  enemyApShare: number | null
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  decisions: LiveAdvisorRecapDecision[]
}

export function applyAdviceToMatch(params: {
  target: MatchAdviceAccumulator
  trigger: LiveAdvisorRecapDecision['trigger']
  snapshot: LiveAdvisorMatchSnapshot
  data: LiveAdvisorResponse
  selection: { pickedAugmentId: number | null; decision: LiveAdvisorRecapDecision | null } | null
}) {
  const { target, trigger, snapshot, data, selection } = params
  collectAugmentMetaFromAdvice(data, target.augmentMeta)
  const profile = data.matchSummary?.enemyProfile
  if (profile?.threats?.length) target.enemyThreats = [...profile.threats]
  if (typeof profile?.adShare === 'number') target.enemyAdShare = profile.adShare
  if (typeof profile?.apShare === 'number') target.enemyApShare = profile.apShare
  const decision = buildDecisionFromAdvice({ trigger, snapshot, data })
  target.lastAdvice = { item: decision?.item?.name ?? null, augment: decision?.augment?.name ?? null }
  if (!decision) return
  if (decision.augment && selection && snapshot.request.candidateAugments?.length) {
    decision.pickedAugmentId = selection.pickedAugmentId
    selection.decision = decision
  }
  target.decisions = [...target.decisions, decision].slice(-12)
}

export function mergeFinalStatsIntoRecap(
  recap: LiveAdvisorRecap,
  data: PostGameSharePosterData,
  augmentMeta: Map<number, RecapAugmentMeta>,
): LiveAdvisorRecap {
  const augments = data.augments.flatMap(augment => {
    const id = augment.augmentId ?? augment.id
    if (typeof id !== 'number' || id <= 0) return []
    const cached = augmentMeta.get(id)
    return [{
      id,
      name: augment.name || cached?.name || null,
      ...(cached?.iconUrl ? { iconUrl: cached.iconUrl } : {}),
      ...(cached?.rarity ? { rarity: cached.rarity } : {}),
    }]
  })
  return {
    ...recap,
    outcome: data.result,
    itemIds: data.finalItemIds ?? recap.itemIds,
    durationSeconds: data.durationSeconds ?? recap.durationSeconds,
    kills: data.stats.kills ?? recap.kills,
    deaths: data.stats.deaths ?? recap.deaths,
    assists: data.stats.assists ?? recap.assists,
    augments: augments.length ? augments : recap.augments,
  }
}
