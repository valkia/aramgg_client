<template>
  <details
    class="config-card group overflow-hidden rounded-xl text-[var(--lol-text)]"
    :open="preview || Boolean(recap)"
    :data-testid="preview ? 'recap-preview' : 'last-match-recap'"
  >
    <summary class="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-xs font-semibold">
      <ChevronRight class="h-4 w-4 shrink-0 text-[var(--lol-gold-2)] transition-transform group-open:rotate-90" aria-hidden="true" />
      <span class="text-[var(--lol-ivory)]">{{ t(preview ? 'liveAdvisor.preview.recapTitle' : history ? 'liveAdvisor.recap.history' : 'liveAdvisor.recap.title') }}</span>
      <span v-if="recap" class="ml-auto flex items-center gap-1.5 text-[11px] font-normal text-[var(--lol-muted)]">
        <span
          class="rounded px-1.5 py-0.5 text-[10px] font-semibold"
          :class="outcomeBadgeClass"
        >
          {{ t(recap.outcome === 'unknown' ? 'liveAdvisor.recap.resultPending' : `postGame.${recap.outcome}`) }}
        </span>
        <span>{{ championName }}</span>
      </span>
    </summary>

    <div v-if="history && !preview" class="space-y-2 border-t border-[var(--lol-border-soft)] px-4 py-2 text-[11px] text-[var(--lol-muted)]">
      <div class="flex flex-wrap items-center gap-2">
        <Select v-if="recap && history.entries.length > 1" :model-value="recap.endedAt" :disabled="busy" @update:model-value="selectMatch">
          <SelectTrigger class="h-8 min-w-0 flex-1 basis-48 px-2 text-xs" :aria-label="t('liveAdvisor.recap.select')">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="entry in history.entries" :key="entry.endedAt" :value="entry.endedAt" class="text-xs">
              {{ matchLabel(entry) }}
            </SelectItem>
          </SelectContent>
        </Select>
        <Select :model-value="history.limit" :disabled="busy" @update:model-value="chooseLimit">
          <SelectTrigger class="h-8 w-auto gap-1 px-2 text-xs" :aria-label="t('liveAdvisor.recap.retention')">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem v-for="n in RECAP_LIMITS" :key="n" :value="n" class="text-xs">
              {{ t('liveAdvisor.recap.keep', { count: n }) }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div v-if="history.entries.length > 1" class="flex flex-wrap items-center justify-between gap-2">
        <span>{{ t('liveAdvisor.recap.summary', historySummary) }}</span>
        <button
          type="button" data-action="clear" :disabled="busy || !!pending"
          class="rounded-lg px-2.5 py-1 text-[11px] hover:bg-red-400/10 hover:text-red-200 disabled:opacity-50"
          @click="requestChange(null)"
        >{{ t('liveAdvisor.recap.clear') }}</button>
      </div>
      <div v-if="pending" class="flex flex-wrap items-center gap-2" role="alert">
        <span>{{ t('liveAdvisor.recap.removeCount', { count: pending.expected.length - (pending.limit ?? 0) }) }}</span>
        <button type="button" data-action="cancel" :disabled="busy" @click="pending = null">{{ t('common.cancel') }}</button>
        <button type="button" data-action="confirm" :disabled="busy" class="text-red-300" @click="confirmChange">
          {{ t('liveAdvisor.recap.confirm') }}
        </button>
      </div>
    </div>
    <p v-if="historyError" class="m-0 px-4 py-2 text-xs text-red-300" role="alert">{{ t('liveAdvisor.recap.historyError') }}</p>
    <div v-if="recap" class="space-y-3 border-t border-[var(--lol-border-soft)] px-4 pb-4 pt-3 text-xs">
      <!-- 顶部战绩头：英雄头像 + 胜负色带 + KDA + 敌方威胁画像 -->
      <section class="relative overflow-hidden rounded-lg border border-[var(--lol-border-soft)] bg-[#091520]/90 p-3 pl-4">
        <span class="absolute inset-y-0 left-0 w-1" :class="outcomeBarClass" aria-hidden="true"></span>
        <div class="flex items-start gap-3">
          <div class="relative shrink-0">
            <img
              :src="getChampionSquareIconUrl(recap.championId)"
              :alt="championName"
              class="h-11 w-11 rounded-lg border border-white/15 object-cover"
            />
            <span
              class="absolute -bottom-1 -right-1 rounded px-1 py-0.5 text-[9px] font-bold leading-none"
              :class="outcomeSolidClass"
            >
              {{ t(recap.outcome === 'unknown' ? 'liveAdvisor.recap.resultPending' : `postGame.${recap.outcome}`) }}
            </span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <strong class="text-sm text-[var(--lol-ivory)]">{{ championName }}</strong>
              <time v-if="recap.durationSeconds !== null" class="text-[11px] tabular-nums text-[var(--lol-muted)]">
                {{ gameClock(recap.durationSeconds) }}
              </time>
              <time class="text-[11px] text-[var(--lol-muted)]">{{ endTime }}</time>
            </div>
            <div class="mt-1 flex flex-wrap items-center gap-2 tabular-nums">
              <span class="text-xs font-semibold text-[var(--lol-ivory)]">
                {{ t('liveAdvisor.recap.kda', { kills: recap.kills ?? '–', deaths: recap.deaths ?? '–', assists: recap.assists ?? '–' }) }}
              </span>
              <span v-if="kdaRatio" class="rounded bg-[#c29c6d]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[var(--lol-gold-2)]">
                {{ kdaRatio }} KDA
              </span>
            </div>
          </div>
        </div>

        <div v-if="recap.enemyThreats?.length" class="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span class="text-[var(--lol-muted)]">{{ t('liveAdvisor.recap.enemyThreatsLabel') }}</span>
          <span
            v-for="threat in recap.enemyThreats.slice(0, 4)"
            :key="threat"
            class="rounded border border-amber-400/35 bg-amber-400/10 px-1.5 py-0.5 text-amber-200"
          >
            {{ translateThreat(threat) }}
          </span>
        </div>
      </section>

      <!-- 最终构筑快照：6 格出装图标 + 本局已选海克斯（最多 5 个） -->
      <section
        v-if="finalItems.length || recap.augments.length"
        class="space-y-2.5 rounded-lg border border-[var(--lol-border-soft)] bg-[#07111a]/75 p-2.5"
      >
        <div v-if="finalItems.length" class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] text-[var(--lol-muted)]">
            <span class="font-semibold text-[var(--lol-text)]">{{ t('liveAdvisor.recap.finalItems') }}</span>
            <span v-if="advisedItemIds.size > 0" class="text-[10px] text-emerald-300">{{ t('liveAdvisor.recap.advisedItemBadge') }}</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <div
              v-for="(itemId, slot) in finalItems"
              :key="slot"
              class="relative h-8 w-8 rounded-md border"
              :class="advisedItemIds.has(itemId) ? 'border-emerald-400/70' : 'border-white/15'"
            >
              <img :src="getItemIconUrl(itemId)" alt="" class="h-full w-full rounded-[5px] object-cover" />
              <span
                v-if="advisedItemIds.has(itemId)"
                class="absolute -right-1 -top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500 text-[9px] font-bold text-[#06130d]"
                aria-hidden="true"
              >✓</span>
            </div>
          </div>
        </div>

        <div v-if="recap.augments.length" class="space-y-1.5">
          <div class="text-[11px] font-semibold text-[var(--lol-text)]">
            {{ t('liveAdvisor.recap.finalAugments', { count: recap.augments.length }) }}
          </div>
          <div class="flex flex-wrap gap-1.5">
            <span
              v-for="(augment, index) in recap.augments"
              :key="augment.id"
              class="inline-flex items-center gap-1 rounded-md border border-[#c29c6d]/35 bg-[#c29c6d]/10 px-2 py-0.5 text-[11px] text-[var(--lol-ivory)]"
            >
              <img v-if="augment.iconUrl" :src="augment.iconUrl" alt="" class="h-4 w-4 rounded-sm" />
              <span class="text-[10px] text-[var(--lol-gold-2)]">#{{ index + 1 }}</span>
              <span>{{ augment.name || t('matchHistory.augmentFallback', { id: augment.id }) }}</span>
            </span>
          </div>
        </div>
      </section>

      <!-- 关键决策时间轴 -->
      <LiveAdvisorRecapTimeline
        v-if="recap.decisions?.length"
        :key="recap.endedAt"
        :decisions="recap.decisions"
        :item-ids="recap.itemIds"
        :augments="recap.augments"
      />
      <section v-else-if="recap.lastAdvice?.item || recap.lastAdvice?.augment" class="rounded-lg border border-[var(--lol-border-soft)] bg-[#091520]/80 px-3 py-2">
        <h3 class="m-0 mb-1 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.recap.lastAdvice') }}</h3>
        <p v-if="recap.lastAdvice.item" class="m-0">{{ t('liveAdvisor.recap.advisedItem', { name: recap.lastAdvice.item }) }}</p>
        <p v-if="recap.lastAdvice.augment" class="m-0">{{ t('liveAdvisor.recap.advisedAugment', { name: recap.lastAdvice.augment }) }}</p>
      </section>
      <p v-else class="m-0 text-[11px] text-[var(--lol-muted)]">{{ t('liveAdvisor.recap.noDecisions') }}</p>

      <div v-if="!preview" class="flex items-center justify-end gap-2">
        <button
          type="button"
          data-action="delete"
          :disabled="busy || !!pending"
          class="flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[11px] text-[var(--lol-muted)] transition-colors hover:bg-red-400/10 hover:text-red-200 disabled:opacity-50"
          @click="deleteRecap"
        >
          <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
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
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChevronRight, Trash2 } from 'lucide-vue-next'
import { RECAP_LIMITS, type LiveAdvisorRecap, type LiveAdvisorRecapHistory, type RecapLimit } from '../../shared/live-advisor-types.ts'
import { itemFamily } from '../../shared/owned-items.ts'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from './ui/select/index.js'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { getChampionSquareIconUrl, getItemIconUrl } from '../service/cdn'
import LiveAdvisorRecapTimeline from './live-advisor/LiveAdvisorRecapTimeline.vue'

