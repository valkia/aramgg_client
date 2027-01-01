import type { GameflowPhase, OperationResult } from '../../../shared/ipc-contract.ts'
import { remainingItemAdvice } from '../../../shared/owned-items.ts'
import { LATE_STACK_SECONDS } from '../../../shared/item-rules.ts'
import type {
  LiveAdvisorAnalyzeOptions,
  LiveAdvisorAnalyzeResult,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRecap,
  LiveAdvisorRecapHistory,
  LiveAdvisorRecapDecision,
  LiveAdvisorSessionUpdate,
  LiveAdvisorTrigger,
} from '../../../shared/live-advisor-types.ts'
import { getDataLocale } from '../../data-loader.ts'
import autoScreenshotService from '../../auto-screenshot-service.ts'
import store from '../../modules/app-store.ts'
import logger from '../../modules/logger.ts'
import { notifyAllWindows, notifyLiveAdvisorSession } from '../../modules/window-manager.ts'
import { showCurrentChampionGuide } from '../../modules/champion-guide.ts'
import { getLCUServiceInstance } from '../lcu/lcu-service.ts'
import type { PostGameSharePosterData } from '../post-game-share.ts'
import {
  applyAdviceToMatch,
  buildMatchRecap,
  mergeFinalStatsIntoRecap,
  observeRecommendedItems,
  type RecapAugmentMeta,
} from './helpers/recap-builder.ts'
import {
  clearPersistedSessionAugments,
  syncSnapshotPersistedAugments,
} from './helpers/session-augments-store.ts'
import { readLiveAdvisorPlayer, withOpeningOffer } from './live-snapshot.ts'
import { getLiveAdvisorRecapHistory, isRecapLimit, persistRecaps, sameRecaps } from './helpers/recap-history.ts'
import { analyzeLiveMatch, checkLiveAdvisorCredits, collectLiveAdvisorSnapshot, hasLiveAdvisorApiKey } from './service.ts'

const POLL_MS = 2000
const QUOTA_RESET_KEY = 'liveAdvisor.quotaResetAt'
const DAY_MS = 86_400_000
const DEATH_DEDUP_MS = 10_000
const OFFER_GAP_MS = 2 * POLL_MS
const WEAPON_OF_DESTINY = 3081
type Player = NonNullable<ReturnType<typeof readLiveAdvisorPlayer>>
type GameTrigger = Exclude<LiveAdvisorTrigger, 'manual'>
type AutoTrigger = { kind: Exclude<LiveAdvisorRecapDecision['trigger'], 'manual'>; pending: boolean; retried: boolean }
type Selection = AutoTrigger & { pickedAugmentId: number | null; decision: LiveAdvisorRecapDecision | null }
type Match = {
  player: Player | null
  candidateKey: string
  selection: Selection | null
  hiddenOffer?: { selection: Selection; key: string; until: number }
  destiny: AutoTrigger | null
  death: AutoTrigger | null
  autoRequestAfter: number
  lastAnalysis?: { at: number; input: string; gold?: number; deathCount?: number | null }
  snapshot: LiveAdvisorMatchSnapshot | null
  timeline: LiveAdvisorRecap['timeline']
  lastAdvice: LiveAdvisorRecap['lastAdvice']
  decisions: LiveAdvisorRecapDecision[]
  enemyThreats: string[]
  enemyAdShare: number | null
  enemyApShare: number | null
  augmentMeta: Map<number, RecapAugmentMeta>
  recap: LiveAdvisorRecap | null
  interruptedAt?: number
}

let match: Match | null = null
let phase: GameflowPhase | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let unsubscribeAugmentEvents: (() => void) | null = null
let unsubscribeAutoPreference: (() => void) | undefined
let autoRevision = 0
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
export { getLiveAdvisorRecapHistory }
export const getLiveAdvisorRecap = () => getLiveAdvisorRecapHistory().entries[0] ?? null
export const getLiveAdvisorRecapToken = () => match

function updateHistory(history: LiveAdvisorRecapHistory) {
  if (!persistRecaps(history)) return { success: false }
  // A late end-of-game response must not restore a deleted match.
  if (match?.recap && !history.entries.some(entry => entry.endedAt === match?.recap?.endedAt)) match.recap = null
  notifyAllWindows('live-advisor-recap-ready', history.entries[0] ?? null)
  return { success: true }
}

export function deleteLiveAdvisorRecap(endedAt: unknown) {
  const history = getLiveAdvisorRecapHistory()
  const entries = history.entries.filter(entry => entry.endedAt !== endedAt)
  if (entries.length === history.entries.length) return { success: false }
  return updateHistory({ ...history, entries })
}

export function setLiveAdvisorRecapLimit(limit: unknown, expected: unknown) {
  const history = getLiveAdvisorRecapHistory()
  if (!isRecapLimit(limit) || !sameRecaps(history, expected)) return { success: false }
  return updateHistory({ limit, entries: history.entries.slice(0, limit) })
}

