import axios from 'axios'
import { REVIEW_COUNTER_KEYS, TEEMO_ID, type ReviewAsset, type YearInReview, type YearInReviewStats } from '../../../shared/ipc-contract.ts'
import type { HextechAramQueryLabels } from './hextech-aram-query-service.ts'
import { matchAugment } from './historical-augments.ts'
import { normalizeGame } from './local-match-history-service.ts'
import { SGP_MATCH_HISTORY_MAX_PAGE_SIZE, type SgpMatchHistoryService, type SgpReviewCounters } from './sgp-match-history-service.ts'
import { isHextechAramGame } from './statistics.ts'
import { shouldShowMushrooms } from '../../../shared/year-in-review.ts'
import type { StoredMatchHistoryGame, StoredMatchHistoryParticipant } from './types.ts'

const DAY_START_HOUR = 5
const MIN_DAILY_GAMES = 5

type GetTimeline = (gameId: number, signal: AbortSignal) => Promise<unknown>
type Entry = {
  at: number
  seconds: number
  player: StoredMatchHistoryParticipant
  allies: Map<string, StoredMatchHistoryParticipant>
  counters: SgpReviewCounters & { teemoKills?: number }
  enemyTeemo?: Pick<StoredMatchHistoryParticipant, 'participantId' | 'deaths'>
}
type Favorite = YearInReviewStats['favoriteChampion']

function countPick(picks: Map<number, Favorite>, id: number, win: boolean, name?: string) {
  const pick = picks.get(id) ?? { id, name, games: 0, wins: 0 }
  pick.games++
  if (win) pick.wins++
  picks.set(id, pick)
}

function favorite(picks: Map<number, Favorite>) {
  return [...picks.values()].sort((a, b) => b.games - a.games || b.wins - a.wins || a.id - b.id)[0]
}

function portrait(id: number, labels: HextechAramQueryLabels) {
  const label = labels.champions?.get(id)
  return { id, name: label?.name, alias: label?.alias }
}

function teammateStories(entries: Entry[], late: Entry | null, labels: HextechAramQueryLabels): Pick<YearInReviewStats, 'partner' | 'lateMatch'> {
  // Entries are newest first. Equal records keep the most recent teammate.
  const records = new Map<string, { games: number; wins: number; name: string }>()
  for (const { player, allies } of entries) {
    for (const [key, ally] of allies) {
      const record = records.get(key) ?? { games: 0, wins: 0, name: '' }
      record.games++
      if (player.win) record.wins++
      record.name ||= ally.gameName.split('#')[0]
      records.set(key, record)
    }
  }
  const ranked = [...records].sort(([, a], [, b]) => b.games - a.games || b.wins - a.wins)
  const together = late && ranked.find(([key]) => late.allies.has(key))
  const ally = together && late?.allies.get(together[0])
  const lateMatch = late ? {
    playedAt: late.at,
    mine: portrait(late.player.championId, labels),
    ally: ally ? { name: ally.gameName.split('#')[0], champion: portrait(ally.championId, labels) } : null,
  } : null
  const top = ranked[0]
  if (!top || top[1].games < 2) return { partner: null, lateMatch }
  const mine = new Map<number, Favorite>()
  const theirs = new Map<number, Favorite>()
  for (const { player, allies } of entries) {
    const ally = allies.get(top[0])
    if (!ally) continue
    countPick(mine, player.championId, player.win)
    countPick(theirs, ally.championId, player.win)
  }
  return {
    partner: { ...top[1], mine: portrait(favorite(mine).id, labels), theirs: portrait(favorite(theirs).id, labels) },
    lateMatch,
  }
}

