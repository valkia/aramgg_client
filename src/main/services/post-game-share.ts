import { net } from 'electron'
import logger from '../modules/logger.ts'
import type LCUService from './lcu/lcu-service.ts'
import { getLocalizedAssetText } from './match-history/asset-labels.ts'
import {
  getChampionAugmentStats,
  getDataLocale,
  loadAugmentDetail,
  loadChampionName,
  loadChampionRoster,
  loadItems,
} from '../data-loader.ts'

type AnyRecord = Record<string, any>

export type PostGameShareStatBlock = {
  kills: number | null
  deaths: number | null
  assists: number | null
  kda: number | null
  damageDealtToChampions: number | null
  damageTaken: number | null
  goldEarned: number | null
  creepScore: number | null
  killParticipation: number | null
}

export type PostGameShareChampion = {
  id: number | null
  name: string
  nameEN: string
  title: string
  imageUrl: string
  imageDataUrl: string | null
}

export type PostGameShareAugment = {
  id: number | null
  augmentId: number | null
  name: string
  rarity: string
  iconPath: string | null
  iconUrl: string
  imageDataUrl: string | null
  winRate: number | null
  pickRate: number | null
  recommendScore: number | null
  source: string
}

export type PostGameSharePosterData = {
  status: 'ready' | 'partial' | 'unavailable'
  reason: string
  result: 'victory' | 'defeat' | 'unknown'
  gameMode: string
  queueName: string
  durationSeconds: number | null
  summonerName: string
  champion: PostGameShareChampion
  stats: PostGameShareStatBlock
  augments: PostGameShareAugment[]
  items: { id: number; name: string; iconUrl: string; imageDataUrl: string | null }[]
  sources: string[]
  updatedAt: number
}

type SnapshotChampion = {
  id: number | null
  name: string
  nameEN: string
  title: string
  imageUrl: string
}

type SnapshotAugment = Omit<PostGameShareAugment, 'imageDataUrl'>

type PostGameShareSnapshot = {
  gameId: number | null
  result: PostGameSharePosterData['result']
  gameMode: string
  queueName: string
  durationSeconds: number | null
  summonerName: string
  champion: SnapshotChampion
  stats: PostGameShareStatBlock
  augments: SnapshotAugment[]
  itemIds: number[]
  identityCandidates: string[]
  sources: string[]
  updatedAt: number
}

type SnapshotUpdate = Partial<Omit<PostGameShareSnapshot, 'sources' | 'updatedAt'>> & {
  sources?: string[]
}

const LIVE_SNAPSHOT_THROTTLE_MS = 5000
const IMAGE_FETCH_TIMEOUT_MS = 1800
const MAX_INLINE_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_RECURSION_DEPTH = 7

const statKeySets = {
  kills: new Set(['kills', 'numkills', 'championskilled']),
  deaths: new Set(['deaths', 'numdeaths']),
  assists: new Set(['assists', 'numassists']),
  damageDealtToChampions: new Set([
    'totaldamagedealttochampions',
    'damagedealttochampions',
    'totaldamagechampions',
  ]),
  damageTaken: new Set(['totaldamagetaken', 'damagetaken']),
  goldEarned: new Set(['goldearned', 'gold']),
  creepScore: new Set(['creepscore', 'minionskilled', 'totalminionskilled']),
  killParticipation: new Set(['killparticipation', 'teamkillparticipation']),
}

const championIdKeys = new Set([
  'championid',
  'championids',
  'selectedchampionid',
  'playerchampionid',
])
const championNameKeys = new Set(['championname', 'rawchampionname', 'skinname'])
const summonerNameKeys = new Set([
  'summonername',
  'riotid',
  'riotidgamename',
  'displayname',
  'gamename',
  'name',
])
const resultKeys = new Set(['win', 'won', 'victory', 'gamewon', 'iswinner', 'result', 'gameresult'])
const localPlayerKeys = new Set(['islocalplayer', 'localplayer', 'islocal', 'iscurrentplayer'])
const durationKeys = new Set(['gamelength', 'gamelengthseconds', 'gameduration', 'duration'])

type PosterResult = { success: boolean; data: PostGameSharePosterData; error?: string }

function createMatch(reason: string) {
  return {
    snapshot: createEmptySnapshot(reason),
    liveSnapshotAt: 0,
    latest: null as PostGameSharePosterData | null,
    pending: null as Promise<PosterResult> | null,
  }
}

let currentMatch = createMatch('init')
let championLookupPromise: Promise<Map<string, number>> | null = null
let mockAugmentCountCursor = 0

function createEmptyStats(): PostGameShareStatBlock {
  return {
    kills: null,
    deaths: null,
    assists: null,
    kda: null,
    damageDealtToChampions: null,
    damageTaken: null,
    goldEarned: null,
    creepScore: null,
    killParticipation: null,
  }
}

function createEmptyChampion(): SnapshotChampion {
  return {
    id: null,
    name: '',
    nameEN: '',
    title: '',
    imageUrl: '',
  }
}

function createEmptySnapshot(reason: string): PostGameShareSnapshot {
  return {
    gameId: null,
    result: 'unknown',
    gameMode: 'ARAM',
    queueName: 'ARAM',
    durationSeconds: null,
    summonerName: '',
    champion: createEmptyChampion(),
    stats: createEmptyStats(),
    augments: [],
    itemIds: [],
    identityCandidates: [],
    sources: reason ? [reason] : [],
    updatedAt: Date.now(),
  }
}

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function normalizeIdentityText(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+/g, '')
    .trim()
}

