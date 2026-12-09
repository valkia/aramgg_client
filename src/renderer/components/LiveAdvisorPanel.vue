<template>
  <section v-if="compact" data-testid="quick-live-advice"
    class="rounded-[10px] bg-[#141c23]/95 px-3 py-2.5 text-[11px] leading-4 text-[#eaf0f3]">
    <div class="flex items-center justify-between gap-2">
      <h3 class="m-0 font-semibold text-[#a6e1d6]">{{ t('liveAdvisor.tabLabel') }}</h3>
      <span class="text-[#a2b2bc]">{{ compactStatus }}</span>
    </div>
    <div v-if="compactItem" class="mt-2 flex items-center gap-2">
      <img :src="getItemIconUrl(compactItem.id)" alt="" class="h-7 w-7 shrink-0 rounded-md outline outline-1 outline-white/10" />
      <div class="min-w-0">
        <div class="flex flex-wrap gap-x-2">
          <span class="text-[#a2b2bc]">{{ t('liveAdvisor.quick.nextItem') }}</span>
          <strong>{{ compactItem.name }}</strong>
        </div>
        <p v-if="compactItem.reason" class="m-0 line-clamp-2 text-[#c0cdd4]">{{ compactItem.reason }}</p>
      </div>
    </div>
    <div v-if="compactAugments.length" class="mt-2">
      <div class="mb-1 flex items-center justify-between gap-2 text-[#a2b2bc]">
        <span>{{ t('liveAdvisor.quick.augments') }}</span>
        <span v-if="!showLiveAugmentAdvice && !preview">{{ t('liveAdvisor.quick.localWinRate') }}</span>
      </div>
      <ol class="m-0 list-none space-y-0.5 p-0">
        <li v-for="(choice, index) in compactAugments" :key="choice.id"
          class="flex items-baseline justify-between gap-2 px-1.5 py-0.5"
          :class="{ 'rounded bg-[#a6e1d6]/10 font-semibold text-[#d8f2ec]': index === 0 }">
          <span class="min-w-0 truncate">{{ choice.name }}</span>
          <span v-if="choice.winRate" class="shrink-0 tabular-nums text-[#a6e1d6]">{{ choice.winRate }}</span>
        </li>
      </ol>
    </div>
  </section>
  <div v-else class="flex flex-col gap-3 text-[var(--lol-text)]">
    <section
      v-if="keyChecked && !keyStatus.configured"
      class="rounded border border-[var(--lol-border-soft)] bg-[#07111a]/75 p-3"
    >
      <div class="flex items-center gap-2 text-xs font-semibold text-[var(--lol-gold-2)]">
        <KeyRound class="h-4 w-4 shrink-0" />
        <span>{{ t('liveAdvisor.needKeyTitle') }}</span>
      </div>
      <p class="mt-1.5 text-[11px] leading-relaxed text-[var(--lol-muted)]">
        {{ t('liveAdvisor.needKeyDescription') }}
      </p>
      <button
        type="button"
        class="mt-2 inline-flex items-center gap-1.5 rounded border border-[var(--lol-border)] bg-[#c29c6d]/15 px-2.5 py-1 text-[11px] text-[var(--lol-gold-2)] hover:bg-[#c29c6d]/25"
        @click="openDeveloperPortal"
      >
        <ExternalLink class="h-3.5 w-3.5" />
        <span>{{ t('liveAdvisor.openPortal') }}</span>
      </button>
    </section>

    <LiveAdvisorControls
      :snapshot="snapshot"
      :trigger="trigger"
      :loading-snapshot="loadingSnapshot"
      :analyzing="analyzing"
      :key-configured="keyStatus.configured"
      :can-copy-diagnostics="Boolean(snapshot || lastResult)"
      :copied-diagnostics="copiedDiagnostics"
      :selected-preset="selectedPreset"
      :error-message="errorMessage"
      @copy="copyDiagnostics"
      @refresh="refreshSnapshot"
      @analyze="runAnalyze"
      @select-preset="(preset) => { selectedPreset = preset }"
    />

    <LiveAdvisorLocalCandidates
      v-if="snapshot?.source === 'live-client' && !showLiveAugmentAdvice"
      :candidates="localCandidates"
      :stale-advice="hasStaleAugmentAdvice"
      :can-reanalyze="keyStatus.configured"
      :analyzing="analyzing"
      @reanalyze="runAnalyze(false)"
    />
    <LiveAdvisorResult v-if="advice" :advice="advice" :quota="quota" :show-augments="showLiveAugmentAdvice" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ExternalLink, KeyRound } from 'lucide-vue-next'
