import type { SupportedDataLocale } from '../../../shared/ipc-contract.ts'
import type {
  LiveAdvisorMatchSnapshot,
  LiveAdvisorRequestInput,
  LiveAdvisorSamplePreset,
  LiveAdvisorSnapshotSource,
} from '../../../shared/live-advisor-types.ts'
import { MAX_LIVE_ADVISOR_OWNED_AUGMENTS } from '../../../shared/live-advisor-types.ts'
import { counterEffect } from '../../../shared/owned-items.ts'
import {
  buildChampionLookup,
  extractPlayerItemIds,
  extractPlayerKills,
  formatChampionLabel,
  inferAdvantage,
  inferPhase,
  isRecord,
  resolveChampionEntry,
  type RosterChampionEntry,
  uniquePositiveInts,
} from './helpers/snapshot-helpers.ts'
import { resolveSamplePresetConfig } from './sample-presets.ts'
import { resolveLivePlayer } from '../live-player.ts'

export type { RosterChampionEntry }

export interface LiveAdvisorAugmentState { myAugments: number[]; candidateAugments: number[] }

export interface LiveSnapshotDiagnostics {
  playerCount: number
  hasActivePlayer: boolean
  matchedLocalBy: 'identity' | 'fallback-champion' | 'none'
  myTeam: string | null
  gameMode: string | null
  unresolvedRawChampions: string[]
}

function readInventory(players: Record<string, unknown>[], index: number) {
  const local = players[index]
  const team = String(local.team ?? '').trim().toUpperCase()
  const inventory = {
    itemIds: extractPlayerItemIds(local),
    alliesWithAntiHeal: 0, alliesWithThorns: 0, alliesWithShieldBreak: 0,
  }
  if (!team) return inventory
  for (const player of players) {
    if (player === local || String(player.team ?? '').trim().toUpperCase() !== team) continue
    const effects = extractPlayerItemIds(player).map(counterEffect)
    if (effects.includes('antiHeal')) inventory.alliesWithAntiHeal++
    else if (effects.includes('thorns')) inventory.alliesWithThorns++
    if (effects.includes('shieldBreak')) inventory.alliesWithShieldBreak++
  }
  return inventory
}

function currentGold(player: Record<string, unknown>): number | null {
  const value = player.currentGold
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const gold = Number(value)
  return Number.isFinite(gold) && gold >= 0 ? Math.floor(gold) : null
}

function liveCombatStats(player: Record<string, unknown>) {
  if (!isRecord(player.championStats)) return {}
  const { critChance, abilityHaste } = player.championStats
  return {
    ...(typeof critChance === 'number' && critChance >= 0 && critChance <= 100
      ? { critChancePercent: critChance <= 1 ? critChance * 100 : critChance } : {}),
    ...(typeof abilityHaste === 'number' && abilityHaste >= 0 && abilityHaste <= 1000
      ? { abilityHaste } : {}),
  }
}

// 只在本场内沿用首轮观测。换英雄、时间倒退或恢复时已有选卡，均不从新候选补猜首轮。
export function withOpeningOffer(snapshot: LiveAdvisorMatchSnapshot, previous?: LiveAdvisorMatchSnapshot | null) {
  const { request, summary } = snapshot
  const prior = previous?.request.gameState?.openingAugmentIds
  if (prior && snapshot.source === 'live-client' && previous?.summary.myChampionId === summary.myChampionId &&
      summary.gameTimeSeconds != null && previous.summary.gameTimeSeconds != null &&
      summary.gameTimeSeconds >= previous.summary.gameTimeSeconds) {
    return { ...snapshot, request: { ...request, gameState: { ...request.gameState, openingAugmentIds: prior } } }
  }
  if (request.myAugments?.length && request.gameState?.openingAugmentIds) {
    const gameState = { ...request.gameState }
    delete gameState.openingAugmentIds
    return { ...snapshot, request: { ...request, gameState } }
  }
  return snapshot
}

// 兼容性假设：若 2999 在本人 activePlayer 上提供 myAugments，按已选 ID 列表读取。
// 不扫描其他玩家、装备或候选。缺失或格式不符时仍保留客户端已确认的选择。
function ownedAugments(local: unknown, activePlayer: Record<string, unknown>): number[] {
  const ids = [Array.isArray(local) ? local : [], Array.isArray(activePlayer.myAugments) ? activePlayer.myAugments : []]
  return uniquePositiveInts(ids.flat().filter(id => typeof id === 'number' ||
    (typeof id === 'string' && /^\d+$/.test(id))), MAX_LIVE_ADVISOR_OWNED_AUGMENTS)
}