function normalizeChampionLookupText(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .replace(/^game_character_displayname_/i, '')
    .replace(/[''.\s_-]+/g, '')
    .trim()
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  if (typeof value === 'string') {
    const normalized = value.trim().replace(/,/g, '')
    if (!normalized) {
      return null
    }
    const parsed = Number(normalized)
    return Number.isFinite(parsed) ? parsed : null
  }

  return null
}

function toPositiveInteger(value: unknown): number | null {
  const numberValue = toFiniteNumber(value)
  if (numberValue == null || !Number.isInteger(numberValue) || numberValue <= 0) {
    return null
  }

  return numberValue
}

function getStringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function readNumberByKeys(value: unknown, keys: Set<string>, depth = 0, seen = new WeakSet<object>()): number | null {
  if (depth > MAX_RECURSION_DEPTH || value == null) {
    return null
  }

  const directNumber = toFiniteNumber(value)
  if (directNumber != null && depth === 0) {
    return directNumber
  }

  if (!isRecord(value) && !Array.isArray(value)) {
    return null
  }

  if (seen.has(value)) {
    return null
  }
  seen.add(value)

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 40)) {
      const found = readNumberByKeys(item, keys, depth + 1, seen)
      if (found != null) {
        return found
      }
    }
    return null
  }

  for (const [key, child] of Object.entries(value)) {
    if (keys.has(normalizeKey(key))) {
      const found = toFiniteNumber(child)
      if (found != null) {
        return found
      }
    }
  }

  for (const child of Object.values(value)) {
    const found = readNumberByKeys(child, keys, depth + 1, seen)
    if (found != null) {
      return found
    }
  }

  return null
}

function readStringByKeys(value: unknown, keys: Set<string>, depth = 0, seen = new WeakSet<object>()): string {
  if (depth > MAX_RECURSION_DEPTH || value == null || (!isRecord(value) && !Array.isArray(value))) {
    return ''
  }

  if (seen.has(value)) {
    return ''
  }
  seen.add(value)

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 40)) {
      const found = readStringByKeys(item, keys, depth + 1, seen)
      if (found) {
        return found
      }
    }
    return ''
  }

  for (const [key, child] of Object.entries(value)) {
    if (keys.has(normalizeKey(key))) {
      const found = getStringValue(child)
      if (found) {
        return found
      }
    }
  }

  for (const child of Object.values(value)) {
    const found = readStringByKeys(child, keys, depth + 1, seen)
    if (found) {
      return found
    }
  }

  return ''
}

function readBooleanByKeys(value: unknown, keys: Set<string>, depth = 0, seen = new WeakSet<object>()): boolean | null {
  if (depth > MAX_RECURSION_DEPTH || value == null || (!isRecord(value) && !Array.isArray(value))) {
    return null
  }

  if (seen.has(value)) {
    return null
  }
  seen.add(value)

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 40)) {
      const found = readBooleanByKeys(item, keys, depth + 1, seen)
      if (found != null) {
        return found
      }
    }
    return null
  }

  for (const [key, child] of Object.entries(value)) {
    if (keys.has(normalizeKey(key)) && typeof child === 'boolean') {
      return child
    }
  }

  for (const child of Object.values(value)) {
    const found = readBooleanByKeys(child, keys, depth + 1, seen)
    if (found != null) {
      return found
    }
  }

  return null
}

function normalizeResult(value: unknown): PostGameSharePosterData['result'] {
  if (typeof value === 'boolean') {
    return value ? 'victory' : 'defeat'
  }

  const text = String(value || '').trim().toLowerCase()
  if (!text) {
    return 'unknown'
  }

  if (['win', 'won', 'victory', 'victorious', 'success'].includes(text)) {
    return 'victory'
  }

  if (['loss', 'lose', 'lost', 'defeat', 'fail', 'failed'].includes(text)) {
    return 'defeat'
  }

  return 'unknown'
}

function readResult(value: unknown): PostGameSharePosterData['result'] {
  const booleanResult = readBooleanByKeys(value, resultKeys)
  if (booleanResult != null) {
    return normalizeResult(booleanResult)
  }

  return normalizeResult(readStringByKeys(value, resultKeys))
}

function extractChampionId(value: unknown): number | null {
  return toPositiveInteger(readNumberByKeys(value, championIdKeys))
}

function extractChampionName(value: unknown): string {
  return readStringByKeys(value, championNameKeys)
}

function extractSummonerName(value: unknown): string {
  return readStringByKeys(value, summonerNameKeys)
}

function extractDurationSeconds(value: unknown): number | null {
  const duration = readNumberByKeys(value, durationKeys)
  if (duration == null || duration <= 0) {
    return null
  }

  return duration > 10000 ? Math.round(duration / 1000) : Math.round(duration)
}