function busiestDay(entries: Iterable<Entry>, year: number, labels: HextechAramQueryLabels): YearInReviewStats['busiestDay'] {
  const days = new Map<number, Entry[]>()
  let dayStart = 0
  let matches: Entry[] = []
  for (const entry of entries) {
    const date = new Date(entry.at)
    if (date.getHours() < DAY_START_HOUR) date.setDate(date.getDate() - 1)
    if (date.getFullYear() !== year) continue
    const start = date.setHours(DAY_START_HOUR, 0, 0, 0)
    const day = days.get(start) ?? []
    day.push(entry)
    days.set(start, day)
    if (day.length > matches.length || (day.length === matches.length && start > dayStart)) {
      dayStart = start
      matches = day
    }
  }
  if (matches.length < MIN_DAILY_GAMES) return null
  matches.sort((a, b) => a.at - b.at)
  const last = matches[matches.length - 1]
  return {
    dayStart,
    startedAt: matches[0].at,
    endedAt: last.seconds ? last.at + last.seconds * 1000 : null,
    results: matches.map(entry => entry.player.win),
    champion: portrait(matches[0].player.championId, labels),
  }
}

// A timeline can be truncated. Check both scoreboard totals before accepting even a zero.
function countTeemoKills(payload: unknown, { player, enemyTeemo }: Entry): number | undefined {
  if (!enemyTeemo || !payload || typeof payload !== 'object' || !('frames' in payload) ||
      !Array.isArray(payload.frames) || !payload.frames.length) return
  let kills = 0
  let deaths = 0
  let lastHits = 0
  for (const frame of payload.frames) {
    if (!Array.isArray(frame?.events)) return
    for (const event of frame.events) {
      if (event?.type !== 'CHAMPION_KILL') continue
      if (!Number.isInteger(event.killerId) || !Number.isInteger(event.victimId)) return
      if (event.killerId === player.participantId) kills++
      if (event.victimId === enemyTeemo.participantId) {
        deaths++
        if (event.killerId === player.participantId) lastHits++
      }
    }
  }
  if (kills === player.kills && deaths === enemyTeemo.deaths) return lastHits
}

async function loadTeemoKills(matches: [number, Entry][], getTimeline: GetTimeline, signal: AbortSignal) {
  // Two readers share one queue. Each client request has its own timeout.
  const queue = matches.values()
  const read = async () => {
    for (const [gameId, entry] of queue) {
      signal.throwIfAborted()
      const timeline = await getTimeline(gameId, signal).catch(() => null)
      signal.throwIfAborted()
      const count = countTeemoKills(timeline, entry)
      if (count !== undefined) entry.counters.teemoKills = count
    }
  }
  await Promise.all([read(), read()])
}

function funStats(entries: Entry[]): YearInReviewStats['funStats'] {
  return REVIEW_COUNTER_KEYS.flatMap(key => {
    let games = 0
    let eligibleGames = 0
    let total = 0
    let max = 0
    for (const entry of entries) {
      if (key === 'teemoKills' && !entry.enemyTeemo) continue
      if (key === 'teemoRCasts' && entry.player.championId !== TEEMO_ID) continue
      eligibleGames++
      const value = entry.counters[key]
      if (value === undefined) continue
      games++
      total += value
      max = Math.max(max, value)
    }
    return games ? [{ key, total, max, games, eligibleGames }] : []
  })
}

