import { afterEach, describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import { createI18n } from 'vue-i18n'
import { collectYearInReview, loadHighlightIcons } from '../../src/main/services/match-history/year-in-review.ts'
import { getLocalMatchHistoryService, normalizeGame } from '../../src/main/services/match-history/local-match-history-service.ts'
import { HextechAramQueryService } from '../../src/main/services/match-history/hextech-aram-query-service.ts'
import { SgpMatchHistoryService } from '../../src/main/services/match-history/sgp-match-history-service.ts'
import type LCUService from '../../src/main/services/lcu/lcu-service.ts'
import { availableKinds, loadReviewArtwork, loadReviewImages, reviewContent } from '../../src/renderer/services/year-in-review.ts'
import { messages } from '../../src/renderer/i18n/messages.ts'
import type { SupportedDataLocale } from '../../src/shared/ipc-contract.ts'
import { getReviewYear } from '../../src/shared/year-in-review.ts'

vi.mock('../../src/main/data-loader.ts', () => ({
  getDataLocale: () => 'zh-CN', loadChampionRoster: () => [], loadAugmentDetail: () => ({}), loadItems: () => [],
}))

const year = new Date().getFullYear() - 1
const start = new Date(year, 0, 1).getTime()
const end = new Date(year + 1, 0, 1).getTime()
const puuid = '11111111-1111-1111-1111-111111111111'
const platformId = 'HN1'
const labels = { locale: 'zh-CN' as const, champions: new Map([[103, { name: 'Ahri', alias: 'Ahri' }]]), augments: new Map([[18, { name: 'Lotus' }]]) }
function game(id: number, time = start + id, player = {}) {
  return {
    gameId: id, gameMode: 'KIWI', gameCreation: time, gameDuration: 900,
    participants: [
      { puuid: 'not-the-player', participantId: 1, championId: 88, kills: 99, win: false },
      { puuid, participantId: 2, championId: 103, kills: 10, deaths: 1, assists: 9, win: true,
        playerAugment1: 18, playerAugment2: 18, riotIdGameName: 'Private', ...player },
    ],
  }
}
function query(getHextechAramSummaries: ReturnType<typeof vi.fn>, local: ReturnType<typeof game>[] = [], signal = new AbortController().signal) {
  return collectYearInReview({
    year, puuid, platformId, labels, signal, sgp: { getHextechAramSummaries },
    localGames: local.map(item => normalizeGame(item, platformId, 0)!),
  })
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('year in review', () => {
  it('counts only the requested player’s recorded signals and challenges, once per valid match', async () => {
    const first = game(1, start, {
      enemyMissingPings: 0, onMyWayPings: 2, totalTimeSpentDead: 75, spell4Casts: 36,
      challenges: { snowballsHit: 15, skillshotsDodged: 51, enemyMissingPings: 99, unused: 321 },
    })
    Object.assign(first.participants[0], { enemyMissingPings: 9, challenges: { snowballsHit: 90 } })
    const page = [
      first, game(1), game(2, start + 1, { enemyMissingPings: 3 }),
      game(3, start + 2, {
        enemyMissingPings: 2, totalTimeSpentDead: null, spell4Casts: 26,
        challenges: { snowballsHit: 0, skillshotsDodged: '7', teemoKills: 5, teemoRCasts: 40, saveAllyFromDeath: 1234 },
      }),
      game(4, start - 1, { enemyMissingPings: 10 }),
      game(5, start, { enemyMissingPings: 10, gameEndedInEarlySurrender: true }),
      game(6, start, { puuid: 'different-account', enemyMissingPings: 10 }),
    ]
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: { games: page.map(json => ({ json })) } })
    const sgp = new SgpMatchHistoryService({ getEntitlementsAccessToken: async () => 'test' } as unknown as LCUService)
    const { stats } = await collectYearInReview({
      year, puuid, platformId, labels, sgp, signal: new AbortController().signal,
      localGames: [game(1), game(7)].map(row => normalizeGame(row, platformId, 0)!),
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(stats?.games).toBe(4)
    expect(stats?.funStats).toEqual([
      { key: 'enemyMissingPings', total: 5, max: 3, games: 3, eligibleGames: 4 },
      { key: 'snowballsHit', total: 15, max: 15, games: 2, eligibleGames: 4 },
      { key: 'totalTimeSpentDead', total: 75, max: 75, games: 1, eligibleGames: 4 },
      { key: 'skillshotsDodged', total: 51, max: 51, games: 1, eligibleGames: 4 },
    ])
    expect(JSON.stringify(stats)).not.toMatch(/puuid|gameId|unused|challenges|saveAllyFromDeath/i)
  })

  it('counts only personal Teemo casts and verified killing blows in distinct games against Teemo', async () => {
    const match = (id: number, otherTeam = 200) => {
      const g = game(id, start + id, { teamId: 100, kills: 2, spell4Casts: 55 })
      Object.assign(g.participants[0], { championId: 17, deaths: 2, teamId: otherTeam, spell4Casts: 90 })
      return g
    }
    const owner = game(2, start + 2, { championId: 17, spell4Casts: 27 })
    const page = [
      match(1), match(1), owner, owner, match(3, 100), match(4), match(5), match(6),
      game(7, start + 7, { championId: 17, spell4Casts: -1 }),
      game(8, start + 8, { championId: 17, spell4Casts: 24 }),
      { ...match(9), gameCreation: start - 1 }, { ...match(10), endOfGameResult: 'Abort_Remake' },
    ]
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { games: page.map(json => ({ json })) } })
    const sgp = new SgpMatchHistoryService({ getEntitlementsAccessToken: async () => 'test' } as unknown as LCUService)
    const kill = (killerId: number, victimId: number) => ({ type: 'CHAMPION_KILL', killerId, victimId })
    const getTimeline = vi.fn(async (id: number) => {
      if (id === 4) throw new Error('timeline unavailable')
      if (id === 5) return { frames: [{ events: [kill(2, 1)] }] } // Truncated
      if (id === 6) return { frames: [{ events: [kill(2, 3), kill(2, 4), kill(5, 1), kill(0, 1)] }] }
      return { frames: [
        { events: [kill(2, 1), { ...kill(2, 1), type: 'CHAMPION_SPECIAL_KILL' }] },
        { events: [kill(2, 3), { ...kill(5, 1), assistingParticipantIds: [2] }] },
      ] }
    })
    const options = {
      year, puuid, platformId, labels, sgp, getTimeline, signal: new AbortController().signal, localGames: [],
    }
    const withMushrooms = await collectYearInReview(options)
    expect(withMushrooms.stats?.funStats).toEqual([
      { key: 'teemoRCasts', total: 51, max: 27, games: 2, eligibleGames: 3 },
    ])
    expect(getTimeline).not.toHaveBeenCalled()
    Object.assign(owner.participants[1], { spell4Casts: 26 })
    const { stats, partial } = await collectYearInReview(options)
    expect(getTimeline.mock.calls.map(([id]) => id).sort()).toEqual([1, 4, 5, 6])
    expect(partial).toBeNull()
    expect(stats?.funStats).toEqual([
      { key: 'teemoKills', total: 1, max: 1, games: 2, eligibleGames: 4 },
      { key: 'teemoRCasts', total: 50, max: 26, games: 2, eligibleGames: 3 },
    ])
    expect(JSON.stringify(stats)).not.toMatch(/killerId|victimId|participantId|frames|spell4Casts|gameId|puuid/)
  })

  it('propagates cancellation while reading enemy Teemo matches and skips unavailable timelines', async () => {
    const match = game(1, start, { teamId: 100 })
    Object.assign(match.participants[0], { championId: 17, teamId: 200, deaths: 1 })
    const controller = new AbortController()
    const options = {
      year, puuid, platformId, labels, signal: controller.signal, localGames: [],
      sgp: { getHextechAramSummaries: vi.fn().mockResolvedValue([match]) },
    }
    const missing = await collectYearInReview({ ...options, getTimeline: async () => null })
    expect(missing.stats?.funStats).toEqual([])
    await expect(collectYearInReview({
      ...options, getTimeline: async (_, signal) => {
        controller.abort()
        signal.throwIfAborted()
      },
    })).rejects.toThrow()
  })

  it('previews the other cards before reading every eligible timeline for the selected year, even after 40 games', async () => {
    const match = (id: number, at: number) => {
      const row = game(id, at, { teamId: 100, kills: 1 })
      Object.assign(row.participants[0], { championId: 17, teamId: 200, deaths: 1 })
      return row
    }
    const matches = Array.from({ length: 52 }, (_, i) => match(i + 1, new Date(year, i % 12, 10, i % 24).getTime()))
    const getHextechAramSummaries = vi.fn().mockResolvedValue([match(80, end), ...matches, match(81, start - 1)])
    const beforeTimelines = vi.fn().mockResolvedValue(undefined)
    let running = 0
    let maxRunning = 0
    const getTimeline = vi.fn(async (id: number) => {
      maxRunning = Math.max(maxRunning, ++running)
      await Promise.resolve()
      running--
      if (id === 21) return null
      return { frames: [{ events: [{ type: 'CHAMPION_KILL', killerId: 2, victimId: 1 }] }] }
    })
    const result = await collectYearInReview({
      year, puuid, platformId, labels, signal: new AbortController().signal,
      sgp: { getHextechAramSummaries }, getTimeline, beforeTimelines,
      localGames: [normalizeGame(matches[0], platformId, 0)!],
    })
    expect(beforeTimelines).toHaveBeenCalledBefore(getTimeline)
    expect(beforeTimelines).toHaveBeenCalledWith(expect.objectContaining({ games: 52, funStats: [] }), null)
    expect(maxRunning).toBe(2)
    expect(getTimeline.mock.calls.map(([id]) => id).sort((a, b) => a - b)).toEqual(matches.map(m => m.gameId))
    expect(result.stats?.funStats).toEqual([{ key: 'teemoKills', total: 51, max: 1, games: 51, eligibleGames: 52 }])
  })

  it.each(['zh-CN', 'en-US', 'zh-TW', 'ko-KR', 'zh-MY'] as const)('groups recorded stats into one %s report before the final card', async locale => {
    const { stats } = await query(vi.fn().mockResolvedValue(
      [8, 12, 18, 22, 25].map((h, i) => game(i + 1, new Date(year, 2, 2, h).getTime())),
    ))
    const { t } = createI18n({ legacy: false, locale, messages }).global
    const review = { year, locale, stats, playerName: 'OptInName', partial: null }
    const translate = (key: string, params = {}) => t(key, params)
    const empty = reviewContent(review, false, translate)!
    expect(empty.funStats).toEqual([])
    expect(empty.pingSummary).toBe('')
    expect(reviewContent(review, false, translate, 'extras')).toBeNull()
    const full = { ...review, stats: { ...stats!, funStats: [
      { key: 'enemyMissingPings' as const, total: 0, max: 0, games: 5, eligibleGames: 5 },
      { key: 'snowballsHit' as const, total: 23, max: 13, games: 5, eligibleGames: 5 },
      { key: 'totalTimeSpentDead' as const, total: 3665, max: 3665, games: 1, eligibleGames: 5 },
      { key: 'skillshotsDodged' as const, total: 98, max: 53, games: 5, eligibleGames: 5 },
      { key: 'teemoKills' as const, total: 4, max: 4, games: 1, eligibleGames: 1 },
      { key: 'teemoRCasts' as const, total: 51, max: 51, games: 1, eligibleGames: 1 },
    ] } }
    const shown = reviewContent(full, false, translate)!
    expect(shown.pingSummary).toContain('0')
    expect(shown.funStats[2]).toMatchObject({ total: '1:01:05', max: '1:01:05', coverage: '1 / 5' })
    expect(shown.caption).toEqual(empty.caption)
    expect(availableKinds(full.stats)).toEqual(['overview', 'persona', 'highlight', 'duo', 'late', 'extras', 'run'])
    const card = reviewContent(full, false, translate, 'extras', 'wall')!
    expect(card).toMatchObject({ page: '06 / 07', portraits: [17], line: '' })
    expect(card.cover.rows).toHaveLength(5)
    expect(card.teemoStat).toBe('teemoRCasts')
    expect(shown.funStats.map(row => row.key)).toEqual([
      'enemyMissingPings', 'snowballsHit', 'totalTimeSpentDead', 'skillshotsDodged', 'teemoRCasts',
    ])
    expect(card.cover.rows.at(-1)?.join('')).toContain('51')
    const atLimit = { ...full, stats: { ...full.stats, funStats: full.stats.funStats.map(row =>
      row.key === 'teemoRCasts' ? { ...row, total: 50, max: 50 } : row) } }
    const kills = reviewContent(atLimit, false, translate, 'extras')!
    expect(kills.teemoStat).toBe('teemoKills')
    expect(kills.cover.rows).toHaveLength(5)
    expect(kills.cover.rows.at(-1)?.join('')).toContain('4')
    expect(kills.funStats.some(row => row.key === 'teemoRCasts')).toBe(false)
    expect(kills.caption).not.toContain(card.cover.rows.at(-1)!.join(''))
    if (locale === 'zh-MY') {
      for (const report of [kills, card]) {
        expect(report.caption).toContain('提摩')
        expect(report.funStats.at(-1)?.label).toContain('提摩')
        expect(t('yearInReview.fun.' + report.teemoStat + 'Note')).toContain('提摩')
      }
      expect(t('yearInReview.fun.counting')).toContain('提摩')
    }
    const noKills = { ...atLimit.stats, funStats: atLimit.stats.funStats.filter(row => row.key !== 'teemoKills') }
    const withoutTeemo = reviewContent({ ...full, stats: noKills }, false, translate, 'extras')!
    expect(withoutTeemo.portraits).toEqual([103])
    expect(withoutTeemo.cover.rows).toHaveLength(4)
    const onlyMushrooms = { ...noKills, funStats: noKills.funStats.filter(row => row.key === 'teemoRCasts') }
    expect(availableKinds(onlyMushrooms)).not.toContain('extras')
    expect(reviewContent({ ...full, stats: onlyMushrooms }, false, translate)?.funStats).toEqual([])
    expect(card.cover.rows[0].join('')).toMatch(new RegExp('^' + messages[locale].yearInReview.fun.thatYear))
    const thisYear = reviewContent({ ...full, year: new Date().getFullYear() }, false, translate, 'extras')!
    expect(thisYear.cover.rows[0].join('')).toMatch(new RegExp('^' + messages[locale].yearInReview.fun.thisYear))
    expect(card.caption).not.toMatch(/OptInName|yearInReview\.|\{\w+\}|\u001f|NaN/)
    expect(card.caption).not.toContain(card.cover.awardLabel)
    expect(card.caption).toContain(card.funStats[2].note)
    expect(card.funStats.filter(row => row.note)).toHaveLength(1)
    expect(card.cover.rows.every(row => row.length > 1 && card.caption.includes(row.join('')))).toBe(true)
    expect(reviewContent(full, true, translate, 'extras')?.caption).toContain('OptInName')
    expect(reviewContent(full, false, translate, 'run')?.page).toBe('07 / 07')
    const sparse = { ...full, stats: { ...full.stats, lateMatch: null, funStats: full.stats.funStats.slice(0, 1) } }
    expect(reviewContent(sparse, false, translate, 'extras')).toMatchObject({ page: '05 / 06', portraits: [103] })
    expect(reviewContent({ ...full, partial: 'limit' }, false, translate, 'extras')?.funStats.every(row => row.note)).toBe(true)
    expect(reviewContent({ ...full, partial: 'limit' }, false, translate)?.pingSummary).toBe('')
    full.stats.funStats[0].games = 1
    expect(reviewContent(full, false, translate)?.pingSummary).toBe('')
  })

  it('keeps unknown picks in the stats but omits numeric placeholders from the shared highlight', async () => {
    const locale = 'zh-MY'
    const { t } = createI18n({ legacy: false, locale, messages }).global
    const { stats } = await query(vi.fn().mockResolvedValue([game(1, start, { playerAugment1: 9999, playerAugment2: 0 })]))
    const review = { year, locale, stats, playerName: '', partial: null } as const
    const card = reviewContent(review, false, (key, params) => t(key, params || {}), 'highlight')!
    expect(stats?.favoriteAugment).toMatchObject({ id: 9999, games: 1 })
    expect(card.emptyAugments).toBe('无增幅装置记录')
    expect(card.augment).toBe('—')
    expect(card.augmentRecord).toBe('')
    expect(card.augments).toEqual([])
    expect(card.caption).not.toContain('#9999')
  })

  it('keeps retired augments on the record game and aligns icons after skipping unknown slots', async () => {
    const result = await query(vi.fn().mockResolvedValue([
      game(1, start, { kills: 34, playerAugment1: 9999, playerAugment2: 1082, playerAugment3: 18, playerAugment4: 1082 }),
      game(2, start + 1, { playerAugment1: 1082, playerAugment2: 0 }),
    ]))
    const stats = result.stats!
    expect(stats.favoriteAugment).toMatchObject({ id: 1082, name: '残暴之力', games: 2 })
    expect(stats.augmentProgress).toEqual({ tried: 1, total: 1 })
    expect(stats.uniqueAugments).toBe(3)
    const { signal } = new AbortController()
    vi.spyOn(axios, 'get').mockResolvedValue({ data: Buffer.from('89504e470d0a1a0a', 'hex') })
    await loadHighlightIcons(stats, labels, signal)
    const locale = 'zh-CN'
    const { t } = createI18n({ legacy: false, locale, messages }).global
    const card = reviewContent({ year, locale, playerName: '', ...result }, false, (key, params) => t(key, params || {}), 'highlight')!
    expect(card.title).toBe('34 / 1 / 9')
    expect(card.augment).toBe('残暴之力')
    expect(card.augments).toEqual(['残暴之力', 'Lotus'])
    expect(card.caption).toContain('残暴之力  /  Lotus')
    expect(card.caption).not.toMatch(/#1082|#9999/)
    vi.stubGlobal('Image', class { naturalWidth = 16; naturalHeight = 16; decode = async () => {} })
    const images = await loadReviewImages(stats, signal).highlight
    expect(images.augments).toMatchObject([{ src: stats.highlight.augments[1].image }, null])
  })

  it('prefers the active catalog when an old pick returns, even if its icon cannot load', async () => {
    const active = { ...labels, augments: new Map([[1082, { name: 'Current name', iconUrl: 'https://cdn.dtodo.cn/hextech/augment-icons/current.png' }]]) }
    const { signal } = new AbortController()
    const { stats } = await collectYearInReview({
      year, puuid, platformId, signal, labels: active, localGames: [],
      sgp: { getHextechAramSummaries: vi.fn().mockResolvedValue([game(1, start, { playerAugment1: 1082, playerAugment2: 0 })]) },
    })
    const get = vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'))
    await loadHighlightIcons(stats!, active, signal)
    expect(get).toHaveBeenCalledWith(active.augments.get(1082)!.iconUrl, expect.anything())
    expect(stats?.highlight.augments).toEqual([{ id: 1082, name: 'Current name' }])
    expect(stats?.augmentProgress).toEqual({ tried: 1, total: 1 })
  })

  it('selects English plurals before formatting counts for the poster, details and share text', async () => {
    const locale = 'en-US'
    const { t } = createI18n({ legacy: false, locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const { stats } = await query(vi.fn().mockResolvedValue([game(1)]))
    const review = { year, locale, playerName: '', partial: null, stats } as const
    const extras = (total: number) => {
      const keys = ['enemyMissingPings', 'snowballsHit', 'skillshotsDodged', 'teemoKills'] as const
      const funStats = keys.map(key => ({ key, total, max: total, games: 1, eligibleGames: 1 }))
      return reviewContent({ ...review, stats: { ...stats!, funStats } }, false, translate, 'extras')!
    }
    const single = extras(1)
    expect(single.pingSummary).toBe('1 “?” ping sent')
    expect(single.cover.rows[1]).toEqual(['I landed ', '1', ' snowball'])
    expect(single.caption).toContain('I sent 1 question mark\nI landed 1 snowball\nI dodged 1 skillshot. All footwork.\nI beat Teemo once.')
    expect(reviewContent(review, false, translate)?.caption).toContain('I played 1 game\n')
    expect(reviewContent(review, false, translate, 'duo')?.line).toMatch(/^1 game on my own\./)
    for (const total of [0, 2, 1234]) {
      const plural = extras(total)
      const count = total.toLocaleString(locale)
      expect(plural.pingSummary).toBe(count + ' “?” pings sent')
      expect(plural.caption).toContain(`I sent ${count} question marks\nI landed ${count} snowballs\nI dodged ${count} skillshots. All footwork.\nI beat Teemo ${count} times.`)
    }
    const multiple = { ...review, stats: { ...stats!, games: 5, favoriteAugment: { id: 1048, name: 'Jeweled Gauntlet', games: 4, wins: 2 } } }
    expect(reviewContent(multiple, false, translate)?.caption).toContain('I played 5 games\n')
    expect(reviewContent(multiple, false, translate, 'duo')?.line).toMatch(/^5 games on my own\./)
    expect(reviewContent(multiple, false, translate, 'persona')?.facts[2]).toEqual(['Jeweled Gauntlet', '4'])
  })

  it('merges the player’s games across patches, excludes remakes, other queues, other accounts and other years', async () => {
    const { stats, partial } = await query(vi.fn().mockResolvedValue([
      game(1, start), game(2, end - 1, { championId: 222, kills: 32, win: false }),
      game(3, start - 1), game(4, end), { ...game(5), platformId: 'HN10' },
      game(6, start, { puuid: 'another-puuid' }), game(7, start, { gameEndedInEarlySurrender: true }),
      { ...game(8), endOfGameResult: 'Abort_Remake' }, { ...game(9), gameMode: 'ARAM' },
      { ...game(10), gameCreation: undefined },
    ]), [game(1, start, { win: false }), game(11, start + 1, { playerAugment1: 2, playerAugment2: 3 })])
    expect(partial).toBeNull()
    expect(stats).toMatchObject({
      firstAt: start, lastAt: end - 1, games: 3, wins: 2, seconds: 2700, champions: 2,
      outcomes: [true, true, false],
      months: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
      favoriteChampion: { id: 103, name: 'Ahri', alias: 'Ahri', games: 2, wins: 2 },
      favoriteAugment: { id: 18, name: 'Lotus', games: 2, wins: 1 },
      uniqueAugments: 3, augmentProgress: { tried: 1, total: 1 },
      highlight: { stat: 'kills', championId: 222, playedAt: end - 1, kills: 32 },
    })
    expect(JSON.stringify(stats)).not.toMatch(/Private|puuid|gameId|participantId|11111111/)
  })

  it('pages past more recent years and stops at the year boundary even with a full last page', async () => {
    const future = Array.from({ length: 200 }, (_, i) => game(500 + i, end + 1000 - i))
    const within = Array.from({ length: 197 }, (_, i) => game(300 - i))
    const load = vi.fn().mockResolvedValueOnce(future)
      .mockResolvedValueOnce([future[199], ...within, game(1, start, { assists: 46 }), game(2, start - 1)])
    const { stats } = await query(load)
    expect(load.mock.calls.map(call => call.slice(2, 4))).toEqual([[0, 200], [200, 200]])
    expect(stats?.games).toBe(198)
    expect(stats?.highlight).toMatchObject({ stat: 'assists', assists: 46, championName: 'Ahri' })
  })

  it('stops on a repeating page and deduplicates overlapping games with local records', async () => {
    const load = vi.fn().mockResolvedValue(Array.from({ length: 200 }, (_, i) => game(i + 1)))
    expect(await query(load, [game(2), game(201)])).toMatchObject({ partial: 'limit', stats: { games: 201 } })
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('keeps picks from the same local game when the remote summary has no augment slots', async () => {
    const local = [game(1, start, { playerAugment1: 1082, playerAugment2: 0 }), game(2)]
    const { stats } = await query(vi.fn().mockResolvedValue([
      game(1, start, { kills: 35, playerAugment1: 0, playerAugment2: 0 }),
      game(2, start + 1, { playerAugment1: 1009, playerAugment2: 0 }),
    ]), local)
    expect(stats?.games).toBe(2)
    expect(stats?.highlight).toMatchObject({ kills: 35, augments: [{ id: 1082, name: '残暴之力' }] })
    expect(stats?.augmentProgress).toEqual({ tried: 0, total: 1 })
    expect(stats?.uniqueAugments).toBe(2)
  })

  it('returns partial data on outages, distinguishes an empty year, and never returns a cancelled report', async () => {
    const failed = vi.fn().mockRejectedValue(new Error('unavailable'))
    expect(await query(failed, [game(1)])).toMatchObject({ partial: 'unavailable', stats: { games: 1 } })
    expect(await query(failed)).toEqual({ partial: 'unavailable', stats: null })
    expect(await query(vi.fn().mockResolvedValue([]))).toEqual({ partial: null, stats: null })
    const controller = new AbortController()
    controller.abort()
    await expect(query(failed, [game(1)], controller.signal)).rejects.toThrow()
    expect(failed).toHaveBeenCalledTimes(2)
  })

  it('keeps one automatic recap through January and rejects other years and mid-query account switches', async () => {
    expect(getReviewYear(new Date(2026, 11, 31))).toBe(2026)
    expect(getReviewYear(new Date(2027, 0, 31))).toBe(2026)
    expect(getReviewYear(new Date(2027, 1, 1))).toBe(2027)
    const reviewYear = getReviewYear()
    const getCurrentSummoner = vi.fn().mockResolvedValue({ puuid, platformId, gameName: 'Demo#Private' })
    const lcu = { getCurrentSummoner } as unknown as LCUService
    vi.spyOn(getLocalMatchHistoryService(lcu), 'getPlayerGames').mockResolvedValue([])
    vi.spyOn(SgpMatchHistoryService.prototype, 'getHextechAramSummaries').mockResolvedValue([game(1, new Date(reviewYear, 0, 1).getTime())])
    const service = new HextechAramQueryService(lcu)
    const { signal } = new AbortController()
    await expect(service.yearInReview(reviewYear - 1, signal)).rejects.toThrow('Invalid review year')
    await expect(service.yearInReview(reviewYear + 1, signal)).rejects.toThrow('Invalid review year')
    expect(getCurrentSummoner).not.toHaveBeenCalled()
    expect(await service.yearInReview(reviewYear, signal)).toMatchObject({ playerName: 'Demo', stats: { games: 1 } })
    getCurrentSummoner.mockResolvedValueOnce({ puuid, platformId }).mockResolvedValueOnce({ puuid: 'second-player', platformId })
    await expect(service.yearInReview(reviewYear, signal)).rejects.toThrow('account or language changed')
  })

  it('uses the most played champion for the cover, keeps the highlight separate and falls back on image errors', async () => {
    const { stats } = await query(vi.fn().mockResolvedValue([game(1), game(2), game(3, start, { championId: 222, kills: 31 })]))
    expect(stats?.highlight.championId).toBe(222)
    const decode = vi.fn().mockRejectedValueOnce(new Error('CORS')).mockResolvedValueOnce(undefined)
    vi.stubGlobal('Image', class { naturalWidth = 960; naturalHeight = 540; decode = decode })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
    const champion = stats!.favoriteChampion
    const { signal } = new AbortController()
    const image = await loadReviewArtwork(champion, signal)
    expect(decode.mock.instances[0]).toMatchObject({
      src: 'https://ddragon.leagueoflegends.com/cdn/img/champion/centered/Ahri_0.jpg', crossOrigin: 'anonymous',
    })
    expect(image).toMatchObject({ src: 'https://game.gtimg.cn/images/lol/act/img/skin/big103000.jpg', crossOrigin: 'anonymous' })
    decode.mockRejectedValue(new Error('offline'))
    expect(await loadReviewArtwork({ ...champion, alias: '../other' }, signal)).toBeNull()
    expect(decode).toHaveBeenCalledTimes(3)
  })

  it('only accepts the centered base skin for the requested hero from Tencent', async () => {
    const center = 'https://game.gtimg.cn/images/lol/act/img/center/abc-123.jpg'
    const skins = [{ skinId: '157001', centerImg: 'https://example.org/other.jpg' }, { skinId: '157000', centerImg: center }]
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ skins }) }))
    vi.stubGlobal('Image', class { naturalWidth = 960; naturalHeight = 540; decode = vi.fn().mockResolvedValue(undefined) })
    const signal = new AbortController().signal
    expect(await loadReviewArtwork({ id: 157 }, signal)).toMatchObject({ src: center })
    skins[1].centerImg = 'https://example.org/other.jpg'
    expect(await loadReviewArtwork({ id: 157 }, signal)).toMatchObject({
      src: 'https://game.gtimg.cn/images/lol/act/img/skin/big157000.jpg',
    })
  })

  it('counts distinct same-team games by account, keeping opponents, tags and duplicate rows off the duo card', async () => {
    const matches = [1, 2, 3, 4, 5].map(id => {
      const match = game(id, start + id, { teamId: 100, championId: id <= 2 ? 103 : 22, win: id !== 1 })
      const ally = {
        participantId: 3, teamId: id <= 2 ? 100 : 200, championId: id === 1 ? 157 : 222,
        puuid: 'partner-account', riotIdGameName: id === 1 ? 'OldName' : 'Friend#secret',
      }
      const enemy = { ...ally, participantId: 4, puuid: 'enemy-account', teamId: 200 }
      return { ...match, participants: [...match.participants, ally, ally, enemy] }
    })
    const review = { year, locale: 'zh-CN' as const, playerName: 'Private', ...await query(vi.fn().mockResolvedValue(matches)) }
    expect(review.stats?.partner).toMatchObject({ games: 2, wins: 1, mine: { id: 103 }, theirs: { id: 222 }, name: 'Friend' })
    expect(JSON.stringify(review.stats)).not.toMatch(/partner-account|secret|OldName|enemy-account/)
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const hidden = reviewContent(review, false, translate, 'duo')!
    expect(hidden.portraits).toEqual([103, 222])
    expect(hidden.caption).not.toMatch(/Friend|Private/)
    const named = reviewContent(review, true, translate, 'duo')!
    expect(named.badge).toBe('Private   ×   Friend')
    expect(named.caption).toContain(named.badge)
    expect(named.portraits).toEqual(hidden.portraits)
    expect(reviewContent({ ...review, playerName: '' }, true, translate, 'duo')?.badge).toBe('Ahri   ×   Friend')
    const partner = { ...review.stats!.partner!, name: '', theirs: { id: 222, name: 'Jinx' } }
    const missingName = { ...review, stats: { ...review.stats!, partner } }
    expect(reviewContent(missingName, true, translate, 'duo')?.badge).toBe('Private   ×   Jinx')
    expect(reviewContent(review, true, translate)?.caption).not.toContain('Friend')
    const solo = { ...review, ...await query(vi.fn().mockResolvedValue([matches[0]])) }
    expect(solo.stats?.partner).toBeNull()
    const single = reviewContent(solo, false, translate, 'duo')!
    expect(single).toMatchObject({ title: messages['zh-CN'].yearInReview.solo, portraits: [103] })
    expect(single.line).toBe('一个人玩1把是几级孤独？')
    expect(reviewContent(solo, false, translate, 'run')).toBeNull()
    expect(single.caption).not.toContain('Friend')
    expect(reviewContent(solo, false, translate, 'persona')?.title).toBe(messages['zh-CN'].yearInReview.variety)
  })

  it('shares the same totals across both covers, with the earned title on the recap and ordered games on the wall', async () => {
    const matches = [game(1), game(2), game(3, start + 3, { championId: 222, win: false, playerAugment1: 27 })]
    const review = { year, locale: 'zh-CN' as const, playerName: 'Private', ...await query(vi.fn().mockResolvedValue(matches)) }
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const first = reviewContent(review, false, translate)!
    expect(first).toMatchObject({
      kind: 'overview', page: '01 / 05', portraits: [103], winRatio: 2 / 3,
      title: '一共打了 3 把  ·  胜率 66.7%', line: '2 胜  ·  1 负',
      facts: [['游戏时长', '45 分钟'], ['用过的英雄', '2 位'], ['海克斯种类', '2']],
    })
    expect(first.cover.style).toBe('recap')
    expect(first.cover.rows.map(row => row.join(''))).toEqual([
      '这一年，我打了 3 把', '2 胜 1 负，胜率 66.7%', '在桥上泡了 45 分钟',
      '玩过 2 位英雄，试了 2 种海克斯', '最爱玩 Ahri，选了 2 把',
    ])
    expect(first.cover.award).toBe(reviewContent(review, false, translate, 'persona')?.title)
    expect(first.caption).toContain('我的年度称号  ·  重生之我在\n嚎哭深渊上夜班')
    const wall = reviewContent(review, false, translate, 'overview', 'wall')!
    expect(wall.cover).toMatchObject({ style: 'wall', outcomes: [true, true, false], wins: '2 胜', losses: '1 负' })
    expect(wall.caption).toContain('最常用英雄  ·  Ahri')
    expect(wall.caption).toContain(first.title)
    expect(wall.caption).not.toContain('Private')
    expect(wall.metrics).toEqual(first.metrics)
    const unknown = reviewContent({ ...review, stats: { ...review.stats!, seconds: 0 } }, false, translate)!
    expect(unknown.caption).not.toContain('在桥上')
    expect(first.caption).not.toContain('Private')
    expect(reviewContent(review, false, translate, 'persona')?.page).toBe('02 / 05')
    for (const wins of [0, 3]) {
      const card = reviewContent({ ...review, stats: { ...review.stats!, wins } }, true, translate)!
      expect(card.winRatio).toBe(wins / 3)
      expect(card.caption).toContain(wins ? '100.0%' : '0.0%')
    }
  })

  it('bases each card on its own evidence and keeps the high score’s actual build and result', async () => {
    const matches = Array.from({ length: 5 }, (_, i) => game(i + 1, start + 12 * 3600_000 + i, {
      playerAugment1: 1048, playerAugment2: 1048, item0: 3084, item1: 3084,
      ...(i === 4 ? { kills: 32, win: false, championId: 222, item0: 3031, item1: 3006, playerAugment2: 18 } : {}),
    }))
    const review = { year, locale: 'zh-CN' as const, playerName: '', ...await query(vi.fn().mockResolvedValue(matches)) }
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const stats = review.stats!
    expect(stats).toMatchObject({
      heartsteelGames: 4, lateGames: 0, uniqueAugments: 2, favoriteAugment: { id: 1048, games: 5 },
      highlight: { win: false, augments: [{ id: 1048 }, { id: 18 }], items: [{ id: 3031 }, { id: 3006 }] },
    })
    expect(reviewContent(review, false, translate, 'persona')).toMatchObject({ title: messages['zh-CN'].yearInReview.crit, portraits: [103] })
    const highlight = reviewContent(review, false, translate, 'highlight')!
    expect(highlight).toMatchObject({ title: '32 / 1 / 9', portraits: [222], line: '“笑一下，我们在玩射击游戏呢！”' })
    expect(highlight.badge).toContain('英雄 #222')
    expect(reviewContent({ ...review, stats: { ...stats, favoriteAugment: null } }, false, translate, 'persona')?.title).toBe(messages['zh-CN'].yearInReview.tank)
    const get = vi.spyOn(axios, 'get').mockResolvedValue({ data: Buffer.from('89504e470d0a1a0a', 'hex') })
    const iconUrl = 'https://cdn.dtodo.cn/hextech/item-icons/3031.png'
    await loadHighlightIcons(stats, { items: new Map([[3031, { iconUrl }], [3006, { iconUrl: 'https://example.org/a.png' }]]) }, new AbortController().signal)
    expect(get).toHaveBeenCalledTimes(1)
    expect(get).toHaveBeenCalledWith(iconUrl, expect.objectContaining({ maxRedirects: 0 }))
    expect(stats.highlight.items[0].image).toMatch(/^data:image\/png;base64,/)
    expect(stats.highlight.items[1].image).toBeUndefined()
  })

  it.each([
    ['zh-CN', '“世间万物，皆系于一箭之上。”'],
    ['en-US', '“All the world on one arrow.”'],
    ['zh-TW', '「All the world on one arrow.」'],
    ['zh-MY', '“All the world on one arrow.”'],
    ['ko-KR', '“화살 한 발로 세상을 평정해 주지.”'],
  ] as const)('uses the %s game voice for the actual record holder in the image and caption', async (locale, expected) => {
    const { stats } = await query(vi.fn().mockResolvedValue([game(1)]))
    const { t } = createI18n({ legacy: false, locale, messages }).global
    for (const stat of ['kills', 'assists'] as const) {
      const highlight = { ...stats!.highlight, stat, [stat]: 42, championId: 22, championName: 'Ashe', alias: undefined }
      const review = { year, locale, playerName: '', partial: null, stats: { ...stats!, highlight } }
      const card = reviewContent(review, false, (key, values) => t(key, values || {}), 'highlight')!
      expect(card.badge).toContain('Ashe')
      expect(card.line).toBe(expected)
      expect(card.caption).toContain(expected)
    }
  })

  it('keeps wordless and unknown champions unquoted and preserves the zero-score line', async () => {
    const { stats } = await query(vi.fn().mockResolvedValue([game(1)]))
    const locale = 'zh-CN' as const
    const { t } = createI18n({ legacy: false, locale, messages }).global
    const render = (championId: number, championName: string, kills: number) => {
      const highlight = { ...stats!.highlight, championId, championName, kills, assists: 0, stat: 'kills' as const }
      const review = { year, locale, playerName: '', partial: null, stats: { ...stats!, highlight } }
      return reviewContent(review, false, (key, values) => t(key, values || {}), 'highlight')!
    }
    for (const [id, name] of [[432, '巴德'], [421, '雷克塞'], [99999, '新英雄']] as const) {
      const card = render(id, name, 12)
      expect(card.line).toBe(name)
      expect(card.badge).not.toContain(name)
      expect(card.caption.split(name)).toHaveLength(2)
    }
    expect(render(103, '阿狸', 0).line).toBe('这把没我开不了')
  })

  it('omits the night subtitle and counts only catalogued picks in the explorer progress', async () => {
    const { stats } = await query(vi.fn().mockResolvedValue([game(1), game(2), game(3)]))
    const review = { year, locale: 'zh-CN' as const, playerName: '', partial: null, stats }
    const { t } = createI18n({ legacy: false, locale: 'zh-CN', messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const night = reviewContent(review, false, translate, 'persona')!
    expect(night.title.split('\n')).toEqual(['重生之我在', '嚎哭深渊上夜班'])
    expect(night.line).toBe('')
    expect(night.caption).toContain(night.title + '\n一共打了 3 把')
    const explorer = { ...stats!, games: 100, uniqueAugments: 61, augmentProgress: { tried: 57, total: 204 } }
    const card = reviewContent({ ...review, stats: explorer }, false, translate, 'persona')!
    expect(card.line).toBe('什么海克斯都尝一下，尝百草进度：57/204')
    expect(card.caption).toContain('海克斯种类 57')
    expect(reviewContent({ ...review, stats: { ...explorer, augmentProgress: null } }, false, translate, 'persona')?.line).toBe('什么海克斯都尝一下')
  })

  it('never selects the collection time of an undated local game as a late-night match', async () => {
    const collected = new Date(year, 11, 31, 4, 58).getTime()
    const played = new Date(year, 8, 6, 4, 17).getTime()
    vi.spyOn(Date, 'now').mockReturnValue(collected)
    const localGames = [
      normalizeGame({ ...game(1), gameCreation: undefined }, platformId, collected)!,
      normalizeGame(game(2, played), platformId, collected)!,
    ]
    const review = await collectYearInReview({
      year, puuid, platformId, labels, localGames, signal: new AbortController().signal,
      sgp: { getHextechAramSummaries: vi.fn().mockRejectedValue(new Error('offline')) },
    })
    expect(review.stats).toMatchObject({ games: 1, lateGames: 1, lateMatch: { playedAt: played } })
    const { t } = createI18n({ legacy: false, locale: 'zh-CN', messages }).global
    const card = reviewContent({ ...review, year, locale: 'zh-CN', playerName: 'Me' }, false,
      (key, params) => t(key, params || {}), 'late')!
    const weekday = new Date(played).toLocaleDateString('zh-CN', { weekday: 'short' })
    expect(card.badge).toBe(`${year}年9月6日  ·  ${weekday}`)
    expect(card.caption).toContain(card.badge + '\n04:17')
  })

  it('keeps the match year on New Year’s Day and does not format a missing start as today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(year + 1, 0, 1, 4, 30))
      const played = new Date(year, 0, 1, 1, 23)
      const { stats } = await query(vi.fn().mockResolvedValue([game(1, played.getTime())]))
      const review = { year, locale: 'zh-CN' as const, playerName: 'Me', partial: null, stats }
      const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
      const card = () => reviewContent(review, true, (key, params) => t(key, params || {}), 'late')
      expect(card()?.caption).toContain(`Me  ·  ${year}年1月1日  ·  ${played.toLocaleDateString('zh-CN', { weekday: 'short' })}\n01:23`)
      Reflect.deleteProperty(stats!.lateMatch!, 'playedAt')
      expect(card()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('recovers the match start from the summary when a cached game only has its collection date', async () => {
    const played = new Date(year, 5, 16, 3, 23).getTime()
    const collected = new Date(year, 6, 18, 4, 44).getTime()
    const raw = { ...game(42), gameCreation: undefined, gameStartTimestamp: played }
    vi.spyOn(axios, 'get').mockResolvedValue({ data: { games: [{ json: raw }] } })
    const sgp = new SgpMatchHistoryService({ getEntitlementsAccessToken: async () => 'test' } as unknown as LCUService)
    const { stats } = await collectYearInReview({
      year, puuid, platformId, labels, sgp, signal: new AbortController().signal,
      localGames: [normalizeGame(game(42, collected), platformId, collected)!],
    })
    expect(stats).toMatchObject({ games: 1, lateGames: 1, lateMatch: { playedAt: played } })
  })

  it('picks the latest local pre-5 AM start and a real teammate from that match, independent of the annual duo', async () => {
    const time = (day: number, hour: number, minute: number) => new Date(year, 3, day, hour, minute).getTime()
    const matches = [time(1, 4, 17), time(2, 1, 30), time(3, 5, 0), time(4, 23, 59), time(5, 0, 0)].map((at, i) => {
      const match = game(i + 1, at, { teamId: 100, championId: i === 0 ? 498 : 103 })
      const ally = { participantId: 3, championId: 497, teamId: 100, puuid: 'late-player', riotIdGameName: 'Moon#hidden' }
      const duo = { ...ally, participantId: 4, championId: 22, teamId: i ? 100 : 200, puuid: 'duo-player', riotIdGameName: 'Day' }
      const other = { ...ally, participantId: 5, championId: 99, puuid: 'random-player-' + i, riotIdGameName: 'Other' }
      return { ...match, participants: [...match.participants, other, duo, ...(i < 2 ? [ally] : [])] }
    })
    const review = { year, locale: 'zh-CN' as const, playerName: 'Me', ...await query(vi.fn().mockResolvedValue(matches)) }
    expect(review.stats).toMatchObject({
      lateGames: 3, partner: { name: 'Day' },
      lateMatch: { playedAt: time(1, 4, 17), mine: { id: 498 }, ally: { name: 'Moon', champion: { id: 497 } } },
    })
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    const late = reviewContent(review, false, translate, 'late')!
    expect(late).toMatchObject({ title: '04:17', portraits: [498, 497] })
    expect(JSON.stringify(late)).not.toMatch(/Moon|Day|hidden|late-player/)
    const named = reviewContent(review, true, translate, 'late')!
    expect(named.caption).toContain('那晚一起的是\nMoon')
    expect(named.caption).not.toMatch(/Day|hidden|late-player/)
  })

  it('counts the entire 05:00 to 04:59 day, including long breaks and games with missing duration', async () => {
    const at = (day: number, h: number, m: number) => new Date(year, 5, day, h, m).getTime()
    const matches = [
      game(1, at(9, 5, 0), { championId: 222 }), { ...game(2, at(9, 15, 6)), gameDuration: 0 },
      game(3, at(9, 22, 51), { win: false }), game(4, at(10, 1, 8)), game(5, at(10, 4, 59)),
      game(6, at(10, 5, 0)), game(7, at(10, 14, 0)), game(8, at(10, 15, 0)),
    ]
    const review = { year, locale: 'zh-CN' as const, playerName: 'Me', ...await query(vi.fn().mockResolvedValue(matches.reverse())) }
    expect(review.stats?.busiestDay).toMatchObject({
      dayStart: at(9, 5, 0), startedAt: at(9, 5, 0), endedAt: at(10, 5, 14),
      results: [true, true, false, true, true], champion: { id: 222 },
    })
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const run = reviewContent(review, false, (key, params) => t(key, params || {}), 'run')!
    expect(run).toMatchObject({ category: '最后亿把', title: '这一天，我打了 5 把', line: '', story: ['05:00  →  次日 05:14', '4 胜  ·  1 负'] })
    expect(run.caption.match(/最后亿把/g)).toHaveLength(1)
    expect(run.caption).not.toMatch(/连续|连打|Me/)
    const noEnd = { ...review, stats: { ...review.stats!, busiestDay: { ...review.stats!.busiestDay!, endedAt: null } } }
    expect(reviewContent(noEnd, false, (key, params) => t(key, params || {}), 'run')?.story[0]).toBe('05:00 开打')
  })

  it('assigns a dawn-only session to the previous date, choosing the latest tied day', async () => {
    const rows = [1, 3].flatMap(day => [0, 1, 2, 3, 4].map(hour =>
      game(day * 10 + hour, new Date(year, 6, day, hour).getTime())))
    const { stats } = await query(vi.fn().mockResolvedValue(rows))
    expect(stats?.busiestDay?.dayStart).toBe(new Date(year, 6, 2, 5).getTime())
    const { t } = createI18n({ legacy: false, locale: 'zh-CN', messages }).global
    const card = reviewContent({ year, locale: 'zh-CN', playerName: '', stats, partial: null }, false,
      (key, params) => t(key, params || {}), 'run')!
    expect(card.badge).toContain('7月2日')
    expect(card.story[0]).toBe('次日 00:00  →  04:15')
  })

  it('includes January dawn only on the December 31 card without inflating calendar totals', async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(year + 1, 0, 2))
      const rows = [10, 13, 18, 22, 25, 29].map((hour, i) => game(i + 1, new Date(year, 11, 31, hour).getTime()))
      const { stats } = await query(vi.fn().mockResolvedValue(rows))
      expect(stats).toMatchObject({ games: 4, lateGames: 0, busiestDay: {
        dayStart: new Date(year, 11, 31, 5).getTime(), results: [true, true, true, true, true],
      } })
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not show the day card when the highest daily count is four', async () => {
    const morning = new Date(year, 6, 10, 10).getTime()
    const matches = [0, 1, 2, 3, 24, 25].map((hour, i) => game(i + 1, morning + hour * 3600_000))
    const review = { year, locale: 'zh-CN' as const, playerName: '', ...await query(vi.fn().mockResolvedValue(matches)) }
    expect(review.stats).toMatchObject({
      lateGames: 0, lateMatch: null, busiestDay: null,
    })
    const { t } = createI18n({ legacy: false, locale: review.locale, messages }).global
    const translate = (key: string, params = {}) => t(key, params)
    expect(availableKinds(review.stats!)).toEqual(['overview', 'persona', 'highlight', 'duo'])
    expect(reviewContent(review, true, translate, 'late')).toBeNull()
    expect(reviewContent(review, false, translate, 'run')).toBeNull()
  })

  it.each([['zh-CN', 'zh-CN'], ['zh-MY', 'zh-MY'], ['en-US', 'en'], ['zh-TW', 'zh-TW'], ['ko-KR', 'ko']] as const)(
    'keeps the %s text link anonymous, even if the user opts into a visible name', async (locale: SupportedDataLocale, path) => {
      const { stats } = await query(vi.fn().mockResolvedValue([game(1)]))
      const review = { year, locale, stats, partial: 'unavailable' as const, playerName: 'OptInName' }
      const { t } = createI18n({ legacy: false, locale, messages }).global
      const content = (show: boolean, style: 'recap' | 'wall' = 'recap') =>
        reviewContent(review, show, (key, values) => t(key, values || {}), 'overview', style)!
      const anonymous = content(false)
      expect(anonymous.caption.split('\n').at(-2)).toContain(String(year))
      const copy = [anonymous.caption, t('yearInReview.title'), t('yearInReview.duo'), t('yearInReview.soloNote')]
      expect(copy.join('\n')).not.toMatch(/今年|this year|올해/i)
      if (locale === 'en-US') {
        expect(anonymous.caption).not.toMatch(/1 (games|champions|wins|losses|augments)\b/)
      }
      expect(anonymous.cover.rows.every(row => row.length > 1 && anonymous.caption.includes(row.join('')))).toBe(true)
      expect(anonymous.caption).not.toMatch(/yearInReview\.|\{\w+\}|\u001f/)
      expect(content(false, 'wall').caption).not.toContain('OptInName')
      expect(content(true, 'wall').caption).toContain('OptInName')
      expect(JSON.stringify(anonymous)).not.toContain('OptInName')
      expect(anonymous.scope).toBe(messages[locale].yearInReview.partial)
      expect(anonymous.caption).not.toContain(anonymous.scope)
      expect(anonymous.caption).not.toContain(anonymous.period)
      const identified = content(true)
      expect(identified.caption).toContain('OptInName')
      const url = 'https://aramgg.com/' + path + '/client?utm_source=aramgg_client&utm_medium=share&utm_campaign=recap_' + year
      expect(anonymous.caption.split('\n').at(-1)).toBe(url)
      expect(identified.caption.split('\n').at(-1)).toBe(url)
    },
  )
})
