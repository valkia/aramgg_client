import { TEEMO_ID, type ReviewChampion, type SupportedDataLocale, type YearInReview, type YearInReviewStats } from '../../shared/ipc-contract.ts'
import { shouldShowMushrooms } from '../../shared/year-in-review.ts'
import { championVoiceLine } from '../i18n/year-in-review-lines.ts'

const reviewKinds = ['overview', 'persona', 'highlight', 'duo', 'late', 'extras', 'run'] as const
export type ReviewKind = typeof reviewKinds[number]
export type CoverStyle = 'recap' | 'wall'
type Translate = (key: string, values?: Record<string, string | number>) => string
const paths: Record<SupportedDataLocale, string> = { 'zh-CN': 'zh-CN', 'zh-MY': 'zh-MY', 'zh-TW': 'zh-TW', 'en-US': 'en', 'ko-KR': 'ko' }

function visibleFunStats(stats: YearInReviewStats) {
  const counters = stats.funStats ?? []
  const hidden = shouldShowMushrooms(counters) ? 'teemoKills' : 'teemoRCasts'
  return counters.filter(row => row.key !== hidden)
}

// Keep the same order for the poster's labels, decoded icons and copied caption.
function visibleAugments(highlight: YearInReviewStats['highlight']) {
  return highlight.augments.flatMap(asset => {
    const name = asset.name?.trim()
    return name ? [{ ...asset, name }] : []
  })
}

export function availableKinds(stats: YearInReviewStats) {
  return reviewKinds.filter(kind => {
    if (kind === 'late') {
      const playedAt = stats.lateMatch?.playedAt
      return stats.lateGames > 0 && playedAt !== undefined && Number.isSafeInteger(playedAt) && playedAt > 0
    }
    if (kind === 'extras') return visibleFunStats(stats).length > 0
    if (kind === 'run') return !!stats.busiestDay
    return true
  })
}

// Delimit display values for canvas emphasis. Pass raw counts as "n" for Vue I18n plural rules.
const emphasize = (value: string | number) => '\u001f' + value + '\u001f'

function elapsedTime(seconds: number, msg: Translate) {
  if (seconds < 60) return msg('seconds', { value: emphasize(seconds) })
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  if (!hours && seconds % 60) return msg('minSec', { minutes: emphasize(minutes), seconds: emphasize(seconds % 60) })
  if (!hours) return msg('minutes', { value: emphasize(minutes) })
  if (minutes % 60 === 0) return msg('hours', { value: emphasize(hours) })
  return msg('elapsed', { hours: emphasize(hours), minutes: emphasize(minutes % 60) })
}

function findTeemoStat(counters: YearInReviewStats['funStats']) {
  return counters.find(row => row.key === 'teemoKills' || row.key === 'teemoRCasts')?.key
}

const teemo: ReviewChampion = { id: TEEMO_ID, alias: 'Teemo' }

function formatDeadTime(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
  return hours + ':' + minutes + ':' + String(seconds % 60).padStart(2, '0')
}

function reviewLink(locale: SupportedDataLocale, year: number): string {
  const url = new URL('https://aramgg.com/' + paths[locale] + '/client')
  url.searchParams.set('utm_source', 'aramgg_client')
  url.searchParams.set('utm_medium', 'share')
  url.searchParams.set('utm_campaign', 'recap_' + year)
  return url.href
}

function persona(stats: YearInReviewStats, champion: string, msg: Translate): [string, string, string] {
  const { games, favoriteAugment, favoriteChampion, heartsteelGames, lateGames, assists, kills, uniqueAugments } = stats
  const played = (count: number) => msg('gameCount', { count })
  const signature = msg('picked', { name: champion })
  if (favoriteAugment?.id === 1048 && favoriteAugment.games >= Math.max(3, games * 0.08)) {
    return ['crit', favoriteAugment.name ? msg('picked', { name: favoriteAugment.name }) : msg('augment'), played(favoriteAugment.games)]
  }
  if (heartsteelGames >= Math.max(3, games * 0.2)) return ['tank', msg('steel'), played(heartsteelGames)]
  if (lateGames >= Math.max(3, games * 0.35)) return ['night', msg('midnight'), played(lateGames)]
  if (games >= 3 && assists >= games * 20 && assists >= kills * 3) return ['support', msg('helped'), String(assists)]
  if (favoriteChampion.games >= Math.max(3, games * 0.15)) return ['main', signature, played(favoriteChampion.games)]
  if (uniqueAugments >= 50) return ['explorer', msg('tried'), String(stats.augmentProgress?.tried ?? uniqueAugments)]
  return ['variety', signature, played(favoriteChampion.games)]
}

