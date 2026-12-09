<template>
  <details class="config-card group rounded-xl text-[#eaf0f3]" :open="preview" :data-testid="preview ? 'recap-preview' : 'last-match-recap'">
    <summary class="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-2 text-xs font-semibold">
      <ChevronRight class="h-4 w-4 shrink-0 transition-transform group-open:rotate-90" aria-hidden="true" />
      <span>{{ t(preview ? 'liveAdvisor.preview.recapTitle' : 'liveAdvisor.recap.title') }}</span>
      <span v-if="recap" class="ml-auto text-[#a2b2bc]">{{ championName }}</span>
    </summary>
    <div v-if="recap" class="grid gap-3 px-4 pb-4 text-xs">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-[#141c23] px-3 py-2 tabular-nums">
        <strong class="text-[#a6e1d6]">{{ t(recap.outcome === 'unknown' ? 'liveAdvisor.recap.resultPending' : `postGame.${recap.outcome}`) }}</strong>
        <span>{{ t('liveAdvisor.recap.kda', { kills: recap.kills ?? '–', deaths: recap.deaths ?? '–', assists: recap.assists ?? '–' }) }}</span>
        <time v-if="recap.durationSeconds !== null">{{ gameClock(recap.durationSeconds) }}</time>
        <time class="text-[#a2b2bc]">{{ endTime }}</time>
      </div>
      <section v-if="recap.decisions?.length">
        <h3 class="m-0 mb-2 font-semibold">{{ t('liveAdvisor.recap.decisions') }}</h3>
        <ol class="m-0 max-h-[420px] list-none space-y-2 overflow-y-auto p-0">
          <li v-for="(decision, index) in recap.decisions" :key="index" class="rounded-lg bg-[#141c23] px-3 py-2.5">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#a2b2bc] tabular-nums">
              <time v-if="decision.gameTimeSeconds !== null" class="font-semibold text-[#a6e1d6]">{{ gameClock(decision.gameTimeSeconds) }}</time>
              <span>{{ t(`liveAdvisor.triggers.${decision.trigger}`) }}</span>
              <span v-if="decision.gold !== null">{{ t('liveAdvisor.recap.gold', { gold: decision.gold }) }}</span>
              <span v-if="decision.killsDiff !== null">{{ t('liveAdvisor.recap.killDiff', { diff: signedNumber.format(decision.killsDiff) }) }}</span>
            </div>
            <div v-for="kind in adviceKinds" :key="kind">
              <template v-if="decision[kind]">
                <p class="m-0 mt-2 font-semibold">{{ t(`liveAdvisor.recap.${kind === 'item' ? 'advisedItem' : 'advisedAugment'}`, { name: decision[kind].name }) }}</p>
                <p v-if="decision[kind].reason" class="m-0 mt-0.5 text-pretty text-[#c0cdd4]">{{ decision[kind].reason }}</p>
              </template>
            </div>
            <p v-if="decision.pickedAugmentId !== null" class="m-0 mt-2 text-[#a6e1d6]">
              {{ t('liveAdvisor.recap.picked', { name: pickedName(decision.pickedAugmentId) }) }}
            </p>
          </li>
        </ol>
      </section>
      <section v-else-if="recap.lastAdvice?.item || recap.lastAdvice?.augment">
        <h3 class="m-0 mb-1 font-semibold">{{ t('liveAdvisor.recap.lastAdvice') }}</h3>
        <p v-if="recap.lastAdvice.item" class="m-0">{{ t('liveAdvisor.recap.advisedItem', { name: recap.lastAdvice.item }) }}</p>
        <p v-if="recap.lastAdvice.augment" class="m-0">{{ t('liveAdvisor.recap.advisedAugment', { name: recap.lastAdvice.augment }) }}</p>
      </section>
      <p v-else class="m-0 text-[#a2b2bc]">{{ t('liveAdvisor.recap.noDecisions') }}</p>
      <div v-if="!preview" class="flex items-center justify-end gap-2">
        <span v-if="deleteError" role="alert" class="text-red-300">{{ t('liveAdvisor.recap.deleteFailed') }}</span>
        <button type="button" :disabled="deleting" class="flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-[#a2b2bc] transition-colors hover:bg-red-400/10 hover:text-red-200 disabled:opacity-50"
          @click="deleteRecap">
          <Trash2 class="h-4 w-4" aria-hidden="true" />
          {{ t('liveAdvisor.recap.delete') }}
        </button>
      </div>
    </div>
    <p v-else class="m-0 border-t border-[var(--lol-border-soft)] px-4 py-3 text-xs text-[var(--lol-muted)]">
      {{ t('liveAdvisor.recap.empty') }}
    </p>
  </details>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronRight, Trash2 } from 'lucide-vue-next'
import type { LiveAdvisorRecap } from '../../shared/live-advisor-types.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'

const props = defineProps<{ preview?: boolean }>()
const { t, locale } = useI18n()
const savedRecap = ref<LiveAdvisorRecap | null>(null)
const deleting = ref(false)
const deleteError = ref(false)
const adviceKinds = ['item', 'augment'] as const
const previewEndedAt = Date.now()
const recap = computed<LiveAdvisorRecap | null>(() => props.preview ? {
  championId: 119,
  championName: t('liveAdvisor.preview.champion'),
  endedAt: previewEndedAt,
  durationSeconds: 912,
  outcome: 'victory',
  kills: 12,
  deaths: 5,
  assists: 18,
  itemIds: [3006, 6676, 3031],
  augments: [{ id: 3075, name: t('liveAdvisor.preview.augment') }],
  timeline: [],
  decisions: [
    {
      trigger: 'augments', gameTimeSeconds: 47, gold: 625, killsDiff: -1, item: null,
      augment: { name: t('liveAdvisor.preview.augment'), reason: t('liveAdvisor.preview.augmentReason') },
      pickedAugmentId: 3075,
    },
    {
      trigger: 'death', gameTimeSeconds: 175, gold: 1520, killsDiff: 2,
      item: { name: t('liveAdvisor.preview.item'), reason: t('liveAdvisor.preview.itemReason') },
      augment: null, pickedAugmentId: null,
    },
  ],
  lastAdvice: null,
} : savedRecap.value)
const championName = computed(() => recap.value?.championName || t('augment.championFallback', { id: recap.value?.championId }))
const endTime = computed(() => recap.value ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }).format(recap.value.endedAt) : '')
const signedNumber = computed(() => new Intl.NumberFormat(locale.value, { signDisplay: 'exceptZero' }))
let unsubscribe: (() => void) | undefined
let received = false

const gameClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const pickedName = (id: number) => recap.value?.augments.find(augment => augment.id === id)?.name ||
  t('matchHistory.augmentFallback', { id })

async function deleteRecap() {
  const endedAt = savedRecap.value?.endedAt
  if (endedAt == null || deleting.value) return
  deleting.value = true
  deleteError.value = false
  try {
    const result = await electronAPI.liveAdvisor.deleteRecap(endedAt)
    deleteError.value = !result.success
    if (result.success && savedRecap.value?.endedAt === endedAt) savedRecap.value = null
  } catch {
    deleteError.value = true
  } finally {
    deleting.value = false
  }
}

onMounted(() => {
  if (props.preview || !hasElectronAPI() || typeof window.electronAPI?.liveAdvisor?.getRecap !== 'function') return
  unsubscribe = electronAPI.events.on('live-advisor-recap-ready', value => { received = true; savedRecap.value = value })
  void electronAPI.liveAdvisor.getRecap().then(value => { if (!received) savedRecap.value = value }).catch(() => {})
})
onBeforeUnmount(() => unsubscribe?.())
</script>
