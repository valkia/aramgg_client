import type {
  HextechAramMatchHistoryAsset,
  HextechAramMatchHistoryMatch,
  HextechAramMatchHistoryPage,
  HextechAramMatchHistoryQuery,
  HextechAramMatchParticipant,
  SupportedDataLocale,
  YearInReview,
} from '../../../shared/ipc-contract.ts'
import { getReviewYear } from '../../../shared/year-in-review.ts'
import { getDataLocale, loadAugmentDetail, loadChampionRoster, loadItems } from '../../data-loader.ts'
import logger from '../../modules/logger.ts'
import type LCUService from '../lcu/lcu-service.ts'
import { getLocalMatchHistoryService, normalizeGame } from './local-match-history-service.ts'
import { collectYearInReview, loadHighlightIcons } from './year-in-review.ts'
import { matchAugment } from './historical-augments.ts'
import { isHextechAramGame } from './statistics.ts'
import { SgpMatchHistoryService } from './sgp-match-history-service.ts'
import type { StoredMatchHistoryGame } from './types.ts'
import { getMatchHistoryPlayerKey } from './player-identity.ts'
import { MatchDetailSnapshotExpiredError, sameMatchDetailContext, type MatchDetailContext } from './match-detail-snapshots.ts'

export const DEFAULT_HEXTECH_ARAM_QUERY_COUNT = 10
export const MAX_HEXTECH_ARAM_QUERY_COUNT = 20
export const MAX_HEXTECH_ARAM_QUERY_START_INDEX = 1_000

type AnyRecord = Record<string, unknown>

type AssetLabel = {
  name?: string
  alias?: string
  iconUrl?: string
  description?: string
  rarity?: string
}

export type HextechAramQueryLabels = {
  locale?: SupportedDataLocale
  champions?: ReadonlyMap<number, AssetLabel>
  augments?: ReadonlyMap<number, AssetLabel>
  items?: ReadonlyMap<number, AssetLabel>
}

type BuildPageOptions = {
  games: StoredMatchHistoryGame[]
  currentPuuid: string
  playerName: string
  platformId: string
  startIndex: number
  count: number
  scannedCount: number
  queriedAt: number
  labels?: HextechAramQueryLabels
  rawGames?: unknown[]
}

function isRecord(value: unknown): value is AnyRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function isValidPuuid(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(value)
}

function normalizePlatformId(value: unknown): string {
  const platformId = asString(value).toUpperCase()
  return /^[A-Z0-9-]{2,24}$/.test(platformId) ? platformId : ''
}

function formatPlayerName(gameName: string, tagLine: string): string {
  if (!gameName) return ''
  return tagLine ? `${gameName}#${tagLine}` : gameName
}

function getPlayerName(currentSummoner: AnyRecord): string {
  return formatPlayerName(
    asString(currentSummoner.gameName) || asString(currentSummoner.displayName),
    asString(currentSummoner.tagLine),
  )
}

function getBootstrapPlatformId(payload: unknown): string {
  if (!isRecord(payload)) return ''

  const direct = normalizePlatformId(payload.platformId)
  if (direct) return direct

  const gamesContainer = isRecord(payload.games) ? payload.games : null
  const firstGame = gamesContainer && Array.isArray(gamesContainer.games)
    ? gamesContainer.games.find(isRecord)
    : null
  if (!firstGame) return ''

  const fromGame = normalizePlatformId(firstGame.platformId)
  if (fromGame) return fromGame

  const identities = Array.isArray(firstGame.participantIdentities)
    ? firstGame.participantIdentities
    : []
  for (const identity of identities) {
    if (!isRecord(identity) || !isRecord(identity.player)) continue
    const fromPlayer = normalizePlatformId(identity.player.platformId ?? identity.player.currentPlatformId)
    if (fromPlayer) return fromPlayer
  }

  return ''
}

function toAsset(id: number, label?: AssetLabel): HextechAramMatchHistoryAsset {
  return {
    id,
    ...(label?.name ? { name: label.name } : {}),
    ...(label?.iconUrl ? { iconUrl: label.iconUrl } : {}),
    ...(label?.description ? { description: label.description } : {}),
    ...(label?.rarity ? { rarity: label.rarity } : {}),
  }
}

