<template>
  <div class="flex flex-col gap-3 text-[var(--lol-text)]">
    <!-- 未配置 Key 引导 -->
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

    <!-- 顶部实时对局状态与操作栏 -->
    <section class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs">
          <span
            class="rounded border px-1.5 py-0.5 text-[10px] font-medium"
            :class="snapshot?.source === 'live-client'
              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
              : 'border-[var(--lol-border-soft)] bg-white/5 text-[var(--lol-muted)]'"
          >
            {{ snapshotSourceLabel }}
          </span>
          <strong v-if="snapshot?.summary.myChampionName" class="text-[var(--lol-ivory)]">
            {{ snapshot.summary.myChampionName }}
          </strong>
          <span v-if="snapshot?.summary.gold != null" class="text-[11px] text-[var(--lol-gold-2)]">
            {{ t('liveAdvisor.snapshotGold', { gold: snapshot.summary.gold }) }}
          </span>
        </div>

        <div class="flex items-center gap-1.5">
          <button
            v-if="snapshot || lastResult"
            type="button"
            class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2 py-0.5 text-[11px] text-[var(--lol-muted)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
            @click="copyDiagnostics"
          >
            <Check v-if="copiedDiagnostics" class="h-3 w-3 text-emerald-400" />
            <Copy v-else class="h-3 w-3" />
            <span>{{ copiedDiagnostics ? t('liveAdvisor.copiedDiagnostics') : t('liveAdvisor.copyDiagnostics') }}</span>
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2 py-0.5 text-[11px] text-[var(--lol-muted)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
            :disabled="loadingSnapshot || analyzing"
            @click="refreshSnapshot"
          >
            <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': loadingSnapshot }" />
            <span>{{ t('liveAdvisor.refreshSnapshot') }}</span>
          </button>
        </div>
      </div>

      <p v-if="snapshot" class="mb-0 mt-1.5 text-[11px] text-[var(--lol-muted)]">
        {{ t('liveAdvisor.snapshotSummary', {
          enemies: snapshot.summary.enemyCount,
          myItems: snapshot.summary.myItemCount,
          candidates: snapshot.summary.candidateAugmentCount,
        }) }}
      </p>
      <p v-else-if="!loadingSnapshot" class="mb-0 mt-1.5 text-[11px] leading-relaxed text-[var(--lol-muted)]">
        {{ t('liveAdvisor.noLiveMatchHint') }}
      </p>
      <p v-if="trigger && snapshot?.source === 'live-client'" class="mb-0 mt-1 text-[11px] text-[var(--lol-muted)]">
        {{ t('liveAdvisor.updatedBy', { event: t(`liveAdvisor.triggers.${trigger}`) }) }}
      </p>

      <div class="mt-2.5 flex flex-wrap gap-2">
        <button
          type="button"
          class="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-[#c29c6d]/60 bg-[#c29c6d]/20 px-3 py-1.5 text-xs font-semibold text-[var(--lol-gold-2)] hover:bg-[#c29c6d]/30 disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="analyzing || loadingSnapshot || !keyStatus.configured"
          @click="runAnalyze(false)"
        >
          <Sparkles class="h-3.5 w-3.5" :class="{ 'animate-pulse': analyzing }" />
          <span>{{ analyzing ? t('liveAdvisor.analyzing') : t('liveAdvisor.analyzeNow') }}</span>
        </button>

        <button
          v-if="!snapshot || snapshot.source !== 'live-client'"
          type="button"
          class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2.5 py-1.5 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)] disabled:cursor-not-allowed disabled:opacity-45"
          :disabled="analyzing || !keyStatus.configured"
          @click="runAnalyze(true)"
        >
          <Zap class="h-3 w-3" />
          <span>{{ t('liveAdvisor.testSample') }}</span>
        </button>
      </div>

      <div
        v-if="!snapshot || snapshot.source !== 'live-client'"
        class="mt-2 flex flex-wrap items-center gap-1 text-[10px]"
      >
        <span class="text-[var(--lol-muted)]">{{ t('liveAdvisor.samplePresetsLabel') }}</span>
        <button
          v-for="preset in SAMPLE_PRESET_IDS"
          :key="preset"
          type="button"
          class="rounded border px-1.5 py-0.5 transition-colors"
          :class="selectedPreset === preset
            ? 'border-[#c29c6d]/70 bg-[#c29c6d]/20 text-[var(--lol-gold-2)]'
            : 'border-[var(--lol-border-soft)] bg-white/5 text-[var(--lol-muted)] hover:text-[var(--lol-ivory)]'"
          :disabled="analyzing"
          @click="selectedPreset = preset"
        >
          {{ t(`liveAdvisor.samplePresets.${preset}`) }}
        </button>
      </div>

      <p
        v-if="errorMessage"
        class="mb-0 mt-2 rounded border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-red-200"
        role="alert"
      >
        {{ errorMessage }}
      </p>
    </section>

    <section v-if="snapshot?.source === 'live-client' && !showLiveAugmentAdvice"
      class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
      <h4 class="m-0 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.localCandidates') }}</h4>
      <ul v-if="localCandidates.length" class="m-0 mt-2 grid gap-1.5 p-0">
        <li v-for="candidate in localCandidates" :key="candidate.id" class="flex items-center gap-2 text-xs">
          <img v-if="candidate.row?.iconPath" :src="getAugmentIconUrl(candidate.row.iconPath)" alt="" class="h-6 w-6 shrink-0 rounded">
          <span class="min-w-0 flex-1">{{ candidate.row?.name || t('matchHistory.augmentFallback', { id: candidate.id }) }}</span>
          <span class="shrink-0 text-[var(--lol-muted)] tabular-nums">{{ candidate.row?.winRate == null
            ? t('augment.unavailable') : formatPercent(candidate.row.winRate) }}</span>
        </li>
      </ul>
      <p v-else class="m-0 mt-1.5 text-[11px] text-[var(--lol-muted)]">{{ t('liveAdvisor.noCandidates') }}</p>
    </section>
    <LiveAdvisorResult v-if="advice" :advice="advice" :quota="quota" :show-augments="showLiveAugmentAdvice" />
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Copy, ExternalLink, KeyRound, RefreshCw, Sparkles, Zap } from 'lucide-vue-next'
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
import { buildSafeDiagnosticReport } from './live-advisor/diagnostic-copy.ts'
import LiveAdvisorResult from './live-advisor/LiveAdvisorResult.vue'
import { getAugmentIconUrl } from '../service/cdn'
import { formatPercent } from '../service/overlay-formatters.ts'

const SAMPLE_PRESET_IDS: LiveAdvisorSamplePreset[] = ['high-heal', 'heavy-ap-cc', 'heavy-shield', 'heavy-frontline']

type LocalAugment = { id?: number | string; augmentId?: number | string; name?: string; iconPath?: string; winRate?: number | null }
const props = defineProps<{ championId?: number | null; localAugments?: LocalAugment[] }>()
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

const snapshotSourceLabel = computed(() => {
  const source = snapshot.value?.source
  if (source === 'live-client') return t('liveAdvisor.sourceLive')
  if (source === 'champ-select') return t('liveAdvisor.sourceChampSelect')
  if (source === 'sample') return t('liveAdvisor.sourceSample')
  return t('liveAdvisor.sourceFallback')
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
  if (!snapshot.value) await refreshSnapshot()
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
    void refreshSnapshot()
  },
)

onMounted(() => {
  if (!hasLiveAdvisorApi()) return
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
