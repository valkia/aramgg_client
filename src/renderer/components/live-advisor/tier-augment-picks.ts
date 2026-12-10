import type { LiveAdvisorResponse } from '../../../shared/live-advisor-types.ts'
import { formatPercent } from '../../service/overlay-formatters.ts'
import type { QuickAugmentChoice, QuickNextItem, TierAugmentPick } from './LiveAdvisorQuickCard.vue'

export type LocalAugment = {
  id?: number | string
  augmentId?: number | string
  name?: string
  iconPath?: string
  rarity?: string | number | null
  winRate?: number | null
}

function normalizeRarity(raw: LocalAugment['rarity']): TierAugmentPick['tier'] | null {
  if (raw === 0 || raw === '0' || raw === 'kSilver' || raw === 'silver' || raw === 'Silver') return 'silver'
  if (raw === 1 || raw === '1' || raw === 'kGold' || raw === 'gold' || raw === 'Gold') return 'gold'
  if (raw === 2 || raw === '2' || raw === 'kPrismatic' || raw === 'prismatic' || raw === 'Prismatic') return 'prismatic'
  return null
}

/**
 * 无待选海克斯时（如 7/11/15 级选卡前），自动从本地胜率数据中
 * 挑出白银 / 黄金 / 棱彩各 1 个未选过的最高胜率推荐海克斯。
 */
export function buildTierAugmentPicks(
  localAugments: LocalAugment[] | undefined,
  ownedAugmentIds: number[],
): TierAugmentPick[] {
  const list = localAugments ?? []
  if (!list.length) return []
  const ownedSet = new Set(ownedAugmentIds)
  const bestByTier = new Map<TierAugmentPick['tier'], { id: number; name: string; iconPath?: string; winRate: number | null }>()
  for (const row of list) {
    const tier = normalizeRarity(row.rarity)
    const id = Number(row.augmentId ?? row.id)
    if (!tier || !Number.isSafeInteger(id) || id <= 0 || ownedSet.has(id) || !row.name) continue
    const score = typeof row.winRate === 'number' && Number.isFinite(row.winRate) ? row.winRate : -1
    const prev = bestByTier.get(tier)
    if (!prev || score > (prev.winRate ?? -1)) {
      bestByTier.set(tier, { id, name: row.name, iconPath: row.iconPath, winRate: score >= 0 ? score : null })
    }
  }
  const order: TierAugmentPick['tier'][] = ['silver', 'gold', 'prismatic']
  return order.flatMap(tier => {
    const hit = bestByTier.get(tier)
    return hit
      ? [{ tier, id: hit.id, name: hit.name, iconPath: hit.iconPath, winRate: hit.winRate == null ? null : formatPercent(hit.winRate) }]
      : []
  })
}

export function sortLocalAugmentCandidates(
  localAugments: LocalAugment[] | undefined,
  candidateIds: number[],
) {
  const rows = new Map(localAugments?.map(row => [Number(row.augmentId ?? row.id), row]))
  return candidateIds
    .map(id => ({ id, row: rows.get(id) }))
    .sort((a, b) => (b.row?.winRate ?? -1) - (a.row?.winRate ?? -1))
}

export function buildCompactNextItem(
  advice: LiveAdvisorResponse | null,
  preview: boolean | undefined,
  t: (key: string) => string,
): QuickNextItem | null {
  if (preview) {
    return {
      id: 3031,
      name: t('liveAdvisor.preview.item'),
      reason: t('liveAdvisor.preview.itemReason'),
      priorityLabel: t('liveAdvisor.priorities.core'),
    }
  }
  const item = advice?.itemRecommendation?.nextItems[0]
  if (!item) return null
  return {
    id: item.id,
    name: item.name,
    reason: item.reasons?.[0] ?? null,
    priorityLabel: item.priority ? t(`liveAdvisor.priorities.${item.priority}`) : null,
    urgent: item.priority === 'urgent_counter',
    componentTip: item.componentTip ? { name: item.componentTip.name, price: item.componentTip.priceTotal ?? 800 } : null,
  }
}

export function buildCompactAugments(params: {
  advice: LiveAdvisorResponse | null
  showLiveAugmentAdvice: boolean
  localCandidates: ReturnType<typeof sortLocalAugmentCandidates>
  preview: boolean | undefined
  t: (key: string, values?: Record<string, unknown>) => string
}): QuickAugmentChoice[] {
  const { advice, showLiveAugmentAdvice, localCandidates, preview, t } = params
  if (preview) return [{ id: 3075, name: t('liveAdvisor.preview.augment'), metric: '84.2' }]
  if (showLiveAugmentAdvice) {
    return (advice?.augmentRecommendation?.candidates ?? []).filter(choice => choice.found).slice(0, 3)
      .map(choice => ({ id: choice.id ?? 0, name: choice.name, metric: typeof choice.totalScore === 'number' ? String(choice.totalScore) : null }))
  }
  return localCandidates.slice(0, 3).map(({ id, row }) => ({
    id,
    name: row?.name ?? t('matchHistory.augmentFallback', { id }),
    metric: row?.winRate == null ? null : formatPercent(row.winRate),
  }))
}
