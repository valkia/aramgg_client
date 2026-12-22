import type { LiveAdvisorAdvantage, LiveAdvisorPhase } from '../../../../shared/live-advisor-types.ts'

export interface RosterChampionEntry {
  championId: number | string
  alias?: string
  name?: string
  nameCN?: string
  nameEN?: string
  title?: string
}

export type ResolvedChampion = RosterChampionEntry & { championId: number }

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value))

export const normalizeToken = (value: unknown): string =>
  String(value ?? '').normalize('NFC').trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff가-힣]+/g, '')

export function extractRawChampionToken(rawChampionName: unknown): string {
  const parts = String(rawChampionName ?? '').trim().split('_')
  return normalizeToken(parts[parts.length - 1])
}

export function uniquePositiveInts(values: unknown[], limit: number): number[] {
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

export function buildChampionLookup(roster: RosterChampionEntry[]) {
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

export function resolveChampionEntry(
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

export function collectPlayerIdentityTokens(record: Record<string, unknown>): Set<string> {
  const tokens = new Set<string>()
  for (const key of ['riotId', 'riotIdGameName', 'summonerName']) {
    const value = normalizeToken(record[key])
    if (value) tokens.add(value)
  }
  return tokens
}

export function findLocalPlayerIndex(allPlayers: Record<string, unknown>[], activePlayer: Record<string, unknown>): number {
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

export function extractPlayerItemIds(player: Record<string, unknown>): number[] {
  const items = Array.isArray(player.items) ? player.items : []
  const ids: number[] = []
  for (const item of items) {
    if (!isRecord(item)) continue
    const id = Number(item.itemID ?? item.id)
    if (Number.isSafeInteger(id) && id > 0) ids.push(id)
  }
  return ids
}

export function extractPlayerKills(player: Record<string, unknown>): number {
  const kills = Number(isRecord(player.scores) ? player.scores.kills ?? 0 : 0)
  return Number.isFinite(kills) && kills >= 0 ? kills : 0
}

export function inferPhase(gameTimeSeconds: number | null, myAugmentCount: number): LiveAdvisorPhase {
  if (typeof gameTimeSeconds === 'number' && gameTimeSeconds > 0) {
    return gameTimeSeconds < 360 ? 'early' : gameTimeSeconds < 660 ? 'mid' : 'late'
  }
  return myAugmentCount >= 3 ? 'late' : myAugmentCount >= 1 ? 'mid' : 'early'
}

export function inferAdvantage(killsDiff: number | null): LiveAdvisorAdvantage {
  if (typeof killsDiff !== 'number' || !Number.isFinite(killsDiff)) return 'even'
  return killsDiff >= 6 ? 'ahead' : killsDiff <= -6 ? 'behind' : 'even'
}

export const formatChampionLabel = (entry: RosterChampionEntry | null): string | null =>
  entry ? entry.name || entry.nameCN || entry.nameEN || entry.alias || null : null
