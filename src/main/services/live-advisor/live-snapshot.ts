import type { SupportedDataLocale } from '../../../shared/ipc-contract.ts'
import type {
  LiveAdvisorAdvantage,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorPhase,
  LiveAdvisorRequestInput,
  LiveAdvisorSamplePreset,
  LiveAdvisorSnapshotSource,
} from '../../../shared/live-advisor-types.ts'
import { MAX_LIVE_ADVISOR_OWNED_AUGMENTS } from '../../../shared/live-advisor-types.ts'
import { resolveSamplePresetConfig } from './sample-presets.ts'

export interface RosterChampionEntry {
  championId: number | string; alias?: string; name?: string; nameCN?: string; nameEN?: string; title?: string
}

type ResolvedChampion = RosterChampionEntry & { championId: number }

export interface LiveAdvisorAugmentState { myAugments: number[]; candidateAugments: number[] }

export interface LiveSnapshotDiagnostics {
  playerCount: number; hasActivePlayer: boolean; matchedLocalBy: 'identity' | 'fallback-champion' | 'none'
  myTeam: string | null; gameMode: string | null; unresolvedRawChampions: string[]
}

const IGNORED_ENEMY_ITEM_IDS = new Set([2052, 220013, 3340, 3363, 3364])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

const normalizeToken = (value: unknown): string =>
  String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')

function extractRawChampionToken(rawChampionName: unknown): string {
  const parts = String(rawChampionName ?? '').trim().split('_')
  return normalizeToken(parts[parts.length - 1])
}

function uniquePositiveInts(values: unknown[], limit: number): number[] {
  const result: number[] = []
  const seen = new Set<number>()
  for (const item of values) {
    const id = Number(item)
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
    seen.add(id)
    result.push(id)
    if (result.length >= limit) break
  }
  return result
}

function buildChampionLookup(roster: RosterChampionEntry[]) {
  const byToken = new Map<string, ResolvedChampion>()
  const byId = new Map<number, ResolvedChampion>()
  for (const entry of roster) {
    const id = Number(entry.championId)
    if (!Number.isSafeInteger(id) || id <= 0) continue
    const champion = { ...entry, championId: id }
    byId.set(id, champion)
    for (const candidate of [entry.alias, entry.name, entry.nameCN, entry.nameEN, entry.title]) {
      const token = normalizeToken(candidate)
      if (token && !byToken.has(token)) byToken.set(token, champion)
    }
  }
  return { byToken, byId }
}

function resolveChampionEntry(
  player: Record<string, unknown>,
  lookup: ReturnType<typeof buildChampionLookup>,
): ResolvedChampion | null {
  const numericId = Number(player.championId)
  if (Number.isSafeInteger(numericId) && numericId > 0 && lookup.byId.has(numericId)) {
    return lookup.byId.get(numericId) ?? null
  }
  return (
    lookup.byToken.get(extractRawChampionToken(player.rawChampionName)) ??
    lookup.byToken.get(normalizeToken(player.championName)) ??
    null
  )
}

function collectPlayerIdentityTokens(record: Record<string, unknown>): Set<string> {
  const tokens = new Set<string>()
  for (const key of ['riotId', 'riotIdGameName', 'summonerName']) {
    const value = normalizeToken(record[key])
    if (value) tokens.add(value)
  }
  return tokens
}

function findLocalPlayerIndex(allPlayers: Record<string, unknown>[], activePlayer: Record<string, unknown>): number {
  const activeTokens = collectPlayerIdentityTokens(activePlayer)
  if (activeTokens.size === 0) return -1
  return allPlayers.findIndex((player) => {
    const playerTokens = collectPlayerIdentityTokens(player)
    for (const token of activeTokens) {
      if (playerTokens.has(token)) return true
    }
    return false
  })
}

