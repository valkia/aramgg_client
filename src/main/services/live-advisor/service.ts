import * as electron from 'electron'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorKeyStatusResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorSnapshotResult,
} from '../../../shared/live-advisor-types.ts'
import autoScreenshotService from '../../auto-screenshot-service.ts'
import { getDataLocale, loadChampionRoster } from '../../data-loader.ts'
import store from '../../modules/app-store.ts'
import { getChampionMonitorState } from '../../modules/champion-monitor-state.ts'
import logger from '../../modules/logger.ts'
import { getLCUServiceInstance } from '../lcu/lcu-service.ts'
import { requestLiveMatchAdvice } from './advisor-client.ts'
import { LiveAdvisorApiKeyStore, type SafeStorageAdapter } from './api-key-store.ts'
import {
  buildFallbackMatchSnapshot,
  buildSnapshotFromLiveClientData,
  type RosterChampionEntry,
} from './live-snapshot.ts'

const DEFAULT_SAMPLE_CHAMPION_ID = 81 // Ezreal
const ADVISOR_API_ORIGIN = process.env.ARAMGG_DATA_API_ORIGIN || 'https://data.dtodo.cn'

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
    logger.debug('[live-advisor] failed to load champion roster:', (error as Error).message)
    return []
  }
}

export function getLiveAdvisorKeyStatus(): LiveAdvisorKeyStatusResult {
  return {
    success: true,
    data: keyStore.getStatus(),
  }
}

export function setLiveAdvisorApiKey(rawKey: unknown): LiveAdvisorKeyStatusResult {
  const saved = keyStore.saveKey(rawKey)
  if (!saved.ok) {
    return {
      success: false,
      errorCode: 'invalid_api_key_format',
      error: saved.error,
      data: keyStore.getStatus(),
    }
  }
  logger.info('[live-advisor] personal API key updated', {
    storageMode: saved.status.storageMode,
    maskedKey: saved.status.maskedKey,
  })
  return {
    success: true,
    data: saved.status,
  }
}

export function clearLiveAdvisorApiKey(): LiveAdvisorKeyStatusResult {
  const status = keyStore.clearKey()
  logger.info('[live-advisor] personal API key cleared')
  return {
    success: true,
    data: status,
  }
}

export async function collectLiveAdvisorSnapshot(options?: {
  fallbackChampionId?: number | null
  useSampleMatch?: boolean
}): Promise<LiveAdvisorSnapshotResult> {
  const locale = getDataLocale()
  const roster = await loadSafeRoster()
  const monitor = getChampionMonitorState()
  const augmentState = autoScreenshotService.getLiveAdvisorAugmentState()
  const fallbackId =
    normalizePositiveInt(options?.fallbackChampionId) ??
    normalizePositiveInt(monitor.selectedChampionId) ??
    normalizePositiveInt(monitor.lastChampionId)

  if (!options?.useSampleMatch) {
    try {
      const liveClient = await getLCUServiceInstance().getLiveClientAllGameData()
      if (liveClient?.status === 200 && liveClient.data) {
        const snapshot = buildSnapshotFromLiveClientData({
          allGameData: liveClient.data,
          roster,
          augmentState,
          locale,
          fallbackChampionId: fallbackId,
        })
        if (snapshot) {
          return { success: true, data: snapshot }
        }
      }
    } catch (error) {
      logger.debug('[live-advisor] live client probe failed:', (error as Error).message)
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
    })
    return { success: true, data: snapshot }
  }

  if (!fallbackId) {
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
  return { success: true, data: snapshot }
}

export async function analyzeLiveMatch(
  options: LiveAdvisorAnalyzeOptions = {},
): Promise<LiveAdvisorAnalyzeResult> {
  const apiKey = keyStore.readPlainKey()
  if (!apiKey) {
    return {
      success: false,
      errorCode: 'missing_api_key',
      error: 'Please configure your personal aramgg API key first.',
    }
  }

  const snapshotResult = await collectLiveAdvisorSnapshot({
    fallbackChampionId: options.fallbackChampionId,
    useSampleMatch: options.useSampleMatch,
  })
  const snapshot: LiveAdvisorMatchSnapshot | null = snapshotResult.data ?? null
  if (!snapshot) {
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

  const result = await requestLiveMatchAdvice({
    apiOrigin: ADVISOR_API_ORIGIN,
    apiKey,
    locale: snapshot.locale,
    requestBody,
    snapshot,
  })

  if (result.success) {
    logger.info('[live-advisor] analyze succeeded', {
      source: snapshot.source,
      championId: snapshot.summary.myChampionId,
      enemies: snapshot.summary.enemyCount,
      candidates: requestBody.candidateAugments?.length ?? 0,
      latencyMs: result.data?.meta.latencyMs ?? null,
      creditsRemaining: result.quota?.creditsRemaining ?? null,
      tier: result.quota?.advisorTier ?? null,
    })
  } else {
    logger.warn('[live-advisor] analyze failed', {
      source: snapshot.source,
      httpStatus: result.httpStatus ?? null,
      errorCode: result.errorCode ?? null,
    })
  }

  return result
}
