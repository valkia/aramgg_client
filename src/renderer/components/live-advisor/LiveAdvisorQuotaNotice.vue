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
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { trackAnalyticsEvent } from '../../services/analytics.ts'
import { useI18n } from 'vue-i18n'
import { mapClientLocaleToApiLocale } from '../../../shared/api-locale'
import { ExternalLink, RefreshCw } from 'lucide-vue-next'
import { electronAPI } from '../../native/electron-api.ts'

const props = defineProps<{ apiOrigin: string }>()
const { t, locale } = useI18n()
const checking = ref(false)
const message = ref('')

onMounted(() => trackAnalyticsEvent('advisor_quota_notice'))
async function refresh() {
  if (checking.value) return
  checking.value = true
  message.value = ''
  try {
    const result = await electronAPI.liveAdvisor.refreshQuota()
    trackAnalyticsEvent('advisor_quota_refresh', { outcome: result.success ? 'restored' : result.error === 'quota_exceeded' ? 'low' : 'failed' })
    if (!result.success) {
      message.value = result.error === 'quota_exceeded' ? 'liveAdvisor.quotaStillLow' : 'liveAdvisor.quotaCheckFailed'
    }
  } catch {
    trackAnalyticsEvent('advisor_quota_refresh', { outcome: 'failed' })
    message.value = 'liveAdvisor.quotaCheckFailed'
  } finally {
    checking.value = false
  }
}

function openPortal() {
  trackAnalyticsEvent('advisor_quota_click')
  const lang = mapClientLocaleToApiLocale(locale.value)
  window.addEventListener('focus', refresh, { once: true })
  void electronAPI.shell.openExternal(`${props.apiOrigin}/developer.html?locale=${lang}&source=client&action=topup&reason=advisor_quota&billing_tab=pack&sku=pack_5000`)
}

onBeforeUnmount(() => window.removeEventListener('focus', refresh))
</script>
