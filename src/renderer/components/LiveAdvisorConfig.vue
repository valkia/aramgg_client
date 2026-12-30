<template>
  <section class="config-card">
    <div class="card-header">
      <Sparkles class="card-icon" />
      <h3 class="card-title">{{ t('liveAdvisor.title') }}</h3>
      <span
        class="ml-auto rounded-full border px-2 py-0.5 text-[11px]"
        :class="status.configured
          ? 'border-emerald-400/45 bg-emerald-500/10 text-emerald-300'
          : 'border-[var(--lol-border-soft)] text-[var(--lol-muted)]'"
      >
        {{ status.configured ? t('liveAdvisor.statusConfigured') : t('liveAdvisor.statusUnconfigured') }}
      </span>
    </div>

    <div class="card-content flex flex-col gap-2">
      <p class="m-0 text-xs leading-relaxed text-[var(--lol-text)]">
        {{ status.configured ? t(preferences.autoRequests ? 'liveAdvisor.whenShown' : 'liveAdvisor.manualOnly') : t('liveAdvisor.subtitle') }}
      </p>
      <div class="flex flex-wrap items-center gap-2">
        <button
          v-if="!status.configured"
          class="inline-flex h-7 items-center gap-1 rounded border border-[#c29c6d]/50 bg-[#c29c6d]/20 px-2.5 text-[11px] font-semibold text-[var(--lol-gold-2)] hover:border-[var(--lol-gold-2)]"
          type="button"
          @click="openDeveloperPortal"
        >
          <ExternalLink class="h-3 w-3" />
          {{ t('liveAdvisor.openPortal') }}
        </button>
        <button type="button" class="inline-flex h-7 items-center gap-1 rounded border border-[var(--lol-border-soft)] px-2 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)]" @click="previewAdvice">
          <Eye class="h-3 w-3" />
          {{ t('liveAdvisor.freePreview') }}
        </button>
      </div>
      <label class="flex items-center gap-2 text-[11px] text-[var(--lol-text)]">
        <input type="checkbox" class="accent-[#c29c6d]" :checked="preferences.autoRequests" :disabled="savingPreference" @change="togglePreference('autoRequests', $event)" />
        {{ t('liveAdvisor.autoRequests') }}
      </label>
      <label v-if="status.configured && preferences.autoRequests" class="flex items-center gap-2 text-[11px] text-[var(--lol-text)]">
        <input type="checkbox" class="accent-[#c29c6d]" :checked="preferences.showQuickAdvice" :disabled="savingPreference" @change="togglePreference('showQuickAdvice', $event)" />
        {{ t('liveAdvisor.autoDisplay') }}
      </label>
      <p
        class="m-0 flex items-center gap-1.5 text-xs"
        :class="status.configured ? 'text-[var(--lol-gold-2)]' : 'text-[var(--lol-text)]'"
      >
        <ShieldCheck v-if="status.configured" class="h-3.5 w-3.5 shrink-0" />
        <KeyRound v-else class="h-3.5 w-3.5 shrink-0" />
        <span>{{ statusDescription }}</span>
      </p>

      <div v-if="!status.configured || editingKey" class="flex gap-1.5">
        <input
          v-model="apiKeyInput"
          class="h-8 min-w-0 flex-1 rounded border border-[var(--lol-border-soft)] bg-[#060e16]/75 px-2.5 text-xs text-[var(--lol-ivory)] focus:border-[var(--lol-gold-2)] focus:outline-none"
          type="password"
          autocomplete="off"
          spellcheck="false"
          :placeholder="t('liveAdvisor.keyPlaceholder')"
          :aria-label="t('liveAdvisor.keyPlaceholder')"
          :disabled="saving"
          @keydown.enter.prevent="saveKey"
        />
        <button
          class="inline-flex h-8 items-center rounded border border-[#c29c6d]/50 bg-[#c29c6d]/20 px-2.5 text-[11px] text-[var(--lol-gold-2)] hover:border-[var(--lol-gold-2)] disabled:cursor-not-allowed disabled:opacity-45"
          type="button"
          :disabled="saving || !apiKeyInput.trim()"
          @click="saveKey"
        >
          {{ saving ? t('liveAdvisor.savingKey') : t('liveAdvisor.saveKey') }}
        </button>
      </div>

      <div v-if="status.configured" class="flex flex-wrap gap-1.5">
        <button
          v-if="!quotaPaused"
          class="inline-flex h-7 items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-[#121d28]/80 px-2.5 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)] disabled:cursor-not-allowed disabled:opacity-45"
          type="button"
          :disabled="testing || !status.configured"
          @click="runConnectionTest"
        >
          <RefreshCw v-if="testing" class="h-3 w-3 animate-spin" />
          <Zap v-else class="h-3 w-3" />
          {{ testing ? t('liveAdvisor.testingConnection') : t('liveAdvisor.testConnection') }}
        </button>

        <button
          v-if="status.configured"
          class="inline-flex h-7 items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-[#121d28]/80 px-2.5 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
          type="button"
          @click="editingKey = !editingKey"
        >
          <KeyRound class="h-3 w-3" />
          {{ editingKey ? t('liveAdvisor.collapseKey') : t('liveAdvisor.changeKey') }}
        </button>

        <button
          v-if="!quotaPaused"
          class="inline-flex h-7 items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-[#121d28]/80 px-2.5 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
          type="button"
          @click="openDeveloperPortal"
        >
          <ExternalLink class="h-3 w-3" />
          {{ t('liveAdvisor.openPortal') }}
        </button>

        <button
          v-if="status.configured && editingKey"
          class="inline-flex h-7 items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-[#121d28]/80 px-2.5 text-[11px] text-[var(--lol-text)] hover:border-red-400/55 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
          type="button"
          :disabled="saving"
          @click="clearKey"
        >
          <Trash2 class="h-3 w-3" />
          {{ t('liveAdvisor.clearKey') }}
        </button>
      </div>

      <LiveAdvisorQuotaNotice v-if="quotaPaused && status.configured" :api-origin="status.apiOrigin" />
      <p
        v-if="feedback"
        class="m-0 rounded border px-2 py-1.5 text-[11px] leading-snug"
        :class="feedback.type === 'success'
          ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
          : 'border-red-500/35 bg-red-500/10 text-red-200'"
        role="status"
      >
        {{ feedback.message }}
      </p>

      <p v-if="!status.configured || editingKey" class="m-0 text-[11px] leading-relaxed text-[var(--lol-muted)]">
        {{ t('liveAdvisor.privacyNote') }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { mapClientLocaleToApiLocale } from '../../shared/api-locale'
import { ExternalLink, Eye, KeyRound, RefreshCw, ShieldCheck, Sparkles, Trash2, Zap } from 'lucide-vue-next'
import type { LiveAdvisorErrorCode, LiveAdvisorKeyStatus, LiveAdvisorSessionUpdate } from '../../shared/live-advisor-types.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import LiveAdvisorQuotaNotice from './live-advisor/LiveAdvisorQuotaNotice.vue'

const { t, locale } = useI18n()

const status = ref<LiveAdvisorKeyStatus>({
  configured: false,
  maskedKey: null,
  encryptionAvailable: false,
  storageMode: 'none',
  apiOrigin: 'https://data.dtodo.cn',
})
const apiKeyInput = ref('')
const editingKey = ref(false)
const saving = ref(false)
const testing = ref(false)
const quotaPaused = ref(false)
const preferences = reactive({ autoRequests: true, showQuickAdvice: true })
const savingPreference = ref(false)
const feedback = ref<{ type: 'success' | 'error'; message: string } | null>(null)

const statusDescription = computed(() => {
  if (!status.value.configured) return t('liveAdvisor.unconfiguredHint')
  const masked = status.value.maskedKey || 'hx_live_****'
  return status.value.storageMode === 'safeStorage'
    ? t('liveAdvisor.encryptedHint', { masked })
    : t('liveAdvisor.fallbackHint', { masked })
})

function formatError(code?: LiveAdvisorErrorCode, retryAfter?: number | null, fallback?: string): string {
  if (code === 'rate_limited') return t('liveAdvisor.errors.rate_limited', { seconds: retryAfter ?? 30 })
  if (code) return t(`liveAdvisor.errors.${code}`)
  return fallback || t('common.unknownError')
}

function hasLiveAdvisorApi(): boolean {
  return hasElectronAPI() && Boolean(window.electronAPI?.liveAdvisor)
}

async function refreshStatus() {
  if (!hasLiveAdvisorApi()) return
  const result = await electronAPI.liveAdvisor.getKeyStatus()
  if (result.success && result.data) status.value = result.data
}

async function previewAdvice() {
  if (!hasElectronAPI()) return
  try {
    const result = await electronAPI.diagnostics.testShowQuickGuide()
    if (!result.success) {
      feedback.value = { type: 'error', message: t(result.error === 'match-active' ? 'liveAdvisor.previewBusy' : 'monitor.guideUnavailable') }
      return
    }
    feedback.value = { type: 'success', message: t('liveAdvisor.preview.quickGuideOpened') }
  } catch {
    feedback.value = { type: 'error', message: t('monitor.guideUnavailable') }
  }
}

async function togglePreference(key: keyof typeof preferences, event: Event) {
  const input = event.target as HTMLInputElement
  const enabled = input.checked
  savingPreference.value = true
  try {
    await electronAPI.store.set(`liveAdvisor.${key}`, enabled)
    preferences[key] = enabled
  } catch {
    input.checked = preferences[key]
    feedback.value = { type: 'error', message: t('liveAdvisor.preferenceFailed') }
  } finally {
    savingPreference.value = false
  }
}

async function saveKey() {
  if (!hasLiveAdvisorApi() || !apiKeyInput.value.trim()) return
  saving.value = true
  feedback.value = null
  try {
    const result = await electronAPI.liveAdvisor.setApiKey(apiKeyInput.value)
    if (result.data) status.value = result.data
    if (!result.success) {
      feedback.value = { type: 'error', message: formatError(result.errorCode, null, result.error) }
      return
    }
    apiKeyInput.value = ''
    editingKey.value = false
    feedback.value = { type: 'success', message: t('liveAdvisor.keySaved') }
  } catch (error) {
    feedback.value = { type: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    saving.value = false
  }
}

async function clearKey() {
  if (!hasLiveAdvisorApi()) return
  saving.value = true
  feedback.value = null
  try {
    const result = await electronAPI.liveAdvisor.clearApiKey()
    if (result.data) status.value = result.data
    apiKeyInput.value = ''
    editingKey.value = false
    feedback.value = { type: 'success', message: t('liveAdvisor.keyCleared') }
  } finally {
    saving.value = false
  }
}

async function runConnectionTest() {
  if (!hasLiveAdvisorApi()) return
  testing.value = true
  feedback.value = null
  try {
    const result = await electronAPI.liveAdvisor.analyze({ useSampleMatch: true, mode: 'items' })
    if (result.errorCode === 'quota_exceeded') return
    if (!result.success || !result.data) {
      feedback.value = { type: 'error', message: formatError(result.errorCode, result.quota?.retryAfterSeconds, result.error) }
      return
    }
    feedback.value = {
      type: 'success',
      message: t('liveAdvisor.testPassed', {
        latency: result.data.meta.latencyMs,
        patch: result.data.meta.publicPatch || result.data.meta.gamePatch || '-',
        remaining: result.quota?.creditsRemaining ?? '-',
      }),
    }
  } catch (error) {
    feedback.value = { type: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    testing.value = false
  }
}

function openDeveloperPortal() {
  if (!hasElectronAPI()) return
  const portalLocale = mapClientLocaleToApiLocale(locale.value)
  void electronAPI.shell.openExternal(`${status.value.apiOrigin}/developer.html?locale=${portalLocale}&source=client`)
}

let unsubscribe: (() => void) | undefined
let revision = -1
function updateQuota(state: LiveAdvisorSessionUpdate) {
  if (state.revision <= revision) return
  revision = state.revision
  quotaPaused.value = Boolean(state.quotaResetAt)
  if (quotaPaused.value && feedback.value?.type === 'success') feedback.value = null
}

onMounted(() => {
  void refreshStatus()
  if (hasElectronAPI() && window.electronAPI?.store) {
    savingPreference.value = true
    void Promise.all([electronAPI.store.get('liveAdvisor.autoRequests'), electronAPI.store.get('liveAdvisor.showQuickAdvice')])
      .then(([auto, show]) => {
        preferences.autoRequests = auto !== false
        preferences.showQuickAdvice = show !== false
      })
      .catch(() => { feedback.value = { type: 'error', message: t('liveAdvisor.preferenceFailed') } })
      .finally(() => { savingPreference.value = false })
  }
  if (!hasLiveAdvisorApi() || !window.electronAPI?.liveAdvisor?.getSession) return
  unsubscribe = electronAPI.events.on('live-advisor-session-changed', updateQuota)
  void electronAPI.liveAdvisor.getSession().then(updateQuota).catch(() => {})
})
onBeforeUnmount(() => unsubscribe?.())
</script>