function extractStats(value: unknown): PostGameShareStatBlock {
  const stats = createEmptyStats()
  stats.kills = readNumberByKeys(value, statKeySets.kills)
  stats.deaths = readNumberByKeys(value, statKeySets.deaths)
  stats.assists = readNumberByKeys(value, statKeySets.assists)
  stats.damageDealtToChampions = readNumberByKeys(value, statKeySets.damageDealtToChampions)
  stats.damageTaken = readNumberByKeys(value, statKeySets.damageTaken)
  stats.goldEarned = readNumberByKeys(value, statKeySets.goldEarned)
  stats.creepScore = readNumberByKeys(value, statKeySets.creepScore)
  stats.killParticipation = readNumberByKeys(value, statKeySets.killParticipation)

  if (stats.kills != null && stats.deaths != null && stats.assists != null) {
    stats.kda = stats.deaths === 0
      ? stats.kills + stats.assists
      : Number(((stats.kills + stats.assists) / stats.deaths).toFixed(2))
  }

  if (stats.killParticipation != null && stats.killParticipation > 1 && stats.killParticipation <= 100) {
    stats.killParticipation = stats.killParticipation / 100
  }

  return stats
}

function hasAnyStats(stats: PostGameShareStatBlock): boolean {
  return Object.values(stats).some((value) => value != null)
}

// A loadout is a single snapshot, not a union of purchases. Slot 6 is the trinket.
function readItemSlots(player: AnyRecord): number[] | undefined {
  const slots: number[] = []
  const stats = isRecord(player.stats) ? player.stats : {}
  for (const source of [player, stats]) {
    for (const [key, value] of Object.entries(source)) {
      const match = /^item_?([0-5])$/i.exec(key)
      if (match && toFiniteNumber(value) != null) slots[Number(match[1])] = toPositiveInteger(value) ?? 0
    }
  }
  const items = Array.isArray(player.items) ? player.items : stats.items
  if (Array.isArray(items)) {
    items.forEach((item, index) => {
      const slot = isRecord(item) ? Number(item.slot ?? index) : index
      if (!Number.isInteger(slot) || slot < 0 || slot >= 6) return
      const value = isRecord(item) ? item.itemID ?? item.itemId ?? item.id : item
      if (toFiniteNumber(value) != null) slots[slot] = toPositiveInteger(value) ?? 0
    })
  }
  return slots.length ? slots.filter(Boolean) : undefined
}

function collectIdentityCandidates(value: unknown): string[] {
  if (!isRecord(value)) return []
  const ids = new Set<string>()
  const add = (kind: string, raw: unknown) => {
    const normalized = normalizeIdentityText(raw)
    if (normalized && normalized !== '0') ids.add(kind + ':' + normalized)
  }
  add('puuid', value.puuid)
  add('summoner', value.summonerId)
  const name = value.riotIdGameName || value.gameName || value.summonerName
  const tag = value.riotIdTagLine || value.tagLine
  if (name && tag) add('riot', name + '#' + tag)
  for (const field of [value.riotId, name, value.summonerName, value.displayName, value.internalName]) {
    if (typeof field !== 'string') continue
    if (field.includes('#')) add('riot', field)
    add('name', field.split('#')[0])
  }
  return [...ids]
}

// Bare names can collide. A conflicting stable identifier must override a matching name.
function matchIdentity(candidate: string[], known: string[]): number {
  for (const prefix of ['puuid:', 'summoner:', 'riot:']) {
    const id = candidate.find(item => item.startsWith(prefix))
    if (id && known.some(item => item.startsWith(prefix))) return known.includes(id) ? 2 : -1
  }
  return candidate.some(id => known.includes(id)) ? 1 : 0
}

function getGameId(value: unknown): number | null {
  return isRecord(value) ? toPositiveInteger(value.gameId ?? value.gameData?.gameId) : null
}

async function getChampionLookup(): Promise<Map<string, number>> {
  if (championLookupPromise) {
    return championLookupPromise
  }

  championLookupPromise = (async () => {
    const roster = await loadChampionRoster()
    const lookup = new Map<string, number>()
    for (const champion of roster) {
      const championId = toPositiveInteger(champion?.championId ?? champion?.id)
      if (!championId) {
        continue
      }

      const keys = [
        champion?.alias,
        champion?.nameEN,
        champion?.nameCN,
      ]
        .map(normalizeChampionLookupText)
        .filter(Boolean)

      keys.forEach((key) => lookup.set(key, championId))
    }
    return lookup
  })().catch((error: unknown) => {
    const err = error as Error
    championLookupPromise = null
    logger.warn('[post-game-share] failed to load champion lookup:', err.message)
    return new Map<string, number>()
  })

  return championLookupPromise
}

async function resolveChampionIdFromName(championName: string): Promise<number | null> {
  const normalized = normalizeChampionLookupText(championName)
  if (!normalized) {
    return null
  }

  const lookup = await getChampionLookup()
  return lookup.get(normalized) || null
}

function looksLikePlayerRecord(record: AnyRecord): boolean {
  // Do not count stats from the first member of a team or from an event log.
  if (isRecord(record.localPlayer) ||
      ['allPlayers', 'teams', 'participants', 'players'].some(key => Array.isArray(record[key]))) return false
  return hasAnyStats(extractStats(record)) || readItemSlots(record) !== undefined
}

