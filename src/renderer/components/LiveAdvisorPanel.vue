<template>
  <LiveAdvisorQuickCard
    v-if="compact"
    ref="resultView"
    :status-text="compactStatus"
    :top-threat="compactTopThreat"
    :next-item="compactItem"
    :destiny-pick="destinyPick"
    :candidate-choices="compactAugments"
    :tier-picks="allAugmentsOwned ? [] : tierPicks"
    :show-online-candidates="showLiveAugmentAdvice"
    :preview="preview"
  />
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

    <LiveAdvisorQuotaNotice v-if="quotaPaused && keyStatus.configured" :api-origin="keyStatus.apiOrigin" />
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
      v-if="!destinyPick && !showLiveAugmentAdvice && (snapshot?.source === 'live-client' || tierPicks.length > 0)"
      :candidates="localCandidates"
      :tier-picks="tierPicks"
      :all-augments-owned="allAugmentsOwned"
      :stale-advice="hasStaleAugmentAdvice"
      :can-reanalyze="keyStatus.configured"
      :analyzing="analyzing"
      @reanalyze="runAnalyze(false)"
    />
    <LiveAdvisorResult
      v-if="currentAdvice"
      ref="resultView"
      :advice="currentAdvice"
      :quota="quota"
      :destiny-pick="destinyPick"
      :show-augments="showLiveAugmentAdvice"
      :current-gold="snapshot?.summary.gold ?? null"
      :recipe-costs="shopping?.costs"
      :inventory-full="shopping?.inventoryFull"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { observePaintedAdvice } from './live-advisor/painted.ts'
import { useI18n } from 'vue-i18n'
import { mapClientLocaleToApiLocale } from '../../shared/api-locale'
import { projectShopAdvice, type LocalShop } from '../service/advisor-shop.ts'
import { ExternalLink, KeyRound } from 'lucide-vue-next'
import {
  MAX_LIVE_ADVISOR_OWNED_AUGMENTS,
  type LiveAdvisorAnalyzeResult,
  type LiveAdvisorErrorCode,
  type LiveAdvisorKeyStatus,
  type LiveAdvisorMatchSnapshot,
  type LiveAdvisorQuotaInfo,
  type LiveAdvisorResponse,
  type LiveAdvisorSamplePreset,
  type LiveAdvisorSessionUpdate,
  type LiveAdvisorTrigger,
} from '../../shared/live-advisor-types.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { buildSafeDiagnosticReport } from './live-advisor/diagnostic-copy.ts'
import LiveAdvisorControls from './live-advisor/LiveAdvisorControls.vue'
import LiveAdvisorLocalCandidates from './live-advisor/LiveAdvisorLocalCandidates.vue'
import LiveAdvisorQuickCard from './live-advisor/LiveAdvisorQuickCard.vue'
import LiveAdvisorQuotaNotice from './live-advisor/LiveAdvisorQuotaNotice.vue'
import { trackAnalyticsEvent } from '../services/analytics.ts'
import LiveAdvisorResult from './live-advisor/LiveAdvisorResult.vue'
import {
  buildCompactAugments,
  buildCompactNextItem,
  buildTierAugmentPicks,
  sortLocalAugmentCandidates,
  type LocalAugment,
  type LocalAugmentTrio,
} from './live-advisor/tier-augment-picks.ts'

const props = defineProps<{
  championId?: number | null
  localAugments?: LocalAugment[]
  localTrios?: LocalAugmentTrio[]
  shop?: LocalShop
  session?: LiveAdvisorSessionUpdate | null
  compact?: boolean
  preview?: boolean
}>()
const { t, locale } = useI18n()

