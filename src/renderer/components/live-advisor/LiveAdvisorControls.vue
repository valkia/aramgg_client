<template>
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
          v-if="canCopyDiagnostics"
          type="button"
          class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2 py-0.5 text-[11px] text-[var(--lol-muted)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
          @click="emit('copy')"
        >
          <Check v-if="copiedDiagnostics" class="h-3 w-3 text-emerald-400" />
          <Copy v-else class="h-3 w-3" />
          <span>{{ copiedDiagnostics ? t('liveAdvisor.copiedDiagnostics') : t('liveAdvisor.copyDiagnostics') }}</span>
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2 py-0.5 text-[11px] text-[var(--lol-muted)] hover:border-[var(--lol-gold-2)] hover:text-[var(--lol-ivory)]"
          :disabled="loadingSnapshot || analyzing"
          @click="emit('refresh')"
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
        :disabled="analyzing || loadingSnapshot || !keyConfigured"
        @click="emit('analyze', false)"
      >
        <Sparkles class="h-3.5 w-3.5" :class="{ 'animate-pulse': analyzing }" />
        <span>{{ analyzing ? t('liveAdvisor.analyzing') : t('liveAdvisor.analyzeNow') }}</span>
      </button>

      <button
        v-if="!snapshot || snapshot.source !== 'live-client'"
        type="button"
        class="inline-flex items-center gap-1 rounded border border-[var(--lol-border-soft)] bg-white/5 px-2.5 py-1.5 text-[11px] text-[var(--lol-text)] hover:border-[var(--lol-gold-2)] disabled:cursor-not-allowed disabled:opacity-45"
        :disabled="analyzing || !keyConfigured"
        @click="emit('analyze', true)"
      >
        <Zap class="h-3 w-3" />
        <span>{{ t('liveAdvisor.testSample') }}</span>
      </button>
    </div>

    <div v-if="!snapshot || snapshot.source !== 'live-client'" class="mt-2 flex flex-wrap items-center gap-1 text-[10px]">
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
        @click="emit('select-preset', preset)"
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
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { Check, Copy, RefreshCw, Sparkles, Zap } from 'lucide-vue-next'
import type {
  LiveAdvisorMatchSnapshot,
  LiveAdvisorSamplePreset,
  LiveAdvisorTrigger,
} from '../../../shared/live-advisor-types.ts'

const SAMPLE_PRESET_IDS: LiveAdvisorSamplePreset[] = ['high-heal', 'heavy-ap-cc', 'heavy-shield', 'heavy-frontline']

const props = defineProps<{
  snapshot: LiveAdvisorMatchSnapshot | null
  trigger: LiveAdvisorTrigger | null
  loadingSnapshot: boolean
  analyzing: boolean
  keyConfigured: boolean
  canCopyDiagnostics: boolean
  copiedDiagnostics: boolean
  selectedPreset: LiveAdvisorSamplePreset
  errorMessage: string
}>()

const emit = defineEmits<{
  copy: []
  refresh: []
  analyze: [useSampleMatch: boolean]
  'select-preset': [preset: LiveAdvisorSamplePreset]
}>()

const { t } = useI18n()

const snapshotSourceLabel = computed(() => {
  const source = props.snapshot?.source
  if (source === 'live-client') return t('liveAdvisor.sourceLive')
  if (source === 'champ-select') return t('liveAdvisor.sourceChampSelect')
  if (source === 'sample') return t('liveAdvisor.sourceSample')
  return t('liveAdvisor.sourceFallback')
})
</script>