function selectPlayerRecord(payload: AnyRecord, identities: string[]): AnyRecord | null {
  const local = isRecord(payload.localPlayer) ? payload.localPlayer : null
  const candidates = [
    local, payload,
    ...(Array.isArray(payload.allPlayers) ? payload.allPlayers : []),
    ...(Array.isArray(payload.participants) ? payload.participants : []),
    ...(Array.isArray(payload.players) ? payload.players : []),
    ...(Array.isArray(payload.teams) ? payload.teams.flatMap((team: AnyRecord) =>
      team?.players ?? team?.participants ?? []) : []),
  ]
  let best: AnyRecord | null = null
  let bestScore = 0
  for (const player of candidates) {
    if (!isRecord(player)) continue
    const identity = matchIdentity(collectIdentityCandidates(player), identities)
    const markedLocal = Object.entries(player).find(([key, value]) =>
      localPlayerKeys.has(normalizeKey(key)) && typeof value === 'boolean')?.[1]
    if (identity < 0 || markedLocal === false) continue
    const score = identity + (player === local ? 6 : markedLocal ? 3 : 0)
    if (!score || !looksLikePlayerRecord(player)) continue
    if (score > bestScore) {
      best = player
      bestScore = score
    } else if (score === bestScore) {
      best = null
    }
  }
  return best
}

function isKnownAugmentValue(value: unknown, augmentBaseById: Record<string, any>): number | null {
  const augmentId = toPositiveInteger(value)
  if (!augmentId) {
    return null
  }

  return augmentBaseById[String(augmentId)] ? augmentId : null
}

function collectKnownAugmentIdsFromSubtree(
  value: unknown,
  augmentBaseById: Record<string, any>,
  results: number[],
  depth = 0,
  seen = new WeakSet<object>()
): void {
  if (depth > 4 || value == null) {
    return
  }

  const directId = isKnownAugmentValue(value, augmentBaseById)
  if (directId && !results.includes(directId)) {
    results.push(directId)
    return
  }

  if (!isRecord(value) && !Array.isArray(value)) {
    return
  }

  if (seen.has(value)) {
    return
  }
  seen.add(value)

  if (Array.isArray(value)) {
    value.slice(0, 20).forEach((item) =>
      collectKnownAugmentIdsFromSubtree(item, augmentBaseById, results, depth + 1, seen)
    )
    return
  }

  for (const [key, child] of Object.entries(value)) {
    const normalizedKey = normalizeKey(key)
    if (['id', 'augmentid', 'cardid', 'upgradeid'].includes(normalizedKey)) {
      const augmentId = isKnownAugmentValue(child, augmentBaseById)
      if (augmentId && !results.includes(augmentId)) {
        results.push(augmentId)
      }
    }

    collectKnownAugmentIdsFromSubtree(child, augmentBaseById, results, depth + 1, seen)
  }
}

function collectKnownAugmentIds(
  value: unknown,
  augmentBaseById: Record<string, any>,
  results: number[] = [],
  path = '$',
  depth = 0,
  seen = new WeakSet<object>()
): number[] {
  if (depth > MAX_RECURSION_DEPTH || value == null || (!isRecord(value) && !Array.isArray(value))) {
    return results
  }

  if (seen.has(value)) {
    return results
  }
  seen.add(value)

  if (Array.isArray(value)) {
    value.slice(0, 40).forEach((item, index) =>
      collectKnownAugmentIds(item, augmentBaseById, results, `${path}[${index}]`, depth + 1, seen)
    )
    return results
  }

  for (const [key, child] of Object.entries(value)) {
    const nextPath = `${path}.${key}`
    const normalizedKey = normalizeKey(key)
    const pathLooksAugmentRelated = /augment|upgrade|hextech|hex/.test(normalizedKey)

    if (pathLooksAugmentRelated) {
      collectKnownAugmentIdsFromSubtree(child, augmentBaseById, results)
    }

    collectKnownAugmentIds(child, augmentBaseById, results, nextPath, depth + 1, seen)
  }

  return results
}

function mergeStats(existing: PostGameShareStatBlock, incoming?: PostGameShareStatBlock): PostGameShareStatBlock {
  if (!incoming) {
    return existing
  }

  return {
    kills: incoming.kills ?? existing.kills,
    deaths: incoming.deaths ?? existing.deaths,
    assists: incoming.assists ?? existing.assists,
    kda: incoming.kda ?? existing.kda,
    damageDealtToChampions: incoming.damageDealtToChampions ?? existing.damageDealtToChampions,
    damageTaken: incoming.damageTaken ?? existing.damageTaken,
    goldEarned: incoming.goldEarned ?? existing.goldEarned,
    creepScore: incoming.creepScore ?? existing.creepScore,
    killParticipation: incoming.killParticipation ?? existing.killParticipation,
  }
}

function mergeChampion(existing: SnapshotChampion, incoming?: SnapshotChampion): SnapshotChampion {
  if (!incoming) {
    return existing
  }

  return {
    id: incoming.id ?? existing.id,
    name: incoming.name || existing.name,
    nameEN: incoming.nameEN || existing.nameEN,
    title: incoming.title || existing.title,
    imageUrl: incoming.imageUrl || existing.imageUrl,
  }
}

function mergeAugments(existing: SnapshotAugment[], incoming: SnapshotAugment[] = []): SnapshotAugment[] {
  const result: SnapshotAugment[] = []
  const byKey = new Map<string, SnapshotAugment>()

  for (const augment of [...existing, ...incoming]) {
    const key = augment.id != null ? `id:${augment.id}` : `name:${augment.name}`
    const previous = byKey.get(key)
    const merged = previous
      ? {
          ...previous,
          ...augment,
          name: augment.name || previous.name,
          rarity: augment.rarity !== 'unknown' ? augment.rarity : previous.rarity,
          iconPath: augment.iconPath || previous.iconPath,
          iconUrl: augment.iconUrl || previous.iconUrl,
          winRate: augment.winRate ?? previous.winRate,
          pickRate: augment.pickRate ?? previous.pickRate,
          recommendScore: augment.recommendScore ?? previous.recommendScore,
        }
      : augment

    if (!previous) {
      result.push(merged)
    } else {
      const index = result.findIndex((item) => (item.id != null ? `id:${item.id}` : `name:${item.name}`) === key)
      if (index >= 0) {
        result[index] = merged
      }
    }

    byKey.set(key, merged)
  }

  return result.filter((augment) => augment.id != null || augment.name).slice(0, 6)
}

