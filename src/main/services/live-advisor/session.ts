import type { GameflowPhase, OperationResult } from '../../../shared/ipc-contract.ts'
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
import { showCurrentChampionGuide } from '../../modules/champion-guide.ts'
import { getLCUServiceInstance } from '../lcu/lcu-service.ts'
import type { PostGameSharePosterData } from '../post-game-share.ts'
import {
  applyAdviceToMatch,
  buildMatchRecap,
  mergeFinalStatsIntoRecap,
  type RecapAugmentMeta,
} from './helpers/recap-builder.ts'
import {
  clearPersistedSessionAugments,
  syncSnapshotPersistedAugments,
} from './helpers/session-augments-store.ts'
import { readLiveAdvisorPlayer } from './live-snapshot.ts'
import { analyzeLiveMatch, checkLiveAdvisorCredits, collectLiveAdvisorSnapshot, hasLiveAdvisorApiKey } from './service.ts'

const POLL_MS = 2000
const RECAP_KEY = 'liveAdvisor.lastRecap'
const QUOTA_RESET_KEY = 'liveAdvisor.quotaResetAt'
const DAY_MS = 86_400_000
const DEATH_DEDUP_MS = 10_000
const WEAPON_OF_DESTINY = 3081
type Player = NonNullable<ReturnType<typeof readLiveAdvisorPlayer>>
type GameTrigger = Exclude<LiveAdvisorTrigger, 'manual'>
type AutoTrigger = { kind: Exclude<LiveAdvisorRecapDecision['trigger'], 'manual'>; pending: boolean; retried: boolean }
type Selection = AutoTrigger & { pickedAugmentId: number | null; decision: LiveAdvisorRecapDecision | null }
type Match = {
  player: Player | null
  candidateKey: string
  selection: Selection | null
  destiny: AutoTrigger | null
  death: AutoTrigger | null
  autoRequestAfter: number
  lastAnalysis?: { at: number; input: string }
  snapshot: LiveAdvisorMatchSnapshot | null
  timeline: LiveAdvisorRecap['timeline']
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  decisions: LiveAdvisorRecapDecision[]
  enemyThreats: string[]
  enemyAdShare: number | null
  enemyApShare: number | null
  augmentMeta: Map<number, RecapAugmentMeta>
  recap: LiveAdvisorRecap | null
}

let match: Match | null = null
let phase: GameflowPhase | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let unsubscribeAugmentEvents: (() => void) | null = null
let analysisInFlight = false
let pollInFlight = false
let pollPending = false
let state: LiveAdvisorSessionUpdate | undefined
let keyRevision = 0
let resetTimer: ReturnType<typeof setTimeout> | null = null
let quotaCheck: Promise<OperationResult> | null = null

// 服务端按 UTC 自然日扣费。暂停跨对局、跨重启，只持久化时间。
function nextQuotaReset(now: number) {
  return (Math.floor(now / DAY_MS) + 1) * DAY_MS
}

function scheduleReset(at: number | null) {
  if (resetTimer) clearTimeout(resetTimer)
  resetTimer = at === null ? null : setTimeout(() => setQuotaReset(null), Math.max(0, at - Date.now()))
  resetTimer?.unref()
}

function setQuotaReset(at: number | null) {
  if (sessionState().quotaResetAt === at) return
  quotaCheck = null
  scheduleReset(at)
  try {
    if (at === null) store.delete(QUOTA_RESET_KEY)
    else store.set(QUOTA_RESET_KEY, at)
  } catch {
    logger.warn('[live-advisor] quota pause persistence failed')
  }
  publish({ quotaResetAt: at, result: null })
  if (at === null && match && isCurrent(match)) wakePollNow(match)
}

function sessionState(): LiveAdvisorSessionUpdate {
  if (!state) {
    const saved = store.get(QUOTA_RESET_KEY)
    const quotaResetAt = typeof saved === 'number' && saved === nextQuotaReset(Date.now()) ? saved : null
    state = { revision: 0, quotaResetAt, snapshot: null, trigger: null, analyzing: false, result: null }
    scheduleReset(quotaResetAt)
  }
  return state
}