export function clearLiveAdvisorRecaps(expected: unknown) {
  const history = getLiveAdvisorRecapHistory()
  if (!sameRecaps(history, expected)) return { success: false }
  return updateHistory({ limit: history.limit, entries: [] })
}

function publish(update: Partial<LiveAdvisorSessionUpdate>) {
  const previous = sessionState()
  state = { ...previous, ...update, revision: previous.revision + 1 }
  notifyLiveAdvisorSession(state, state.quotaResetAt !== previous.quotaResetAt)
}

function saveRecap(current: Match, replaces?: number) {
  if (!current.recap) return
  current.recap = {
    ...current.recap,
    lastAdvice: current.lastAdvice,
    decisions: current.decisions.slice(),
    ...(current.enemyThreats.length ? { enemyThreats: current.enemyThreats } : {}),
    ...(current.enemyAdShare != null ? { enemyAdShare: current.enemyAdShare } : {}),
    ...(current.enemyApShare != null ? { enemyApShare: current.enemyApShare } : {}),
  }
  const { limit, entries } = getLiveAdvisorRecapHistory()
  const recap = current.recap
  const older = entries.filter(entry => entry.endedAt !== recap.endedAt && entry.endedAt !== replaces)
  updateHistory({ limit, entries: [recap, ...older].slice(0, limit) })
}

export function applyLiveAdvisorFinalStats(data: PostGameSharePosterData, token: Match | null) {
  const recap = match?.recap
  if (!match || token !== match || !recap || data.champion.id !== recap.championId) return
  if (data.status === 'ready') match.recap = mergeFinalStatsIntoRecap(recap, data, match.augmentMeta)
  else if (data.status === 'partial' && data.finalItemIds) match.recap = { ...recap, itemIds: data.finalItemIds }
  else return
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
  // Only a direct None -> InProgress reconnect can continue the previous provisional recap.
  // Read at finalization so a review deleted during play stays deleted.
  const previous = current.interruptedAt ? getLiveAdvisorRecap() : null
  let replaces: number | undefined
  if (previous && previous.endedAt === current.interruptedAt && previous.outcome === 'unknown' &&
      previous.championId === current.snapshot.summary.myChampionId && previous.durationSeconds != null) {
    const elapsed = current.player.gameTimeSeconds - previous.durationSeconds
    if (elapsed >= 0 && Math.abs(Date.now() - previous.endedAt - elapsed * 1000) <= 8000) {
      replaces = previous.endedAt
      current.decisions = [...(previous.decisions ?? []), ...current.decisions].slice(-12)
      current.lastAdvice ??= previous.lastAdvice
      current.timeline = [...(previous.timeline ?? []), ...current.timeline.filter(event => event.trigger !== 'match-start')].slice(-24)
      for (const augment of previous.augments) {
        if (!current.augmentMeta.has(augment.id)) current.augmentMeta.set(augment.id, augment)
      }
    }
  }
  current.recap = buildMatchRecap({ ...current, snapshot: current.snapshot, player: current.player })
  saveRecap(current, replaces)
}

function detachMatchEvents() {
  unsubscribeAugmentEvents?.()
  unsubscribeAugmentEvents = null
  unsubscribeAutoPreference?.()
  unsubscribeAutoPreference = undefined
}

function clearPendingAdvice(current: Match) {
  for (const trigger of [current.selection, current.hiddenOffer?.selection, current.death, current.destiny]) {
    if (trigger) trigger.pending = false
  }
}

// 各区服只看本人已选列表。已持有、恢复记录和当时不能分析的选择只记一次，不延后补扣。
function observeDestiny(current: Match, myAugments: number[] | undefined, initial = false) {
  if (current.destiny || !myAugments?.includes(WEAPON_OF_DESTINY)) return
  const pending = !initial && store.get('liveAdvisor.autoRequests') !== false &&
    !getLiveAdvisorSession().quotaResetAt && hasLiveAdvisorApiKey()
  current.destiny = { kind: 'destiny', pending, retried: false }
}

