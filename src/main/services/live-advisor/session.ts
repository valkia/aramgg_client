import type { GameflowPhase } from '../../../shared/ipc-contract.ts'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRecap,
  LiveAdvisorSessionUpdate,
  LiveAdvisorTrigger,
} from '../../../shared/live-advisor-types.ts'
import { getDataLocale } from '../../data-loader.ts'
import autoScreenshotService from '../../auto-screenshot-service.ts'
import store from '../../modules/app-store.ts'
import logger from '../../modules/logger.ts'
import { notifyAllWindows } from '../../modules/window-manager.ts'
import { getLCUServiceInstance } from '../lcu/lcu-service.ts'
import type { PostGameSharePosterData } from '../post-game-share.ts'
import {
  clearPersistedSessionAugments,
  loadPersistedSessionAugments,
  savePersistedSessionAugments,
} from './helpers/session-augments-store.ts'
import { readLiveAdvisorPlayer } from './live-snapshot.ts'
import { analyzeLiveMatch, collectLiveAdvisorSnapshot, hasLiveAdvisorApiKey } from './service.ts'

const POLL_MS = 2000
const RECAP_KEY = 'liveAdvisor.lastRecap'
type Player = NonNullable<ReturnType<typeof readLiveAdvisorPlayer>>
type GameTrigger = Exclude<LiveAdvisorTrigger, 'manual'>
type Match = {
  player: Player | null
  candidateKey: string
  selectionRequested: boolean
  selectionRetryUsed: boolean
  deathPending: boolean
  snapshot: LiveAdvisorMatchSnapshot | null
  timeline: LiveAdvisorRecap['timeline']
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  recap: LiveAdvisorRecap | null
}

let match: Match | null = null
let phase: GameflowPhase | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let unsubscribeAugmentEvents: (() => void) | null = null
let analysisInFlight = false
let pollInFlight = false
let pollPending = false
let state: LiveAdvisorSessionUpdate = { revision: 0, snapshot: null, trigger: null, analyzing: false, result: null }

export const getLiveAdvisorSession = () => state
export const getLiveAdvisorRecap = () => (store.get(RECAP_KEY) as LiveAdvisorRecap | undefined) ?? null
export const getLiveAdvisorRecapToken = () => match

function publish(update: Partial<LiveAdvisorSessionUpdate>) {
  state = { ...state, ...update, revision: state.revision + 1 }
  notifyAllWindows('live-advisor-session-changed', state)
}

function saveRecap(current: Match) {
  if (!current.recap) return
  current.recap = { ...current.recap, lastAdvice: current.lastAdvice }
  try { store.set(RECAP_KEY, current.recap) }
  catch (error) { logger.warn('[live-advisor] recap save failed', (error as Error).message) }
  notifyAllWindows('live-advisor-recap-ready', current.recap)
}

export function applyLiveAdvisorFinalStats(data: PostGameSharePosterData, token: Match | null) {
  const recap = match?.recap
  if (!match || token !== match || !recap || data.status !== 'ready' || data.champion.id !== recap.championId) return
  const augments = data.augments.flatMap(augment => {
    const id = augment.augmentId ?? augment.id
    return typeof id === 'number' && id > 0 ? [{ id, name: augment.name || null }] : []
  })
  match.recap = {
    ...recap, outcome: data.result, durationSeconds: data.durationSeconds ?? recap.durationSeconds,
    kills: data.stats.kills ?? recap.kills, deaths: data.stats.deaths ?? recap.deaths,
    assists: data.stats.assists ?? recap.assists, augments: augments.length ? augments : recap.augments,
  }
  saveRecap(match)
}

function finishMatch(current: Match) {
  const { snapshot, player } = current
  if (!snapshot || !player || current.recap) return
  current.recap = {
    championId: snapshot.summary.myChampionId, championName: snapshot.summary.myChampionName,
    endedAt: Date.now(), outcome: 'unknown', durationSeconds: player.gameTimeSeconds,
    kills: player.kills, deaths: player.deaths, assists: player.assists, itemIds: player.itemIds,
    augments: (snapshot.request.myAugments ?? []).map(id => ({ id, name: null })),
    timeline: current.timeline, lastAdvice: current.lastAdvice,
  }
  saveRecap(current)
}