const props = defineProps<{ preview?: boolean }>()
const { t, locale } = useI18n()
const savedRecap = ref<LiveAdvisorRecap | null>(null)
const history = ref<LiveAdvisorRecapHistory | null>(null)
const selected = ref<number | null>(null)
const busy = ref(false)
const historyError = ref(false)
// The confirmation snapshot crosses contextBridge and must stay structured-cloneable.
const pending = shallowRef<{ limit: RecapLimit | null; expected: number[] } | null>(null)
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
  itemIds: [3006, 6676, 3033, 3031, 3072, 3094],
  augments: [
    { id: 3075, name: t('liveAdvisor.preview.augment') },
    { id: 3048, name: t('liveAdvisor.preview.augmentSecond') },
  ],
  enemyThreats: ['high_heal', 'heavy_frontline'],
  timeline: [],
  decisions: [
    {
      trigger: 'augments', gameTimeSeconds: 47, gold: 625, killsDiff: -1, item: null,
      augment: { id: 3075, name: t('liveAdvisor.preview.augment'), reason: t('liveAdvisor.preview.augmentReason') },
      pickedAugmentId: 3075,
    },
    {
      trigger: 'death', gameTimeSeconds: 175, gold: 1520, killsDiff: 2,
      item: { id: 3031, name: t('liveAdvisor.preview.item'), reason: t('liveAdvisor.preview.itemReason') },
      augment: null, pickedAugmentId: null,
    },
  ],
  lastAdvice: null,
} : history.value?.entries.find(entry => entry.endedAt === selected.value) ?? history.value?.entries[0] ?? savedRecap.value)

