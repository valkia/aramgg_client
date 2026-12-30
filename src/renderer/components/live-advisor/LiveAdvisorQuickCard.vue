<template>
  <section
    data-testid="quick-live-advice"
    class="rounded-[10px] border border-[#c29c6d]/35 bg-[#091520]/95 px-3 py-2.5 text-[11px] leading-4 text-[var(--lol-text)]"
  >
    <div class="flex items-center justify-between gap-2">
      <h3 class="m-0 flex flex-wrap items-center gap-1.5 font-semibold text-[var(--lol-gold-2)]">
        {{ t('liveAdvisor.tabLabel') }}
        <span v-if="destinyPick" class="rounded bg-[#c29c6d]/20 px-1.5 py-0.5 text-[10px] text-[#ffe2a7]">
          {{ t('liveAdvisor.triggers.destiny') }}
        </span>
      </h3>
      <span v-if="topThreat" data-online-advice class="rounded bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-200">
        {{ topThreat }}
      </span>
      <span v-else class="text-[10px] text-[var(--lol-muted)]">{{ statusText }}</span>
    </div>

    <!-- 下一件装备 + 立买过渡小件 -->
    <div v-if="nextItem" data-online-advice class="mt-2 space-y-1.5 rounded-lg border border-white/10 bg-[#060f18]/85 p-2">
      <div class="flex items-center gap-2">
        <img :src="getItemIconUrl(nextItem.id)" alt="" class="h-7 w-7 shrink-0 rounded-md border border-white/15" />
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-1.5">
            <strong class="truncate text-[var(--lol-ivory)]">{{ nextItem.name }}</strong>
            <span
              v-if="nextItem.priorityLabel"
              class="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold"
              :class="nextItem.urgent ? 'bg-red-500/20 text-red-200' : 'bg-[#c29c6d]/20 text-[var(--lol-gold-2)]'"
            >
              {{ nextItem.priorityLabel }}
            </span>
          </div>
          <p v-if="nextItem.reason" class="m-0 text-[10px] text-[var(--lol-muted)]"
            :class="destinyPick ? 'line-clamp-3' : 'line-clamp-1'">{{ nextItem.reason }}</p>
        </div>
      </div>
      <div
        v-if="nextItem.componentTip"
        class="flex items-center justify-between gap-1.5 rounded bg-amber-400/12 px-2 py-1 text-[10px] text-amber-200"
      >
        <span class="truncate">{{ t('liveAdvisor.quick.componentNow', { name: nextItem.componentTip.name }) }}</span>
        <strong class="shrink-0 tabular-nums">{{ nextItem.componentTip.price }}g</strong>
      </div>
    </div>

    <!-- 有本轮候选海克斯时：显示候选排序（首选高光） -->
    <div v-if="candidateChoices.length" :data-online-advice="showOnlineCandidates ? '' : undefined" class="mt-2">
      <div class="mb-1 flex items-center justify-between gap-2 text-[10px] text-[var(--lol-muted)]">
        <span>{{ t('liveAdvisor.quick.augments') }}</span>
        <span>{{ showOnlineCandidates || preview ? t('liveAdvisor.quick.liveScore') : t('liveAdvisor.quick.localWinRate') }}</span>
      </div>
      <ol class="m-0 list-none space-y-1 p-0">
        <li
          v-for="(choice, index) in candidateChoices"
          :key="choice.id"
          :title="choice.detail || undefined"
          class="flex items-center justify-between gap-2 rounded px-1.5 py-1"
          :class="index === 0
            ? 'border border-[#c29c6d]/55 bg-[#c29c6d]/15 font-semibold text-[var(--lol-ivory)]'
            : 'text-[var(--lol-muted)]'"
        >
          <div class="flex min-w-0 items-center gap-1.5">
            <span
              v-if="index === 0"
              class="shrink-0 rounded bg-[#c29c6d] px-1 py-0.5 text-[9px] font-bold leading-none text-[#101318]"
            >
              {{ t(`liveAdvisor.verdicts.${choice.verdict ?? 'best'}`) }}
            </span>
            <span class="truncate">{{ choice.name }}</span>
          </div>
          <span v-if="choice.metric" class="shrink-0 tabular-nums text-[var(--lol-gold-2)]">{{ choice.metric }}</span>
        </li>
      </ol>
    </div>

    <!-- 无待选海克斯时：常驻显示白 / 金 / 棱彩各 1 推荐海克斯 -->
    <div v-else-if="!destinyPick && tierPicks.length" class="mt-2">
      <div class="mb-1 flex items-center justify-between gap-2 text-[10px] text-[var(--lol-muted)]">
        <span>{{ t('liveAdvisor.tierPicksShort') }}</span>
        <span>{{ t('liveAdvisor.quick.localWinRate') }}</span>
      </div>
      <ul class="m-0 list-none space-y-1 p-0">
        <li
          v-for="pick in tierPicks"
          :key="pick.tier"
          class="flex items-center justify-between gap-1.5 rounded border px-1.5 py-1"
          :class="tierRowClass(pick.tier)"
        >
          <div class="flex min-w-0 items-center gap-1.5">
            <span class="shrink-0 rounded px-1 py-0.5 text-[9px] font-bold leading-none" :class="tierBadgeClass(pick.tier)">
              {{ t(`augment.rarities.${pick.tier}`) }}
            </span>
            <img v-if="pick.iconPath" :src="getAugmentIconUrl(pick.iconPath)" alt="" class="h-4 w-4 shrink-0 rounded-sm" />
            <span class="truncate text-[var(--lol-ivory)]">{{ pick.name }}</span>
          </div>
          <span v-if="pick.winRate" class="shrink-0 tabular-nums text-[10px] text-[var(--lol-gold-2)]">{{ pick.winRate }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { getAugmentIconUrl, getItemIconUrl } from '../../service/cdn'

export interface QuickNextItem {
  id: number
  name: string
  reason?: string | null
  priorityLabel?: string | null
  urgent?: boolean
  componentTip?: { name: string; price: number } | null
}

export interface QuickAugmentChoice {
  id: number
  name: string
  metric: string | null
  verdict?: string
  detail?: string
}

export interface TierAugmentPick {
  tier: 'silver' | 'gold' | 'prismatic'
  id: number
  name: string
  iconPath?: string
  winRate: string | null
}

defineProps<{
  statusText: string
  topThreat: string | null
  nextItem: QuickNextItem | null
  destinyPick: boolean
  candidateChoices: QuickAugmentChoice[]
  tierPicks: TierAugmentPick[]
  showOnlineCandidates: boolean
  preview?: boolean
}>()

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