function mergeSnapshot(currentSnapshot: PostGameShareSnapshot, update: SnapshotUpdate): PostGameShareSnapshot {
  const sources = new Set([...currentSnapshot.sources, ...(update.sources || [])].filter(Boolean))
  return {
    ...currentSnapshot,
    ...update,
    champion: mergeChampion(currentSnapshot.champion, update.champion),
    stats: mergeStats(currentSnapshot.stats, update.stats),
    augments: mergeAugments(currentSnapshot.augments, update.augments),
    itemIds: update.itemIds ?? currentSnapshot.itemIds,
    identityCandidates: [
      ...new Set([
        ...currentSnapshot.identityCandidates,
        ...(update.identityCandidates || []),
      ].filter(Boolean)),
    ],
    sources: [...sources],
    updatedAt: Date.now(),
  }
}

function getChampionIconUrl(championId: number | null, fallbackUrl = ''): string {
  if (fallbackUrl && /^https?:\/\//i.test(fallbackUrl)) {
    return fallbackUrl
  }

  return championId
    ? `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/v1/champion-icons/${championId}.png`
    : ''
}

function getAugmentIconUrl(iconPath: string): string {
  if (!iconPath) {
    return ''
  }

  if (/^https?:\/\//i.test(iconPath)) {
    return iconPath
  }

  const cleanPath = iconPath.toLowerCase().replace(/\\/g, '/')
  return `https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default/${cleanPath}`
}

async function createChampion(championId: number | null, fallbackName = ''): Promise<SnapshotChampion> {
  if (!championId) {
    return {
      id: null,
      name: fallbackName || '',
      nameEN: '',
      title: '',
      imageUrl: '',
    }
  }

  const championName = await loadChampionName(championId)
  return {
    id: championId,
    name: championName?.nameCN || fallbackName || `英雄 ${championId}`,
    nameEN: championName?.nameEN || '',
    title: championName?.title || '',
    imageUrl: getChampionIconUrl(championId, championName?.iconUrl || ''),
  }
}

async function decorateAugments(
  augments: SnapshotAugment[],
  championId: number | null
): Promise<SnapshotAugment[]> {
  if (!augments.length) {
    return []
  }

  const [augmentBaseById, championAugmentStats] = await Promise.all([
    loadAugmentDetail(),
    championId ? getChampionAugmentStats(championId).catch(() => []) : Promise.resolve([]),
  ])
  const statsById = new Map(
    championAugmentStats.map((augment: AnyRecord) => [
      Number(augment.augmentId ?? augment.id),
      augment,
    ])
  )

  return augments.map((augment) => {
    const id = augment.id ?? augment.augmentId
    const base = id != null ? augmentBaseById[String(id)] || {} : {}
    const stat = id != null ? statsById.get(Number(id)) || {} : {}
    const iconPath = augment.iconPath || stat.iconPath || stat.iconUrl || base.iconPath || base.iconUrl || null

    return {
      ...augment,
      id: id ?? null,
      augmentId: id ?? null,
      name: augment.name || stat.name || base.name || (id ? `海克斯 ${id}` : '未知海克斯'),
      rarity: augment.rarity !== 'unknown' ? augment.rarity : stat.rarity || base.rarity || 'unknown',
      iconPath,
      iconUrl: getAugmentIconUrl(iconPath || ''),
      winRate: augment.winRate ?? toFiniteNumber(stat.winRate),
      pickRate: augment.pickRate ?? toFiniteNumber(stat.pickRate),
      recommendScore: augment.recommendScore ?? toFiniteNumber(stat.recommendScore),
    }
  })
}