export function setLiveAdvisorGameflow(next: GameflowPhase) {
  if (next === phase) return
  const interruptedAt = phase === 'None' ? match?.recap?.endedAt : undefined
  const wasPlaying = phase === 'InProgress'
  phase = next
  if (timer) clearTimeout(timer)
  timer = null
  detachMatchEvents()
  if (wasPlaying && match) finishMatch(match)
  if (next !== 'InProgress' && next !== 'None') clearPersistedSessionAugments(store)
  if (next === 'ChampSelect' || next === 'GameStart') match = null
  publish({ snapshot: null, trigger: null, result: null, analyzing: false })
  if (next !== 'InProgress') return

  const current = createEmptyMatch()
  current.interruptedAt = interruptedAt
  match = current
  unsubscribeAutoPreference = store.onDidChange?.('liveAdvisor.autoRequests', enabled => {
    if (enabled !== false) return
    autoRevision++
    clearPendingAdvice(current)
  })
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
  // Hide stale choices immediately, but preserve the round across a short detection gap.
  if (!candidateKey && current.selection) {
    if (current.selection.pickedAugmentId == null && current.player?.myAugments.join(',') === player.myAugments.join(',')) {
      current.hiddenOffer = { selection: current.selection, key: current.candidateKey, until: Date.now() + OFFER_GAP_MS }
    }
    current.selection = null
  } else if (candidateKey && candidatesChanged) {
    const resume = current.hiddenOffer?.key === candidateKey ? current.hiddenOffer.selection : null
    if (!resume) triggers.push('augments')
    current.selection ??= resume ?? { kind: 'augments', pending: true, retried: false, pickedAugmentId: null, decision: null }
    current.hiddenOffer = undefined
  }
  current.player = player
  current.candidateKey = candidateKey
  for (const trigger of triggers) current.timeline.push({ trigger, gameTimeSeconds: player.gameTimeSeconds, candidateCount: candidateIds.length })
  current.timeline = current.timeline.slice(-24)
  return { triggers, candidatesChanged }
}

function canAnalyzeAutomatically(current: Match) {
  if (!current.death?.pending && !current.selection?.pending && !current.destiny?.pending) return false
  if (store.get('liveAdvisor.autoRequests') === false) {
    clearPendingAdvice(current)
    return false
  }
  // 已选结果有时比 OCR 清空上一轮候选更早到达。等候选消失后再发出装请求。
  if (current.destiny?.pending && current.candidateKey) return false
  return !getLiveAdvisorSession().quotaResetAt && !analysisInFlight && Date.now() >= current.autoRequestAfter &&
    hasLiveAdvisorApiKey()
}

function analysisInput(snapshot: LiveAdvisorMatchSnapshot) {
  // Nobody makes a new purchase by rearranging slots. Keep actual quantities and card order.
  const request = snapshot.request
  return JSON.stringify([snapshot.locale, {
    ...request,
    gold: undefined,
    allyChampions: inventoryKey(request.allyChampions ?? []),
    enemyChampions: inventoryKey(request.enemyChampions ?? []),
    myItems: inventoryKey(snapshot.inventory?.itemIds ?? request.myItems ?? []),
    enemyKeyItems: inventoryKey(request.enemyKeyItems ?? []),
    gameState: { ...request.gameState, gameTimeSeconds: undefined, critChancePercent: undefined, abilityHaste: undefined },
  }])
}

function inventoryKey(ids: number[]) {
  return [...ids].sort((a, b) => a - b).join(',')
}

