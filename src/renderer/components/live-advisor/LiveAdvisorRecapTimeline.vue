<template>
  <section class="space-y-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--lol-border-soft)] bg-[#07111a]/75 px-3 py-2 text-[11px]">
      <div class="flex items-center gap-2">
        <strong class="text-[var(--lol-gold-2)]">{{ t('liveAdvisor.recap.decisions') }}</strong>
        <span v-if="stats.evaluated > 0" class="tabular-nums font-semibold" :class="stats.rate >= 65 ? 'text-emerald-300' : 'text-amber-300'">
          {{ t('liveAdvisor.recap.adoptionSummary', { adopted: stats.adopted, total: stats.evaluated, rate: stats.rate }) }}
        </span>
      </div>
      <div v-if="stats.diverged > 0" class="inline-flex items-center gap-1" role="tablist">
        <button
          type="button"
          role="tab"
          :aria-selected="filter === 'all'"
          class="rounded px-2 py-0.5 text-[10px] transition-colors"
          :class="filter === 'all' ? 'bg-[#c29c6d]/25 text-[var(--lol-gold-2)] font-semibold' : 'text-[var(--lol-muted)] hover:text-[var(--lol-ivory)]'"
          @click="filter = 'all'"
        >
          {{ t('liveAdvisor.recap.filterAll', { count: decisions.length }) }}
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="filter === 'diverged'"
          class="rounded px-2 py-0.5 text-[10px] transition-colors"
          :class="filter === 'diverged' ? 'bg-amber-400/20 text-amber-200 font-semibold' : 'text-[var(--lol-muted)] hover:text-[var(--lol-ivory)]'"
          @click="filter = 'diverged'"
        >
          {{ t('liveAdvisor.recap.filterDiverged', { count: stats.diverged }) }}
        </button>
      </div>
    </div>

    <ol class="relative m-0 ml-2 max-h-[380px] list-none space-y-2.5 overflow-y-auto border-l-2 border-[var(--lol-border-soft)] p-0 pl-3.5">
      <li
        v-for="(entry, index) in filteredEntries"
        :key="index"
        class="relative rounded-lg border px-3 py-2.5 text-xs"
        :class="entry.verdict === 'diverged'
          ? 'border-amber-400/40 bg-amber-500/5'
          : 'border-[var(--lol-border-soft)] bg-[#091520]/85'"
      >
        <span
          class="absolute -left-[20px] top-3 h-2.5 w-2.5 rounded-full border-2 border-[#0c1622]"
          :class="entry.verdict === 'adopted' ? 'bg-emerald-400' : entry.verdict === 'diverged' ? 'bg-amber-400' : 'bg-[#c29c6d]'"
          aria-hidden="true"
        ></span>

        <div class="flex flex-wrap items-center justify-between gap-1.5 text-[11px] tabular-nums">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--lol-muted)]">
            <time v-if="entry.decision.gameTimeSeconds !== null" class="font-semibold text-[var(--lol-gold-2)]">
              {{ gameClock(entry.decision.gameTimeSeconds) }}
            </time>
            <span class="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] text-[var(--lol-text)]">
              {{ t(`liveAdvisor.triggers.${entry.decision.trigger}`) }}
            </span>
            <span v-if="entry.decision.gold !== null">{{ t('liveAdvisor.recap.gold', { gold: entry.decision.gold }) }}</span>
            <span v-if="entry.decision.killsDiff !== null">{{ t('liveAdvisor.recap.killDiff', { diff: signedNumber.format(entry.decision.killsDiff) }) }}</span>
          </div>
          <span
            v-if="entry.badgeLabel"
            class="rounded-full px-2 py-0.5 text-[10px] font-semibold"
            :class="entry.verdict === 'adopted'
              ? 'bg-emerald-500/15 text-emerald-300'
              : entry.verdict === 'diverged'
                ? 'bg-amber-400/20 text-amber-200'
                : 'bg-white/10 text-[var(--lol-muted)]'"
          >
            {{ entry.badgeLabel }}
          </span>
        </div>

        <div v-if="entry.decision.augment" class="mt-2 flex items-start gap-2">
          <img
            v-if="entry.decision.augment.iconUrl"
            :src="entry.decision.augment.iconUrl"
            :alt="entry.decision.augment.name"
            class="h-7 w-7 shrink-0 rounded border border-white/15"
          />
          <div class="min-w-0 flex-1">
            <p class="m-0 font-semibold text-[var(--lol-ivory)]">
              {{ t('liveAdvisor.recap.advisedAugment', { name: entry.decision.augment.name }) }}
            </p>
            <p v-if="entry.decision.augment.reason" class="m-0 mt-0.5 text-[11px] leading-relaxed text-[var(--lol-muted)]">
              {{ entry.decision.augment.reason }}
            </p>
          </div>
        </div>

        <div v-if="entry.decision.item" class="mt-2 flex items-start gap-2">
          <img
            v-if="entry.decision.item.id"
            :src="getItemIconUrl(entry.decision.item.id)"
            :alt="entry.decision.item.name"
            class="h-7 w-7 shrink-0 rounded border border-white/15"
          />
          <div class="min-w-0 flex-1">
            <p class="m-0 font-semibold text-[var(--lol-ivory)]">
              {{ t('liveAdvisor.recap.advisedItem', { name: entry.decision.item.name }) }}
            </p>
            <p v-if="entry.decision.item.reason" class="m-0 mt-0.5 text-[11px] leading-relaxed text-[var(--lol-muted)]">
              {{ entry.decision.item.reason }}
            </p>
          </div>
        </div>

        <p
          v-if="entry.decision.pickedAugmentId !== null"
          class="m-0 mt-1.5 text-[11px]"
          :class="entry.verdict === 'adopted' ? 'text-emerald-300' : 'text-amber-200'"
        >
          {{ t('liveAdvisor.recap.picked', { name: pickedName(entry.decision.pickedAugmentId) }) }}
        </p>
      </li>
    </ol>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { LiveAdvisorRecap, LiveAdvisorRecapDecision } from '../../../shared/live-advisor-types.ts'
