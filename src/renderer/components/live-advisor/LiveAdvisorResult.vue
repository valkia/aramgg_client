<template>
  <div class="flex flex-col gap-3">
    <!-- 敌方威胁画像 -->
    <section class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
      <div class="flex items-center justify-between gap-2 text-xs">
        <h4 class="m-0 font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.enemyProfileTitle') }}</h4>
        <span class="text-[11px] tabular-nums text-[var(--lol-muted)]">
          {{ t('liveAdvisor.damageSplit', { ad: enemyAdPercent, ap: enemyApPercent }) }}
        </span>
      </div>

      <div class="mt-1.5 flex h-1.5 overflow-hidden rounded bg-white/10">
        <div class="bg-amber-400/85" :style="{ width: `${enemyAdPercent}%` }"></div>
        <div class="bg-sky-400/85" :style="{ width: `${enemyApPercent}%` }"></div>
      </div>

      <div class="mt-2 flex flex-wrap gap-1.5 text-[10px]">
        <span
          v-for="threat in advice.matchSummary.enemyProfile.threats"
          :key="threat"
          class="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-amber-200"
        >
          {{ translateThreat(threat) }}
        </span>
        <span class="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[var(--lol-muted)]">
          {{ t('liveAdvisor.tankCount', { count: advice.matchSummary.enemyProfile.tankCount }) }}
        </span>
        <span class="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[var(--lol-muted)]">
          {{ t('liveAdvisor.healCount', { count: advice.matchSummary.enemyProfile.highHealCount }) }}
        </span>
        <span class="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[var(--lol-muted)]">
          {{ t('liveAdvisor.shieldCount', { count: advice.matchSummary.enemyProfile.heavyShieldCount }) }}
        </span>
      </div>

      <p v-if="allyGapLabels.length" class="mb-0 mt-1.5 text-[11px] text-amber-200/90">
        {{ t('liveAdvisor.allyGaps', { gaps: allyGapLabels.join(' · ') }) }}
      </p>
    </section>

    <!-- 候选海克斯局势排序：首选高光 + 备选分差对照 -->
    <section
      v-if="showAugments && topCandidate"
      class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5"
    >
      <div class="mb-2 flex items-center justify-between gap-2">
        <h4 class="m-0 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.augmentsTitle') }}</h4>
        <button
          type="button"
          class="text-[10px] text-[var(--lol-muted)] underline-offset-2 hover:text-[var(--lol-ivory)] hover:underline"
          @click="showBreakdown = !showBreakdown"
        >
          {{ showBreakdown ? t('liveAdvisor.hideBreakdown') : t('liveAdvisor.showBreakdown') }}
        </button>
      </div>

      <!-- 第 1 名首选卡片 -->
      <article class="rounded-lg border-2 border-[#c29c6d]/75 bg-[#c29c6d]/12 p-2.5">
        <div class="flex items-center gap-2">
          <img v-if="topCandidate.iconUrl" :src="getAugmentIconUrl(topCandidate.iconUrl)" :alt="topCandidate.name" class="h-8 w-8 shrink-0 rounded border border-white/20" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="rounded bg-[#c29c6d] px-1.5 py-0.5 text-[10px] font-bold text-[#101318]">
                {{ t(`liveAdvisor.verdicts.${topCandidate.verdict}`) }}
              </span>
              <strong class="truncate text-xs text-[var(--lol-ivory)]">{{ topCandidate.name }}</strong>
            </div>
            <p v-if="showBreakdown" class="m-0 mt-0.5 text-[10px] text-[var(--lol-muted)]">
              {{ t('liveAdvisor.breakdownLabel', { base: topCandidate.breakdown.baseline, syn: topCandidate.breakdown.synergyWithOwned, matchup: topCandidate.breakdown.matchupAdjustment }) }}
            </p>
          </div>
          <strong class="shrink-0 text-sm tabular-nums text-[var(--lol-gold-2)]">
            {{ t('liveAdvisor.scoreLabel', { score: topCandidate.totalScore }) }}
          </strong>
        </div>

        <p v-if="topCandidate.matchedTrios[0]" class="mb-0 mt-1.5 rounded border border-emerald-400/35 bg-emerald-500/12 px-2 py-1 text-[10px] font-medium text-emerald-200">
          {{ t('liveAdvisor.trioHit', { names: topCandidate.matchedTrios[0].augments.join(' + '), wr: topCandidate.matchedTrios[0].winRatePercent ?? '-', games: topCandidate.matchedTrios[0].games }) }}
        </p>
        <ul v-if="topCandidate.reasons.length" class="mb-0 mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--lol-text)]">
          <li v-for="(reason, idx) in topCandidate.reasons.slice(0, 2)" :key="idx">{{ reason }}</li>
        </ul>
        <p v-for="(warn, idx) in topCandidate.warnings" :key="idx" class="mb-0 mt-1 text-[10px] text-amber-300">{{ warn }}</p>
      </article>

      <!-- 备选压缩为分差对照行 -->
      <div v-if="otherCandidates.length" class="mt-2 space-y-1.5">
        <article
          v-for="cand in otherCandidates"
          :key="cand.id ?? cand.name"
          class="rounded border border-white/10 bg-white/[0.03] px-2 py-1.5"
        >
          <div class="flex items-center gap-2">
            <img v-if="cand.iconUrl" :src="getAugmentIconUrl(cand.iconUrl)" :alt="cand.name" class="h-6 w-6 shrink-0 rounded border border-white/15" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[var(--lol-muted)]">
                  {{ t(`liveAdvisor.verdicts.${cand.verdict}`) }}
                </span>
                <span class="truncate text-xs font-medium text-[var(--lol-text)]">{{ cand.name }}</span>
              </div>
            </div>
            <span class="shrink-0 text-[11px] tabular-nums text-[var(--lol-muted)]">
              {{ cand.totalScore }}
              <span class="text-amber-300/90">({{ formatDelta(cand.totalScore - topCandidate.totalScore) }})</span>
            </span>
          </div>
          <p v-if="showBreakdown" class="m-0 mt-1 text-[10px] text-[var(--lol-muted)]">
            {{ t('liveAdvisor.breakdownLabel', { base: cand.breakdown.baseline, syn: cand.breakdown.synergyWithOwned, matchup: cand.breakdown.matchupAdjustment }) }}
            <template v-if="cand.stats?.winRateGroup && cand.reasons[0]"> · {{ cand.reasons[0] }}</template>
          </p>
          <p v-if="cand.warnings[0]" class="m-0 mt-1 text-[10px] text-amber-300">{{ cand.warnings[0] }}</p>
        </article>
      </div>
    </section>

    <!-- 下一件装备与对策建议 -->
    <section
      v-if="advice.itemRecommendation?.nextItems.length"
      class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5"
    >
      <h4 class="m-0 mb-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--lol-gold-2)]">
        {{ t('liveAdvisor.itemsTitle') }}
        <span v-if="destinyPick" class="rounded bg-[#c29c6d]/20 px-1.5 py-0.5 text-[10px] text-[#ffe2a7]">
          {{ t('liveAdvisor.triggers.destiny') }}
        </span>
      </h4>
      <div class="flex flex-col gap-2">
        <article
          v-for="item in advice.itemRecommendation.nextItems"
          :key="item.id"
          class="rounded border p-2"
          :class="item.priority === 'urgent_counter'
            ? 'border-red-400/40 bg-red-500/[0.06]'
            : 'border-white/10 bg-white/[0.03]'"
        >
          <div class="flex items-center gap-2">
            <img v-if="item.iconUrl" :src="item.iconUrl" :alt="item.name" class="h-8 w-8 shrink-0 rounded border border-white/15" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <strong class="truncate text-xs text-[var(--lol-ivory)]">{{ item.name }}</strong>
                <span
                  class="rounded px-1.5 py-0.5 text-[10px]"
                  :class="item.priority === 'urgent_counter'
                    ? 'bg-red-500/20 text-red-200 font-semibold'
                    : item.priority === 'counter'
                      ? 'bg-amber-400/20 text-amber-200'
                      : 'bg-white/10 text-[var(--lol-gold-2)]'"
                >
                  {{ t(`liveAdvisor.priorities.${item.priority}`) }}
                </span>
              </div>
              <p v-if="item.priceTotal" class="m-0 text-[10px] tabular-nums text-[var(--lol-muted)]">
                {{ item.priceTotal }}g
                <template v-if="recipeCosts?.has(item.id)"> · {{ t('liveAdvisor.recipeCost', { gold: recipeCosts.get(item.id) }) }}</template>
                <template v-if="goldGap(item) !== null">
                  · {{ goldGap(item) === 0 ? t('liveAdvisor.affordableNow') : t('liveAdvisor.goldNeeded', { gold: goldGap(item) }) }}
                </template>
              </p>
            </div>
            <strong class="shrink-0 text-xs tabular-nums text-[var(--lol-gold-2)]">{{ t('liveAdvisor.scoreLabel', { score: item.score }) }}</strong>
          </div>

          <ul v-if="item.reasons.length" class="mb-0 mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--lol-text)]">
            <li v-for="(reason, idx) in item.reasons" :key="idx">{{ reason }}</li>
          </ul>

          <div
            v-if="item.componentTip?.priceTotal"
            class="mt-1.5 flex items-center gap-1.5 rounded border border-amber-400/35 bg-amber-400/12 px-2 py-1 text-[10px] font-medium text-amber-100"
          >
            <img v-if="item.componentTip.iconUrl" :src="item.componentTip.iconUrl" :alt="item.componentTip.name" class="h-5 w-5 shrink-0 rounded" />
            <span>{{ t('liveAdvisor.componentTipTitle', { name: item.componentTip.name, price: item.componentTip.priceTotal }) }}</span>
          </div>
        </article>
      </div>

      <div
        v-if="advice.itemRecommendation.bootsRecommendation"
        class="mt-2.5 flex items-center gap-2 border-t border-white/10 pt-2 text-[11px]"
      >
        <img
          v-if="advice.itemRecommendation.bootsRecommendation.iconUrl"
          :src="advice.itemRecommendation.bootsRecommendation.iconUrl"
          :alt="advice.itemRecommendation.bootsRecommendation.name"
          class="h-7 w-7 shrink-0 rounded border border-white/15"
        />
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="text-[var(--lol-muted)]">{{ t('liveAdvisor.bootsTitle') }}:</span>
            <strong class="text-[var(--lol-ivory)]">{{ advice.itemRecommendation.bootsRecommendation.name }}</strong>
            <span
              v-if="advice.itemRecommendation.bootsRecommendation.alreadyOwned"
              class="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300"
            >
              {{ t('liveAdvisor.bootsOwned') }}
            </span>
          </div>
          <p class="m-0 text-[10px] text-[var(--lol-muted)]">{{ advice.itemRecommendation.bootsRecommendation.note }}</p>
        </div>
      </div>
    </section>

    <footer class="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--lol-muted)]">
      <span>
        {{ t('liveAdvisor.quotaFooter', {
          latency: advice.meta.latencyMs,
          patch: advice.meta.publicPatch || advice.meta.gamePatch || '-',
          remaining: quota?.creditsRemaining ?? '-',
        }) }}
        <template v-if="quota?.bonusCreditsRemaining">
          · {{ t('liveAdvisor.bonusQuota', { bonus: quota.bonusCreditsRemaining }) }}
        </template>
      </span>
      <span v-if="quota?.advisorTier === 'personal_limited'">
        {{ t('liveAdvisor.tierPersonal', { m1: quota.remaining1m ?? '-', m10: quota.remaining10m ?? '-' }) }}
      </span>
      <span v-else-if="quota?.advisorTier === 'paid_unlocked'">{{ t('liveAdvisor.tierPaid') }}</span>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { getAugmentIconUrl } from '../../service/cdn'