const keyChecked = ref(false)
const keyStatus = ref<LiveAdvisorKeyStatus>({
  configured: false, maskedKey: null, encryptionAvailable: false, storageMode: 'none', apiOrigin: 'https://data.dtodo.cn',
})
const snapshot = shallowRef<LiveAdvisorMatchSnapshot | null>(null)
const loadingSnapshot = ref(false)
const manualAnalyzing = ref(false)
const sessionAnalyzing = ref(false)
const analyzing = computed(() => manualAnalyzing.value || sessionAnalyzing.value)
const trigger = ref<LiveAdvisorTrigger | null>(null)
const advice = shallowRef<LiveAdvisorResponse | null>(null)
const adviceSnapshot = shallowRef<LiveAdvisorMatchSnapshot | null>(null)
const shopping = computed(() => advice.value && snapshot.value?.source === 'live-client' &&
  adviceSnapshot.value?.source === 'live-client' &&
  snapshot.value.summary.myChampionId === adviceSnapshot.value.summary.myChampionId
  ? projectShopAdvice(advice.value, snapshot.value, props.shop, t)
  : null)
const currentAdvice = computed(() => shopping.value?.advice ?? advice.value)
const quota = ref<LiveAdvisorQuotaInfo | null>(null)
const quotaPaused = ref(false)
const lastResult = shallowRef<LiveAdvisorAnalyzeResult | null>(null)
const selectedPreset = ref<LiveAdvisorSamplePreset>('high-heal')
const copiedDiagnostics = ref(false)
const errorMessage = ref('')
const unsubscribe: (() => void)[] = []
let sessionRevision = -1

const candidateIds = computed(() => snapshot.value?.request?.candidateAugments ?? [])
const ownedAugmentIds = computed(() => snapshot.value?.request?.myAugments ?? [])
const allAugmentsOwned = computed(() => ownedAugmentIds.value.length >= MAX_LIVE_ADVISOR_OWNED_AUGMENTS)
// 标记这次弹窗的触发原因。之后阵亡、手动分析或单纯持有该海克斯都不沿用标记。
const destinyPick = computed(() => !props.preview && !analyzing.value && !candidateIds.value.length &&
  lastResult.value?.trigger === 'destiny' && Boolean(currentAdvice.value?.itemRecommendation?.nextItems.length))

const tierPicks = computed(() => buildTierAugmentPicks(props.localAugments, ownedAugmentIds.value))
const localCandidates = computed(() => sortLocalAugmentCandidates(
  props.localAugments, candidateIds.value, ownedAugmentIds.value,
  snapshot.value?.source === 'live-client' && snapshot.value.summary.myChampionId === props.championId
    ? props.localTrios : undefined,
))
const showLiveAugmentAdvice = computed(() => {
  if (!advice.value?.augmentRecommendation?.candidates.some(choice => choice.found)) return false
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
  if (quotaPaused.value) return t('liveAdvisor.quotaShort')
  if (errorMessage.value) return t('liveAdvisor.quick.unavailable')
  const seconds = adviceSnapshot.value?.summary.gameTimeSeconds
  if (seconds != null) return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  return t('liveAdvisor.quick.waiting')
})
const compactTopThreat = computed(() => {
  const first = advice.value?.matchSummary?.enemyProfile?.threats?.[0]
  if (!first) return null
  const key = `liveAdvisor.threats.${first}`
  const text = t(key)
  return text === key ? first : text
})
const compactItem = computed(() => {
  const item = buildCompactNextItem(currentAdvice.value, props.preview, t)
  const cost = item && shopping.value?.costs.get(item.id)
  return item && cost ? { ...item, reason: [t('liveAdvisor.recipeCost', { gold: cost }), item.reason].filter(Boolean).join(' · ') } : item
})
const compactAugments = computed(() => buildCompactAugments({
  advice: advice.value,
  showLiveAugmentAdvice: showLiveAugmentAdvice.value,
  localCandidates: localCandidates.value,
  preview: props.preview,
  t,
}))

function formatError(code?: LiveAdvisorErrorCode, retryAfter?: number | null, fallback?: string): string {
  if (code === 'rate_limited') return t('liveAdvisor.errors.rate_limited', { seconds: retryAfter ?? 30 })
  if (code) return t(`liveAdvisor.errors.${code}`)
  return fallback || t('common.unknownError')
}