function refreshShop(current: Match, player: Player) {
  const snapshot = current.snapshot
  if (!snapshot) return
  const old = snapshot.inventory
  const { inventory, gold } = player
  const goldChanged = player.isDead && gold != null && gold !== snapshot.summary.gold
  const coverageChanged = old && (old.alliesWithAntiHeal !== inventory.alliesWithAntiHeal ||
    old.alliesWithThorns !== inventory.alliesWithThorns || old.alliesWithShieldBreak !== inventory.alliesWithShieldBreak)
  if (!goldChanged && !coverageChanged) return
  // Reuse the existing poll. Do not reload the roster, persist augments, or trigger an analysis.
  current.snapshot = {
    ...snapshot, inventory, capturedAt: Date.now(),
    ...(goldChanged && gold != null ? {
      request: { ...snapshot.request, gold },
      summary: { ...snapshot.summary, gold },
    } : {}),
  }
  publish({ snapshot: current.snapshot })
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
  if (current.hiddenOffer && Date.now() > current.hiddenOffer.until) current.hiddenOffer = undefined
  const selectionBeforePoll = current.selection ?? current.hiddenOffer?.selection
  const previousOffer = current.candidateKey || current.hiddenOffer?.key || ''
  if (selectionBeforePoll && owned.length < myAugments.length) {
    const added = myAugments.filter(id => !owned.includes(id))
    if (added.length === 1 && previousOffer.split(',').includes(String(added[0]))) {
      selectionBeforePoll.pickedAugmentId = added[0]
      if (selectionBeforePoll.decision) selectionBeforePoll.decision.pickedAugmentId = added[0]
    }
  }
  if (owned.join(',') !== myAugments.join(',')) current.hiddenOffer = undefined
  observeRecommendedItems(current.decisions, current.player, player)
  const previousItems = current.player?.itemIds
  const itemsChanged = previousItems && inventoryKey(previousItems) !== inventoryKey(player.itemIds)
  const previousTime = current.player?.gameTimeSeconds
  const enteredLateShop = previousTime != null && previousTime < LATE_STACK_SECONDS && player.gameTimeSeconds >= LATE_STACK_SECONDS
  const { triggers, candidatesChanged } = recordTriggers(current, player, candidates)
  const destiny = current.destiny
  if (destiny?.pending && (!myAugments.includes(WEAPON_OF_DESTINY) ||
      getLiveAdvisorSession().quotaResetAt)) destiny.pending = false
  const canAnalyze = canAnalyzeAutomatically(current)
  const ownedChanged = owned.join(',') !== myAugments.join(',')
  // Refresh the local guide on purchases and sales without creating a paid trigger.
  if (triggers.length || candidatesChanged || ownedChanged || itemsChanged || enteredLateShop || canAnalyze || current.snapshot?.locale !== getDataLocale()) {
    const rawSnapshot = (await collectLiveAdvisorSnapshot({}, response)).data
    // 采集期间刚选中时，交给已唤醒的下一轮统一处理，避免旧的阵亡请求重复扣点。
    if (!isCurrent(current) || destiny !== current.destiny) return
    if (rawSnapshot?.source === 'live-client') {
      const restore = typeof autoScreenshotService.restoreSessionSelectedAugments === 'function'
        ? (ids: number[]) => autoScreenshotService.restoreSessionSelectedAugments(ids)
        : undefined
      const synced = syncSnapshotPersistedAugments(store, rawSnapshot, player.gameTimeSeconds, restore)
      if (synced !== rawSnapshot) observeDestiny(current, synced.request.myAugments, true)
      const snapshot = withOpeningOffer(synced, current.snapshot)
      current.snapshot = snapshot
      publish({ snapshot, trigger: triggers.at(-1) ?? sessionState().trigger })
    } else if (canAnalyze) return
  } else refreshShop(current, player)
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
    if (recent && Date.now() - recent.at < DEATH_DEDUP_MS && recent.input === analysisInput(snapshot)) {
      const gold = snapshot.request.gold
      // A transient alive reading can split one death while passive gold continues ticking.
      const sameDeath = recent.deathCount != null && recent.deathCount > 0 && recent.deathCount === player.deaths
      if (gold === recent.gold || (sameDeath && gold != null && recent.gold != null && gold > recent.gold)) return
    }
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
  const autoAtStart = autoRevision
  const started = Date.now()
  const selection = current?.selection ?? null
  const trigger = autoTrigger?.kind ?? 'manual'
  const deathCount = trigger === 'death' ? current?.player?.deaths : undefined
  if (current && isCurrent(current)) publish({ analyzing: true, result: null, trigger })
  try {
    const response = !snapshot && current
      ? await analyzeLiveMatch(options, undefined, current.snapshot)
      : await analyzeLiveMatch(options, snapshot)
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
    if (limiterUnavailable && autoTrigger && !autoTrigger.retried && autoAtStart === autoRevision) {
      autoTrigger.retried = true
      autoTrigger.pending = true
    }
    if (result.snapshot?.source === 'live-client') {
      if (result.success && result.data) {
        if (autoTrigger) current.lastAnalysis = {
          at: started, input: analysisInput(result.snapshot), gold: result.snapshot.request.gold, deathCount,
        }
        const data = remainingItemAdvice(result.data, current.player?.itemIds ?? result.snapshot.request.myItems,
          current.snapshot?.request.myAugments ?? result.snapshot.request.myAugments)
        applyAdviceToMatch({ target: current, trigger, snapshot: result.snapshot, data, selection })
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
    if (isCurrent(current)) publish({ result, snapshot: current.snapshot, analyzing: false })
    if (autoTrigger && result.success && result.snapshot?.source === 'live-client' &&
        (result.data?.itemRecommendation?.nextItems.length || result.data?.augmentRecommendation?.candidates.some(choice => choice.found))) {
      const advised = result.snapshot
      const stillWanted = () => {
        if (revision !== keyRevision || autoAtStart !== autoRevision || !isCurrent(current) || sessionState().result !== result) return false
        if (result.data && trigger !== 'augments' &&
            !remainingItemAdvice(result.data, current.player?.itemIds, current.snapshot?.request.myAugments).itemRecommendation?.nextItems.length &&
            !result.data.augmentRecommendation?.candidates.some(choice => choice.found)) return false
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
    if (current && isCurrent(current)) publish({ result, analyzing: false })
    return result
  } finally {
    analysisInFlight = false
    if (current && isCurrent(current)) {
      if (sessionState().analyzing) publish({ analyzing: false })
      if (canAnalyzeAutomatically(current)) wakePollNow(current)
    }
  }
}

export function analyzeLiveAdvisorManually(options: LiveAdvisorAnalyzeOptions) {
  return runAnalysis(options, phase === 'InProgress' && !options.useSampleMatch ? match : null)
}