import type {
  LiveAdvisorAnalyzeResult,
  LiveAdvisorErrorCode,
  LiveAdvisorKeyStatus,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorQuotaInfo,
  LiveAdvisorResponse,
  LiveAdvisorSamplePreset,
  LiveAdvisorSessionUpdate,
  LiveAdvisorTrigger,
} from '../../shared/live-advisor-types.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { getItemIconUrl } from '../service/cdn'
import { formatPercent } from '../service/overlay-formatters.ts'
import { buildSafeDiagnosticReport } from './live-advisor/diagnostic-copy.ts'
import LiveAdvisorControls from './live-advisor/LiveAdvisorControls.vue'
import LiveAdvisorLocalCandidates from './live-advisor/LiveAdvisorLocalCandidates.vue'
import LiveAdvisorResult from './live-advisor/LiveAdvisorResult.vue'

type LocalAugment = { id?: number | string; augmentId?: number | string; name?: string; iconPath?: string; winRate?: number | null }
const props = defineProps<{ championId?: number | null; localAugments?: LocalAugment[]; compact?: boolean; preview?: boolean }>()
const { t, locale } = useI18n()

const keyChecked = ref(false)
const keyStatus = ref<LiveAdvisorKeyStatus>({
  configured: false,
  maskedKey: null,
  encryptionAvailable: false,
  storageMode: 'none',
  apiOrigin: 'https://data.dtodo.cn',
})
const snapshot = ref<LiveAdvisorMatchSnapshot | null>(null)
const loadingSnapshot = ref(false)
const manualAnalyzing = ref(false)
const sessionAnalyzing = ref(false)
const analyzing = computed(() => manualAnalyzing.value || sessionAnalyzing.value)
const trigger = ref<LiveAdvisorTrigger | null>(null)
const advice = ref<LiveAdvisorResponse | null>(null)
const adviceSnapshot = ref<LiveAdvisorMatchSnapshot | null>(null)
const quota = ref<LiveAdvisorQuotaInfo | null>(null)
const lastResult = ref<LiveAdvisorAnalyzeResult | null>(null)
const selectedPreset = ref<LiveAdvisorSamplePreset>('high-heal')
const copiedDiagnostics = ref(false)
const errorMessage = ref('')
const unsubscribe: (() => void)[] = []
let sessionRevision = -1

const candidateIds = computed(() => snapshot.value?.request?.candidateAugments ?? [])
const localCandidates = computed(() => {
  const rows = new Map(props.localAugments?.map(row => [Number(row.augmentId ?? row.id), row]))
  return candidateIds.value.map(id => ({ id, row: rows.get(id) }))
    .sort((a, b) => (b.row?.winRate ?? -1) - (a.row?.winRate ?? -1))
})
const showLiveAugmentAdvice = computed(() => {
  if (!advice.value?.augmentRecommendation?.candidates.length) return false
  if (snapshot.value?.source !== 'live-client') return true
  return adviceSnapshot.value?.source === 'live-client' &&
    adviceSnapshot.value.request.candidateAugments?.join(',') === candidateIds.value.join(',')
})
const hasStaleAugmentAdvice = computed(() =>
  snapshot.value?.source === 'live-client' &&
  candidateIds.value.length > 0 &&
  Boolean(advice.value?.augmentRecommendation?.candidates.length) &&
  !showLiveAugmentAdvice.value,
)