function summarize(entries: Entry[], labels: HextechAramQueryLabels, day: YearInReviewStats['busiestDay']): YearInReviewStats | null {
  if (!entries.length) return null
  entries.sort((a, b) => b.at - a.at)
  const champions = new Map<number, Favorite>()
  const augments = new Map<number, Favorite>()
  const months = Array<number>(12).fill(0)
  let wins = 0
  let seconds = 0
  let heartsteelGames = 0
  let lateGames = 0
  let kills = 0
  let assists = 0
  let mostKills = entries[0]
  let mostAssists = entries[0]
  let late: Entry | null = null
  let latestClock = -1
  for (const entry of entries) {
    const { player, at } = entry
    if (player.win) wins++
    seconds += entry.seconds
    const date = new Date(at)
    months[date.getMonth()]++
    if (date.getHours() < DAY_START_HOUR) {
      lateGames++
      const clock = (date.getHours() * 60 + date.getMinutes()) * 60 + date.getSeconds()
      if (clock > latestClock) {
        late = entry
        latestClock = clock
      }
    }
    if (player.items.includes(3084)) heartsteelGames++
    kills += player.kills
    assists += player.assists
    countPick(champions, player.championId, player.win, labels.champions?.get(player.championId)?.name)
    for (const id of new Set(player.augments)) {
      countPick(augments, id, player.win, matchAugment(labels, id)?.name)
    }
    if (player.kills > mostKills.player.kills) mostKills = entry
    if (player.assists > mostAssists.player.assists) mostAssists = entry
  }

  // Feature a support-heavy game when assists stand out. Both records are actual single-game highs.
  const stat = mostAssists.player.assists > 2 * mostKills.player.kills ? 'assists' : 'kills'
  const { at, player } = stat === 'assists' ? mostAssists : mostKills
  const champion = favorite(champions)
  // The annual total may include retired augments. Both progress numbers use the same catalog.
  const catalog = labels.augments
  return {
    firstAt: entries[entries.length - 1].at, lastAt: entries[0].at,
    games: entries.length, wins, seconds, months, champions: champions.size,
    outcomes: entries.map(entry => entry.player.win).reverse(),
    heartsteelGames, lateGames, kills, assists, uniqueAugments: augments.size,
    funStats: funStats(entries),
    augmentProgress: catalog?.size
      ? { tried: [...augments.keys()].filter(id => catalog.has(id)).length, total: catalog.size }
      : null,
    ...teammateStories(entries, late, labels),
    busiestDay: day,
    favoriteChampion: { ...champion, alias: labels.champions?.get(champion.id)?.alias },
    favoriteAugment: favorite(augments) ?? null,
    highlight: {
      stat, playedAt: at, championId: player.championId, championName: labels.champions?.get(player.championId)?.name,
      alias: labels.champions?.get(player.championId)?.alias, win: player.win,
      augments: [...new Set(player.augments)].slice(0, 6).map(id => ({ id, name: augments.get(id)?.name })),
      items: player.items.slice(0, 6).map(id => ({ id, name: labels.items?.get(id)?.name })),
      kills: player.kills, deaths: player.deaths, assists: player.assists,
    },
  }
}

// The icon CDN does not allow cross-origin canvas export. Only inline known catalog PNGs.
export async function loadHighlightIcons(stats: YearInReviewStats, labels: HextechAramQueryLabels, signal: AbortSignal) {
  const load = async (asset: ReviewAsset, url?: string) => {
    if (!url || !/^https:\/\/cdn\.dtodo\.cn\/hextech\/(?:augment|item)-icons\/[\w.-]+\.png$/.test(url)) return
    try {
      const response = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer', timeout: 3000, maxContentLength: 256 * 1024, maxRedirects: 0, signal,
      })
      const data = Buffer.from(response.data)
      if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
        asset.image = 'data:image/png;base64,' + data.toString('base64')
      }
    } catch {
      // The card can show the localized item or augment name without an icon.
    }
  }
  await Promise.all([
    ...stats.highlight.augments.map(asset => load(asset, matchAugment(labels, asset.id)?.iconUrl)),
    ...stats.highlight.items.map(asset => load(asset, labels.items?.get(asset.id)?.iconUrl)),
  ])
  signal.throwIfAborted()
}