const hasLiveAdvisorApi = () => hasElectronAPI() && Boolean(window.electronAPI?.liveAdvisor)

async function loadInitialState() {
  const statusRes = await electronAPI.liveAdvisor.getKeyStatus()
  if (!keyChecked.value && statusRes.success && statusRes.data) keyStatus.value = statusRes.data
  keyChecked.value = true
  if (props.session === undefined && !props.compact && !snapshot.value) await refreshSnapshot()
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
  } finally { loadingSnapshot.value = false }
}

const reportedResults = new Set<string>()
const resultView = ref<{ $el: Element } | null>(null)
watch(() => lastResult.value?.observationId, (id, _, cleanup) => {
  const result = lastResult.value
  if (!id || props.preview || !result?.displayPending || !result.success || !result.data || result.snapshot?.source !== 'live-client'
    || !hasLiveAdvisorApi() || !window.electronAPI?.liveAdvisor?.reportDisplay) return
  const report = (outcome: 'visible' | 'closed') => {
    void electronAPI.liveAdvisor.reportDisplay(id, outcome).catch(() => {})
  }
  cleanup(observePaintedAdvice(() => {
    const current = lastResult.value
    if (current?.observationId !== id || !advice.value || advice.value !== current.data || props.preview) return null
    const el = resultView.value?.$el
    if (!el) return null
    return props.compact ? el.querySelector('[data-online-advice]') : el
  }, report))
}, { flush: 'post' })
function applyResult(result: LiveAdvisorAnalyzeResult) {
  lastResult.value = result
  if (result.quota) quota.value = result.quota
  if (!props.preview && result.observationId && !reportedResults.has(result.observationId)) {
    reportedResults.add(result.observationId)
    if (reportedResults.size > 100) reportedResults.delete(reportedResults.values().next().value!)
    const ms = result.durationMs ?? 0
    trackAnalyticsEvent('advisor_panel_result', {
      outcome: result.success && result.data ? 'ready' : result.errorCode ?? 'unknown',
      http_status: result.httpStatus, latency_bucket: ms < 1000 ? 'lt1s' : ms < 5000 ? '1_5s' : 'ge5s',
      sample: result.snapshot?.source !== 'live-client',
    })
  }
  if (result.success && result.data) {
    advice.value = result.data
    adviceSnapshot.value = result.snapshot ?? null
    errorMessage.value = ''
  } else if (result.errorCode === 'quota_exceeded') {
    advice.value = null
    adviceSnapshot.value = null
    errorMessage.value = ''
  } else {
    errorMessage.value = formatError(result.errorCode, result.quota?.retryAfterSeconds, result.error)
  }
}

function applySession(state: LiveAdvisorSessionUpdate) {
  if (state.revision <= sessionRevision) return
  sessionRevision = state.revision
  quotaPaused.value = Boolean(state.quotaResetAt)
  if (quotaPaused.value) {
    advice.value = null
    adviceSnapshot.value = null
  }
  if (state.snapshot && props.championId && state.snapshot.summary.myChampionId !== props.championId) return
  if (!state.snapshot && snapshot.value?.source === 'live-client') {
    snapshot.value = null; advice.value = null; adviceSnapshot.value = null; lastResult.value = null; errorMessage.value = ''
  }
  if (state.analyzing && !sessionAnalyzing.value) errorMessage.value = ''
  sessionAnalyzing.value = state.analyzing
  trigger.value = state.trigger
  updateSnapshot(state.snapshot)
  if (state.result) applyResult(state.result)
}

function logUiInfo(event: string, payload: Record<string, unknown>) {
  if (!hasElectronAPI() || !window.electronAPI?.diagnostics?.logRendererInfo) return
  try { electronAPI.diagnostics.logRendererInfo({ type: 'live-advisor-ui', message: event, details: payload }) }
  catch (error) { console.warn('Failed to send live advisor diagnostic log:', error) }
}

