<template>
  <button
    type="button" class="review-entry" :class="{ compact }" aria-haspopup="dialog"
    :title="year + ' ' + t('yearInReview.title')" @click="emit('click')"
  >
    <span class="entry-title">
      <span class="year">{{ year }}</span>
      <strong>{{ t(compact ? 'yearInReview.entry' : 'yearInReview.title') }}</strong>
    </span>
    <ChevronRight class="arrow" aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'

defineProps<{ year: number; compact?: boolean }>()
const emit = defineEmits<{ click: [] }>()
const { t } = useI18n()
</script>

<style scoped>
.review-entry {
  container-type: inline-size;
  isolation: isolate;
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 84px;
  padding: 12px 14px;
  text-align: left;
  color: #fff;
  background: radial-gradient(85% 95% at 18% 107%, #335cff, transparent 81%),
    linear-gradient(117deg, #091675, #01031c 56%, #102fc6);
  border: 1px solid #3e538e;
  border-radius: 7px;
  cursor: pointer;
}
.review-entry::before {
  content: '';
  position: absolute;
  z-index: -1;
  right: 0;
  width: 43%;
  height: 100%;
  background: linear-gradient(90deg, transparent 72%, #020521bb),
    url('https://ddragon.leagueoflegends.com/cdn/img/champion/centered/Jinx_0.jpg') 46% 26% / 166% auto no-repeat;
  mask-image: linear-gradient(90deg, transparent, black 47%);
}
.review-entry::after {
  content: '';
  position: absolute;
  z-index: -1;
  inset: auto 0 0;
  height: 2px;
  background: linear-gradient(90deg, #1338ff, #e4e6ee 35%, #4971ff 57%, #1338ff);
  box-shadow: 0 0 9px #504cff;
}
.entry-title {
  display: flex;
  gap: inherit;
  align-items: flex-end;
  white-space: nowrap;
}
.year {
  font: clamp(30px, 12.5cqi, 46px)/1 'Review Digits', Impact, sans-serif;
}
strong {
  font-size: clamp(16px, 6.55cqi, 24px);
  line-height: 1.2;
  font-weight: 900;
  -webkit-text-stroke: .4px;
}
.review-entry:not(.compact):lang(zh) strong { padding-bottom: .04em; }
.review-entry:not(.compact):lang(en) strong { font-size: clamp(14px, 5.6cqi, 21px); line-height: 1.1; }
.arrow { width: 16px; height: 16px; margin-left: auto; flex: none; }
.compact {
  width: 128px;
  min-height: 44px;
  height: 44px;
  gap: 6px;
  padding: 0 6px 0 9px;
  border-radius: 8px;
  background: linear-gradient(160deg, #01031c, #0b1b88 66%, #143af8);
  box-shadow: 0 5px 16px #0006;
  border-color: #4157ae;
}
.compact::before { display: none; }
.compact .entry-title { align-items: center; }
.compact .year { font-size: 18px; }
.compact strong { font-size: 13px; -webkit-text-stroke: 0; }
.compact .arrow { width: 12px; }
.review-entry:focus-visible { outline: 2px solid #e4e6ee; outline-offset: 2px; }
.review-entry:hover { filter: brightness(1.16); }
@media (prefers-reduced-motion: no-preference) {
  .review-entry, .arrow { transition: filter .18s, transform .18s; }
  .review-entry:hover .arrow { transform: translateX(2px); }
  .review-entry:active { transform: scale(.98); }
}
</style>
