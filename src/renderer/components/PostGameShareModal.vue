<template>
  <dialog
    ref="dialog"
    class="review-dialog post-share-modal m-auto w-[calc(100%-20px)] max-w-[444px]"
    aria-labelledby="post-share-title"
    @cancel.prevent="emit('close')"
    @click.self="closeOutside"
  >
    <header class="flex items-center gap-1">
      <h2 id="post-share-title" class="mr-auto">{{ t('postGame.title') }}</h2>
      <button type="button" :aria-label="t('common.close')" @click="emit('close')">
        <X class="size-[18px]" aria-hidden="true" />
      </button>
    </header>

    <canvas
      ref="canvas"
      class="post-share-canvas mx-auto mt-3 block h-auto w-full"
      :width="POSTER_WIDTH"
      :height="POSTER_HEIGHT"
      role="img"
      :aria-label="[content.category, content.badge, content.title, ...content.augments, ...content.items].join(' · ')"
    />
    <div class="share-options flex items-center text-xs">
      <label v-if="poster.summonerName?.trim()" class="flex cursor-pointer items-center gap-2">
        <input v-model="showName" :disabled="pending" type="checkbox">
        {{ t('yearInReview.showName') }}
      </label>
      <span class="status" role="status">{{ message || (loading ? t('yearInReview.loadingArt') : '') }}</span>
    </div>
    <div class="grid grid-cols-2 gap-2">
      <button class="action primary" type="button" :disabled="!canShare" @click="share('copy')">
        <Copy class="size-4" aria-hidden="true" />{{ t('postGame.copyTitle') }}
      </button>
      <button class="action" type="button" :disabled="!canShare" @click="share('save')">
        <Download class="size-4" aria-hidden="true" />{{ t('postGame.saveTitle') }}
      </button>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Copy, Download, X } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { normalizeAppLocale } from '../i18n'
import { electronAPI } from '../native/electron-api.ts'
import { trackAnalyticsEvent } from '../services/analytics.ts'
import { hasPostGameStats } from '../composables/use-post-game-share.ts'
import { postGameContent, type PostGamePoster } from '../services/post-game-poster.ts'
import { decodePosterIcon, loadReviewArtwork, type ReviewImages } from '../services/year-in-review.ts'
import { drawReview, loadPosterFonts, POSTER_HEIGHT, POSTER_WIDTH } from '../services/year-in-review-poster.ts'

const props = defineProps<{ poster: PostGamePoster }>()
const emit = defineEmits<{ close: [] }>()
const { t, locale } = useI18n()
const dialog = ref<HTMLDialogElement>()
const canvas = ref<HTMLCanvasElement>()
const pending = ref(false)
const loading = ref(true)
const showName = ref(false)
const message = ref('')
const images = shallowRef<ReviewImages>()
const content = computed(() => postGameContent(props.poster, normalizeAppLocale(locale.value), t, showName.value))
const canShare = computed(() => !loading.value && !pending.value && !!images.value && hasPostGameStats(props.poster))
let messageTimer: ReturnType<typeof setTimeout> | undefined

function closeOutside(event: MouseEvent) {
  const bounds = dialog.value?.getBoundingClientRect()
  if (bounds && (event.clientX < bounds.left || event.clientX > bounds.right ||
    event.clientY < bounds.top || event.clientY > bounds.bottom)) emit('close')
}

watch(() => props.poster, async (poster, _, onCleanup) => {
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  const { signal } = controller
  loading.value = true
  images.value = undefined
  message.value = ''
  const id = content.value.portraits[0]
  const artwork = loadReviewArtwork({ id, alias: poster.champion?.nameEN }, signal)
  const [avatar, augments, items] = await Promise.all([
    decodePosterIcon(poster.champion?.imageDataUrl),
    Promise.all(content.value.augmentIcons.map(decodePosterIcon)),
    Promise.all(content.value.itemIcons.map(decodePosterIcon)),
    loadPosterFonts(),
  ])
  if (signal.aborted) return
  // Show the local snapshot while the splash loads. Closing or switching games cancels it.
  images.value = { covers: new Map(), avatar, augments, items }
  const cover = await artwork
  if (signal.aborted) return
  if (cover) images.value = { ...images.value, covers: new Map([[id, cover]]) }
  loading.value = false
}, { immediate: true, deep: true })

watch([canvas, content, images], () => {
  if (!canvas.value) return
  if (images.value) drawReview(canvas.value, content.value, images.value)
  else canvas.value.getContext('2d')?.reset()
}, { flush: 'post' })

function notify(value: string) {
  message.value = value
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => { message.value = '' }, 2200)
}

async function share(button: 'copy' | 'save') {
  if (!canvas.value || !canShare.value) return
  const { poster } = props
  const track = (event: string, error?: string) => {
    try {
      trackAnalyticsEvent('post_game_share_' + button + '_' + event, {
        button, status: poster.status || 'unknown', result: poster.result || 'unknown',
        champion_id: poster.champion?.id ?? null, augment_count: poster.augments?.length ?? 0,
        has_stats: hasPostGameStats(poster), error_message: error,
      })
    } catch (err) {
      console.warn('Failed to track post-game share event:', err)
    }
  }
  pending.value = true
  track('click')
  try {
    const dataUrl = canvas.value.toDataURL('image/png')
    const name = content.value.champion.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '')
    const result = button === 'copy'
      ? await electronAPI.postGameShare.copyImage(dataUrl)
      : await electronAPI.postGameShare.saveImage(dataUrl, 'aramgg-' + (name || 'post-game') + '-' + Date.now() + '.png')
    if (result?.cancelled) {
      track('cancel')
      return
    }
    if (!result?.success) throw new Error(result?.error || t('postGame.' + button + 'Failed'))
    track('success')
    notify(t(button === 'copy' ? 'postGame.copied' : 'postGame.saved'))
  } catch (error) {
    const detail = error instanceof Error ? error.message : t('postGame.operationFailed')
    track('failure', detail)
    notify(detail)
  } finally {
    pending.value = false
  }
}

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => {
  clearTimeout(messageTimer)
  dialog.value?.close()
})
</script>

<style scoped src="../styles/review-dialog.css"></style>
<style scoped>
.post-share-canvas {
  max-width: max(250px, calc((100dvh - 190px) * 1000 / 1360));
  outline: 1px solid #344578;
}
</style>
