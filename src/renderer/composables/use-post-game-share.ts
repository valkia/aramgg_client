import { computed, onBeforeUnmount, onMounted, ref, type Ref } from 'vue'
import type { Unsubscribe } from '../../shared/ipc-contract.ts'
import { electronAPI, hasElectronAPI } from '../native/electron-api.ts'
import { trackAnalyticsEvent } from '../services/analytics.ts'
import type { PostGamePoster } from '../services/post-game-poster.ts'
import { useI18n } from 'vue-i18n'

interface StatusMessage {
  type: string
  message: string
}

interface PosterRequestOptions {
  openOnReady?: boolean
  refresh?: boolean
  silent?: boolean
  analyticsTrigger?: string
  respectAutoShowPreference?: boolean
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function hasPostGameStats(poster: PostGamePoster | null): boolean {
  const stats = poster?.stats
  if (!stats) return false

  return [stats.kills, stats.deaths, stats.assists].every((value) => {
    if (value == null || (typeof value === 'string' && !value.trim())) return false
    return Number.isFinite(Number(value))
  })
}

function asPoster(value: unknown): PostGamePoster | null {
  return value && typeof value === 'object' ? value as PostGamePoster : null
}

export function usePostGameShare(statusSink: Ref<StatusMessage | null>) {
  const { t } = useI18n()
  const showPostGameShare = ref(false)
  const postGamePoster = ref<PostGamePoster | null>(null)
  const postGameShareLoading = ref(false)
  const postGameShareAutoShowEnabled = ref(true)
  let postGameShareTimer: ReturnType<typeof setTimeout> | null = null
  let postGameSharePreferencePromise: Promise<void> | null = null
  let gameSequence = 0
  const subscriptions: Unsubscribe[] = []

  const shouldShowPostGameFloatingShare = computed(() => hasPostGameStats(postGamePoster.value))
  const postGameShareFloatingLabel = computed(() =>
    postGameShareLoading.value ? t('postGame.generating') : t('postGame.shareReport'))

  const getAnalyticsParams = (
    poster = postGamePoster.value,
    extra: Record<string, string | number | boolean | null | undefined> = {},
  ) => ({
    status: poster?.status || 'unknown',
    result: poster?.result || 'unknown',
    champion_id: poster?.champion?.id ?? null,
    augment_count: Array.isArray(poster?.augments) ? poster.augments.length : 0,
    has_stats: hasPostGameStats(poster),
    ...extra,
  })

  const trackShareEvent = (
    name: string,
    params: Record<string, string | number | boolean | null | undefined> = {},
  ) => {
    try {
      trackAnalyticsEvent(name, getAnalyticsParams(postGamePoster.value, params))
    } catch (error) {
      console.warn('Failed to track post-game share event:', error)
    }
  }

  const closePostGameShare = () => {
    showPostGameShare.value = false
  }

  const setPostGameShareAutoShowEnabled = (enabled: boolean) => {
    postGameShareAutoShowEnabled.value = Boolean(enabled)
    if (!postGameShareAutoShowEnabled.value) {
      if (postGameShareTimer) {
        clearTimeout(postGameShareTimer)
        postGameShareTimer = null
      }
      closePostGameShare()
    }
  }

  const loadPostGameShareAutoShowPreference = (): Promise<void> => {
    if (!postGameSharePreferencePromise) {
      postGameSharePreferencePromise = (async () => {
        if (!hasElectronAPI()) return

        try {
          const storedValue = await electronAPI.store.get('postGameShare.autoShow')
          if (storedValue == null) {
            await electronAPI.store.set('postGameShare.autoShow', true)
            setPostGameShareAutoShowEnabled(true)
            return
          }
          setPostGameShareAutoShowEnabled(Boolean(storedValue))
        } catch (error) {
          console.warn('Failed to load post-game share preference:', error)
        }
      })()
    }

    return postGameSharePreferencePromise
  }

  const handleAutomaticPostGamePoster = (poster: unknown) => {
    const game = gameSequence
    void loadPostGameShareAutoShowPreference().then(() => {
      if (game !== gameSequence) return
      applyPostGamePoster(poster, postGameShareAutoShowEnabled.value)
    })
  }

  const scheduleAutomaticPostGamePosterRequest = () => {
    const game = gameSequence
    void loadPostGameShareAutoShowPreference().then(() => {
      if (game !== gameSequence || !postGameShareAutoShowEnabled.value) return
      schedulePostGameSharePosterRequest()
    })
  }

  const applyPostGamePoster = (value: unknown, openOnReady = true): boolean => {
    const poster = asPoster(value)
    if (!poster || poster.status === 'unavailable') return false

    const canSharePoster = hasPostGameStats(poster)
    postGamePoster.value = poster
    if (openOnReady && canSharePoster) {
      showPostGameShare.value = true
    }
    return canSharePoster
  }

  const requestPostGameSharePoster = async ({
    openOnReady = true,
    refresh = false,
    silent = false,
    analyticsTrigger = '',
    respectAutoShowPreference = false,
  }: PosterRequestOptions = {}) => {
    if (postGameShareLoading.value) return

    const game = gameSequence
    postGameShareLoading.value = true
    try {
      const result = refresh
        ? await electronAPI.postGameShare.refresh()
        : await electronAPI.postGameShare.getLatest()
      if (game !== gameSequence) return
      const shouldOpenOnReady = openOnReady && (
        !respectAutoShowPreference || postGameShareAutoShowEnabled.value
      )

      if (applyPostGamePoster(result.data, shouldOpenOnReady)) {
        if (shouldOpenOnReady && analyticsTrigger) {
          trackShareEvent('post_game_share_modal_open', { trigger: analyticsTrigger })
        }
        return
      }

      if (!silent) {
        statusSink.value = {
          type: 'info',
          message: result.error
            ? t('postGame.unavailable', { error: result.error })
            : t('postGame.noRecentGame'),
        }
      }
    } catch (error) {
      if (game !== gameSequence) return
      console.warn('Failed to request post-game share poster:', error)
      if (!silent) {
        statusSink.value = {
          type: 'error',
          message: t('postGame.generateFailed', { error: getErrorMessage(error) }),
        }
      }
    } finally {
      if (game === gameSequence) postGameShareLoading.value = false
    }
  }

  const openPostGameShareFromFloatingButton = () => {
    trackShareEvent('post_game_share_button_click', { button: 'floating_share' })
    void requestPostGameSharePoster({ openOnReady: true, analyticsTrigger: 'floating_share' })
  }

  const createMockPostGameSharePoster = async () => {
    if (postGameShareLoading.value) return

    trackShareEvent('post_game_share_button_click', { button: 'mock_generate' })
    const game = gameSequence
    postGameShareLoading.value = true
    try {
      const result = await electronAPI.postGameShare.createMock()
      if (game !== gameSequence) return
      const poster = asPoster(result.data)
      if (applyPostGamePoster(poster, true)) {
        trackAnalyticsEvent('post_game_share_mock_success', getAnalyticsParams(poster, {
          trigger: 'mock_generate',
        }))
        return
      }
      throw new Error(result.error || t('postGame.mockFailed'))
    } catch (error) {
      if (game !== gameSequence) return
      console.warn('Failed to create mock post-game share poster:', error)
      trackShareEvent('post_game_share_mock_failure', {
        error_message: getErrorMessage(error),
      })
      statusSink.value = {
        type: 'error',
        message: t('postGame.mockFailedWithReason', { error: getErrorMessage(error) }),
      }
    } finally {
      if (game === gameSequence) postGameShareLoading.value = false
    }
  }

  const schedulePostGameSharePosterRequest = () => {
    if (!postGameShareAutoShowEnabled.value) return
    if (postGameShareTimer) clearTimeout(postGameShareTimer)
    postGameShareTimer = setTimeout(() => {
      postGameShareTimer = null
      void requestPostGameSharePoster({
        openOnReady: true,
        silent: true,
        respectAutoShowPreference: true,
      })
    }, 1200)
  }

  const clearPreviousPoster = () => {
    gameSequence++
    if (postGameShareTimer) clearTimeout(postGameShareTimer)
    postGameShareTimer = null
    postGameShareLoading.value = false
    postGamePoster.value = null
    closePostGameShare()
  }

  onMounted(() => {
    subscriptions.push(
      electronAPI.events.on('game-phase-changed', ({ phase }) => {
        if (phase === 'ChampSelect' || phase === 'GameStart' || phase === 'InProgress') clearPreviousPoster()
      }),
      electronAPI.events.on('post-game-share-ready', handleAutomaticPostGamePoster),
      electronAPI.events.on('game-ended', scheduleAutomaticPostGamePosterRequest),
      electronAPI.events.on('end-of-game', scheduleAutomaticPostGamePosterRequest),
    )
    void loadPostGameShareAutoShowPreference()
    void requestPostGameSharePoster({ openOnReady: false, silent: true })
  })

  onBeforeUnmount(() => {
    clearPreviousPoster()
    subscriptions.splice(0).forEach((unsubscribe) => unsubscribe())
  })

  return {
    showPostGameShare,
    postGamePoster,
    postGameShareLoading,
    shouldShowPostGameFloatingShare,
    postGameShareFloatingLabel,
    closePostGameShare,
    openPostGameShareFromFloatingButton,
    createMockPostGameSharePoster,
    requestPostGameSharePoster,
    setPostGameShareAutoShowEnabled,
  }
}