function toMatch(
  game: StoredMatchHistoryGame,
  currentPuuid: string,
  labels: HextechAramQueryLabels,
  rawGame?: unknown,
): HextechAramMatchHistoryMatch | null {
  if (!isHextechAramGame(game)) return null

  const participant = game.participants.find((entry) => entry.puuid === currentPuuid)
  if (!participant) return null

  const champion = labels.champions?.get(participant.championId)
  const isRemake = game.endOfGameResult.startsWith('Abort_') || participant.gameEndedInEarlySurrender
  return {
    gameId: game.gameId,
    gameCreation: game.gameCreation,
    gameDuration: game.gameDuration,
    gameVersion: game.gameVersion,
    championId: participant.championId,
    ...(champion?.name ? { championName: champion.name } : {}),
    ...(champion?.iconUrl ? { championIconUrl: champion.iconUrl } : {}),
    kills: participant.kills,
    deaths: participant.deaths,
    assists: participant.assists,
    result: isRemake ? 'remake' : participant.win ? 'win' : 'loss',
    augments: participant.augments.map((id) => toAsset(id, matchAugment(labels, id))),
    items: participant.items.map((id) => toAsset(id, labels.items?.get(id))),
    participants: toParticipants(game, rawGame, currentPuuid, labels),
  }
}

function optionalStat(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null
  if (typeof value === 'string' && !value.trim()) return null
  const number = Number(value)
  return Number.isSafeInteger(number) && number >= 0 ? number : null
}

function toParticipants(
  game: StoredMatchHistoryGame,
  rawGame: unknown,
  currentPuuid: string,
  labels: HextechAramQueryLabels,
): HextechAramMatchParticipant[] {
  const rawParticipants = isRecord(rawGame) && Array.isArray(rawGame.participants)
    ? rawGame.participants.filter(isRecord)
    : []
  const rawById = new Map(rawParticipants.map((entry) => [Number(entry.participantId), entry]))
  const isRemake = game.endOfGameResult.startsWith('Abort_')
    || game.participants.some((entry) => entry.gameEndedInEarlySurrender)
  return game.participants.map((participant) => {
    const raw = rawById.get(participant.participantId)
    const stats = raw && isRecord(raw.stats) ? raw.stats : raw
    const champion = labels.champions?.get(participant.championId)
    const laneMinions = optionalStat(stats?.totalMinionsKilled)
    const neutralMinions = optionalStat(stats?.neutralMinionsKilled)
    const spellId = (slot: 1 | 2) => {
      const id = optionalStat(raw?.[`summoner${slot}Id`] ?? raw?.[`spell${slot}Id`] ?? stats?.[`summoner${slot}Id`] ?? stats?.[`spell${slot}Id`])
      return id !== null && id > 0 ? id : null
    }
    const minionsKilled = laneMinions !== null && neutralMinions !== null ? laneMinions + neutralMinions : null
    return {
      participantId: participant.participantId,
      playerKey: getMatchHistoryPlayerKey(game.platformId, participant.puuid),
      teamId: participant.teamId,
      playerName: formatPlayerName(participant.gameName, participant.tagLine),
      isCurrentPlayer: participant.puuid === currentPuuid,
      championId: participant.championId,
      ...(champion?.name ? { championName: champion.name } : {}),
      ...(champion?.iconUrl ? { championIconUrl: champion.iconUrl } : {}),
      result: isRemake ? 'remake' : participant.win ? 'win' : 'loss',
      kills: participant.kills,
      deaths: participant.deaths,
      assists: participant.assists,
      participationStats: { kills: optionalStat(stats?.kills), assists: optionalStat(stats?.assists) },
      damageToChampions: optionalStat(stats?.totalDamageDealtToChampions),
      damageTaken: optionalStat(stats?.totalDamageTaken),
      totalHeal: optionalStat(stats?.totalHeal),
      damageToTurrets: optionalStat(stats?.damageDealtToTurrets),
      goldEarned: optionalStat(stats?.goldEarned),
      minionsKilled: Number.isSafeInteger(minionsKilled) ? minionsKilled : null,
      spell1Id: spellId(1),
      spell2Id: spellId(2),
      tripleKills: optionalStat(stats?.tripleKills),
      quadraKills: optionalStat(stats?.quadraKills),
      pentaKills: optionalStat(stats?.pentaKills),
      items: participant.items.map((id) => toAsset(id, labels.items?.get(id))),
      augments: participant.augments.map((id) => toAsset(id, matchAugment(labels, id))),
    }
  })
}