const compactStatus = computed(() => {
  if (props.preview) return t('liveAdvisor.quick.preview')
  if (analyzing.value) return t('liveAdvisor.analyzing')
  if (!keyStatus.value.configured) return t('liveAdvisor.quick.noKey')
  if (errorMessage.value) return t('liveAdvisor.quick.unavailable')
  const seconds = adviceSnapshot.value?.summary.gameTimeSeconds
  if (seconds != null) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return t('liveAdvisor.quick.waiting')
})
const compactItem = computed(() => {
  if (props.preview) return { id: 3031, name: t('liveAdvisor.preview.item'), reason: t('liveAdvisor.preview.itemReason') }
  const item = advice.value?.itemRecommendation?.nextItems[0]
  return item ? { id: item.id, name: item.name, reason: item.reasons?.[0] } : null
})
const compactAugments = computed(() => {
  if (props.preview) return [
    { id: 3075, name: t('liveAdvisor.preview.augment'), winRate: null },
  ]
  if (showLiveAugmentAdvice.value) {
    return (advice.value?.augmentRecommendation?.candidates ?? []).filter(choice => choice.found).slice(0, 3)
      .map(choice => ({ id: choice.id, name: choice.name, winRate: null }))
  }
  return localCandidates.value.slice(0, 3).map(({ id, row }) => ({
    id, name: row?.name ?? t('matchHistory.augmentFallback', { id }),
    winRate: row?.winRate == null ? null : formatPercent(row.winRate),
  }))
})

function formatError(code?: LiveAdvisorErrorCode, retryAfter?: number | null, fallback?: string): string {
  if (code === 'rate_limited') return t('liveAdvisor.errors.rate_limited', { seconds: retryAfter ?? 30 })
  if (code) return t(`liveAdvisor.errors.${code}`)
  return fallback || t('common.unknownError')
}

function hasLiveAdvisorApi(): boolean {
  return hasElectronAPI() && Boolean(window.electronAPI?.liveAdvisor)
}

async function loadInitialState() {
  const statusRes = await electronAPI.liveAdvisor.getKeyStatus()
  if (!keyChecked.value && statusRes.success && statusRes.data) keyStatus.value = statusRes.data
  keyChecked.value = true
  if (!props.compact && !snapshot.value) await refreshSnapshot()
}

function updateSnapshot(next: LiveAdvisorMatchSnapshot | null | undefined) {
  if (!next) return
  if (snapshot.value?.source === 'live-client' && snapshot.value.capturedAt > next.capturedAt) return
  snapshot.value = next
}

async function refreshSnapshot() {
  if (!hasLiveAdvisorApi()) return
  loadingSnapshot.value = true
  try {
    const res = await electronAPI.liveAdvisor.getMatchSnapshot({ fallbackChampionId: props.championId ?? null })
    if (res.success) updateSnapshot(res.data)
  } finally {
    loadingSnapshot.value = false
  }
}

function applyResult(result: LiveAdvisorAnalyzeResult) {
  lastResult.value = result
  if (result.quota) quota.value = result.quota
  if (result.success && result.data) {
    advice.value = result.data
    adviceSnapshot.value = result.snapshot ?? null
    errorMessage.value = ''
  } else {
    errorMessage.value = formatError(result.errorCode, result.quota?.retryAfterSeconds, result.error)
  }
}

function applySession(state: LiveAdvisorSessionUpdate) {
  if (state.revision <= sessionRevision) return
  sessionRevision = state.revision
  if (state.snapshot && props.championId && state.snapshot.summary.myChampionId !== props.championId) return
  if (!state.snapshot && snapshot.value?.source === 'live-client') {
    snapshot.value = null
    advice.value = null
    adviceSnapshot.value = null
    lastResult.value = null
    errorMessage.value = ''
  }
  if (state.analyzing && !sessionAnalyzing.value) errorMessage.value = ''
  sessionAnalyzing.value = state.analyzing
  trigger.value = state.trigger
  updateSnapshot(state.snapshot)
  if (state.result) applyResult(state.result)
}