export function reviewContent(
  review: YearInReview, showName: boolean, t: Translate, kind: ReviewKind = 'overview', coverStyle: CoverStyle = 'recap',
) {
  const { year, locale, stats, partial } = review
  if (!stats) return null
  const kinds = availableKinds(stats)
  if (!kinds.includes(kind)) return null
  const page = [kinds.indexOf(kind) + 1, kinds.length].map(n => String(n).padStart(2, '0')).join(' / ')
  const { games, wins, seconds, months, champions, highlight, favoriteChampion, favoriteAugment, partner, lateMatch, busiestDay } = stats
  const msg: Translate = (key, values) => t('yearInReview.' + key, values)
  const hero = (c: ReviewChampion) => c.name || t('matchHistory.championFallback', { id: c.id })
  const name = showName ? review.playerName : ''
  const date = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' })
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const dayBadge = (at: Date) => [
    name, at.toLocaleDateString(locale, { year: kind === 'late' ? 'numeric' : undefined, month: 'short', day: 'numeric' }),
    at.toLocaleDateString(locale, { weekday: 'short' }),
  ].filter(Boolean).join('  ·  ')
  const peak = Math.max(...months)
  const month = new Date(year, months.indexOf(peak), 1).toLocaleString(locale, { month: 'long' })
  const period = [...new Set([date.format(stats.firstAt), date.format(stats.lastAt)])].join(' – ')
  const champion = hero(favoriteChampion)
  const championLabel = msg('champion')
  const scope = msg(partial ? 'partial' : 'scope')
  const duration = seconds >= 3600
    ? msg('hours', { value: Number((seconds / 3600).toFixed(1)) })
    : seconds ? msg('minutes', { value: Math.max(1, Math.round(seconds / 60)) }) : '—'
  const [style, label, count] = persona(stats, champion, msg)
  const mode = msg('mode')
  const heading = year + '   /   ' + mode
  const category = msg(kind)
  let portraits = [favoriteChampion.id]
  let badge = [name, champion].filter(Boolean).join('  ·  ')
  const award = msg(style)
  let title = award
  let line = style === 'night' ? '' : msg(style + 'Line')
  if (style === 'explorer' && stats.augmentProgress) {
    line = msg('explorerProgress', stats.augmentProgress)
  }
  const gamesFact = [msg('games'), msg('gameCount', { count: games })]
  const winRatio = wins / games
  const rateFact = [msg('rate'), (winRatio * 100).toFixed(1) + '%']
  const championsFact = [msg('champions'), msg('championCount', { count: champions })]
  const durationFact = [msg('time'), duration]
  let facts = [gamesFact, championsFact, [label, count]]
  let story: string[] = []
  let results: boolean[] = []
  const augments = visibleAugments(highlight).map(asset => asset.name)
  const items = highlight.items.map(({ id, name }) => name || t('matchHistory.itemFallback', { id }))
  const counters = visibleFunStats(stats)
  const teemoStat = findTeemoStat(counters)
  const pings = counters.find(row => row.key === 'enemyMissingPings')
  const number = new Intl.NumberFormat(locale)
  const funStats = counters.map(({ key, total, max, games: recorded, eligibleGames }) => {
    const format = key === 'totalTimeSpentDead' ? formatDeadTime : number.format
    return {
      key, label: msg('fun.' + key), total: format(total), max: format(max),
      coverage: number.format(recorded) + ' / ' + number.format(eligibleGames),
      note: partial || recorded < eligibleGames ? msg('fun.tracked', { count: number.format(recorded) }) : '',
    }
  })
  const rows: string[][] = []
  if (kind === 'overview') {
    badge = [name, championLabel, champion].filter(Boolean).join('  ·  ')
    title = [gamesFact.join(' '), rateFact.join(' ')].join('  ·  ')
    line = msg('results', { wins, losses: games - wins })
    facts = [durationFact, championsFact, [msg('tried'), String(stats.uniqueAugments)]]
    if (coverStyle === 'recap') {
      rows.push(...[
        msg('cover.played', { games: emphasize(games), n: games }),
        msg('cover.record', { wins: emphasize(wins), losses: emphasize(games - wins), rate: emphasize(rateFact[1]) }),
        ...(seconds ? [msg('cover.time', { duration: emphasize(duration) })] : []),
        msg('cover.picks', { champions: emphasize(champions), augments: emphasize(stats.uniqueAugments) }),
        msg('cover.favorite', { champion: emphasize(champion), picks: emphasize(favoriteChampion.games) }),
      ].map(row => row.split('\u001f')))
    }
  } else if (kind === 'extras') {
    portraits = [teemoStat ? TEEMO_ID : favoriteChampion.id]
    title = category
    badge = name
    line = ''
    facts = []
    for (const { key, total } of counters) {
      const value = key === 'totalTimeSpentDead' ? elapsedTime(total, msg) : emphasize(number.format(total))
      const intro = rows.length ? '' : msg(year === new Date().getFullYear() ? 'fun.thisYear' : 'fun.thatYear')
      rows.push((intro + msg('fun.rows.' + key, { value, n: total })).split('\u001f'))
    }
  } else if (kind === 'highlight') {
    portraits = [highlight.championId]
    const moment = hero({ id: highlight.championId, name: highlight.championName })
    const record = highlight[highlight.stat]
    const result = t(highlight.win ? 'postGame.victory' : 'postGame.defeat')
    const voice = championVoiceLine(highlight.championId, locale)
    const quote = record ? voice && msg('voiceLine', { line: voice }) : msg('memory')
    badge = [name, date.format(highlight.playedAt), quote && moment, result].filter(Boolean).join('  ·  ')
    title = [highlight.kills, highlight.deaths, highlight.assists].join(' / ')
    line = quote || moment
    facts = []
  } else if (kind === 'duo') {
    const duo = !partner ? 'solo' : partner.games < 10 ? 'encounter' : partner.wins * 2 < partner.games ? 'friends' : 'combo'
    title = msg(duo)
    line = partner
      ? msg(duo + 'Line', { games: partner.games, losses: partner.games - partner.wins })
      : msg('soloLine', { games, n: games })
    if (partner) {
      portraits = [partner.mine.id, partner.theirs.id]
      badge = [name || hero(partner.mine), (showName && partner.name) || hero(partner.theirs)].join('   ×   ')
      facts = [[msg('together'), msg('gameCount', { count: partner.games })], [msg('won'), String(partner.wins)], [msg('lost'), String(partner.games - partner.wins)]]
    } else {
      facts = [gamesFact, [msg('won'), String(wins)], championsFact]
    }
  } else if (kind === 'late' && lateMatch) {
    const { mine, ally, playedAt } = lateMatch
    portraits = ally ? [mine.id, ally.champion.id] : [mine.id]
    const matchStart = new Date(playedAt)
    badge = dayBadge(matchStart)
    title = clock.format(matchStart)
    line = msg('lateLine')
    story = ally
      ? [msg('lateAlly'), (showName && ally.name) || hero(ally.champion)]
      : [msg('myPick'), hero(mine)]
    facts = []
  } else if (kind === 'run' && busiestDay) {
    const { dayStart, startedAt, endedAt } = busiestDay
    results = busiestDay.results
    const victories = results.filter(Boolean).length
    portraits = [busiestDay.champion.id]
    badge = dayBadge(new Date(dayStart))
    title = msg('dayCount', { count: results.length })
    line = ''
    const startNextDay = new Date(startedAt).toDateString() !== new Date(dayStart).toDateString()
    const start = startNextDay ? msg('nextDay', { time: clock.format(startedAt) }) : clock.format(startedAt)
    const endNextDay = endedAt && new Date(endedAt).toDateString() !== new Date(startedAt).toDateString()
    const end = endedAt && (endNextDay ? msg('nextDay', { time: clock.format(endedAt) }) : clock.format(endedAt))
    story = [end ? start + '  →  ' + end : msg('started', { time: start }), msg('results', { wins: victories, losses: results.length - victories })]
    facts = []
  }
  const summary = kind === 'highlight' ? augments.join('  /  ') : facts.map(([key, value]) => key + ' ' + value).join('  ·  ')
  const body = rows.length
    ? [
        name,
        ...rows.map((row, i) => [row.join(''), kind === 'extras' && funStats[i].note].filter(Boolean).join('  ·  ')),
        kind === 'overview' && msg('cover.award') + '  ·  ' + award,
      ].filter(Boolean)
    : [badge, title, ...(line ? [line] : []), ...story, ...(summary ? [summary] : [])]
  const caption = [
    heading + '   ·   ' + category, ...body,
    '', msg('challenge', { year }), reviewLink(locale, year),
  ].join('\n')
  return {
    kind, page, heading, category, title, line, badge, portraits, caption, facts, story, results,
    funStats, teemoStat,
    pingSummary: !partial && pings?.games === games ? msg('fun.summary', { count: number.format(pings.total), n: pings.total }) : '',
    year, mode, championLabel, name,
    cover: {
      style: coverStyle, rows, award, awardLabel: msg('cover.award'), report: kind === 'extras' ? category : msg('cover.report'),
      grid: msg('cover.grid'), wins: msg('cover.wins', { count: wins }), losses: msg('cover.losses', { count: games - wins }),
      outcomes: stats.outcomes,
    },
    augments, items, emptyAugments: t('matchHistory.noAugments'), emptyItems: t('matchHistory.noItems'),
    champion, championRecord: msg('record', { games: favoriteChampion.games, wins: favoriteChampion.wins }),
    augment: favoriteAugment?.name || '—',
    augmentRecord: favoriteAugment?.name ? msg('record', { games: favoriteAugment.games, wins: favoriteAugment.wins }) : '',
    winRatio, metrics: [gamesFact, rateFact, championsFact, durationFact],
    months, peak: msg('peak', { month, count: peak }), scope, period,
  }
}