export function onLiveAdvisorKeyChanged(configured = false) {
  keyRevision++
  quotaCheck = null
  if (configured && getLiveAdvisorSession().quotaResetAt) void refreshLiveAdvisorQuota(true)
  else setQuotaReset(null)
  if (match) {
    match.autoRequestAfter = 0
    match.lastAnalysis = undefined
    if (match.destiny) match.destiny.pending = false
  }
}

export async function refreshLiveAdvisorQuota(keyChanged = false): Promise<OperationResult> {
  if (!getLiveAdvisorSession().quotaResetAt) return { success: true }
  if (quotaCheck) return quotaCheck
  const check = checkLiveAdvisorCredits().catch(() => null).then(available => {
    if (quotaCheck !== check) return { success: false }
    if (available === false) return { success: false, error: 'quota_exceeded' }
    // 换 Key 时查询失败不沿用上一账号的暂停，交给下次正常分析校验。
    if (available || keyChanged) setQuotaReset(null)
    return { success: available === true }
  })
  quotaCheck = check
  try { return await check }
  finally { if (quotaCheck === check) quotaCheck = null }
}

export function getLiveAdvisorSession() {
  // 电脑休眠后计时器可能尚未触发。
  const { quotaResetAt } = sessionState()
  if (quotaResetAt && Date.now() >= quotaResetAt) setQuotaReset(null)
  return sessionState()
}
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
  const previous = sessionState()
  state = { ...previous, ...update, revision: previous.revision + 1 }
  notifyAllWindows('live-advisor-session-changed', state)
}

function saveRecap(current: Match) {
  if (!current.recap) return
  current.recap = {
    ...current.recap,
    lastAdvice: current.lastAdvice,
    decisions: current.decisions.slice(),
    ...(current.enemyThreats.length ? { enemyThreats: current.enemyThreats } : {}),
    ...(current.enemyAdShare != null ? { enemyAdShare: current.enemyAdShare } : {}),
    ...(current.enemyApShare != null ? { enemyApShare: current.enemyApShare } : {}),
  }
  try { store.set(RECAP_KEY, current.recap) }
  catch (error) { logger.warn('[live-advisor] recap save failed', (error as Error).message) }
  notifyAllWindows('live-advisor-recap-ready', current.recap)
}

export function applyLiveAdvisorFinalStats(data: PostGameSharePosterData, token: Match | null) {
  const recap = match?.recap
  if (!match || token !== match || !recap || data.status !== 'ready' || data.champion.id !== recap.championId) return
  match.recap = mergeFinalStatsIntoRecap(recap, data, match.augmentMeta)
  saveRecap(match)
}

function createEmptyMatch(): Match {
  return {
    player: null, candidateKey: '', selection: null, destiny: null, death: null, autoRequestAfter: 0, snapshot: null,
    timeline: [], lastAdvice: null, decisions: [], enemyThreats: [], enemyAdShare: null, enemyApShare: null,
    augmentMeta: new Map(), recap: null,
  }
}

function finishMatch(current: Match) {
  if (!current.snapshot || !current.player || current.recap) return
  current.recap = buildMatchRecap({ ...current, snapshot: current.snapshot, player: current.player })
  saveRecap(current)
}

function detachAugmentEvents() {
  unsubscribeAugmentEvents?.()
  unsubscribeAugmentEvents = null
}

// 各区服只看本人已选列表。已持有、恢复记录和当时不能分析的选择只记一次，不延后补扣。
function observeDestiny(current: Match, myAugments: number[] | undefined, initial = false) {
  if (current.destiny || !myAugments?.includes(WEAPON_OF_DESTINY)) return
  const pending = !initial && !getLiveAdvisorSession().quotaResetAt && hasLiveAdvisorApiKey()
  current.destiny = { kind: 'destiny', pending, retried: false }
}

export function setLiveAdvisorGameflow(next: GameflowPhase) {
  if (next === phase) return
  const wasPlaying = phase === 'InProgress'
  phase = next
  if (timer) clearTimeout(timer)
  timer = null
  detachAugmentEvents()
  if (wasPlaying && match) finishMatch(match)
  if (next !== 'InProgress' && next !== 'None') clearPersistedSessionAugments(store)
  if (next === 'ChampSelect' || next === 'GameStart') match = null
  publish({ snapshot: null, trigger: null, result: null, analyzing: false })
  if (next !== 'InProgress') return

  const current = createEmptyMatch()
  match = current
  if (typeof autoScreenshotService.onLiveAdvisorAugmentChange === 'function') {
    observeDestiny(current, autoScreenshotService.getLiveAdvisorAugmentState().myAugments, true)
    unsubscribeAugmentEvents = autoScreenshotService.onLiveAdvisorAugmentChange(() => {
      if (!isCurrent(current)) return
      observeDestiny(current, autoScreenshotService.getLiveAdvisorAugmentState().myAugments)
      wakePollNow(current)
    })
  }
  schedulePoll(current, 0)
}