function getLocalizedAssetText(value: unknown, locale: string): string {
  if (typeof value === 'string') return value.trim()
  if (!isRecord(value)) return ''
  const keys = [locale, locale.replace('-', '_'), locale.replace('-', '_').toLowerCase()]
  for (const key of keys) {
    const text = asString(value[key])
    if (text) return text
  }
  // Legacy item wrappers repeat the selected dataset's text under fixed locale aliases.
  const texts = Object.values(value).map(asString).filter(Boolean)
  return texts.length && texts.every((text) => text === texts[0]) ? texts[0] : ''
}

export function normalizeHextechAramQuery(
  query: HextechAramMatchHistoryQuery | null | undefined,
): Required<HextechAramMatchHistoryQuery> {
  const requestedStartIndex = Number(query?.startIndex)
  const requestedCount = Number(query?.count)
  const startIndex = Number.isInteger(requestedStartIndex) && requestedStartIndex >= 0
    ? Math.min(requestedStartIndex, MAX_HEXTECH_ARAM_QUERY_START_INDEX)
    : 0
  const count = Number.isInteger(requestedCount) && requestedCount > 0
    ? Math.min(requestedCount, MAX_HEXTECH_ARAM_QUERY_COUNT)
    : DEFAULT_HEXTECH_ARAM_QUERY_COUNT

  return { startIndex, count }
}

export function buildHextechAramMatchHistoryPage(
  options: BuildPageOptions,
): HextechAramMatchHistoryPage {
  const labels = options.labels || {}
  const seenGameIds = new Set<number>()
  const rawByGameId = new Map((options.rawGames || []).filter(isRecord).map((game) => [Number(game.gameId), game]))
  const matches = [...options.games]
    .sort((left, right) => right.gameCreation - left.gameCreation)
    .flatMap((game) => {
      if (seenGameIds.has(game.gameId)) return []
      seenGameIds.add(game.gameId)
      const match = toMatch(game, options.currentPuuid, labels, rawByGameId.get(game.gameId))
      return match ? [match] : []
    })

  return {
    playerName: options.playerName,
    platformId: options.platformId,
    queriedAt: options.queriedAt,
    startIndex: options.startIndex,
    count: options.count,
    returnedCount: matches.length,
    hasPrevious: options.startIndex > 0,
    hasMore: options.scannedCount >= options.count,
    matches,
  }
}

export class HextechAramQueryService {
  private readonly sgpMatchHistoryService: SgpMatchHistoryService

  constructor(private readonly lcuService: LCUService) {
    this.sgpMatchHistoryService = new SgpMatchHistoryService(lcuService)
  }

  async queryCurrent(
    query?: HextechAramMatchHistoryQuery,
  ): Promise<HextechAramMatchHistoryPage> {
    return (await this.queryCurrentWithContext(query)).page
  }

  async getCurrentContext(): Promise<MatchDetailContext> {
    const { context } = await this.resolveCurrentPlayer(getDataLocale())
    if (context.locale !== getDataLocale()) throw new MatchDetailSnapshotExpiredError()
    return context
  }

  async yearInReview(year: number, signal: AbortSignal, onPreview?: (data: YearInReview) => void): Promise<YearInReview> {
    if (year !== getReviewYear()) throw new Error('Invalid review year')
    const { currentSummoner, currentPuuid, context } = await this.resolveCurrentPlayer(getDataLocale())
    const { platformId, locale } = context
    const [labels, localGames] = await Promise.all([
      this.loadLabels(locale),
      getLocalMatchHistoryService(this.lcuService).getPlayerGames(platformId, currentPuuid).catch(() => []),
    ])
    const playerName = (asString(currentSummoner.gameName) || asString(currentSummoner.displayName)).split('#')[0]
    const verifyContext = async () => {
      signal.throwIfAborted()
      if (!sameMatchDetailContext(context, await this.getCurrentContext())) throw new MatchDetailSnapshotExpiredError()
      signal.throwIfAborted()
    }
    let previewSent = false
    const review = await collectYearInReview({
      year, puuid: currentPuuid, platformId, labels, localGames, sgp: this.sgpMatchHistoryService, signal,
      getTimeline: (gameId, signal) => this.lcuService.getMatchHistoryTimeline(gameId, signal),
      beforeTimelines: onPreview && (async (stats, partial) => {
        await loadHighlightIcons(stats, labels, signal)
        await verifyContext()
        onPreview({ year, locale, playerName, stats, partial })
        previewSent = true
      }),
    })
    if (review.stats && !previewSent) await loadHighlightIcons(review.stats, labels, signal)
    await verifyContext()
    return { year, locale, playerName, ...review }
  }