function detachAugmentEvents() {
  if (unsubscribeAugmentEvents) {
    unsubscribeAugmentEvents()
    unsubscribeAugmentEvents = null
  }
}

export function setLiveAdvisorGameflow(next: GameflowPhase) {
  if (next === phase) return
  const wasPlaying = phase === 'InProgress'
  phase = next
  if (timer) clearTimeout(timer)
  timer = null
  detachAugmentEvents()
  if (wasPlaying && match) finishMatch(match)
  if (next !== 'InProgress' && next !== 'None') {
    clearPersistedSessionAugments(store)
  }
  if (next === 'ChampSelect' || next === 'GameStart') {
    match = null
  }
  publish({ snapshot: null, trigger: null, result: null, analyzing: false })
  if (next !== 'InProgress') return
  const current: Match = {
    player: null, candidateKey: '', selectionRequested: false, selectionRetryUsed: false, deathPending: false,
    snapshot: null, timeline: [], lastAdvice: null, recap: null,
  }
  match = current
  if (typeof autoScreenshotService.onLiveAdvisorAugmentChange === 'function') {
    unsubscribeAugmentEvents = autoScreenshotService.onLiveAdvisorAugmentChange(() => {
      if (isCurrent(current)) wakePollNow(current)
    })
  }
  schedulePoll(current, 0)
}

function isCurrent(current: Match): boolean {
  return current === match && phase === 'InProgress'
}

function wakePollNow(current: Match) {
  if (!isCurrent(current)) return
  if (pollInFlight) {
    pollPending = true
    return
  }
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  schedulePoll(current, 0)
}

function schedulePoll(current: Match, delay = POLL_MS) {
  if (!isCurrent(current) || timer) return
  timer = setTimeout(() => {
    timer = null
    pollInFlight = true
    void poll(current)
      .catch(error => logger.debug('[live-advisor] context poll failed', (error as Error).message))
      .finally(() => {
        pollInFlight = false
        const immediate = pollPending
        pollPending = false
        schedulePoll(current, immediate ? 0 : POLL_MS)
      })
  }, delay)
  timer.unref()
}

function recordTriggers(current: Match, player: Player, candidateIds: number[]): { triggers: GameTrigger[]; candidatesChanged: boolean } {
  const triggers: GameTrigger[] = []
  const candidateKey = candidateIds.join(',')
  const candidatesChanged = current.candidateKey !== candidateKey
  if (!current.player) triggers.push('match-start')
  if (player.isDead === true && current.player?.isDead === false) {
    triggers.push('death')
    current.deathPending = true
  }
  if (player.isDead === false && current.player?.isDead === true) triggers.push('respawn')
  if (player.isDead === false) current.deathPending = false
  if (candidatesChanged && candidateKey) triggers.push('augments')
  if (!candidateKey) {
    current.selectionRequested = false
    current.selectionRetryUsed = false
  }
  current.player = player
  current.candidateKey = candidateKey
  for (const trigger of triggers) current.timeline.push({ trigger, gameTimeSeconds: player.gameTimeSeconds, candidateCount: candidateIds.length })
  current.timeline = current.timeline.slice(-24)
  return { triggers, candidatesChanged }
}

function syncPersistedAugments(snapshot: LiveAdvisorMatchSnapshot, gameTimeSeconds: number): LiveAdvisorMatchSnapshot {
  const championId = snapshot.summary.myChampionId
  const currentOwned = snapshot.request.myAugments ?? []
  if (currentOwned.length > 0) {
    savePersistedSessionAugments(store, { championId, gameTimeSeconds, myAugments: currentOwned })
    return snapshot
  }
  const restored = loadPersistedSessionAugments(store, { championId, gameTimeSeconds })
  if (restored.length === 0) return snapshot
  if (typeof autoScreenshotService.restoreSessionSelectedAugments === 'function') {
    autoScreenshotService.restoreSessionSelectedAugments(restored)
  }
  return {
    ...snapshot,
    request: { ...snapshot.request, myAugments: restored },
    summary: { ...snapshot.summary, myAugmentCount: restored.length },
  }
}