const isCurrent = (current: Match) => current === match && phase === 'InProgress'

function wakePollNow(current: Match) {
  if (!isCurrent(current)) return
  if (pollInFlight) { pollPending = true; return }
  if (timer) { clearTimeout(timer); timer = null }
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
    current.death = { kind: 'death', pending: true, retried: false }
  }
  if (player.isDead === false && current.player?.isDead === true) triggers.push('respawn')
  if (player.isDead === false) current.death = null
  if (candidatesChanged && candidateKey) triggers.push('augments')
  if (!candidateKey) current.selection = null
  else if (!current.selection) {
    current.selection = { kind: 'augments', pending: true, retried: false, pickedAugmentId: null, decision: null }
  }
  current.player = player
  current.candidateKey = candidateKey
  for (const trigger of triggers) current.timeline.push({ trigger, gameTimeSeconds: player.gameTimeSeconds, candidateCount: candidateIds.length })
  current.timeline = current.timeline.slice(-24)
  return { triggers, candidatesChanged }
}

function canAnalyzeAutomatically(current: Match) {
  // 已选结果有时比 OCR 清空上一轮候选更早到达。等候选消失后再发出装请求。
  if (current.destiny?.pending && current.candidateKey) return false
  return !getLiveAdvisorSession().quotaResetAt && !analysisInFlight && Date.now() >= current.autoRequestAfter &&
    (current.death?.pending || current.selection?.pending || current.destiny?.pending) && hasLiveAdvisorApiKey()
}

function analysisInput(snapshot: LiveAdvisorMatchSnapshot) {
  // 不因游戏时钟走动重复扣费，金币、装备、阵容和候选变化仍需分析。
  return JSON.stringify([snapshot.locale, snapshot.request], (key, value) => key === 'gameTimeSeconds' ? undefined : value)
}