async function buildSnapshotUpdateFromPayload(
  currentSnapshot: PostGameShareSnapshot,
  payload: unknown,
  source: string
): Promise<SnapshotUpdate | null> {
  if (!isRecord(payload)) return null
  const gameId = getGameId(payload)
  if (gameId && currentSnapshot.gameId && gameId !== currentSnapshot.gameId) return null
  const activePlayer = isRecord(payload.activePlayer) ? payload.activePlayer : {}
  const activeIdentities = collectIdentityCandidates(activePlayer)
  if (matchIdentity(activeIdentities, currentSnapshot.identityCandidates) < 0) return null
  const identities = [...currentSnapshot.identityCandidates, ...activeIdentities]
  const selectedPlayer = selectPlayerRecord(payload, identities)
  if (!selectedPlayer) return null

  // Live Client often provides only rawChampionName. The gameflow roster is not ordered by ownership.
  const selectedChampionName = getStringValue(selectedPlayer.championName) ||
    extractChampionName(selectedPlayer) || extractChampionName(activePlayer)
  const rawName = getStringValue(selectedPlayer.rawChampionName)
  const playerChampionId = extractChampionId(selectedPlayer) ||
    await resolveChampionIdFromName(rawName) || await resolveChampionIdFromName(selectedChampionName)
  const activeChampionId = extractChampionId(activePlayer)
  const championId = playerChampionId || activeChampionId || currentSnapshot.champion.id
  if ((activeChampionId && championId !== activeChampionId) ||
      (currentSnapshot.champion.id && championId !== currentSnapshot.champion.id)) return null
  const champion = await createChampion(championId, selectedChampionName)
  const augmentBaseById = await loadAugmentDetail()
  const selectedPlayerAugmentIds = collectKnownAugmentIds(selectedPlayer, augmentBaseById)
  const activePlayerAugmentIds = selectedPlayer === activePlayer
    ? []
    : collectKnownAugmentIds(activePlayer, augmentBaseById)
  const augmentIds = selectedPlayerAugmentIds.length ? selectedPlayerAugmentIds : activePlayerAugmentIds
  const liveAugments = await decorateAugments(
    augmentIds.map((augmentId) => ({
      id: augmentId,
      augmentId,
      name: '',
      rarity: 'unknown',
      iconPath: null,
      iconUrl: '',
      winRate: null,
      pickRate: null,
      recommendScore: null,
      source,
    })),
    championId
  )
  const stats = extractStats(selectedPlayer)
  const playerResult = readResult(selectedPlayer)
  const team = Array.isArray(payload.teams) ? payload.teams.find((entry: AnyRecord) =>
    entry?.players?.includes?.(selectedPlayer) || entry?.participants?.includes?.(selectedPlayer)) : null
  const result = playerResult !== 'unknown' ? playerResult :
    normalizeResult(team?.win ?? team?.result ?? payload.win ?? payload.result)
  const gameMode = getStringValue(payload.gameMode || payload.gameData?.gameMode) || currentSnapshot.gameMode
  const queueName = gameMode.toUpperCase().includes('ARAM') ? 'ARAM' : gameMode || currentSnapshot.queueName
  const summonerName = extractSummonerName(selectedPlayer) || extractSummonerName(activePlayer) || currentSnapshot.summonerName

  return {
    gameId: gameId ?? currentSnapshot.gameId,
    result: result === 'unknown' ? currentSnapshot.result : result,
    gameMode,
    queueName,
    durationSeconds: extractDurationSeconds(payload) ?? currentSnapshot.durationSeconds,
    summonerName,
    champion,
    stats,
    augments: liveAugments,
    itemIds: readItemSlots(selectedPlayer),
    identityCandidates: [...activeIdentities, ...collectIdentityCandidates(selectedPlayer)],
    sources: [source],
  }
}

async function fetchImageDataUrl(url: string): Promise<string | null> {
  if (!/^https?:\/\//i.test(url)) {
    return null
  }

  try {
    const transportFetch = process.versions?.electron ? net.fetch.bind(net) : globalThis.fetch
    const timeout = new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), IMAGE_FETCH_TIMEOUT_MS)
    })
    const response = await Promise.race([
      transportFetch(url, { headers: { accept: 'image/*' } }),
      timeout,
    ])

    if (!response || !response.ok) {
      return null
    }

    const contentType = response.headers.get('content-type') || 'image/png'
    if (!contentType.toLowerCase().startsWith('image/')) {
      return null
    }

    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > MAX_INLINE_IMAGE_BYTES) {
      return null
    }

    return `data:${contentType};base64,${buffer.toString('base64')}`
  } catch (error) {
    const err = error as Error
    logger.debug('[post-game-share] image inline fetch failed:', {
      url,
      error: err.message,
    })
    return null
  }
}

async function getPosterItems(ids: number[]): Promise<PostGameSharePosterData['items']> {
  if (!ids.length) return []
  const locale = getDataLocale()
  const catalog = await loadItems(locale).catch(() => [])
  const byId = new Map(catalog.map(item => [Number(item.id), item]))
  return ids.flatMap(id => {
    const item = byId.get(id)
    const name = getLocalizedAssetText(item?.name, locale)
    if (!name) return []
    // Only request known catalog icons. Never use URLs from a live game payload.
    const url = getStringValue(item.iconUrl)
    const iconUrl = /^https:\/\/cdn\.dtodo\.cn\/hextech\/item-icons\/[\w.-]+\.png$/.test(url) ? url : ''
    return [{ id, name, iconUrl, imageDataUrl: null }]
  })
}

async function hydratePosterImages(data: PostGameSharePosterData): Promise<PostGameSharePosterData> {
  const [championImageDataUrl, augmentImageDataUrls, itemImageDataUrls] = await Promise.all([
    fetchImageDataUrl(data.champion.imageUrl),
    Promise.all(data.augments.map((augment) => fetchImageDataUrl(augment.iconUrl))),
    Promise.all(data.items.map(item => fetchImageDataUrl(item.iconUrl))),
  ])

  return {
    ...data,
    champion: {
      ...data.champion,
      imageDataUrl: championImageDataUrl,
    },
    augments: data.augments.map((augment, index) => ({
      ...augment,
      imageDataUrl: augmentImageDataUrls[index] || null,
    })),
    items: data.items.map((item, index) => ({ ...item, imageDataUrl: itemImageDataUrls[index] })),
  }
}

function getPosterStatus(snapshot: PostGameShareSnapshot): PostGameSharePosterData['status'] {
  const hasChampion = Boolean(snapshot.champion.id || snapshot.champion.name)
  const hasKda = snapshot.stats.kills != null && snapshot.stats.deaths != null && snapshot.stats.assists != null
  const hasAugments = snapshot.augments.length > 0

  if (hasChampion && hasKda && hasAugments) {
    return 'ready'
  }

  if (hasChampion || hasKda || hasAugments) {
    return 'partial'
  }

  return 'unavailable'
}

