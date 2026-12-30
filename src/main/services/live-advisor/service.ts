import * as electron from 'electron'
import { advisorDisplaySampleRate } from '../analytics-service.ts'
import { createDisplayReceipts } from './display-receipt.ts'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorKeyStatusResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorSamplePreset,
  LiveAdvisorSnapshotResult,
} from '../../../shared/live-advisor-types.ts'
import autoScreenshotService from '../../auto-screenshot-service.ts'
import { getDataLocale, loadChampionRoster } from '../../data-loader.ts'
import store from '../../modules/app-store.ts'
import { getChampionMonitorState } from '../../modules/champion-monitor-state.ts'
import logger from '../../modules/logger.ts'
import { getLCUServiceInstance } from '../lcu/lcu-service.ts'
import { checkAdvisorCredits, mapClientLocaleToApiLocale, requestLiveMatchAdvice } from './advisor-client.ts'
import { LiveAdvisorApiKeyStore, type SafeStorageAdapter } from './api-key-store.ts'
import { summarizeAnalyzeResultForLog, summarizeRequestForLog, summarizeSnapshotForLog } from './diagnostics.ts'
import {
  buildFallbackMatchSnapshot,
  buildSnapshotWithDiagnostics,
  withOpeningOffer,
  type RosterChampionEntry,
} from './live-snapshot.ts'

const DEFAULT_SAMPLE_CHAMPION_ID = 81 // Ezreal
const ADVISOR_API_ORIGIN = process.env.ARAMGG_DATA_API_ORIGIN || 'https://data.dtodo.cn'
const receipts = createDisplayReceipts(async (ticket, body) => {
  const response = await electron.net.fetch('https://aramgg.com/api/client/v1/advisor-receipt', {
    method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(3000),
    headers: { 'x-aramgg-advisor-receipt': ticket, 'content-type': 'text/plain' }, body,
  })
  return response.status
}, () => advisorDisplaySampleRate() > 0)
export const reportAdvisorDisplay = receipts.report

function resolveElectronSafeStorage(): SafeStorageAdapter | null {
  try {
    return Object.prototype.hasOwnProperty.call(electron, 'safeStorage')
      ? (electron.safeStorage as SafeStorageAdapter)
      : null
  } catch {
    return null
  }
}

const keyStore = new LiveAdvisorApiKeyStore({
  store,
  safeStorage: resolveElectronSafeStorage(),
  apiOrigin: ADVISOR_API_ORIGIN,
})

function normalizePositiveInt(value: unknown): number | null {
  const num = Number(value)
  return Number.isSafeInteger(num) && num > 0 ? num : null
}

async function loadSafeRoster(): Promise<RosterChampionEntry[]> {
  try {
    const roster = await loadChampionRoster(getDataLocale())
    return Array.isArray(roster) ? (roster as RosterChampionEntry[]) : []
  } catch (error) {
    logger.warn('[live-advisor] failed to load champion roster', {
      locale: getDataLocale(),
      error: (error as Error).message,
    })
    return []
  }
}

export function getLiveAdvisorKeyStatus(): LiveAdvisorKeyStatusResult {
  const status = keyStore.getStatus()
  logger.info('[live-advisor] key status checked', {
    configured: status.configured,
    storageMode: status.storageMode,
    encryptionAvailable: status.encryptionAvailable,
    maskedKey: status.maskedKey,
    apiOrigin: status.apiOrigin,
  })
  return { success: true, data: status }
}

export function setLiveAdvisorApiKey(rawKey: unknown): LiveAdvisorKeyStatusResult {
  const saved = keyStore.saveKey(rawKey)
  if (!saved.ok) {
    const trimmed = typeof rawKey === 'string' ? rawKey.trim() : ''
    logger.warn('[live-advisor] personal API key rejected', {
      length: trimmed.length,
      hasExpectedPrefix: trimmed.startsWith('hx_live_'),
      hasWhitespace: /\s/.test(trimmed),
    })
    return {
      success: false,
      errorCode: 'invalid_api_key_format',
      error: saved.error,
      data: keyStore.getStatus(),
    }
  }
  logger.info('[live-advisor] personal API key updated', {
    storageMode: saved.status.storageMode,
    encryptionAvailable: saved.status.encryptionAvailable,
    maskedKey: saved.status.maskedKey,
    apiOrigin: saved.status.apiOrigin,
  })
  return { success: true, data: saved.status }
}