async function poll(current: Match) {
  const response = await getLCUServiceInstance().getLiveClientAllGameData()
  if (!isCurrent(current) || response?.status !== 200) return
  const augmentState = autoScreenshotService.getLiveAdvisorAugmentState()
  const player = readLiveAdvisorPlayer(response.data, augmentState.myAugments)
  if (!player) return
  const { myAugments } = player
  observeDestiny(current, myAugments, !current.player)
  const candidates = augmentState.candidateAugments
  const owned = current.snapshot?.request.myAugments ?? []
  const selectionBeforePoll = current.selection
  if (selectionBeforePoll && owned.length < myAugments.length) {
    const added = myAugments.filter(id => !owned.includes(id))
    if (added.length === 1) {
      selectionBeforePoll.pickedAugmentId = added[0]
      if (selectionBeforePoll.decision) selectionBeforePoll.decision.pickedAugmentId = added[0]
    }
  }
  const { triggers, candidatesChanged } = recordTriggers(current, player, candidates)
  const destiny = current.destiny
  if (destiny?.pending && (!myAugments.includes(WEAPON_OF_DESTINY) ||
      getLiveAdvisorSession().quotaResetAt)) destiny.pending = false
  const canAnalyze = canAnalyzeAutomatically(current)
  const ownedChanged = owned.join(',') !== myAugments.join(',')
  if (triggers.length || candidatesChanged || ownedChanged || canAnalyze || current.snapshot?.locale !== getDataLocale()) {
    const rawSnapshot = (await collectLiveAdvisorSnapshot({}, response)).data
    // 采集期间刚选中时，交给已唤醒的下一轮统一处理，避免旧的阵亡请求重复扣点。
    if (!isCurrent(current) || destiny !== current.destiny) return
    if (rawSnapshot?.source === 'live-client') {
      const restore = typeof autoScreenshotService.restoreSessionSelectedAugments === 'function'
        ? (ids: number[]) => autoScreenshotService.restoreSessionSelectedAugments(ids)
        : undefined
      const snapshot = syncSnapshotPersistedAugments(store, rawSnapshot, player.gameTimeSeconds, restore)
      if (snapshot !== rawSnapshot) observeDestiny(current, snapshot.request.myAugments, true)
      current.snapshot = snapshot
      publish({ snapshot, trigger: triggers.at(-1) ?? sessionState().trigger })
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
  } else if (destiny?.pending) {
    if (!snapshot.request.myAugments?.includes(WEAPON_OF_DESTINY) || snapshot.request.candidateAugments?.length) return
    destiny.pending = false
    if (death) death.pending = false
    if (!destiny.retried) {
      current.timeline.push({ trigger: 'destiny', gameTimeSeconds: player.gameTimeSeconds, candidateCount: 0 })
      current.timeline = current.timeline.slice(-24)
    }
    void runAnalysis({ mode: 'items' }, current, snapshot, destiny)
  } else if (death?.pending) {
    death.pending = false
    const recent = current.lastAnalysis
    if (recent && Date.now() - recent.at < DEATH_DEDUP_MS && recent.input === analysisInput(snapshot)) return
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
  const revision = keyRevision
  const started = Date.now()
  const selection = current?.selection ?? null
  const trigger = autoTrigger?.kind ?? 'manual'
  if (current && isCurrent(current)) publish({ analyzing: true, result: null, trigger })
  try {
    const response = await analyzeLiveMatch(options, snapshot)
    const result: LiveAdvisorAnalyzeResult = response.success ? { ...response, trigger } : response
    if (revision !== keyRevision) return result
    if (result.errorCode === 'quota_exceeded') {
      const reset = nextQuotaReset(started)
      if (reset > Date.now()) setQuotaReset(reset)
    } else if (result.success) {
      setQuotaReset(null)
    }
    if (!current || current !== match) return result
    const limiterUnavailable = result.errorCode === 'advisor_rate_limit_unavailable'
    const retryAfter = result.quota?.retryAfterSeconds
    if (limiterUnavailable || result.errorCode === 'rate_limited') {
      current.autoRequestAfter = Date.now() + (retryAfter && retryAfter > 0 ? retryAfter : limiterUnavailable ? 5 : 30) * 1000
    }
    if (limiterUnavailable && autoTrigger && !autoTrigger.retried) {
      autoTrigger.retried = true
      autoTrigger.pending = true
    }
    if (result.snapshot?.source === 'live-client') {
      if (result.success && result.data) {
        if (autoTrigger) current.lastAnalysis = { at: started, input: analysisInput(result.snapshot) }
        applyAdviceToMatch({ target: current, trigger, snapshot: result.snapshot, data: result.data, selection })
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
    if (autoTrigger && result.success && result.snapshot?.source === 'live-client' &&
        (result.data?.itemRecommendation?.nextItems.length || result.data?.augmentRecommendation?.candidates.some(choice => choice.found))) {
      const advised = result.snapshot
      const stillWanted = () => {
        if (revision !== keyRevision || !isCurrent(current) || sessionState().result !== result) return false
        if (trigger === 'destiny') {
          const live = autoScreenshotService.getLiveAdvisorAugmentState()
          return current.destiny === autoTrigger && !live.candidateAugments.length &&
            current.player?.myAugments.includes(WEAPON_OF_DESTINY) === true && Boolean(result.data?.itemRecommendation?.nextItems.length)
        }
        if (trigger === 'death') return !current.destiny?.pending && current.death === autoTrigger && current.player?.isDead === true
        return !current.destiny?.pending && current.selection === autoTrigger && current.candidateKey === advised.request.candidateAugments?.join(',') &&
          autoScreenshotService.getLiveAdvisorAugmentState().candidateAugments.join(',') === current.candidateKey
      }
      if (stillWanted()) {
        void showCurrentChampionGuide(trigger === 'destiny' ? 'advisor-destiny' : 'advisor', stillWanted, advised.summary.myChampionId)
          .then(({ success }) => logger.debug('[live-advisor] quick advice', { trigger, shown: success }))
          .catch(() => logger.warn('[live-advisor] quick advice window unavailable'))
      }
    }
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
