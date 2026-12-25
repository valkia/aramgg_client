<template>
  <dialog
    ref="dialog"
    class="review-dialog m-auto w-[calc(100%-20px)] max-w-[444px]"
    aria-labelledby="review-heading"
    @cancel.prevent="emit('close')"
    @click.self="closeOutside"
    @wheel="onWheel"
  >
    <header class="flex items-center gap-1">
      <h2 id="review-heading" class="mr-auto font-bold">{{ t('yearInReview.title') }}</h2>
      <button
        v-if="content" class="details-toggle flex items-center gap-1.5"
        type="button" :disabled="pending" :aria-pressed="detailsOpen" @click="detailsOpen = !detailsOpen"
      >
        <ChartColumn class="size-4" aria-hidden="true" />{{ t(detailsOpen ? 'yearInReview.back' : 'yearInReview.details') }}
      </button>
      <button type="button" :aria-label="t('common.close')" @click="emit('close')">
        <X class="size-[18px]" />
      </button>
    </header>

    <div v-if="loading || failure || !content" class="flex min-h-48 flex-col items-center justify-center gap-4 px-5 text-center text-sm">
      <LoaderCircle v-if="loading" class="size-6 text-primary motion-safe:animate-spin" aria-hidden="true" />
      <p role="status">{{ t(loading ? 'yearInReview.loading' : failure || 'yearInReview.empty', { year }) }}</p>
      <button v-if="!loading" type="button" class="rounded border px-4 py-2 hover:bg-secondary" @click="load">
        {{ t('yearInReview.retry') }}
      </button>
    </div>
    <template v-else>
      <div v-if="review?.partial" class="mt-2 flex items-center gap-2 text-xs text-[var(--lol-gold-2)]" role="status">
        <span class="flex-1">{{ t('yearInReview.' + review.partial) }}</span>
        <button type="button" class="underline" :disabled="pending" @click="load">{{ t('yearInReview.retry') }}</button>
      </div>
      <section v-if="detailsOpen" class="space-y-4 py-4 text-sm">
        <div class="flex justify-between text-xs text-muted-foreground">
          <span>{{ content.period }}</span><span>{{ content.scope }}</span>
        </div>
        <dl class="stat-grid grid grid-cols-2 gap-1">
          <div v-for="[label, value] in content.metrics" :key="label" class="bg-secondary px-4 py-3">
            <dt class="text-xs text-muted-foreground">{{ label }}</dt>
            <dd>{{ value }}</dd>
          </div>
        </dl>
        <div class="flex justify-between gap-2">
          <span>{{ t('yearInReview.champion') }}</span>
          <strong>{{ content.champion }} · {{ content.championRecord }}</strong>
        </div>
        <div class="flex justify-between gap-2">
          <span>{{ t('yearInReview.augment') }}</span>
          <strong>{{ content.augment }} {{ content.augmentRecord }}</strong>
        </div>
        <p v-if="countingTeemo" role="status" class="text-xs text-muted-foreground">{{ t('yearInReview.fun.counting') }}</p>
        <details v-if="content.funStats.length" class="fun-stats">
          <summary class="flex cursor-pointer items-center gap-2 px-3 py-2.5 font-bold">
            {{ t('yearInReview.fun.title') }}
            <span class="ml-auto text-xs text-muted-foreground">{{ content.pingSummary }}</span>
            <ChevronDown class="size-4" aria-hidden="true" />
          </summary>
          <table class="w-full text-right text-xs tabular-nums">
            <thead class="text-muted-foreground">
              <tr>
                <th scope="col"><span class="sr-only">{{ t('yearInReview.fun.title') }}</span></th>
                <th scope="col">{{ t('yearInReview.fun.total') }}</th>
                <th scope="col">{{ t('yearInReview.fun.max') }}</th>
                <th scope="col">{{ t('yearInReview.fun.coverage') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in content.funStats" :key="row.key">
                <th scope="row" class="text-left">{{ row.label }}</th>
                <td class="font-bold">{{ row.total }}</td>
                <td>{{ row.max }}</td>
                <td class="text-muted-foreground">{{ row.coverage }}</td>
              </tr>
            </tbody>
          </table>
          <p class="px-3 py-2 text-xs text-muted-foreground">
            {{ t('yearInReview.fun.note') }}
            <template v-if="content.teemoStat">{{ t('yearInReview.fun.' + content.teemoStat + 'Note') }}</template>
          </p>
        </details>
        <div class="flex justify-between gap-2 border-t pt-4">
          <span>{{ t('yearInReview.monthly') }}</span><span>{{ content.peak }}</span>
        </div>
        <ol class="flex items-end gap-1 text-center text-[11px]">
          <li v-for="(count, index) in content.months" :key="index" class="flex-1">
            {{ count }}
            <div class="my-1" :class="count === peakCount ? 'bg-[var(--accent)]' : 'bg-primary'"
              :style="{ height: Math.max(2, count / peakCount * 80) + 'px' }" />
            {{ index + 1 }}
          </li>
        </ol>
        <div class="space-y-1 text-xs text-muted-foreground">
          <p>{{ t(review?.stats?.partner ? 'yearInReview.duoNote' : 'yearInReview.soloNote') }}</p>
          <p v-if="review?.stats?.lateGames">{{ t('yearInReview.lateNote') }}</p>
          <p v-if="review?.stats?.busiestDay">{{ t('yearInReview.runNote') }}</p>
        </div>
      </section>
      <div v-show="!detailsOpen" class="review-tabs" role="group" aria-labelledby="review-heading">
        <button
          v-for="card in reviewTabs" :key="card.kind" type="button" class="card-option"
          :data-card="card.kind" :aria-pressed="kind === card.kind" :disabled="pending"
          :title="card.title" @click="selectCard(card.kind)"
        >
          {{ card.label }}
        </button>
      </div>
      <div v-show="!detailsOpen" class="poster-stage relative mx-auto w-full">
        <canvas
          ref="canvas"
          class="block h-auto w-full"
          :width="POSTER_WIDTH"
          :height="POSTER_HEIGHT"
          role="img"
          :aria-label="content.caption"
        />
        <button
          v-if="showScrollHint && reviewTabs.length > 1" type="button" class="scroll-hint"
          :title="t('yearInReview.scroll')" :aria-label="t('yearInReview.scroll')"
          :disabled="pending" @click="turnPage(1)"
        >
          <span class="mouse" aria-hidden="true" />
          <ChevronDown aria-hidden="true" :size="16" :stroke-width="2.5" />
        </button>
      </div>
      <div v-if="!detailsOpen" class="share-options flex flex-wrap items-center gap-1 text-xs">
        <span v-if="waitingForStats" class="flex items-center gap-1" role="status">
          <LoaderCircle class="size-3 motion-safe:animate-spin" />{{ t('yearInReview.fun.counting') }}
        </span>
        <div v-if="kind === 'overview'" class="cover-style" role="group" :aria-label="t('yearInReview.cover.style')">
          <button
            v-for="style in coverStyles" :key="style" type="button" :disabled="pending"
            :aria-pressed="coverStyle === style" @click="coverStyle = style"
          >
            {{ t('yearInReview.cover.' + style) }}
          </button>
        </div>
        <label v-if="review?.playerName || allyName" class="flex cursor-pointer items-center gap-2">
          <input v-model="showName" :disabled="pending" type="checkbox">
          {{ t(allyName && review?.playerName ? 'yearInReview.showBoth' : 'yearInReview.showName') }}
        </label>
        <span class="status" role="status">
          {{ message || (!artwork ? t('yearInReview.loadingArt') : '') }}
        </span>
      </div>
      <div v-if="!detailsOpen" class="grid grid-cols-3 gap-2">
        <button type="button" class="action primary" :disabled="pending || !artwork || waitingForStats" @click="share('copy')">
          <Copy class="size-4" aria-hidden="true" />{{ t('postGame.copyTitle') }}
        </button>
        <button type="button" class="action" :disabled="pending || !artwork || waitingForStats" @click="share('save')">
          <Download class="size-4" aria-hidden="true" />{{ t('postGame.saveTitle') }}
        </button>
        <button type="button" class="action" :disabled="pending || waitingForStats" @click="share('caption')">
          <TextQuote class="size-4" aria-hidden="true" />{{ t('yearInReview.caption') }}
        </button>
      </div>
    </template>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { ChartColumn, ChevronDown, Copy, Download, LoaderCircle, TextQuote, X } from 'lucide-vue-next'
import type { YearInReview } from '../../shared/ipc-contract.ts'
import { electronAPI } from '../native/electron-api.ts'
import { trackAnalyticsEvent } from '../services/analytics.ts'
import { availableKinds, loadReviewImages, reviewContent, type ReviewImages, type ReviewKind } from '../services/year-in-review.ts'
import { POSTER_HEIGHT, POSTER_WIDTH, drawReview } from '../services/year-in-review-poster.ts'

const { year } = defineProps<{ year: number }>()
const emit = defineEmits<{ close: [] }>()
const { t, locale } = useI18n()
const dialog = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const review = shallowRef<YearInReview>()
const reviewTabs = computed(() => {
  const stats = review.value?.stats
  if (!stats) return []
  return availableKinds(stats).map(kind => ({
    kind, label: t('yearInReview.tabs.' + kind), title: t('yearInReview.' + kind),
  }))
})
const detailsOpen = ref(false)
const kind = ref<ReviewKind>('overview')
const showScrollHint = ref(true)
const countingTeemo = ref(false)
const waitingForStats = computed(() => countingTeemo.value && kind.value === 'extras')
const coverStyles = ['recap', 'wall'] as const
const coverStyle = ref<typeof coverStyles[number]>('recap')
const allyName = computed(() => {
  const stats = review.value?.stats
  if (kind.value === 'duo') return stats?.partner?.name
  if (kind.value === 'late') return stats?.lateMatch?.ally?.name
  return ''
})
const showName = ref(false)
const pending = ref(false)
const loading = ref(true)
const failure = ref('')
const message = ref('')
const content = computed(() => review.value
  ? reviewContent(review.value, showName.value, (key, params) => t(key, params || {}), kind.value, coverStyle.value)
  : null)
const peakCount = computed(() => Math.max(1, ...(content.value?.months ?? [])))
const images = shallowRef<Partial<Record<ReviewKind, ReviewImages>>>({})
const artwork = computed(() => images.value[kind.value] ?? null)
let artworkRequest: AbortController | undefined
let sequence = 0

function selectCard(card: ReviewKind) {
  if (kind.value === card) return
  kind.value = card
  showScrollHint.value = false
  showName.value = false
  message.value = ''
}

function turnPage(direction: number) {
  const tabs = reviewTabs.value
  const index = tabs.findIndex(tab => tab.kind === kind.value)
  const next = tabs[index + direction]
  if (next) selectCard(next.kind)
}

let lastWheelAt = 0
let wheelDistance = 0
function onWheel(event: WheelEvent) {
  const panel = dialog.value
  if (!panel || detailsOpen.value || pending.value || loading.value || failure.value || !content.value ||
      event.ctrlKey || event.metaKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
  // Very short windows still need native scrolling to reach the controls.
  if (event.deltaY > 0 ? panel.scrollTop + panel.clientHeight < panel.scrollHeight - 1 : panel.scrollTop > 1) return
  event.preventDefault()

  // Accumulate small touchpad deltas, then ignore the rest of the same inertial swipe.
  const delta = event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? event.deltaY : Math.sign(event.deltaY) * 40
  const now = performance.now()
  if (now - lastWheelAt > 160 || delta * wheelDistance < 0) wheelDistance = 0
  lastWheelAt = now
  if (Math.abs(wheelDistance) >= 32) return
  wheelDistance += delta
  if (Math.abs(wheelDistance) >= 32) turnPage(Math.sign(delta))
}

function closeOutside(event: MouseEvent) {
  const bounds = dialog.value?.getBoundingClientRect()
  if (bounds && (event.clientX < bounds.left || event.clientX > bounds.right ||
      event.clientY < bounds.top || event.clientY > bounds.bottom)) emit('close')
}

async function load() {
  const current = ++sequence
  artworkRequest?.abort()
  images.value = {}
  loading.value = true
  countingTeemo.value = false
  review.value = undefined
  detailsOpen.value = false
  kind.value = 'overview'
  showName.value = false
  failure.value = ''
  message.value = ''
  try {
    // Canvas does not repaint itself after a font loads.
    const fonts = Promise.all([
      document.fonts.load('32px "Review Anton"').catch(() => undefined),
      document.fonts.load('32px "Review Digits"', '0123456789:./%').catch(() => undefined),
    ])
    const present = (data: YearInReview, preview: boolean) => {
      const first = !review.value
      review.value = data
      countingTeemo.value = preview
      loading.value = false
      if (!first || !data.stats) return
      artworkRequest = new AbortController()
      const requests = loadReviewImages(data.stats, artworkRequest.signal, preview)
      for (const card of Object.keys(requests) as ReviewKind[]) {
        void requests[card].then(image => {
          if (current === sequence) images.value = { ...images.value, [card]: image }
        })
      }
      trackAnalyticsEvent('year_in_review_ready', { year })
    }
    const [result] = await Promise.all([
      electronAPI.matchHistory.yearInReview(year, preview => {
        void fonts.then(() => {
          if (current !== sequence || !loading.value || preview.locale !== locale.value || preview.year !== year) return
          present(preview, true)
        })
      }),
      fonts,
    ])
    if (current !== sequence) return
    if (!result.success || !result.data || result.data.locale !== locale.value || result.data.year !== year) {
      failure.value = result.errorCode === 'snapshot-invalid' ? 'yearInReview.expired' : 'yearInReview.failed'
      return
    }
    if (!result.data.stats && result.data.partial) {
      failure.value = result.data.partial === 'limit' ? 'yearInReview.limit' : 'yearInReview.failed'
      return
    }
    present(result.data, false)
  } catch {
    if (current === sequence) failure.value = 'yearInReview.failed'
  } finally {
    if (current === sequence) {
      loading.value = false
      countingTeemo.value = false
    }
  }
}

watch([showName, coverStyle], () => { message.value = '' })
watch(message, (value, _, onCleanup) => {
  if (!value) return
  const timeout = window.setTimeout(() => { message.value = '' }, 2600)
  onCleanup(() => window.clearTimeout(timeout))
})
watch([content, artwork], ([value, image]) => {
  if (!value || !canvas.value) return
  try {
    drawReview(canvas.value, value, image)
  } catch {
    failure.value = 'postGame.notGenerated'
  }
}, { flush: 'post' })

async function share(action: 'copy' | 'save' | 'caption') {
  if (!canvas.value || !content.value || pending.value || waitingForStats.value) return
  pending.value = true
  message.value = ''
  try {
    if (action === 'caption') {
      await navigator.clipboard.writeText(content.value.caption)
      message.value = t('yearInReview.copied')
    } else {
      const png = canvas.value.toDataURL('image/png')
      const suffix = kind.value === 'overview' ? '-' + coverStyle.value : ''
      const result = action === 'copy'
        ? await electronAPI.postGameShare.copyImage(png)
        : await electronAPI.postGameShare.saveImage(png, 'ARAMGG-' + year + '-' + kind.value + suffix + '.png')
      if (result.cancelled) return
      if (!result.success) throw new Error('Export failed')
      message.value = t(action === 'copy' ? 'postGame.copied' : 'postGame.saved')
    }
    trackAnalyticsEvent('year_in_review_export', { year, action, card: kind.value })
  } catch {
    message.value = t(action === 'save' ? 'postGame.saveFailed' : 'postGame.copyFailed')
  } finally {
    pending.value = false
  }
}

onMounted(() => {
  dialog.value?.showModal()
  trackAnalyticsEvent('year_in_review_open')
  void load()
})

onBeforeUnmount(() => {
  sequence++
  artworkRequest?.abort()
  if (loading.value || countingTeemo.value) void electronAPI.matchHistory.cancelYearInReview().catch(() => undefined)
  dialog.value?.close()
})
</script>

<style scoped>
.review-dialog {
  --accent: #e4e6ee;
  --surface: #101938;
  --color-primary: #1338ff;
  --color-secondary: var(--surface);
  --color-muted-foreground: #b5bbcf;
  max-height: calc(100dvh - 20px);
  overscroll-behavior: contain;
  padding: 16px;
  border-radius: 12px;
  color: white;
  color-scheme: dark;
  background: linear-gradient(170deg, #0c1843, #02051a 24%, #050923);
  border: 1px solid #344578;
  box-shadow: 0 20px 64px #02030cd9;
  -webkit-app-region: no-drag;
}
.review-dialog::backdrop { background: #02030cd9; }
.review-dialog :is(button, input):focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.review-dialog button:enabled { cursor: pointer; }
.review-dialog :is(button, input):disabled { opacity: .55; }
.stat-grid dd {
  margin-top: 3px;
  font: 26px/1.35 'Review Digits', 'Review Anton', 'PingFang SC', 'Microsoft YaHei', sans-serif;
}
.stat-grid > div:first-child { background: #2037fa; }
.stat-grid > div:first-child dt { color: white; }
.fun-stats { background: var(--surface); border-left: 3px solid var(--color-primary); }
.fun-stats[open] summary svg { transform: rotate(180deg); }
.fun-stats summary:focus-visible { outline: 2px solid var(--accent); }
.fun-stats :is(th, td) { border-top: 1px solid #ffffff17; padding: 6px; }
.fun-stats th { font-weight: 500; }
.fun-stats th:first-child { padding-left: 12px; }
.fun-stats :is(th, td):last-child { padding-right: 12px; }
.fun-stats td { white-space: nowrap; }
header { min-height: 32px; }
h2 { font-size: 17px; line-height: 1.2; font-weight: 900; -webkit-text-stroke: .35px; }
header button {
  padding: 7px;
  border-radius: 4px;
  color: #c9cbd9;
  line-height: 16px;
  font-size: 12px;
  white-space: nowrap;
}
header button:hover { background: var(--surface); color: white; }
.review-tabs {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  margin: 10px 0 14px;
  border-bottom: 1px solid #344578;
}
.card-option {
  min-height: 34px;
  font-size: 13px;
  color: #c2cce3;
  font-weight: 600;
  white-space: nowrap;
}
.card-option:hover { color: white; background: var(--surface); }
.card-option[aria-pressed='true'] {
  color: white;
  font-weight: 800;
  background: linear-gradient(0deg, #504cffb3, transparent);
  box-shadow: 0 2px var(--accent);
}
.poster-stage {
  max-width: max(250px, calc((100dvh - 241px) * 1000 / 1360));
  outline: 1px solid #344578;
}
.review-dialog:has(> div[role='status']) .poster-stage {
  max-width: max(250px, calc((100dvh - 287px) * 1000 / 1360));
}
.scroll-hint {
  position: absolute;
  top: 24%;
  right: 4%;
  transform: translateY(-50%);
  display: grid;
  justify-items: center;
  align-content: center;
  width: 36px;
  height: 58px;
  border-radius: 20px;
  border: 1px solid #e3eaff80;
  background: linear-gradient(155deg, #364aa2a8, #070e39db);
  box-shadow: 0 4px 16px #03062d70, inset 0 1px 6px #ffffff20;
  color: white;
}
.scroll-hint:hover { background: var(--color-primary); }
.mouse {
  display: flex;
  justify-content: center;
  width: 16px;
  height: 24px;
  border: 1.8px solid currentColor;
  border-radius: 10px;
}
.mouse::after {
  content: '';
  margin-top: 4px;
  width: 3px;
  height: 6px;
  border-radius: 2px;
  background: currentColor;
}
@media (prefers-reduced-motion: no-preference) {
  .mouse::after { animation: wheel-down 1.65s ease-in-out infinite; }
  .scroll-hint svg { animation: point-down 1.65s ease-in-out infinite; }
}
@keyframes wheel-down {
  0%, 15% { opacity: 1; transform: translateY(0); }
  62%, 80% { opacity: 0; transform: translateY(7px); }
  81% { opacity: 0; transform: translateY(0); }
}
@keyframes point-down {
  0%, 20%, 100% { transform: translateY(-1px); }
  60% { transform: translateY(3px); }
}
.share-options { position: relative; min-height: 48px; color: #c8ccdb; }
.share-options label { margin-left: auto; }
.status:not(:empty) {
  position: absolute;
  bottom: calc(100% + 10px);
  left: 50%;
  transform: translateX(-50%);
  width: max-content;
  max-width: 100%;
  padding: 7px 12px;
  color: white;
  background: #060b19ed;
  border-radius: 4px;
  pointer-events: none;
}
.cover-style {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 5px;
  background: var(--surface);
}
.cover-style button { border-radius: 3px; padding: 4px 11px; font-weight: 600; }
.cover-style button:hover { color: white; }
.cover-style button[aria-pressed='true'] { background: #f1f3ff; color: #0b0e19; }
.share-options input {
  appearance: none;
  width: 28px;
  height: 16px;
  padding: 2px;
  border-radius: 9px;
  cursor: pointer;
  background: #404151;
}
.share-options input::before {
  content: '';
  display: block;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: white;
}
.share-options input:checked { background: var(--color-primary); }
.share-options input:checked::before { transform: translateX(12px); }
.action {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 4px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 5px;
  color: white;
  background: var(--surface);
  border: 1px solid #2e4072;
}
.action.primary {
  background: linear-gradient(105deg, var(--color-primary), #504cff);
  font-weight: 800;
  border-color: transparent;
}
.action:enabled:hover { filter: brightness(1.15); }
@media (max-width: 420px) {
  .review-dialog { padding: 12px; }
  .action, .card-option { gap: 4px; font-size: 12px; }
  h2 { font-size: 15px; }
  .details-toggle svg { display: none; }
}
</style>
