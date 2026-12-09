import type { GameflowPhase } from '../../../shared/ipc-contract.ts'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRecap,
  LiveAdvisorRecapDecision,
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
type AutoTrigger = { pending: boolean; retried: boolean }
type Selection = AutoTrigger & { pickedAugmentId: number | null; decision: LiveAdvisorRecapDecision | null }
type Match = {
  player: Player | null
  candidateKey: string
  selection: Selection | null
  death: AutoTrigger | null
  autoRequestAfter: number
  snapshot: LiveAdvisorMatchSnapshot | null
  timeline: LiveAdvisorRecap['timeline']
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  decisions: LiveAdvisorRecapDecision[]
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

export function deleteLiveAdvisorRecap(endedAt: unknown) {
  if (typeof endedAt !== 'number' || getLiveAdvisorRecap()?.endedAt !== endedAt) return { success: false }
  store.delete(RECAP_KEY)
  if (match?.recap?.endedAt === endedAt) match.recap = null
  notifyAllWindows('live-advisor-recap-ready', null)
  return { success: true }
}

function publish(update: Partial<LiveAdvisorSessionUpdate>) {
  state = { ...state, ...update, revision: state.revision + 1 }
  notifyAllWindows('live-advisor-session-changed', state)
}

function saveRecap(current: Match) {
  if (!current.recap) return
  current.recap = { ...current.recap, lastAdvice: current.lastAdvice, decisions: current.decisions.slice() }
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
    player: null, candidateKey: '', selection: null, death: null, autoRequestAfter: 0,
    snapshot: null, timeline: [], lastAdvice: null, decisions: [], recap: null,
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
    current.death = { pending: true, retried: false }
  }
  if (player.isDead === false && current.player?.isDead === true) triggers.push('respawn')
  if (player.isDead === false) current.death = null
  if (candidatesChanged && candidateKey) triggers.push('augments')
  if (!candidateKey) current.selection = null
  else if (!current.selection) {
    current.selection = { pending: true, retried: false, pickedAugmentId: null, decision: null }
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

function canAnalyzeAutomatically(current: Match) {
  return !analysisInFlight && Date.now() >= current.autoRequestAfter &&
    (current.death?.pending || current.selection?.pending) && hasLiveAdvisorApiKey()
}

async function poll(current: Match) {
  const response = await getLCUServiceInstance().getLiveClientAllGameData()
  if (!isCurrent(current) || response?.status !== 200) return
  const player = readLiveAdvisorPlayer(response.data)
  if (!player) return
  const augmentState = autoScreenshotService.getLiveAdvisorAugmentState()
  const candidates = augmentState.candidateAugments
  const owned = current.snapshot?.request.myAugments ?? []
  const selectionBeforePoll = current.selection
  if (selectionBeforePoll && owned.length < augmentState.myAugments.length) {
    const added = augmentState.myAugments.filter(id => !owned.includes(id))
    if (added.length === 1) {
      selectionBeforePoll.pickedAugmentId = added[0]
      if (selectionBeforePoll.decision) selectionBeforePoll.decision.pickedAugmentId = added[0]
    }
  }
  const { triggers, candidatesChanged } = recordTriggers(current, player, candidates)
  const canAnalyze = canAnalyzeAutomatically(current)
  const ownedChanged = owned.join(',') !== augmentState.myAugments.join(',')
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
  if (!snapshot || !canAnalyze || !canAnalyzeAutomatically(current)) return
  const selection = current.selection
  const death = current.death
  if (selection?.pending && snapshot.request.candidateAugments?.join(',') === current.candidateKey) {
    selection.pending = false
    if (death) death.pending = false
    void runAnalysis({}, current, snapshot, selection)
  } else if (death?.pending) {
    death.pending = false
    void runAnalysis({}, current, snapshot, death)
  }
}

async function runAnalysis(
  options: LiveAdvisorAnalyzeOptions,
  current: Match | null,
  snapshot?: LiveAdvisorMatchSnapshot,
  autoTrigger?: AutoTrigger,
): Promise<LiveAdvisorAnalyzeResult> {
  if (analysisInFlight) return { success: false, errorCode: 'analysis_in_progress' }
  analysisInFlight = true
  const selection = current?.selection ?? null
  const trigger = autoTrigger ? (autoTrigger === selection ? 'augments' : 'death') : 'manual'
  if (current && isCurrent(current)) publish({ analyzing: true, result: null, ...(!snapshot ? { trigger: 'manual' } : {}) })
  try {
    const result = await analyzeLiveMatch(options, snapshot)
    if (!current || current !== match) return result
    const limiterUnavailable = result.errorCode === 'advisor_rate_limit_unavailable'
    if (limiterUnavailable || result.errorCode === 'rate_limited') {
      const retryAfter = result.quota?.retryAfterSeconds
      const delay = retryAfter && retryAfter > 0 ? retryAfter : limiterUnavailable ? 5 : 30
      current.autoRequestAfter = Date.now() + delay * 1000
    }
    // The limiter rejects these requests before the server reserves credits.
    if (limiterUnavailable && autoTrigger && !autoTrigger.retried) {
      autoTrigger.retried = true
      autoTrigger.pending = true
    }
    if (result.snapshot?.source === 'live-client') {
      if (result.success && result.data) {
        const item = result.data.itemRecommendation?.nextItems[0]
        const augment = result.data.augmentRecommendation?.candidates.find(candidate => candidate.found)
        current.lastAdvice = {
          item: item?.name ?? null,
          augment: augment?.name ?? null,
        }
        if (item || augment) {
          const decision: LiveAdvisorRecapDecision = {
            trigger,
            gameTimeSeconds: result.snapshot.summary.gameTimeSeconds ?? null,
            gold: result.snapshot.summary.gold ?? null,
            killsDiff: result.snapshot.summary.killsDiff ?? null,
            item: item ? { name: item.name, reason: item.reasons?.[0] ?? null } : null,
            augment: augment ? { name: augment.name, reason: augment.reasons?.[0] ?? null } : null,
            pickedAugmentId: null,
          }
          if (augment && selection && result.snapshot.request.candidateAugments?.length) {
            decision.pickedAugmentId = selection.pickedAugmentId
            selection.decision = decision
          }
          current.decisions = [...current.decisions, decision].slice(-12)
        }
        if (current.recap) saveRecap(current)
      }
      if (!snapshot && (current.snapshot?.capturedAt ?? 0) <= result.snapshot.capturedAt) {
        current.snapshot = result.snapshot
        if (!limiterUnavailable) {
          if (current.selection && result.snapshot.request.candidateAugments?.join(',') === current.candidateKey) {
            current.selection.pending = false
          }
          if (current.death) current.death.pending = false
        }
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
      if (canAnalyzeAutomatically(current)) wakePollNow(current)
    }
  }
}

export function analyzeLiveAdvisorManually(options: LiveAdvisorAnalyzeOptions) {
  return runAnalysis(options, phase === 'InProgress' && !options.useSampleMatch ? match : null)
}
