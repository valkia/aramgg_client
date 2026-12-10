<template>
  <div class="config-card">
    <div class="card-header">
      <Radar class="card-icon" />
      <h3 class="card-title">{{ t('monitor.title') }}</h3>
      <button
        type="button"
        class="monitor-toggle-pill"
        :class="{ 'status-active': isMonitoring }"
        :title="isMonitoring ? t('monitor.stop') : t('monitor.start')"
        @click="toggleChampionMonitor"
      >
        <span class="status-dot" aria-hidden="true"></span>
        <span>{{ isMonitoring ? t('monitor.monitoring') : t('monitor.stopped') }}</span>
      </button>
    </div>

    <div class="card-content gap-2.5">
      <div v-if="activeChampionId || fallbackChampionId" class="champion-hero-row">
        <img
          v-if="displayChampionId && !iconFailed"
          :src="getChampionSquareIconUrl(displayChampionId)"
          :alt="displayChampionName"
          class="h-10 w-10 shrink-0 rounded-md border border-[var(--lol-border)] bg-[#08121c] object-cover"
          @error="iconFailed = true"
        />
        <div
          v-else
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-[var(--lol-border-soft)] bg-[#08121c] text-xs font-bold text-[var(--lol-gold-2)]"
        >
          #{{ displayChampionId }}
        </div>
        <div class="min-w-0 flex-1">
          <div class="text-[11px] text-[var(--lol-muted)]">
            {{ activeChampionId ? t('monitor.currentSelection') : t('monitor.lastDetected') }}
          </div>
          <div class="truncate text-sm font-bold text-[var(--lol-ivory)]">
            {{ displayChampionName }}
          </div>
        </div>
      </div>

      <div class="monitor-controls">
        <button
          type="button"
          class="toggle-btn toggle-primary"
          :disabled="!selectedChampionId || openingGuide"
          @click="openCurrentGuide()"
        >
          {{ t('monitor.openGuide') }}
        </button>
        <button
          v-if="phase === 'InProgress'"
          type="button"
          class="toggle-btn toggle-inactive"
          :disabled="!selectedChampionId || openingGuide"
          @click="openCurrentGuide('quick')"
        >
          {{ t('inGameGuide.title') }}
        </button>
        <button
          v-if="tabStatus.supported"
          type="button"
          class="toggle-btn toggle-inactive"
          @click="toggleTabGuide()"
        >
          {{ t(tabStatus.enabled ? 'monitor.disableTab' : 'monitor.enableTab') }}
        </button>
      </div>

      <button v-if="tabStatus.enabled && !tabStatus.authorized" type="button" class="toggle-btn toggle-inactive" @click="toggleTabGuide(true)">
        {{ t('monitor.authorizeTab') }}
      </button>
      <p v-if="tabStatus.supported" class="m-0 text-[11px] leading-relaxed text-[var(--lol-muted)]">
        {{ t('monitor.tabHint') }}
      </p>
      <p v-if="guideMessage" class="m-0 text-[11px] text-[var(--lol-gold-2)]" role="status">
        {{ guideMessage }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { Radar } from 'lucide-vue-next'
import type { ChampionMonitorState, GameflowPhase } from '../../shared/ipc-contract.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { getChampionSquareIconUrl } from '../service/cdn'
import { championNameRegistry } from '../services/champion-rankings.ts'

const { t } = useI18n()
const openingGuide = ref(false)
const guideMessage = ref('')
const tabStatus = ref({ supported: false, enabled: false, authorized: false })
const isMonitoring = ref(false)
const phase = ref<GameflowPhase | null>(null)
const selectedChampionId = ref<number | null>(null)
const lastChampionId = ref<number | null>(null)
const iconFailed = ref(false)
let unsubscribe: (() => void) | null = null
let generation = 0
let lastRevision = -1

const activeChampionId = computed(() => selectedChampionId.value)
const fallbackChampionId = computed(() => lastChampionId.value)
const displayChampionId = computed(() => selectedChampionId.value ?? lastChampionId.value)
const displayChampionName = computed(() => {
  const id = displayChampionId.value
  if (!id) return ''
  return championNameRegistry.value[id] || t('monitor.championId', { id })
})

watch(displayChampionId, () => {
  iconFailed.value = false
})

async function openCurrentGuide(presentation?: 'quick') {
  openingGuide.value = true
  guideMessage.value = ''
  try {
    const result = await electronAPI.windows.showCurrentChampion(presentation === 'quick' ? 'quick' : undefined)
    if (!result.success) guideMessage.value = t('monitor.guideUnavailable')
  } catch {
    guideMessage.value = t('monitor.guideUnavailable')
  } finally {
    openingGuide.value = false
  }
}

async function refreshTabStatus() {
  try {
    if (hasElectronAPI() && typeof electronAPI.windows?.getTabGuideStatus === 'function') {
      tabStatus.value = await electronAPI.windows.getTabGuideStatus()
    }
  } catch {
    guideMessage.value = t('monitor.guideUnavailable')
  }
}

async function toggleTabGuide(enable = !tabStatus.value.enabled) {
  try {
    tabStatus.value = await electronAPI.windows.setTabGuideEnabled(enable)
    guideMessage.value = enable && !tabStatus.value.authorized ? t('monitor.tabPermission') : ''
  } catch {
    guideMessage.value = t('monitor.guideUnavailable')
  }
}

function applyState(state: ChampionMonitorState, currentGeneration: number) {
  if (!isMonitoring.value || generation !== currentGeneration || state.revision < lastRevision) return
  lastRevision = state.revision
  phase.value = state.phase
  selectedChampionId.value = state.selectedChampionId
  lastChampionId.value = state.lastChampionId
}

async function startChampionMonitor() {
  if (isMonitoring.value || !hasElectronAPI()) return
  isMonitoring.value = true
  const currentGeneration = ++generation
  unsubscribe = electronAPI.events.on('champion-monitor-changed', (state) => {
    applyState(state, currentGeneration)
  })
  try {
    const state = await electronAPI.lcu.getChampionMonitorState()
    applyState(state, currentGeneration)
  } catch (error) {
    console.warn('Failed to read champion monitor state:', error)
  }
}

function stopChampionMonitor() {
  isMonitoring.value = false
  generation += 1
  unsubscribe?.()
  unsubscribe = null
}

function toggleChampionMonitor() {
  if (isMonitoring.value) stopChampionMonitor()
  else void startChampionMonitor()
}

onMounted(() => {
  void startChampionMonitor()
  void refreshTabStatus()
  window.addEventListener('focus', refreshTabStatus)
})

onBeforeUnmount(() => {
  stopChampionMonitor()
  window.removeEventListener('focus', refreshTabStatus)
})
</script>

<style scoped>
.monitor-toggle-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 9px;
  background: rgba(4, 15, 24, 0.55);
  border: 1px solid var(--lol-border-soft);
  border-radius: 999px;
  font-size: 11px;
  color: var(--lol-muted);
  cursor: pointer;
}

.monitor-toggle-pill.status-active {
  background: rgba(84, 216, 132, 0.1);
  border-color: rgba(84, 216, 132, 0.32);
  color: #8eeab0;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--lol-faint);
}

.status-active .status-dot {
  background: var(--lol-success);
  box-shadow: 0 0 6px rgba(84, 216, 132, 0.72);
}

.champion-hero-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid var(--lol-border-soft);
  background: rgba(4, 15, 24, 0.45);
}

.monitor-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.toggle-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-width: 0;
  flex: 1 1 auto;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
  transition: all 0.16s ease;
}

.toggle-primary {
  background: linear-gradient(135deg, rgba(215, 182, 118, 0.24), rgba(180, 138, 82, 0.16));
  border-color: rgba(226, 194, 122, 0.42);
  color: var(--lol-gold-2);
}

.toggle-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, rgba(215, 182, 118, 0.34), rgba(180, 138, 82, 0.24));
}

.toggle-inactive {
  background: rgba(18, 29, 40, 0.85);
  border-color: var(--lol-border-soft);
  color: var(--lol-ivory);
}

.toggle-inactive:hover:not(:disabled) {
  border-color: var(--lol-border);
  background: rgba(28, 42, 57, 0.92);
}

.toggle-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