import { itemFamily } from '../../../shared/owned-items.ts'
import { getItemIconUrl } from '../../service/cdn'

const props = defineProps<{
  decisions: LiveAdvisorRecapDecision[]
  itemIds: number[]
  augments: LiveAdvisorRecap['augments']
}>()

const { t, locale } = useI18n()
const filter = ref<'all' | 'diverged'>('all')
const signedNumber = computed(() => new Intl.NumberFormat(locale.value, { signDisplay: 'exceptZero' }))
const gameClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const pickedName = (id: number) => props.augments.find(augment => augment.id === id)?.name || t('matchHistory.augmentFallback', { id })

const entries = computed(() => props.decisions.map(decision => {
  let verdict: 'adopted' | 'diverged' | 'neutral' = 'neutral'
  let badgeLabel = ''

  if (decision.augment && decision.pickedAugmentId !== null) {
    const advisedId = decision.augment.id
    const picked = pickedName(decision.pickedAugmentId)
    const matched = advisedId != null ? advisedId === decision.pickedAugmentId : picked === decision.augment.name
    verdict = matched ? 'adopted' : 'diverged'
    badgeLabel = matched ? t('liveAdvisor.recap.statusAdopted') : t('liveAdvisor.recap.statusSwitched', { name: picked })
  } else if (decision.item?.observedAtSeconds != null) {
    verdict = 'adopted'
    badgeLabel = t('liveAdvisor.recap.observedItem', { time: gameClock(decision.item.observedAtSeconds) })
  } else if (decision.item?.id != null && props.itemIds.length > 0) {
    const built = props.itemIds.map(itemFamily).includes(itemFamily(decision.item.id))
    verdict = built ? 'adopted' : 'diverged'
    badgeLabel = built ? t('liveAdvisor.recap.statusBuilt') : t('liveAdvisor.recap.statusNotBuilt')
  }

  return { decision, verdict, badgeLabel }
}))

const stats = computed(() => {
  const adopted = entries.value.filter(e => e.verdict === 'adopted').length
  const diverged = entries.value.filter(e => e.verdict === 'diverged').length
  const evaluated = adopted + diverged
  return {
    adopted,
    diverged,
    evaluated,
    rate: evaluated > 0 ? Math.round((adopted / evaluated) * 100) : 0,
  }
})

const filteredEntries = computed(() =>
  filter.value === 'diverged' ? entries.value.filter(e => e.verdict === 'diverged') : entries.value,
)
</script>