function logUiInfo(event: string, payload: Record<string, unknown>) {
  if (!hasElectronAPI() || !window.electronAPI?.diagnostics?.logRendererInfo) return
  try {
    electronAPI.diagnostics.logRendererInfo({ type: 'live-advisor-ui', message: event, details: payload })
  } catch (error) {
    console.warn('Failed to send live advisor diagnostic log:', error)
  }
}

async function copyDiagnostics() {
  const text = buildSafeDiagnosticReport({
    keyStatus: keyStatus.value,
    snapshot: snapshot.value,
    lastResult: lastResult.value,
    samplePreset: selectedPreset.value,
  })
  try {
    await navigator.clipboard.writeText(text)
    copiedDiagnostics.value = true
    logUiInfo('diagnostic-copied', { source: snapshot.value?.source ?? null, hasResult: Boolean(lastResult.value) })
    setTimeout(() => { copiedDiagnostics.value = false }, 2000)
  } catch (error) {
    logUiInfo('diagnostic-copy-failed', { message: error instanceof Error ? error.message : String(error) })
  }
}

async function runAnalyze(useSampleMatch: boolean) {
  if (!hasLiveAdvisorApi() || analyzing.value) return
  const startedInGame = snapshot.value?.source === 'live-client'
  const startedRevision = sessionRevision
  manualAnalyzing.value = true
  errorMessage.value = ''
  logUiInfo('analyze-clicked', {
    useSampleMatch,
    samplePreset: useSampleMatch ? selectedPreset.value : null,
    championId: props.championId ?? null,
    snapshotSource: snapshot.value?.source ?? null,
  })
  try {
    const res = await electronAPI.liveAdvisor.analyze({
      fallbackChampionId: props.championId ?? null,
      useSampleMatch,
      ...(useSampleMatch ? { samplePreset: selectedPreset.value } : {}),
    })
    if (startedInGame && sessionRevision > startedRevision && !snapshot.value) return
    updateSnapshot(res.snapshot)
    applyResult(res)
    if (!res.success || !res.data) {
      logUiInfo('analyze-error-shown', { errorCode: res.errorCode ?? null, httpStatus: res.httpStatus ?? null })
      return
    }
    logUiInfo('analyze-result-rendered', {
      championId: res.data.champion.id,
      augments: res.data.augmentRecommendation?.candidates.length ?? 0,
      items: res.data.itemRecommendation?.nextItems.length ?? 0,
      latencyMs: res.data.meta.latencyMs,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    lastResult.value = { success: false, error: message }
    errorMessage.value = t('liveAdvisor.analysisFailed')
    logUiInfo('analyze-exception', { message })
  } finally {
    manualAnalyzing.value = false
  }
}

function openDeveloperPortal() {
  if (!hasElectronAPI()) return
  const portalLocale = locale.value === 'en-US' ? 'en' : locale.value
  void electronAPI.shell.openExternal(`${keyStatus.value.apiOrigin}/developer.html?locale=${portalLocale}`)
}

watch(
  () => props.championId,
  () => {
    advice.value = null
    adviceSnapshot.value = null
    lastResult.value = null
    errorMessage.value = ''
    if (!props.compact) void refreshSnapshot()
  },
)

onMounted(() => {
  if (props.preview || !hasLiveAdvisorApi()) return
  unsubscribe.push(electronAPI.events.on('live-advisor-key-status-changed', (status) => {
    keyStatus.value = status
    keyChecked.value = true
    const errorCode = lastResult.value?.errorCode
    if (errorCode === 'missing_api_key' || errorCode === 'invalid_api_key') errorMessage.value = ''
  }))
  if (typeof window.electronAPI?.liveAdvisor?.getSession === 'function') {
    unsubscribe.push(electronAPI.events.on('live-advisor-session-changed', applySession))
    void electronAPI.liveAdvisor.getSession().then(applySession).catch(() => {})
  }
  void loadInitialState().catch(() => { errorMessage.value = t('liveAdvisor.analysisFailed') })
})

onBeforeUnmount(() => unsubscribe.splice(0).forEach(stop => stop()))
</script>