export function readLiveAdvisorPlayer(data: unknown) {
  if (!isRecord(data) || !isRecord(data.gameData) || data.gameData.gameMode !== 'KIWI' || !isRecord(data.activePlayer)) return null
  const players = Array.isArray(data.allPlayers) ? data.allPlayers.filter(isRecord) : []
  const player = players[findLocalPlayerIndex(players, data.activePlayer)]
  const time = data.gameData.gameTime
  if (!player || typeof time !== 'number' || !Number.isFinite(time) || time < 0) return null
  const score = isRecord(player.scores) ? player.scores : {}
  const stat = (key: string) => typeof score[key] === 'number' && Number.isSafeInteger(score[key]) && score[key] >= 0 ? score[key] : null
  return {
    gameTimeSeconds: Math.floor(time),
    isDead: typeof player.isDead === 'boolean' ? player.isDead : null,
    kills: stat('kills'), deaths: stat('deaths'), assists: stat('assists'),
    itemIds: uniquePositiveInts(extractPlayerItemIds(player), 12),
  }
}

function extractPlayerItemIds(player: Record<string, unknown>): number[] {
  const items = Array.isArray(player.items) ? player.items : []
  const ids: number[] = []
  for (const item of items) {
    if (!isRecord(item)) continue
    const id = Number(item.itemID ?? item.id)
    if (Number.isSafeInteger(id) && id > 0) ids.push(id)
  }
  return ids
}

function extractPlayerKills(player: Record<string, unknown>): number {
  const kills = Number(isRecord(player.scores) ? player.scores.kills ?? 0 : 0)
  return Number.isFinite(kills) && kills >= 0 ? kills : 0
}

function inferPhase(gameTimeSeconds: number | null, myAugmentCount: number): LiveAdvisorPhase {
  if (typeof gameTimeSeconds === 'number' && gameTimeSeconds > 0) {
    return gameTimeSeconds < 360 ? 'early' : gameTimeSeconds < 660 ? 'mid' : 'late'
  }
  return myAugmentCount >= 3 ? 'late' : myAugmentCount >= 1 ? 'mid' : 'early'
}

function inferAdvantage(killsDiff: number | null): LiveAdvisorAdvantage {
  if (typeof killsDiff !== 'number' || !Number.isFinite(killsDiff)) return 'even'
  return killsDiff >= 6 ? 'ahead' : killsDiff <= -6 ? 'behind' : 'even'
}

const formatChampionLabel = (entry: RosterChampionEntry | null): string | null =>
  entry ? entry.name || entry.nameCN || entry.nameEN || entry.alias || null : null

function resolveLocalPlayer(
  allPlayers: Record<string, unknown>[],
  activePlayer: Record<string, unknown>,
  lookup: ReturnType<typeof buildChampionLookup>,
  fallbackChampionId?: number | null,
): { index: number; matchedBy: LiveSnapshotDiagnostics['matchedLocalBy'] } {
  const index = findLocalPlayerIndex(allPlayers, activePlayer)
  if (index >= 0) return { index, matchedBy: 'identity' }
  if (fallbackChampionId) {
    const byFallback = allPlayers.findIndex(
      (player) => resolveChampionEntry(player, lookup)?.championId === fallbackChampionId,
    )
    if (byFallback >= 0) return { index: byFallback, matchedBy: 'fallback-champion' }
  }
  return { index: -1, matchedBy: 'none' }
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
  const { index: localIndex, matchedBy } = resolveLocalPlayer(allPlayers, activePlayer, lookup, params.fallbackChampionId)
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
      enemyRawItems.push(...extractPlayerItemIds(player).filter((id) => !IGNORED_ENEMY_ITEM_IDS.has(id)))
    }
  })

  const myItems = uniquePositiveInts(extractPlayerItemIds(localPlayer), 12)
  const enemyKeyItems = uniquePositiveInts(enemyRawItems, 30)
  const allyChampions = uniquePositiveInts(allyIds, 4)
  const enemyChampions = uniquePositiveInts(enemyIds, 5)
  const myAugments = uniquePositiveInts(params.augmentState?.myAugments ?? [], MAX_LIVE_ADVISOR_OWNED_AUGMENTS)
  const candidateAugments = uniquePositiveInts(params.augmentState?.candidateAugments ?? [], 4)
  const rawGold = Number(activePlayer.currentGold)
  const gold = Number.isFinite(rawGold) && rawGold >= 0 ? Math.floor(rawGold) : null
  const rawTime = Number(gameData.gameTime)
  const gameTimeSeconds = Number.isFinite(rawTime) && rawTime >= 0 ? Math.floor(rawTime) : null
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
