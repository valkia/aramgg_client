<template>
  <section class="rounded border border-amber-400/35 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-100">
    <p class="m-0" role="status">{{ t('liveAdvisor.quotaPause') }}</p>
    <div class="mt-1.5 flex flex-wrap items-center gap-2">
      <button
        type="button"
        :disabled="checking"
        class="inline-flex items-center gap-1 rounded border border-amber-300/40 px-2 py-1 hover:bg-amber-400/10 disabled:opacity-50"
        @click="refresh"
      >
        <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': checking }" />
        {{ t('liveAdvisor.refreshQuota') }}
      </button>
      <button type="button" class="inline-flex items-center gap-1 hover:underline" @click="openPortal">
        {{ t('liveAdvisor.manageQuota') }} <ExternalLink class="h-3 w-3" />
      </button>
    </div>
    <p v-if="message" class="mb-0 mt-1" role="status">{{ t(message) }}</p>
  </section>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { mapClientLocaleToApiLocale } from '../../../shared/api-locale'
import { ExternalLink, RefreshCw } from 'lucide-vue-next'
import { electronAPI } from '../../native/electron-api.ts'

const props = defineProps<{ apiOrigin: string }>()
const { t, locale } = useI18n()
const checking = ref(false)
const message = ref('')

async function refresh() {
  if (checking.value) return
  checking.value = true
  message.value = ''
  try {
    const result = await electronAPI.liveAdvisor.refreshQuota()
    if (!result.success) {
      message.value = result.error === 'quota_exceeded' ? 'liveAdvisor.quotaStillLow' : 'liveAdvisor.quotaCheckFailed'
    }
  } catch {
    message.value = 'liveAdvisor.quotaCheckFailed'
  } finally {
    checking.value = false
  }
}

function openPortal() {
  const lang = mapClientLocaleToApiLocale(locale.value)
  window.addEventListener('focus', refresh, { once: true })
  void electronAPI.shell.openExternal(`${props.apiOrigin}/developer.html?locale=${lang}&source=client`)
}

onBeforeUnmount(() => window.removeEventListener('focus', refresh))
</script>