async function buildPosterData(currentSnapshot: PostGameShareSnapshot, reason: string, hydrateImages: boolean): Promise<PostGameSharePosterData> {
  const items = await getPosterItems(currentSnapshot.itemIds)
  const data: PostGameSharePosterData = {
    status: getPosterStatus(currentSnapshot),
    reason,
    result: currentSnapshot.result,
    gameMode: currentSnapshot.gameMode,
    queueName: currentSnapshot.queueName,
    durationSeconds: currentSnapshot.durationSeconds,
    summonerName: currentSnapshot.summonerName,
    champion: {
      ...currentSnapshot.champion,
      imageDataUrl: null,
    },
    stats: currentSnapshot.stats,
    items,
    augments: currentSnapshot.augments.map((augment) => ({
      ...augment,
      imageDataUrl: null,
    })),
    sources: currentSnapshot.sources,
    updatedAt: currentSnapshot.updatedAt,
  }

  return hydrateImages ? hydratePosterImages(data) : data
}

export function resetPostGameShareSnapshot(reason: string): void {
  currentMatch = createMatch(reason)
  logger.debug('[post-game-share] snapshot reset', { reason })
}

export async function capturePostGameShareSnapshot(
  lcuService: LCUService,
  reason: string,
  options: { force?: boolean } = {}
): Promise<PostGameShareSnapshot> {
  const match = currentMatch
  const now = Date.now()
  if (!options.force && now - match.liveSnapshotAt < LIVE_SNAPSHOT_THROTTLE_MS) {
    return match.snapshot
  }
  match.liveSnapshotAt = now

  const previous = match.snapshot
  try {
    const [live, session, summoner] = await Promise.all([
      lcuService.getLiveClientAllGameData(),
      lcuService.getReadOnlyJsonEndpoint('/lol-gameflow/v1/session'),
      lcuService.getCurrentSummoner(),
    ])
    if (match !== currentMatch || previous !== match.snapshot) return currentMatch.snapshot

    const identities = collectIdentityCandidates(summoner)
    const gameId = session?.status === 200 ? getGameId(session.data) : null
    if (matchIdentity(identities, previous.identityCandidates) < 0 ||
        (gameId && previous.gameId && gameId !== previous.gameId)) {
      resetPostGameShareSnapshot('game or player changed')
      return currentMatch.snapshot
    }

    const context = mergeSnapshot(previous, { identityCandidates: identities, gameId: gameId ?? previous.gameId })
    const update = live?.status === 200
      ? await buildSnapshotUpdateFromPayload(context, live.data, `liveclientdata:${reason}`)
      : null
    if (match === currentMatch && previous === match.snapshot) {
      match.snapshot = update ? mergeSnapshot(context, update) : context
    }
  } catch (error) {
    logger.debug('[post-game-share] live snapshot failed:', { reason, error: (error as Error).message })
  }

  return currentMatch.snapshot
}

async function captureEndOfGameStats(match: typeof currentMatch, lcuService: LCUService, reason: string): Promise<void> {
  const endpoints = [
    '/lol-end-of-game/v1/eog-stats-block',
    '/lol-end-of-game/v1/gameclient-eog-stats-block',
  ]

  let hasFinalStats = false
  for (const endpoint of endpoints) {
    const result = await lcuService.getReadOnlyJsonEndpoint(endpoint)
    if (match !== currentMatch) return
    if (!result || result.status < 200 || result.status >= 300 || !result.data) continue

    const update = await buildSnapshotUpdateFromPayload(match.snapshot, result.data, `eog:${endpoint}:${reason}`)
    if (match !== currentMatch) return
    if (!update) continue
    if (hasFinalStats) {
      // The secondary block can contain final equipment but older scores.
      if (update.itemIds && update.champion?.id === match.snapshot.champion.id) {
        match.snapshot = mergeSnapshot(match.snapshot, { itemIds: update.itemIds, sources: update.sources })
      }
      return
    }
    match.snapshot = mergeSnapshot(match.snapshot, update)
    hasFinalStats = hasAnyStats(update.stats || createEmptyStats())
    if (hasFinalStats && update.itemIds) return
  }
}

async function supersededPoster(): Promise<PosterResult> {
  return { success: false, data: await buildPosterData(createEmptySnapshot('superseded'), 'superseded', false) }
}

export async function preparePostGameSharePosterData(
  lcuService: LCUService,
  reason: string
): Promise<PosterResult> {
  const match = currentMatch
  if (match.pending) {
    // A new settlement phase can provide the final scoreboard while the previous image is loading.
    if (!reason.startsWith('LCU phase ')) return match.pending
    await match.pending
    if (match !== currentMatch) return supersededPoster()
    if (match.pending) return match.pending
  }

  match.pending = (async () => {
    try {
      await capturePostGameShareSnapshot(lcuService, reason, { force: true })
      if (match !== currentMatch) return supersededPoster()
      await captureEndOfGameStats(match, lcuService, reason)
      if (match !== currentMatch) return supersededPoster()
      const data = await buildPosterData(match.snapshot, reason, true)
      if (match !== currentMatch) return supersededPoster()
      match.latest = data
      logger.info('[post-game-share] poster data prepared', {
        status: data.status,
        championId: data.champion.id,
        augmentIds: data.augments.map((augment) => augment.id),
        sources: data.sources,
      })
      return { success: true, data }
    } catch (error) {
      const err = error as Error
      logger.warn('[post-game-share] poster data preparation failed:', err.message)
      const fallback = await buildPosterData(match.snapshot, reason, false)
      if (match !== currentMatch) return supersededPoster()
      match.latest = fallback
      return { success: false, data: fallback, error: err.message }
    } finally {
      match.pending = null
    }
  })()

  return match.pending
}

