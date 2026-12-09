<template>
  <div class="flex flex-col gap-3">
    <!-- 敌我威胁画像 -->
    <section class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
      <div class="flex items-center justify-between gap-2 text-xs">
        <h4 class="m-0 font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.enemyProfileTitle') }}</h4>
        <span class="text-[11px] text-[var(--lol-muted)]">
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

    <!-- 候选海克斯排序 -->
    <section
      v-if="showAugments && advice.augmentRecommendation?.candidates.length"
      class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5"
    >
      <h4 class="m-0 mb-2 text-xs font-semibold text-[var(--lol-gold-2)]">
        {{ t('liveAdvisor.augmentsTitle') }}
      </h4>
      <div class="flex flex-col gap-2">
        <article
          v-for="cand in advice.augmentRecommendation.candidates"
          :key="cand.id ?? cand.name"
          class="rounded border p-2"
          :class="cand.verdict === 'best'
            ? 'border-[#c29c6d]/60 bg-[#c29c6d]/10'
            : 'border-white/10 bg-white/[0.03]'"
        >
          <div class="flex items-center gap-2">
            <img v-if="cand.iconUrl" :src="cand.iconUrl" :alt="cand.name" class="h-7 w-7 shrink-0 rounded border border-white/15" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <strong class="truncate text-xs text-[var(--lol-ivory)]">{{ cand.name }}</strong>
                <span class="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[var(--lol-gold-2)]">
                  {{ t(`liveAdvisor.verdicts.${cand.verdict}`) }}
                </span>
              </div>
              <p class="m-0 text-[10px] text-[var(--lol-muted)]">
                {{ t('liveAdvisor.breakdownLabel', { base: cand.breakdown.baseline, syn: cand.breakdown.synergyWithOwned, matchup: cand.breakdown.matchupAdjustment }) }}
              </p>
            </div>
            <strong class="shrink-0 text-xs text-[var(--lol-gold-2)]">
              {{ t('liveAdvisor.scoreLabel', { score: cand.totalScore }) }}
            </strong>
          </div>

          <ul v-if="cand.reasons.length" class="mb-0 mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--lol-text)]">
            <li v-for="(reason, idx) in cand.reasons" :key="idx">{{ reason }}</li>
          </ul>
          <p v-if="cand.matchedTrios[0]" class="mb-0 mt-1 text-[10px] text-emerald-300">
            {{ t('liveAdvisor.trioHit', { names: cand.matchedTrios[0].augments.join(' + '), wr: cand.matchedTrios[0].winRatePercent ?? '-', games: cand.matchedTrios[0].games }) }}
          </p>
          <p v-for="(warn, idx) in cand.warnings" :key="idx" class="mb-0 mt-1 text-[10px] text-amber-300">{{ warn }}</p>
        </article>
      </div>
    </section>

    <!-- 下一件装备与对策建议 -->
    <section
      v-if="advice.itemRecommendation?.nextItems.length"
      class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5"
    >
      <h4 class="m-0 mb-2 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.itemsTitle') }}</h4>
      <div class="flex flex-col gap-2">
        <article
          v-for="item in advice.itemRecommendation.nextItems"
          :key="item.id"
          class="rounded border border-white/10 bg-white/[0.03] p-2"
        >
          <div class="flex items-center gap-2">
            <img v-if="item.iconUrl" :src="item.iconUrl" :alt="item.name" class="h-8 w-8 shrink-0 rounded border border-white/15" />
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <strong class="truncate text-xs text-[var(--lol-ivory)]">{{ item.name }}</strong>
                <span
                  class="rounded px-1.5 py-0.5 text-[10px]"
                  :class="item.priority === 'urgent_counter'
                    ? 'bg-red-500/20 text-red-200'
                    : item.priority === 'counter'
                      ? 'bg-amber-400/20 text-amber-200'
                      : 'bg-white/10 text-[var(--lol-gold-2)]'"
                >
                  {{ t(`liveAdvisor.priorities.${item.priority}`) }}
                </span>
              </div>
              <p v-if="item.priceTotal" class="m-0 text-[10px] text-[var(--lol-muted)]">{{ item.priceTotal }}g</p>
            </div>
            <strong class="shrink-0 text-xs text-[var(--lol-gold-2)]">{{ t('liveAdvisor.scoreLabel', { score: item.score }) }}</strong>
          </div>

          <ul v-if="item.reasons.length" class="mb-0 mt-1.5 list-disc space-y-0.5 pl-4 text-[11px] text-[var(--lol-text)]">
            <li v-for="(reason, idx) in item.reasons" :key="idx">{{ reason }}</li>
          </ul>

          <div
            v-if="item.componentTip"
            class="mt-1.5 flex items-center gap-1.5 rounded border border-amber-400/30 bg-amber-400/10 px-2 py-1 text-[10px] text-amber-100"
          >
            <img v-if="item.componentTip.iconUrl" :src="item.componentTip.iconUrl" :alt="item.componentTip.name" class="h-5 w-5 shrink-0 rounded" />
            <span>{{ t('liveAdvisor.componentTipTitle', { name: item.componentTip.name, price: item.componentTip.priceTotal ?? 800 }) }}</span>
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

    <!-- 底部额度与延迟 -->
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
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LiveAdvisorQuotaInfo, LiveAdvisorResponse } from '../../../shared/live-advisor-types.ts'

const props = defineProps<{
  advice: LiveAdvisorResponse
  quota: LiveAdvisorQuotaInfo | null
  showAugments: boolean
}>()

const { t } = useI18n()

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
</script>