export type ReviewContent = NonNullable<ReturnType<typeof reviewContent>>

async function tencentCenteredArt(id: number, signal: AbortSignal) {
  try {
    const response = await fetch('https://game.gtimg.cn/images/lol/act/img/js/hero/' + id + '.js', {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(1800)]),
    })
    if (!response.ok) return null
    const data = await response.json()
    const base = data.skins?.find((skin: { skinId: string }) => String(skin.skinId) === id + '000')
    const url = base?.centerImg
    return typeof url === 'string' && /^https:\/\/game\.gtimg\.cn\/images\/lol\/act\/img\/center\/[\da-f-]+\.jpg$/i.test(url) ? url : null
  } catch {
    return null
  }
}

export async function loadReviewArtwork(
  { id, alias }: ReviewChampion,
  signal: AbortSignal,
): Promise<HTMLImageElement | null> {
  if (!Number.isSafeInteger(id) || id <= 0) return null
  const sources: Array<() => Promise<string | null>> = [
    () => tencentCenteredArt(id, signal),
    async () => 'https://game.gtimg.cn/images/lol/act/img/skin/big' + id + '000.jpg',
  ]
  if (alias && /^[A-Za-z0-9]+$/.test(alias)) {
    sources.unshift(async () => 'https://ddragon.leagueoflegends.com/cdn/img/champion/centered/' + alias + '_0.jpg')
  }
  const limit = AbortSignal.any([signal, AbortSignal.timeout(9000)])
  for (const source of sources) {
    if (limit.aborted) return null
    const src = await source()
    if (!src || limit.aborted) continue
    const image = new Image()
    // A non-CORS image would make the entire canvas impossible to copy or save.
    image.crossOrigin = 'anonymous'
    image.referrerPolicy = 'no-referrer'
    image.src = src
    const deadline = AbortSignal.any([limit, AbortSignal.timeout(4500)])
    try {
      const ready = await Promise.race([
        image.decode().then(() => true),
        new Promise<boolean>(resolve => deadline.addEventListener('abort', () => resolve(false), { once: true })),
      ])
      if (ready && image.naturalWidth && image.naturalHeight) return image
      image.removeAttribute('src')
    } catch {
      // When both CDNs fail the poster uses its own offline backdrop.
    }
  }
  return null
}