export async function getLatestPostGameSharePosterData(
  lcuService: LCUService,
  reason = 'manual'
): Promise<PosterResult> {
  if (currentMatch.pending) return currentMatch.pending
  if (currentMatch.latest && currentMatch.latest.status !== 'unavailable') {
    return { success: true, data: currentMatch.latest }
  }
  return preparePostGameSharePosterData(lcuService, reason)
}

export async function createMockPostGameSharePosterData(): Promise<{
  success: boolean
  data: PostGameSharePosterData
  error?: string
}> {
  try {
    const championRoster = await loadChampionRoster().catch(() => [])
    const randomChampion = championRoster.length
      ? championRoster[Math.floor(Math.random() * championRoster.length)]
      : null
    const championId = toPositiveInteger(randomChampion?.championId ?? randomChampion?.id) || 63
    const fallbackChampionName = getStringValue(randomChampion?.nameCN || randomChampion?.name) || '布兰德'
    const champion = await createChampion(championId, fallbackChampionName)
    const augmentStats = await getChampionAugmentStats(championId).catch(() => [])
    const augmentBaseById = await loadAugmentDetail()
    const fallbackAugments = Object.values(augmentBaseById)
    const seenAugmentKeys = new Set<string>()
    const augmentPool = [...augmentStats, ...fallbackAugments].filter((augment): augment is AnyRecord => {
      if (!isRecord(augment)) {
        return false
      }

      const id = toPositiveInteger(augment.augmentId ?? augment.id)
      const name = getStringValue(augment.name)
      const key = id ? `id:${id}` : `name:${name}`
      if (!id && !name) {
        return false
      }

      if (seenAugmentKeys.has(key)) {
        return false
      }

      seenAugmentKeys.add(key)
      return true
    })
    const shuffledAugments = [...augmentPool].sort(() => Math.random() - 0.5)
    const mockAugmentCount = 3 + (mockAugmentCountCursor % 4)
    mockAugmentCountCursor += 1
    const rawAugments: AnyRecord[] = shuffledAugments.slice(0, mockAugmentCount)
    const fallbackRarities = ['kSilver', 'kGold', 'kPrismatic']
    while (rawAugments.length < mockAugmentCount) {
      const index = rawAugments.length
      rawAugments.push({
        id: 9000 + index,
        name: `模拟海克斯 ${index + 1}`,
        rarity: fallbackRarities[index % fallbackRarities.length],
        iconPath: null,
      })
    }
    const kills = 14 + Math.floor(Math.random() * 10)
    const deaths = 2 + Math.floor(Math.random() * 5)
    const assists = 20 + Math.floor(Math.random() * 16)
    const damageDealtToChampions = 46000 + Math.floor(Math.random() * 18000)
    const damageTaken = 26000 + Math.floor(Math.random() * 14000)
    const goldEarned = 14500 + Math.floor(Math.random() * 4200)
    const kda = Number(((kills + assists) / Math.max(1, deaths)).toFixed(2))

    const augments = await decorateAugments(
      rawAugments.map((augment: AnyRecord, index: number) => {
        const id = toPositiveInteger(augment.augmentId ?? augment.id) || 9000 + index
        const iconPath = getStringValue(augment.iconPath || augment.iconUrl) || null
        return {
          id,
          augmentId: id,
          name: getStringValue(augment.name) || `海克斯 ${index + 1}`,
          rarity: getStringValue(augment.rarity) || 'unknown',
          iconPath,
          iconUrl: getAugmentIconUrl(iconPath || ''),
          winRate: toFiniteNumber(augment.winRate) ?? 0.538 + index * 0.012,
          pickRate: toFiniteNumber(augment.pickRate) ?? 0.18 - index * 0.03,
          recommendScore: toFiniteNumber(augment.recommendScore) ?? 88 - index * 4,
          source: 'mock',
        }
      }),
      championId
    )

    const preview: PostGameShareSnapshot = {
      gameId: null,
      result: 'victory',
      gameMode: 'ARAM',
      queueName: 'ARAM',
      durationSeconds: 1128,
      summonerName: 'ARAMGG玩家',
      champion,
      stats: {
        kills,
        deaths,
        assists,
        kda,
        damageDealtToChampions,
        damageTaken,
        goldEarned,
        creepScore: 58 + Math.floor(Math.random() * 38),
        killParticipation: 0.72 + Math.random() * 0.22,
      },
      augments,
      itemIds: [3031, 3006, 3085, 3036, 3072, 3094],
      identityCandidates: [],
      sources: ['mock'],
      updatedAt: Date.now(),
    }

    return {
      success: true,
      data: await buildPosterData(preview, 'mock', true),
    }
  } catch (error) {
    const err = error as Error
    logger.warn('[post-game-share] mock poster generation failed:', err.message)
    return {
      success: false,
      data: await buildPosterData(createEmptySnapshot('mock-fallback'), 'mock-fallback', false),
      error: err.message,
    }
  }
}