export function readLiveAdvisorPlayer(data: unknown, localAugments?: number[]) {
  if (!isRecord(data) || !isRecord(data.gameData) || data.gameData.gameMode !== 'KIWI' || !isRecord(data.activePlayer)) return null
  const players = Array.isArray(data.allPlayers) ? data.allPlayers.filter(isRecord) : []
  const { index } = resolveLivePlayer(players, data.activePlayer)
  const player = players[index]
  const time = data.gameData.gameTime
  if (!player || typeof time !== 'number' || !Number.isFinite(time) || time < 0) return null
  const score = isRecord(player.scores) ? player.scores : {}
  const inventory = readInventory(players, index)
  const stat = (key: string) => typeof score[key] === 'number' && Number.isSafeInteger(score[key]) && score[key] >= 0 ? score[key] : null
  return {
    gameTimeSeconds: Math.floor(time),
    isDead: typeof player.isDead === 'boolean' ? player.isDead : null,
    kills: stat('kills'),
    deaths: stat('deaths'),
    assists: stat('assists'),
    itemIds: inventory.itemIds,
    inventory,
    gold: currentGold(data.activePlayer),
    myAugments: ownedAugments(localAugments, data.activePlayer),
  }
}

/**
 * 将 Riot Live Client Data（allgamedata）与本地海克斯实时状态转换为严格脱敏的对局请求体与诊断信息。
 * 不保留任何召唤师名、Riot ID、PUUID 或 gameId。
 */
export function buildSnapshotWithDiagnostics(params: {
  allGameData: unknown
  roster: RosterChampionEntry[]
  augmentState?: LiveAdvisorAugmentState
  locale: SupportedDataLocale
  fallbackChampionId?: number | null
  now?: number
}): { snapshot: LiveAdvisorMatchSnapshot | null; diagnostics: LiveSnapshotDiagnostics } {
  const diagnostics: LiveSnapshotDiagnostics = {
    playerCount: 0, hasActivePlayer: false, matchedLocalBy: 'none', myTeam: null, gameMode: null, unresolvedRawChampions: [],
  }
  if (!isRecord(params.allGameData)) return { snapshot: null, diagnostics }
  const allPlayers = (Array.isArray(params.allGameData.allPlayers) ? params.allGameData.allPlayers : []).filter(isRecord)
  const hasActivePlayer = isRecord(params.allGameData.activePlayer)
  const activePlayer = hasActivePlayer ? (params.allGameData.activePlayer as Record<string, unknown>) : {}
  const gameData = isRecord(params.allGameData.gameData) ? params.allGameData.gameData : {}
  diagnostics.playerCount = allPlayers.length
  diagnostics.hasActivePlayer = hasActivePlayer
  diagnostics.gameMode = typeof gameData.gameMode === 'string' ? gameData.gameMode : null
  if (allPlayers.length === 0) return { snapshot: null, diagnostics }

  const lookup = buildChampionLookup(params.roster)
  const { index: localIndex, matchedBy } = resolveLivePlayer(allPlayers, activePlayer, {
    fallback: player => Boolean(params.fallbackChampionId) && resolveChampionEntry(player, lookup)?.championId === params.fallbackChampionId,
  })
  diagnostics.matchedLocalBy = matchedBy
  if (localIndex < 0) return { snapshot: null, diagnostics }

  const localPlayer = allPlayers[localIndex]!
  const myEntry = resolveChampionEntry(localPlayer, lookup)
  const myChampionId = myEntry?.championId ?? (params.fallbackChampionId ?? 0)
  if (!Number.isSafeInteger(myChampionId) || myChampionId <= 0) {
    diagnostics.unresolvedRawChampions.push(String(localPlayer.rawChampionName ?? localPlayer.championName ?? 'unknown'))
    return { snapshot: null, diagnostics }
  }

  const myTeam = String(localPlayer.team ?? '').trim().toUpperCase()
  diagnostics.myTeam = myTeam || null
  const allyIds: number[] = []
  const enemyIds: number[] = []
  const enemyRawItems: number[] = []
  let allyKills = 0
  let enemyKills = 0

  allPlayers.forEach((player, index) => {
    const team = String(player.team ?? '').trim().toUpperCase()
    const isAlly = myTeam ? team === myTeam : index === localIndex
    if (isAlly) allyKills += extractPlayerKills(player)
    else enemyKills += extractPlayerKills(player)
    if (index === localIndex) return
    const entry = resolveChampionEntry(player, lookup)
    if (entry) (isAlly ? allyIds : enemyIds).push(entry.championId)
    else {
      const raw = String(player.rawChampionName ?? player.championName ?? '').trim()
      if (raw) diagnostics.unresolvedRawChampions.push(raw)
    }
    if (!isAlly) {
      enemyRawItems.push(...extractPlayerItemIds(player))
    }
  })

  const inventory = readInventory(allPlayers, localIndex)
  const myItems = uniquePositiveInts(inventory.itemIds, 12)
  const enemyKeyItems = uniquePositiveInts(enemyRawItems, 30)
  const allyChampions = uniquePositiveInts(allyIds, 4)
  const enemyChampions = uniquePositiveInts(enemyIds, 5)
  const myAugments = ownedAugments(params.augmentState?.myAugments, activePlayer)
  const candidateAugments = uniquePositiveInts(params.augmentState?.candidateAugments ?? [], 4)
  const gold = currentGold(activePlayer)
  const rawTime = gameData.gameTime
  const gameTimeSeconds = typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime >= 0 ? Math.floor(rawTime) : null
  const level = activePlayer.level ?? localPlayer.level
  const firstOffer = gameData.gameMode === 'KIWI' && gameTimeSeconds !== null && gameTimeSeconds <= 90 &&
    (level == null || (typeof level === 'number' && level > 0 && level <= 3)) &&
    !myAugments.length && candidateAugments.length >= 2
  const killsDiff = myTeam ? allyKills - enemyKills : null
  const request: LiveAdvisorRequestInput = {
    myChampion: myChampionId,
    ...(allyChampions.length > 0 ? { allyChampions } : {}),
    ...(enemyChampions.length > 0 ? { enemyChampions } : {}),
    ...(myAugments.length > 0 ? { myAugments } : {}),
    ...(candidateAugments.length > 0 ? { candidateAugments } : {}),
    ...(myItems.length > 0 ? { myItems } : {}),
    ...(enemyKeyItems.length > 0 ? { enemyKeyItems } : {}),
    ...(gold !== null ? { gold } : {}),
    gameState: {
      ...(gameTimeSeconds !== null ? { gameTimeSeconds } : {}),
      ...liveCombatStats(activePlayer),
      ...(firstOffer ? { openingAugmentIds: candidateAugments } : {}),
      phase: inferPhase(gameTimeSeconds, myAugments.length),
      advantage: inferAdvantage(killsDiff),
      ...(killsDiff !== null ? { killsDiff } : {}),
    },
  }

  return {
    diagnostics,
    snapshot: {
      source: 'live-client',
      capturedAt: params.now ?? Date.now(),
      locale: params.locale,
      request,
      inventory,
      summary: {
        myChampionId, myChampionName: formatChampionLabel(myEntry), allyCount: allyChampions.length,
        enemyCount: enemyChampions.length, myItemCount: myItems.length, enemyItemCount: enemyKeyItems.length,
        myAugmentCount: myAugments.length, candidateAugmentCount: candidateAugments.length, gold, gameTimeSeconds, killsDiff,
      },
    },
  }
}