export function clearLiveAdvisorApiKey(): LiveAdvisorKeyStatusResult {
  const status = keyStore.clearKey()
  logger.info('[live-advisor] personal API key cleared')
  return { success: true, data: status }
}

export const hasLiveAdvisorApiKey = (): boolean => Boolean(keyStore.readPlainKey())

export async function checkLiveAdvisorCredits() {
  const apiKey = keyStore.readPlainKey()
  if (!apiKey) return null
  return checkAdvisorCredits({ apiOrigin: ADVISOR_API_ORIGIN, apiKey, locale: getDataLocale() })
}

export async function collectLiveAdvisorSnapshot(options?: {
  fallbackChampionId?: number | null
  useSampleMatch?: boolean
  samplePreset?: LiveAdvisorSamplePreset
}, liveSample?: { status: number; data: unknown }): Promise<LiveAdvisorSnapshotResult> {
  const startedAt = Date.now()
  const locale = getDataLocale()
  const roster = await loadSafeRoster()
  const monitor = getChampionMonitorState()
  const augmentState = autoScreenshotService.getLiveAdvisorAugmentState()
  const fallbackId =
    normalizePositiveInt(options?.fallbackChampionId) ??
    normalizePositiveInt(monitor.selectedChampionId) ??
    normalizePositiveInt(monitor.lastChampionId)

  logger.info('[live-advisor] collect snapshot start', {
    locale,
    rosterCount: roster.length,
    useSampleMatch: Boolean(options?.useSampleMatch),
    monitorPhase: monitor.phase,
    selectedChampionId: monitor.selectedChampionId,
    lastChampionId: monitor.lastChampionId,
    fallbackId,
    myAugments: augmentState.myAugments,
    candidateAugments: augmentState.candidateAugments,
    augmentObservedAt: augmentState.observedAt,
  })

  if (!options?.useSampleMatch) {
    const probeStartedAt = Date.now()
    try {
      const liveClient = liveSample ?? await getLCUServiceInstance().getLiveClientAllGameData()
      const probeDurationMs = Date.now() - probeStartedAt
      if (liveClient?.status === 200 && liveClient.data) {
        const { snapshot, diagnostics } = buildSnapshotWithDiagnostics({
          allGameData: liveClient.data,
          roster,
          augmentState,
          locale,
          fallbackChampionId: fallbackId,
        })
        if (snapshot) {
          logger.info('[live-advisor] live-client snapshot collected', {
            probeDurationMs,
            totalDurationMs: Date.now() - startedAt,
            ...summarizeSnapshotForLog(snapshot, diagnostics),
          })
          return { success: true, data: snapshot }
        }
        logger.warn('[live-advisor] live-client returned 200 but snapshot could not be resolved', {
          probeDurationMs,
          diagnostics,
          fallbackId,
        })
      } else {
        logger.info('[live-advisor] live-client unavailable', {
          probeDurationMs,
          status: liveClient?.status ?? null,
          hasData: Boolean(liveClient?.data),
        })
      }
    } catch (error) {
      logger.warn('[live-advisor] live-client probe threw error', {
        probeDurationMs: Date.now() - probeStartedAt,
        error: (error as Error).message,
      })
    }
  }

  if (options?.useSampleMatch) {
    const sampleChampionId = fallbackId ?? DEFAULT_SAMPLE_CHAMPION_ID
    const snapshot = buildFallbackMatchSnapshot({
      championId: sampleChampionId,
      source: 'sample',
      roster,
      augmentState,
      locale,
      useSampleEnemies: true,
      samplePreset: options.samplePreset ?? null,
    })
    logger.info('[live-advisor] sample snapshot built', {
      samplePreset: options.samplePreset ?? 'high-heal',
      ...summarizeSnapshotForLog(snapshot),
    })
    return { success: true, data: snapshot }
  }

  if (!fallbackId) {
    logger.info('[live-advisor] snapshot empty: no active live match and no fallback champion')
    return { success: true, data: null }
  }

  const source = monitor.phase === 'ChampSelect' ? 'champ-select' : 'fallback'
  const snapshot = buildFallbackMatchSnapshot({
    championId: fallbackId,
    source,
    roster,
    augmentState,
    locale,
    useSampleEnemies: false,
  })
  logger.info('[live-advisor] fallback snapshot built', summarizeSnapshotForLog(snapshot))
  return { success: true, data: snapshot }
}