export interface ReviewImages {
  covers: Map<number, HTMLImageElement | null>
  augments: (HTMLImageElement | null)[]
  items: (HTMLImageElement | null)[]
  avatar?: HTMLImageElement | null
}

export async function decodePosterIcon(image?: string | null) {
  if (!image || !/^data:image\/(?:png|jpe?g|webp);base64,/i.test(image)) return null
  const icon = new Image()
  icon.src = image
  return icon.decode().then(() => icon, () => null)
}

export function loadReviewImages(stats: YearInReviewStats, signal: AbortSignal, countingTeemo = false): Record<ReviewKind, Promise<ReviewImages>> {
  const { favoriteChampion, highlight, partner, lateMatch, busiestDay } = stats
  const requests = new Map<number, Promise<HTMLImageElement | null>>()
  const covers = async (champions: ReviewChampion[]) => new Map(await Promise.all(champions.map(async champion => {
    const request = requests.get(champion.id) ?? loadReviewArtwork(champion, signal)
    requests.set(champion.id, request)
    return [champion.id, await request] as const
  })))
  const portraits = async (champions: ReviewChampion[]) => ({ covers: await covers(champions), augments: [], items: [] })
  const favorite = portraits([favoriteChampion])
  return {
    overview: favorite,
    extras: countingTeemo ? portraits([favoriteChampion, teemo]) : findTeemoStat(visibleFunStats(stats)) ? portraits([teemo]) : favorite,
    persona: favorite,
    duo: portraits(partner ? [partner.mine, partner.theirs] : [favoriteChampion]),
    late: portraits(!lateMatch ? [] : lateMatch.ally ? [lateMatch.mine, lateMatch.ally.champion] : [lateMatch.mine]),
    run: portraits(busiestDay ? [busiestDay.champion] : []),
    highlight: Promise.all([
      covers([{ id: highlight.championId, alias: highlight.alias }]),
      Promise.all(visibleAugments(highlight).map(asset => decodePosterIcon(asset.image))),
      Promise.all(highlight.items.map(asset => decodePosterIcon(asset.image))),
    ]).then(([covers, augments, items]) => ({ covers, augments, items })),
  }
}