export const buildSnapshotFromLiveClientData = (params: Parameters<typeof buildSnapshotWithDiagnostics>[0]) =>
  buildSnapshotWithDiagnostics(params).snapshot

export function buildFallbackMatchSnapshot(params: {
  championId: number
  source: Exclude<LiveAdvisorSnapshotSource, 'live-client'>
  roster: RosterChampionEntry[]
  augmentState?: LiveAdvisorAugmentState
  locale: SupportedDataLocale
  useSampleEnemies?: boolean
  samplePreset?: LiveAdvisorSamplePreset | null
  now?: number
}): LiveAdvisorMatchSnapshot {
  const entry = buildChampionLookup(params.roster).byId.get(params.championId) ?? null
  const myAugments = uniquePositiveInts(params.augmentState?.myAugments ?? [], MAX_LIVE_ADVISOR_OWNED_AUGMENTS)
  const candidateAugments = uniquePositiveInts(params.augmentState?.candidateAugments ?? [], 4)
  const preset = params.useSampleEnemies ? resolveSamplePresetConfig(params.samplePreset) : null
  const enemyChampions = preset ? preset.enemyChampions : []
  const allyChampions = preset ? preset.allyChampions : []

  const request: LiveAdvisorRequestInput = {
    myChampion: params.championId,
    ...(allyChampions.length > 0 ? { allyChampions } : {}),
    ...(enemyChampions.length > 0 ? { enemyChampions } : {}),
    ...(myAugments.length > 0 ? { myAugments } : {}),
    ...(candidateAugments.length > 0 ? { candidateAugments } : {}),
    ...(preset ? { gold: preset.gold, gameState: { gameTimeSeconds: preset.gameTimeSeconds, phase: 'mid', advantage: 'even', killsDiff: 0 } } : {}),
  }

  return {
    source: params.source,
    capturedAt: params.now ?? Date.now(),
    locale: params.locale,
    request,
    summary: {
      myChampionId: params.championId, myChampionName: formatChampionLabel(entry), allyCount: allyChampions.length,
      enemyCount: enemyChampions.length, myItemCount: 0, enemyItemCount: 0, myAugmentCount: myAugments.length,
      candidateAugmentCount: candidateAugments.length, gold: preset ? preset.gold : null,
      gameTimeSeconds: preset ? preset.gameTimeSeconds : null, killsDiff: preset ? 0 : null,
    },
  }
}