export async function analyzeLiveMatch(
  options: LiveAdvisorAnalyzeOptions = {},
  capturedSnapshot?: LiveAdvisorMatchSnapshot,
  previousSnapshot?: LiveAdvisorMatchSnapshot | null,
): Promise<LiveAdvisorAnalyzeResult> {
  const { phase } = getChampionMonitorState()
  const useSampleMatch = options.useSampleMatch === true
  const requiresLiveSnapshot = !useSampleMatch && (phase === 'GameStart' || phase === 'InProgress')
  logger.info('[live-advisor] analyze requested', { phase, useSampleMatch })

  const apiKey = keyStore.readPlainKey()
  if (!apiKey) {
    logger.warn('[live-advisor] analyze blocked: missing API key', {
      useSampleMatch,
      fallbackChampionId: options.fallbackChampionId ?? null,
    })
    return {
      success: false,
      errorCode: 'missing_api_key',
      error: 'Please configure your personal aramgg API key first.',
    }
  }

  let snapshot = capturedSnapshot
  if (!snapshot) {
    const { data } = await collectLiveAdvisorSnapshot({
      fallbackChampionId: options.fallbackChampionId, useSampleMatch, samplePreset: options.samplePreset,
    })
    if (data) snapshot = withOpeningOffer(data, previousSnapshot)
  }
  if (requiresLiveSnapshot && snapshot?.source !== 'live-client') {
    logger.warn('[live-advisor] analyze blocked: live snapshot unavailable', { phase, source: snapshot?.source ?? null })
    return { success: false, errorCode: 'live_match_unavailable', ...(snapshot ? { snapshot } : {}) }
  }
  if (!snapshot) {
    logger.warn('[live-advisor] analyze blocked: missing champion snapshot', {
      useSampleMatch,
      fallbackChampionId: options.fallbackChampionId ?? null,
    })
    return {
      success: false,
      errorCode: 'missing_champion',
      error: 'No active match or champion selected.',
    }
  }

  const candidateOverride = Array.isArray(options.candidateAugmentsOverride)
    ? options.candidateAugmentsOverride
        .map((id) => Number(id))
        .filter((id) => Number.isSafeInteger(id) && id > 0)
        .slice(0, 4)
    : null

  const requestBody = {
    ...snapshot.request,
    ...(candidateOverride && candidateOverride.length > 0 ? { candidateAugments: candidateOverride } : {}),
    options: {
      mode: options.mode ?? 'both',
      maxNextItems: options.maxNextItems ?? 4,
    },
  }

  const apiLocale = mapClientLocaleToApiLocale(snapshot.locale)
  const endpointUrl = `${ADVISOR_API_ORIGIN.replace(/\/+$/, '')}/api/v1/${apiLocale}/advise`
  logger.info('[live-advisor] analyze request start', {
    endpointUrl,
    source: snapshot.source,
    locale: snapshot.locale,
    request: summarizeRequestForLog(requestBody),
  })

  const requestStartedAt = Date.now()
  const observationId = globalThis.crypto.randomUUID()
  let measure = false
  let displayPending = false
  try {
    measure = !useSampleMatch && snapshot.source === 'live-client' && ADVISOR_API_ORIGIN === 'https://data.dtodo.cn'
      && Math.random() < advisorDisplaySampleRate() && electron.app?.isPackaged === true
  } catch { /* 统计配置不可用时照常请求建议。 */ }
  const result = await requestLiveMatchAdvice({
    ...(measure ? { onReceipt: (ticket: string) => { displayPending = receipts.begin(observationId, ticket) } } : {}),
    apiOrigin: ADVISOR_API_ORIGIN,
    apiKey,
    locale: snapshot.locale,
    requestBody,
    snapshot,
  })
  const clientDurationMs = Date.now() - requestStartedAt
  // 仅供界面对同一结果去重，不随统计上传。
  result.observationId = observationId
  if (displayPending) result.displayPending = true
  result.durationMs = clientDurationMs
  const logPayload = summarizeAnalyzeResultForLog({ result, endpointUrl, clientDurationMs })

  if (result.success) {
    logger.info('[live-advisor] analyze succeeded', logPayload)
  } else {
    logger.warn('[live-advisor] analyze failed', logPayload)
  }

  return result
}
