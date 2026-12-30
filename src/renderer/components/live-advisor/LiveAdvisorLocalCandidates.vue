<template>
  <section class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
    <!-- 有本轮候选海克斯时：显示本轮候选本地胜率 + 重随一键重算 -->
    <template v-if="candidates.length">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h4 class="m-0 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.localCandidates') }}</h4>
        <button
          v-if="staleAdvice && canReanalyze"
          type="button"
          class="rounded border border-amber-400/60 bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/30 disabled:opacity-45"
          :disabled="analyzing"
          @click="emit('reanalyze')"
        >
          {{ t('liveAdvisor.reanalyzeCandidates') }}
        </button>
      </div>
      <p v-if="staleAdvice" class="m-0 mt-1 text-[10px] text-amber-300/95">
        {{ t('liveAdvisor.candidatesChangedHint') }}
      </p>
      <ul class="m-0 mt-2 grid gap-1.5 p-0">
        <li
          v-for="(candidate, index) in candidates"
          :key="candidate.id"
          class="flex items-center gap-2 rounded px-1.5 py-1 text-xs"
          :class="index === 0 ? 'border border-[#c29c6d]/40 bg-[#c29c6d]/10' : ''"
        >
          <img v-if="candidate.row?.iconPath" :src="getAugmentIconUrl(candidate.row.iconPath)" alt="" class="h-6 w-6 shrink-0 rounded">
          <div class="min-w-0 flex-1">
            <div class="truncate">{{ candidate.row?.name || t('matchHistory.augmentFallback', { id: candidate.id }) }}</div>
            <div v-if="candidate.trio" class="text-[10px] text-[var(--lol-muted)]">{{ t('liveAdvisor.trioHit', candidate.trio) }}</div>
          </div>
          <span class="shrink-0 tabular-nums" :class="index === 0 ? 'font-semibold text-[var(--lol-gold-2)]' : 'text-[var(--lol-muted)]'">
            {{ candidate.row?.winRate == null ? t('augment.unavailable') : formatPercent(candidate.row.winRate) }}
          </span>
        </li>
      </ul>
    </template>

    <!-- 无待选海克斯时：展示白 / 金 / 棱彩各 1 个下一轮推荐海克斯 -->
    <template v-else-if="tierPicks.length && !allAugmentsOwned">
      <div class="flex items-center justify-between gap-2">
        <h4 class="m-0 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.tierPicksTitle') }}</h4>
        <span class="text-[10px] text-[var(--lol-muted)]">{{ t('liveAdvisor.tierPicksHint') }}</span>
      </div>
      <ul class="m-0 mt-2 grid gap-1.5 p-0">
        <li
          v-for="pick in tierPicks"
          :key="pick.tier"
          class="flex items-center gap-2 rounded border px-2 py-1.5 text-xs"
          :class="tierRowClass(pick.tier)"
        >
          <span class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold" :class="tierBadgeClass(pick.tier)">
            {{ t(`augment.rarities.${pick.tier}`) }}
          </span>
          <img v-if="pick.iconPath" :src="getAugmentIconUrl(pick.iconPath)" alt="" class="h-6 w-6 shrink-0 rounded">
          <span class="min-w-0 flex-1 truncate font-medium text-[var(--lol-ivory)]">{{ pick.name }}</span>
          <span v-if="pick.winRate" class="shrink-0 tabular-nums text-[11px] font-semibold text-[var(--lol-gold-2)]">
            {{ pick.winRate }}
          </span>
        </li>
      </ul>
    </template>

    <p v-else class="m-0 text-[11px] text-[var(--lol-muted)]">
      {{ allAugmentsOwned ? t('liveAdvisor.allAugmentsPicked') : t('liveAdvisor.noCandidates') }}
    </p>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { getAugmentIconUrl } from '../../service/cdn'
import { formatPercent } from '../../service/overlay-formatters.ts'
import type { TierAugmentPick } from './LiveAdvisorQuickCard.vue'

import type { sortLocalAugmentCandidates } from './tier-augment-picks.ts'

defineProps<{
  candidates: ReturnType<typeof sortLocalAugmentCandidates>
  tierPicks: TierAugmentPick[]
  allAugmentsOwned: boolean
  staleAdvice: boolean
  canReanalyze: boolean
  analyzing: boolean
}>()

const emit = defineEmits<{ reanalyze: [] }>()
const { t } = useI18n()

function tierRowClass(tier: TierAugmentPick['tier']) {
  if (tier === 'prismatic') return 'border-fuchsia-400/35 bg-fuchsia-500/10'
  if (tier === 'gold') return 'border-amber-400/35 bg-amber-400/10'
  return 'border-slate-300/25 bg-white/[0.04]'
}

function tierBadgeClass(tier: TierAugmentPick['tier']) {
  if (tier === 'prismatic') return 'bg-fuchsia-400/25 text-fuchsia-200'
  if (tier === 'gold') return 'bg-amber-400/25 text-amber-200'
  return 'bg-slate-200/20 text-slate-200'
}
</script>