async function copyDiagnostics() {
  const text = buildSafeDiagnosticReport({ keyStatus: keyStatus.value, snapshot: snapshot.value, lastResult: lastResult.value, samplePreset: selectedPreset.value })
  try {
    await navigator.clipboard.writeText(text)
    copiedDiagnostics.value = true
    logUiInfo('diagnostic-copied', { source: snapshot.value?.source ?? null, hasResult: Boolean(lastResult.value) })
    setTimeout(() => { copiedDiagnostics.value = false }, 2000)
  } catch (error) { logUiInfo('diagnostic-copy-failed', { message: error instanceof Error ? error.message : String(error) }) }
}

async function runAnalyze(useSampleMatch: boolean) {
  if (!hasLiveAdvisorApi() || analyzing.value) return
  const startedInGame = snapshot.value?.source === 'live-client'
  const startedRevision = sessionRevision
  manualAnalyzing.value = true
  errorMessage.value = ''
  logUiInfo('analyze-clicked', { useSampleMatch, samplePreset: useSampleMatch ? selectedPreset.value : null, championId: props.championId ?? null, snapshotSource: snapshot.value?.source ?? null })
  try {
    const res = await electronAPI.liveAdvisor.analyze({
      fallbackChampionId: props.championId ?? null, useSampleMatch,
      ...(useSampleMatch ? { samplePreset: selectedPreset.value } : {}),
    })
    if (startedInGame && sessionRevision > startedRevision && !snapshot.value) return
    updateSnapshot(res.snapshot)
    applyResult(res)
    if (!res.success || !res.data) { logUiInfo('analyze-error-shown', { errorCode: res.errorCode ?? null, httpStatus: res.httpStatus ?? null }); return }
    logUiInfo('analyze-result-received', { championId: res.data.champion.id, augments: res.data.augmentRecommendation?.candidates.length ?? 0, items: res.data.itemRecommendation?.nextItems.length ?? 0, latencyMs: res.data.meta.latencyMs })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    lastResult.value = { success: false, error: message }
    errorMessage.value = t('liveAdvisor.analysisFailed')
    logUiInfo('analyze-exception', { message })
  } finally { manualAnalyzing.value = false }
}

function openDeveloperPortal() {
  if (!hasElectronAPI()) return
  const portalLocale = mapClientLocaleToApiLocale(locale.value)
  void electronAPI.shell.openExternal(`${keyStatus.value.apiOrigin}/developer.html?locale=${portalLocale}&source=client`)
}

watch(() => props.championId, () => {
  snapshot.value = null; advice.value = null; adviceSnapshot.value = null; lastResult.value = null; errorMessage.value = ''
  if (props.session === undefined && !props.compact) void refreshSnapshot()
  if (props.session && !props.preview) {
    sessionRevision = -1
    applySession(props.session)
  }
})

// The in-game guide already has a session subscription and a matching inventory snapshot.
watch(() => props.session, state => {
  if (state && !props.preview) applySession(state)
}, { immediate: true })

onMounted(() => {
  if (props.preview || !hasLiveAdvisorApi()) return
  unsubscribe.push(electronAPI.events.on('live-advisor-key-status-changed', (status) => {
    keyStatus.value = status; keyChecked.value = true
    const errorCode = lastResult.value?.errorCode
    if (errorCode === 'missing_api_key' || errorCode === 'invalid_api_key') errorMessage.value = ''
  }))
  if (props.session === undefined && typeof window.electronAPI?.liveAdvisor?.getSession === 'function') {
    unsubscribe.push(electronAPI.events.on('live-advisor-session-changed', applySession))
    void electronAPI.liveAdvisor.getSession().then(applySession).catch(() => {})
  }
  void loadInitialState().catch(() => { errorMessage.value = t('liveAdvisor.analysisFailed') })
})

onBeforeUnmount(() => unsubscribe.splice(0).forEach(stop => stop()))
</script>
