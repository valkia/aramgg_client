<template>
  <section class="rounded border border-[var(--lol-border-soft)] bg-[#091520]/80 p-2.5">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h4 class="m-0 text-xs font-semibold text-[var(--lol-gold-2)]">{{ t('liveAdvisor.localCandidates') }}</h4>
      <button
        v-if="staleAdvice && canReanalyze"
        type="button"
        class="rounded border border-[#c29c6d]/60 bg-[#c29c6d]/15 px-2 py-0.5 text-[10px] font-medium text-[var(--lol-gold-2)] hover:bg-[#c29c6d]/25 disabled:opacity-45"
        :disabled="analyzing"
        @click="emit('reanalyze')"
      >
        {{ t('liveAdvisor.reanalyzeCandidates') }}
      </button>
    </div>
    <p v-if="staleAdvice" class="m-0 mt-1 text-[10px] text-amber-300/90">
      {{ t('liveAdvisor.candidatesChangedHint') }}
    </p>
    <ul v-if="candidates.length" class="m-0 mt-2 grid gap-1.5 p-0">
      <li v-for="candidate in candidates" :key="candidate.id" class="flex items-center gap-2 text-xs">
        <img v-if="candidate.row?.iconPath" :src="getAugmentIconUrl(candidate.row.iconPath)" alt="" class="h-6 w-6 shrink-0 rounded">
        <span class="min-w-0 flex-1">{{ candidate.row?.name || t('matchHistory.augmentFallback', { id: candidate.id }) }}</span>
        <span class="shrink-0 text-[var(--lol-muted)] tabular-nums">{{ candidate.row?.winRate == null
          ? t('augment.unavailable') : formatPercent(candidate.row.winRate) }}</span>
      </li>
    </ul>
    <p v-else class="m-0 mt-1.5 text-[11px] text-[var(--lol-muted)]">{{ t('liveAdvisor.noCandidates') }}</p>
  </section>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { getAugmentIconUrl } from '../../service/cdn'
import { formatPercent } from '../../service/overlay-formatters.ts'

export interface LocalCandidateRow {
  id: number
  row?: { name?: string; iconPath?: string; winRate?: number | null }
}

defineProps<{
  candidates: LocalCandidateRow[]
  staleAdvice: boolean
  canReanalyze: boolean
  analyzing: boolean
}>()

const emit = defineEmits<{ reanalyze: [] }>()
const { t } = useI18n()
</script>
