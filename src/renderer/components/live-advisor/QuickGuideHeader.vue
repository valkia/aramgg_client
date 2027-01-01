<template>
  <header class="flex shrink-0 select-none items-stretch rounded-[10px] bg-[#141c23]/95 text-[#eaf0f3]"
    :style="{ height: QUICK_GUIDE_HEADER_HEIGHT + 'px' }">
    <div class="flex min-w-0 flex-1 touch-none items-center gap-2 px-2.5"
      :class="readOnly ? '' : dragging ? 'cursor-grabbing' : 'cursor-grab'" :title="readOnly ? undefined : t('liveAdvisor.quick.drag')"
      @pointerdown="startPress" @pointerup="endPress" @pointercancel="endPress" @lostpointercapture="endPress">
      <GripVertical v-if="!readOnly" class="h-4 w-4 shrink-0 text-[#83939e]" aria-hidden="true" />
      <img v-if="championId" :src="getChampionSquareIconUrl(championId)" alt=""
        class="h-7 w-7 shrink-0 rounded-md outline outline-1 outline-white/10" />
      <span class="min-w-0 truncate text-[13px] font-semibold">{{ championName || t('liveAdvisor.quick.title') }}</span>
      <span v-if="championName" class="ml-auto shrink-0 text-[10px] text-[#a2b2bc]">{{ t('liveAdvisor.quick.title') }}</span>
    </div>
    <button v-if="!readOnly" class="flex w-11 shrink-0 items-center justify-center rounded-r-[10px] text-[#a2b2bc] transition-colors hover:bg-white/10 hover:text-white active:scale-[0.96]"
      type="button" :aria-label="t('common.close')" :title="t('common.close')" @click="emit('close')">
      <X class="h-4 w-4" aria-hidden="true" />
    </button>
  </header>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { GripVertical, X } from 'lucide-vue-next'
import { QUICK_GUIDE_HEADER_HEIGHT } from '../../../shared/ipc-contract.ts'
import { electronAPI, hasElectronAPI } from '../../native/electron-api.ts'
import { getChampionSquareIconUrl } from '../../service/cdn'

const props = defineProps<{ championId: number | null; championName?: string; readOnly?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const dragging = ref(false)
let pressTimer: ReturnType<typeof setTimeout> | null = null
let pointerId: number | null = null

function startPress(event: PointerEvent) {
  if (props.readOnly || event.button !== 0 || pointerId !== null || !hasElectronAPI()) return
  pointerId = event.pointerId
  const target = event.currentTarget as HTMLElement
  target.setPointerCapture(event.pointerId)
  pressTimer = setTimeout(() => {
    dragging.value = true
    electronAPI.windows.setQuickGuideDragging(true)
  }, 280)
}

function endPress(event?: PointerEvent) {
  if (event && event.pointerId !== pointerId) return
  if (pressTimer) clearTimeout(pressTimer)
  pressTimer = null
  pointerId = null
  if (dragging.value) {
    dragging.value = false
    electronAPI.windows.setQuickGuideDragging(false)
  }
}

onBeforeUnmount(() => endPress())
</script>