async function poll(current: Match) {
  const response = await getLCUServiceInstance().getLiveClientAllGameData()
  if (!isCurrent(current) || response?.status !== 200) return
  const player = readLiveAdvisorPlayer(response.data)
  if (!player) return
  const augmentState = autoScreenshotService.getLiveAdvisorAugmentState()
  const candidates = augmentState.candidateAugments
  const { triggers, candidatesChanged } = recordTriggers(current, player, candidates)
  const canAnalyze = !analysisInFlight && store.get('liveAdvisor.autoAnalyze') === true &&
    (current.deathPending || (candidates.length > 0 && !current.selectionRequested)) && hasLiveAdvisorApiKey()
  const ownedChanged = (current.snapshot?.request.myAugments ?? []).join(',') !== augmentState.myAugments.join(',')
  if (triggers.length || candidatesChanged || ownedChanged || canAnalyze || current.snapshot?.locale !== getDataLocale()) {
    const rawSnapshot = (await collectLiveAdvisorSnapshot({}, response)).data
    if (!isCurrent(current)) return
    if (rawSnapshot?.source === 'live-client') {
      const snapshot = syncPersistedAugments(rawSnapshot, player.gameTimeSeconds)
      current.snapshot = snapshot
      publish({ snapshot, trigger: triggers.at(-1) ?? state.trigger })
    } else if (canAnalyze) return
  }
  const snapshot = current.snapshot
  if (!snapshot || !canAnalyze || analysisInFlight || store.get('liveAdvisor.autoAnalyze') !== true || !hasLiveAdvisorApiKey()) return
  const hasCandidates = current.candidateKey && snapshot.request.candidateAugments?.join(',') === current.candidateKey
  if (hasCandidates && !current.selectionRequested) {
    current.selectionRequested = true
    current.deathPending = false
    void runAnalysis({}, current, snapshot, 'augments')
  } else if (current.deathPending) {
    current.deathPending = false
    void runAnalysis({}, current, snapshot, 'death')
  }
}

const RETRYABLE_AUTO_ERRORS = new Set(['request_timeout', 'network_error', 'service_unavailable'])

async function runAnalysis(
  options: LiveAdvisorAnalyzeOptions,
  current: Match | null,
  snapshot?: LiveAdvisorMatchSnapshot,
  autoKind?: 'augments' | 'death',
): Promise<LiveAdvisorAnalyzeResult> {
  if (analysisInFlight) return { success: false, errorCode: 'analysis_in_progress' }
  analysisInFlight = true
  if (current && isCurrent(current)) publish({ analyzing: true, result: null, ...(!snapshot ? { trigger: 'manual' } : {}) })
  try {
    const result = await analyzeLiveMatch(options, snapshot)
    if (!current || current !== match) return result
    if (!result.success && autoKind === 'augments' && result.errorCode && RETRYABLE_AUTO_ERRORS.has(result.errorCode) && !current.selectionRetryUsed) {
      current.selectionRetryUsed = true
      current.selectionRequested = false
    }
    if (result.snapshot?.source === 'live-client') {
      if (result.data) {
        current.lastAdvice = {
          item: result.data.itemRecommendation?.nextItems[0]?.name ?? null,
          augment: result.data.augmentRecommendation?.candidates.find(candidate => candidate.found)?.name ?? null,
        }
        if (current.recap) saveRecap(current)
      }
      if (!snapshot && (current.snapshot?.capturedAt ?? 0) <= result.snapshot.capturedAt) {
        current.snapshot = result.snapshot
        if (result.snapshot.request.candidateAugments?.length) current.selectionRequested = true
        if (current.player?.isDead) current.deathPending = false
      }
    }
    if (isCurrent(current)) publish({ result, snapshot: current.snapshot })
    return result
  } catch (error) {
    logger.warn('[live-advisor] analysis interrupted', (error as Error).message)
    const result = { success: false, errorCode: 'upstream_error' } as const
    if (current && isCurrent(current)) publish({ result })
    return result
  } finally {
    analysisInFlight = false
    if (current && isCurrent(current)) {
      publish({ analyzing: false })
      if (current.candidateKey && !current.selectionRequested && store.get('liveAdvisor.autoAnalyze') === true && hasLiveAdvisorApiKey()) {
        wakePollNow(current)
      }
    }
  }
}

export function analyzeLiveAdvisorManually(options: LiveAdvisorAnalyzeOptions) {
  return runAnalysis(options, phase === 'InProgress' && !options.useSampleMatch ? match : null)
}