  private async resolveCurrentPlayer(locale: SupportedDataLocale) {
    const currentSummoner = await this.lcuService.getCurrentSummoner()
    if (!isRecord(currentSummoner) || !isValidPuuid(currentSummoner.puuid)) {
      throw new Error(locale === 'ko-KR' ? '먼저 리그 오브 레전드 클라이언트에 로그인하세요.' : '请先登录英雄联盟客户端')
    }
    const currentPuuid = currentSummoner.puuid
    let platformId = normalizePlatformId(currentSummoner.platformId ?? currentSummoner.currentPlatformId)
    if (!platformId) platformId = getBootstrapPlatformId(await this.lcuService.getCurrentSummonerMatchHistory(0, 0))
    const accountKey = getMatchHistoryPlayerKey(platformId, currentPuuid)
    if (!accountKey) throw new Error(locale === 'ko-KR' ? '현재 계정의 서버를 확인할 수 없습니다.' : '无法识别当前账号所在区服')
    return { currentSummoner, currentPuuid, context: { accountKey, platformId, locale } }
  }

  async queryCurrentWithContext(query?: HextechAramMatchHistoryQuery): Promise<{ page: HextechAramMatchHistoryPage; context: MatchDetailContext }> {
    const range = normalizeHextechAramQuery(query)
    const { currentSummoner, currentPuuid, context } = await this.resolveCurrentPlayer(getDataLocale())
    const { platformId, locale } = context

    const rawGames = await this.sgpMatchHistoryService.getHextechAramSummaries(
      currentPuuid,
      platformId,
      range.startIndex,
      range.count,
    )
    const queriedAt = Date.now()
    const normalizedGames = rawGames.flatMap((game) => {
      const normalized = normalizeGame(game, platformId, queriedAt)
      return normalized ? [normalized] : []
    })
    const labels = await this.loadLabels(locale)
    if (!sameMatchDetailContext(context, await this.getCurrentContext())) {
      throw new MatchDetailSnapshotExpiredError()
    }

    const page = buildHextechAramMatchHistoryPage({
      games: normalizedGames,
      currentPuuid,
      playerName: getPlayerName(currentSummoner),
      platformId,
      startIndex: range.startIndex,
      count: range.count,
      scannedCount: rawGames.length,
      queriedAt,
      labels,
      rawGames,
    })
    return { page, context }
  }

  private async loadLabels(locale: SupportedDataLocale): Promise<HextechAramQueryLabels> {
    try {
      const [champions, augmentsById, items] = await Promise.all([
        loadChampionRoster(locale),
        loadAugmentDetail(locale),
        loadItems(locale),
      ])
      return {
        locale,
        champions: new Map(champions.map((champion: AnyRecord) => [
          Number(champion.championId ?? champion.id),
          {
            // The English roster keeps the display spelling in title (Dr. Mundo vs DrMundo).
            name: (locale === 'en-US' && asString(champion.title)) || asString(champion.nameCN) || asString(champion.nameEN),
            alias: asString(champion.alias) || asString(champion.nameEN),
            iconUrl: asString(champion.iconUrl),
          },
        ])),
        augments: new Map(Object.entries(augmentsById).map(([id, value]) => {
          const augment = isRecord(value) ? value : {}
          return [Number(id), {
            name: asString(augment.name),
            iconUrl: asString(augment.iconUrl),
            description: getLocalizedAssetText(augment.description, locale) || getLocalizedAssetText(augment.tooltip, locale),
            rarity: asString(augment.rarity),
          }]
        })),
        items: new Map(items.map((value: unknown) => {
          const item = isRecord(value) ? value : {}
          return [Number(item.id), {
            name: getLocalizedAssetText(item.name, locale),
            iconUrl: asString(item.iconUrl),
            description: getLocalizedAssetText(item.description, locale),
          }]
        })),
      }
    } catch (error) {
      logger.debug('[match-history] query labels unavailable:', error instanceof Error ? error.message : String(error))
      return { locale }
    }
  }
}

let sharedHextechAramQueryService: HextechAramQueryService | null = null

export function getHextechAramQueryService(lcuService: LCUService): HextechAramQueryService {
  if (!sharedHextechAramQueryService) {
    sharedHextechAramQueryService = new HextechAramQueryService(lcuService)
  }
  return sharedHextechAramQueryService
}