const historySummary = computed(() => {
  const entries = history.value?.entries ?? []
  return {
    count: entries.length,
    wins: entries.filter(r => r.outcome === 'victory').length,
    losses: entries.filter(r => r.outcome === 'defeat').length,
    decisions: entries.reduce((sum, r) => sum + (r.decisions?.length ?? 0), 0),
  }
})
function matchLabel(entry: LiveAdvisorRecap) {
  const name = entry.championName || t('augment.championFallback', { id: entry.championId })
  const outcome = entry.outcome === 'unknown' ? t('liveAdvisor.recap.resultPending') : t(`postGame.${entry.outcome}`)
  return [dateFormat.value.format(entry.endedAt), name, outcome].join(' · ')
}

const championName = computed(() => recap.value?.championName || t('augment.championFallback', { id: recap.value?.championId }))
const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }))
const endTime = computed(() => recap.value ? dateFormat.value.format(recap.value.endedAt) : '')
const finalItems = computed(() => (recap.value?.itemIds ?? []).filter(id =>
  Number.isSafeInteger(id) && id > 0 && ![2052, 220013, 3340, 3363, 3364].includes(id)).slice(0, 6))
const advisedItemIds = computed(() => {
  const families = new Set((recap.value?.decisions ?? []).flatMap(d => d.item?.id ? [itemFamily(d.item.id)] : []))
  return new Set(finalItems.value.filter(id => families.has(itemFamily(id))))
})
const kdaRatio = computed(() => {
  const r = recap.value
  if (!r || r.kills == null || r.deaths == null || r.assists == null) return ''
  return ((r.kills + r.assists) / Math.max(1, r.deaths)).toFixed(1)
})
const outcomeBarClass = computed(() =>
  recap.value?.outcome === 'victory' ? 'bg-emerald-400' : recap.value?.outcome === 'defeat' ? 'bg-red-400' : 'bg-[#c29c6d]',
)
const outcomeBadgeClass = computed(() =>
  recap.value?.outcome === 'victory'
    ? 'bg-emerald-500/15 text-emerald-300'
    : recap.value?.outcome === 'defeat'
      ? 'bg-red-500/15 text-red-300'
      : 'bg-[#c29c6d]/15 text-[var(--lol-gold-2)]',
)
const outcomeSolidClass = computed(() =>
  recap.value?.outcome === 'victory'
    ? 'bg-emerald-500 text-[#051a11]'
    : recap.value?.outcome === 'defeat'
      ? 'bg-red-500 text-white'
      : 'bg-[#c29c6d] text-[#101318]',
)

const gameClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
const translateThreat = (threat: string) => {
  const key = `liveAdvisor.threats.${threat}`
  const text = t(key)
  return text === key ? threat : text
}

let unsubscribe: (() => void) | undefined
let revision = 0

async function reload() {
  const request = ++revision
  try {
    if (!window.electronAPI?.liveAdvisor?.getRecapHistory) {
      const value = await electronAPI.liveAdvisor.getRecap()
      if (revision === request) savedRecap.value = value
      return
    }
    const next = await electronAPI.liveAdvisor.getRecapHistory()
    if (revision !== request) return
    history.value = next
    if (!next.entries.some(entry => entry.endedAt === selected.value)) selected.value = null
    if (pending.value?.expected.join() !== next.entries.map(entry => entry.endedAt).join()) pending.value = null
  } catch {
    if (request === revision) historyError.value = true
  }
}

function selectMatch(value: unknown) {
  const entries = history.value?.entries
  if (typeof value !== 'number' || !entries?.some(entry => entry.endedAt === value)) return
  selected.value = entries[0].endedAt === value ? null : value
  pending.value = null
}

function chooseLimit(value: unknown) {
  const limit = RECAP_LIMITS.find(n => n === value)
  if (limit && limit !== history.value?.limit) requestChange(limit)
}

function requestChange(limit: RecapLimit | null) {
  if (busy.value || !history.value) return
  const expected = history.value.entries.map(entry => entry.endedAt)
  pending.value = { limit, expected }
  if (limit && limit >= expected.length) void confirmChange()
}

function confirmChange() {
  if (!pending.value) return
  const { limit, expected } = pending.value
  pending.value = null
  return mutate(() => limit == null ? electronAPI.liveAdvisor.clearRecaps(expected) : electronAPI.liveAdvisor.setRecapLimit(limit, expected))
}

function deleteRecap() {
  const endedAt = recap.value?.endedAt
  if (endedAt != null) return mutate(() => electronAPI.liveAdvisor.deleteRecap(endedAt))
}

async function mutate(action: () => Promise<{ success: boolean }>) {
  if (busy.value) return
  busy.value = true
  historyError.value = false
  const before = revision
  try {
    const result = await action()
    historyError.value = !result.success
    if (history.value && before === revision) await reload()
    if (!history.value && result.success && before === revision) savedRecap.value = null
  } catch {
    historyError.value = true
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (props.preview || !hasElectronAPI() || typeof window.electronAPI?.liveAdvisor?.getRecap !== 'function') return
  unsubscribe = electronAPI.events.on('live-advisor-recap-ready', value => {
    if (window.electronAPI?.liveAdvisor?.getRecapHistory) void reload()
    else { revision++; savedRecap.value = value }
  })
  void reload()
})
onBeforeUnmount(() => { revision++; unsubscribe?.() })
</script>