export async function collectYearInReview(options: {
  year: number
  puuid: string
  platformId: string
  labels: HextechAramQueryLabels
  localGames: StoredMatchHistoryGame[]
  sgp: Pick<SgpMatchHistoryService, 'getHextechAramSummaries'>
  getTimeline?: GetTimeline
  beforeTimelines?: (stats: YearInReviewStats, partial: YearInReview['partial']) => Promise<void>
  signal: AbortSignal
}): Promise<Pick<YearInReview, 'stats' | 'partial'>> {
  const { year, puuid, platformId, labels, localGames, sgp, signal } = options
  const start = new Date(year, 0, 1).getTime()
  const end = new Date(year + 1, 0, 1).getTime()
  // Only the December 31 card can use next January's first five hours.
  const dayEnd = Math.min(new Date(year + 1, 0, 1, DAY_START_HOUR).getTime(), Date.now() + 1)
  const entries = new Map<number, Entry>()
  const add = (game: StoredMatchHistoryGame, at: number, counters?: SgpReviewCounters) => {
    if (game.platformId !== platformId || at < start || at >= dayEnd ||
        !isHextechAramGame(game) || game.endOfGameResult.startsWith('Abort_') ||
        game.participants.some(p => p.gameEndedInEarlySurrender)) return
    const player = game.participants.find(p => p.puuid === puuid)
    if (!player) return
    const allies = new Map<string, StoredMatchHistoryParticipant>()
    for (const ally of game.participants) {
      if (player.teamId > 0 && ally.teamId === player.teamId && ally.puuid && ally.puuid !== puuid &&
          !/^0+$/.test(ally.puuid.replaceAll('-', '')) && ally.championId > 0) allies.set(ally.puuid, ally)
    }
    // Pages can overlap. A sparse repeat must not erase an earlier observation.
    const previous = entries.get(game.gameId)
    const recordedPlayer = !player.augments.length && previous?.player.augments.length
      ? { ...player, augments: previous.player.augments }
      : player
    const enemyTeemo = game.participants.find(p => p.championId === TEEMO_ID && p.teamId > 0 &&
      player.teamId > 0 && p.teamId !== player.teamId && p.participantId !== player.participantId)
    entries.set(game.gameId, {
      at, seconds: game.gameDuration, player: recordedPlayer, allies,
      counters: { ...previous?.counters, ...counters }, enemyTeemo,
    })
  }
  for (const game of localGames) {
    // Local history substitutes collectedAt when gameCreation is missing. Only a dated match belongs in a recap.
    if (!Number.isSafeInteger(game.gameCreation) || game.gameCreation === game.collectedAt) continue
    add(game, game.gameCreation)
  }

  const fetched = new Set<number>()
  const count = SGP_MATCH_HISTORY_MAX_PAGE_SIZE
  let partial: YearInReview['partial'] = null
  for (let page = 0; ; page++) {
    let rawGames
    try {
      signal.throwIfAborted()
      rawGames = await sgp.getHextechAramSummaries(puuid, platformId, page * count, count, {
        signal, includeReviewCounters: true,
      })
    } catch {
      signal.throwIfAborted()
      partial = 'unavailable'
      break
    }
    const before = fetched.size
    let pastStart = false
    for (const raw of rawGames) {
      // Never let a missing timestamp default to today's collection date.
      const game = normalizeGame(raw, platformId, 0)
      if (!game || game.platformId !== platformId) continue
      const at = game.gameCreation > 0 ? game.gameCreation : Number(raw.gameStartTimestamp)
      if (!Number.isSafeInteger(at) || at <= 0) continue
      fetched.add(game.gameId)
      if (at < start) pastStart = true
      add(game, at, raw.reviewCounters)
    }
    if (rawGames.length < count || pastStart) break
    if (fetched.size === before) {
      partial = 'limit'
      break
    }
  }
  signal.throwIfAborted()
  const day = busiestDay(entries.values(), year, labels)
  const yearEntries = [...entries.values()].filter(entry => entry.at < end)
  const stats = summarize(yearEntries, labels, day)
  // The report shows just one Teemo stat. Casts already come from the summaries.
  if (stats && options.getTimeline && !shouldShowMushrooms(stats.funStats)) {
    const matches = [...entries].filter(([, entry]) => entry.at < end && entry.enemyTeemo)
    if (matches.length) {
      await options.beforeTimelines?.(stats, partial)
      await loadTeemoKills(matches, options.getTimeline, signal)
      return { partial, stats: { ...stats, funStats: funStats(yearEntries) } }
    }
  }
  return { partial, stats }
}