import type { LiveAdvisorQuotaInfo, LiveAdvisorResponse } from '../../../shared/live-advisor-types.ts'

const props = defineProps<{
  advice: LiveAdvisorResponse
  quota: LiveAdvisorQuotaInfo | null
  showAugments: boolean
  destinyPick: boolean
  currentGold?: number | null
  recipeCosts?: Map<number, number>
  inventoryFull?: boolean
}>()

const { t } = useI18n()
const showBreakdown = ref(false)

const candidates = computed(() => props.advice.augmentRecommendation?.candidates ?? [])
const topCandidate = computed(() => candidates.value[0] ?? null)
const otherCandidates = computed(() => candidates.value.slice(1))
const enemyAdPercent = computed(() => Math.round((props.advice.matchSummary.enemyProfile.adShare ?? 0.5) * 100))
const enemyApPercent = computed(() => Math.round((props.advice.matchSummary.enemyProfile.apShare ?? 0.5) * 100))
const allyGapLabels = computed(() =>
  (props.advice.matchSummary.allyProfile.gaps ?? []).map((gap) => {
    const key = `liveAdvisor.gaps.${gap}`
    const translated = t(key)
    return translated === key ? gap : translated
  }),
)

function translateThreat(threat: string): string {
  const key = `liveAdvisor.threats.${threat}`
  const translated = t(key)
  return translated === key ? threat : translated
}

function formatDelta(delta: number): string {
  const rounded = Math.round(delta * 10) / 10
  return rounded > 0 ? `+${rounded}` : `${rounded}`
}

function goldGap(item: { id: number; priceTotal: number | null }): number | null {
  if (typeof props.currentGold !== 'number' || !Number.isFinite(props.currentGold)) return null
  const cost = props.recipeCosts?.get(item.id) ?? item.priceTotal
  if (props.inventoryFull && !props.recipeCosts?.has(item.id) && cost != null && props.currentGold >= cost) return null
  return cost == null ? null : Math.max(0, Math.ceil(cost - props.currentGold))
}
</script>
