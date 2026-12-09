<template>
  <details v-if="recap" class="config-card group">
    <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 text-xs font-semibold text-[var(--lol-gold-2)]">
      <ChevronRight class="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
      <span>{{ t('liveAdvisor.recap.title') }}</span>
      <span class="ml-auto text-[var(--lol-muted)]">{{ championName }}</span>
    </summary>
    <div class="grid gap-3 border-t border-[var(--lol-border-soft)] p-4 text-xs">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        <strong>{{ t(recap.outcome === 'unknown' ? 'liveAdvisor.recap.resultPending' : `postGame.${recap.outcome}`) }}</strong>
        <span>{{ t('liveAdvisor.recap.kda', { kills: recap.kills ?? '–', deaths: recap.deaths ?? '–', assists: recap.assists ?? '–' }) }}</span>
        <time v-if="recap.durationSeconds !== null">{{ gameClock(recap.durationSeconds) }}</time>
        <time class="text-[var(--lol-muted)]">{{ endTime }}</time>
      </div>
      <section v-if="recap.augments.length">
        <h3 class="m-0 mb-1 font-semibold">{{ t('matchHistory.augments') }}</h3>
        <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
          <li v-for="augment in recap.augments" :key="augment.id" class="rounded bg-white/5 px-2 py-1">
            {{ augment.name || t('matchHistory.augmentFallback', { id: augment.id }) }}
          </li>
        </ul>
      </section>
      <section v-if="recap.itemIds.length">
        <h3 class="m-0 mb-1 font-semibold">{{ t('liveAdvisor.recap.items') }}</h3>
        <div class="flex flex-wrap gap-1">
          <img v-for="id in recap.itemIds" :key="id" :src="getItemIconUrl(id)"
            :alt="t('matchHistory.itemFallback', { id })" class="h-7 w-7 rounded border border-[var(--lol-border-soft)]">
        </div>
      </section>
      <section v-if="recap.lastAdvice?.item || recap.lastAdvice?.augment">
        <h3 class="m-0 mb-1 font-semibold">{{ t('liveAdvisor.recap.lastAdvice') }}</h3>
        <p v-if="recap.lastAdvice.item" class="m-0">{{ t('liveAdvisor.recap.advisedItem', { name: recap.lastAdvice.item }) }}</p>
        <p v-if="recap.lastAdvice.augment" class="m-0">{{ t('liveAdvisor.recap.advisedAugment', { name: recap.lastAdvice.augment }) }}</p>
      </section>
      <section v-if="recap.timeline.length">
        <h3 class="m-0 mb-1 font-semibold">{{ t('liveAdvisor.recap.timeline') }}</h3>
        <ol class="m-0 max-h-36 list-none space-y-1 overflow-y-auto p-0">
          <li v-for="(entry, index) in recap.timeline" :key="index" class="flex gap-2">
            <time class="w-10 shrink-0 tabular-nums text-[var(--lol-muted)]">{{ gameClock(entry.gameTimeSeconds) }}</time>
            <span>{{ entry.trigger === 'augments' ? t('liveAdvisor.recap.candidates', { count: entry.candidateCount }) : t(`liveAdvisor.triggers.${entry.trigger}`) }}</span>
          </li>
        </ol>
      </section>
    </div>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronRight } from 'lucide-vue-next'
import type { LiveAdvisorRecap } from '../../shared/live-advisor-types.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { getItemIconUrl } from '../service/cdn'

const { t, locale } = useI18n()
const recap = ref<LiveAdvisorRecap | null>(null)
const championName = computed(() => recap.value?.championName || t('augment.championFallback', { id: recap.value?.championId }))
const endTime = computed(() => recap.value ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }).format(recap.value.endedAt) : '')
let unsubscribe: (() => void) | undefined
let received = false

const gameClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

onMounted(() => {
  if (!hasElectronAPI() || typeof window.electronAPI?.liveAdvisor?.getRecap !== 'function') return
  unsubscribe = electronAPI.events.on('live-advisor-recap-ready', value => { received = true; recap.value = value })
  void electronAPI.liveAdvisor.getRecap().then(value => { if (!received) recap.value = value }).catch(() => {})
})
onBeforeUnmount(() => unsubscribe?.())
</script>
