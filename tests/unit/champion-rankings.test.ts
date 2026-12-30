import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { mapChampionRankings } from '../../src/main/services/champion-rankings.ts'
import { filterChampionRankings, sortChampionRankings } from '../../src/renderer/services/champion-rankings.ts'

const context = { locale: 'zh-CN' as const, dataVersion: 'fixture-v1', gamePatch: '16.21', generatedAt: '2026-10-28' }
const make = (id: number, stats: object = {}) => ({ id, name: `英雄${id}`, stats })
const mapped = (rows: unknown[]) => mapChampionRankings({ champions: rows }, context).champions

describe('champion ranking index', () => {
  it('matches Malaysian, mainland and English names without replacing the selected dataset', () => {
    const my = { data: [{ id: 4, name: '逆命', alias: 'TwistedFate', stats: { winRate: 0.51 } }] }
    const cn = { data: [{ id: 4, name: '崔斯特', title: '卡牌大师', stats: { winRate: 0.39 } }] }
    const { champions } = mapChampionRankings(my, { ...context, locale: 'zh-MY' }, cn)
    for (const query of ['逆命', '崔斯特', 'cuisite', 'TwistedFate']) {
      expect(filterChampionRankings(champions, query, 'zh-MY')).toMatchObject([{ name: '逆命', winRate: 0.51 }])
    }
    expect(mapChampionRankings(my, { ...context, locale: 'zh-MY' }).champions[0].searchAliases).toBeUndefined()
  })

  it('搜索 TF 时只命中逆命，不把国服名称和称号当作短拼音昵称', () => {
    const my = { data: [
      { id: 4, name: '逆命', alias: 'TwistedFate' },
      { id: 58, name: '雷尼克顿', alias: 'Renekton' },
      { id: 429, name: '克黎思妲', alias: 'Kalista' },
    ] }
    const cn = { data: [
      { id: 4, name: '崔斯特', title: '卡牌大师' },
      { id: 58, name: '雷克顿', title: '荒漠屠夫' },
      { id: 429, name: '卡莉丝塔', title: '复仇之矛' },
    ] }
    const { champions } = mapChampionRankings(my, { ...context, locale: 'zh-MY' }, cn)
    const ids = (query: string) => filterChampionRankings(champions, query, 'zh-MY').map(row => row.championId)
    for (const query of ['TF', 'tf', 'Ｔｆ', 'TF 卡牌', 'Twisted Fate', '崔斯特', 'cuisite']) {
      expect(ids(query)).toEqual([4])
    }
    expect(ids('荒漠屠夫')).toEqual([58])
    expect(ids('kalisita')).toEqual([429])
    expect(ids('TF 雷克顿')).toEqual([])
  })

  it.each(['zh-CN', 'en-US', 'zh-TW'] as const)('maps the actual bundled client-v1 payload in %s without inventing game samples', async (locale) => {
    const payload = JSON.parse(await readFile(new URL(`../fixtures/champions-16.15.2/${locale}.json`, import.meta.url), 'utf8'))
    const result = mapChampionRankings(payload, { locale, dataVersion: '16.15.2' })
    expect(result).toMatchObject({ locale, dataVersion: '16.15.2', gamePatch: '16.15', generatedAt: '2026-07-31T04:59:23.717Z' })
    expect(result.champions).toHaveLength(payload.total)
    const searchIds = (term: string) => filterChampionRankings(result.champions, term, locale).map(row => row.championId)
    expect(searchIds('ＶＮ')).toEqual([67])
    expect(searchIds('猴子')).toEqual([62])
    if (locale === 'zh-CN') {
      expect(searchIds('swk')).toEqual([62])
      expect(searchIds('houzi')).toEqual([62])
      expect(searchIds('hz').sort((a, b) => a - b)).toEqual([59, 62])
    }
    expect(result.champions[0]).toEqual({
      championId: 67, name: payload.data[0].name, alias: 'Vayne', title: payload.data[0].title,
      roles: ['marksman', 'assassin'],
      iconUrl: 'https://cdn.dtodo.cn/hextech/champion-icons/67.png', tier: 1, winRate: 0.5732,
      pickRate: 0.1388, numGames: null, gamePatch: '16.15', statsDate: '2026-07-30', source: 'tencent', region: 'CN',
    })
    expect(result.champions.every((row) => row.numGames === null)).toBe(true)
    expect(result.champions.map((row) => row.iconUrl)).toEqual(payload.data.map((row: { iconUrl: string }) => row.iconUrl))
    expect(result.champions.every((row) => row.iconUrl === `https://cdn.dtodo.cn/hextech/champion-icons/${row.championId}.png`)).toBe(true)
  })

  it('preserves real zeroes and fractional rates while rejecting invalid or missing scalars', () => {
    const rows = mapped([
      make(1), make(2, { tier: '2', winRate: '0', pickRate: 0, games: 0 }),
      make(3, { tier: 0, winRate: 55, pickRate: -1, games: 1.5 }),
      make(4, { tier: true, winRate: {}, pickRate: '', games: Number.MAX_SAFE_INTEGER + 1 }),
      make(5, { tier: -1, winRate: Infinity, pickRate: null, numGames: '123' }),
    ])
    expect(rows[0]).toMatchObject({ tier: null, winRate: null, pickRate: null, numGames: null })
    expect(rows[1]).toMatchObject({ tier: 2, winRate: 0, pickRate: 0, numGames: 0 })
    expect(rows.slice(2).map(({ tier, winRate, pickRate, numGames }) => ({ tier, winRate, pickRate, numGames }))).toEqual([
      { tier: null, winRate: null, pickRate: null, numGames: null },
      { tier: null, winRate: null, pickRate: null, numGames: null },
      { tier: null, winRate: null, pickRate: null, numGames: 123 },
    ])
  })

  it('rejects index locale/version mismatches and malformed indexes, and removes duplicate or invalid identities', () => {
    expect(() => mapChampionRankings({ locale: 'en-US', champions: [] }, context)).toThrow(/locale/)
    expect(() => mapChampionRankings({ dataVersion: 'other', champions: [] }, context)).toThrow(/version/)
    expect(() => mapChampionRankings({ data: {} }, context)).toThrow(/invalid/)
    expect(mapChampionRankings({ data: [] }, context).champions).toEqual([])
    expect(mapped([make(0), make(-1), make(1.5), make(1), make(1), { championId: '2' }]).map((row) => row.championId)).toEqual([1, 2])
  })

  it('使用主站昵称词库，支持全角、大小写、繁体和多词组合', () => {
    const heroes = mapped([{ id: 67, name: '薇恩', alias: 'Vayne' }, { id: 62, name: '孙悟空', alias: 'MonkeyKing' }, make(75)])
    const ids = (search: string) => filterChampionRankings(heroes, search).map(row => row.championId)
    expect(ids(' ＶＮ  薇恩 ')).toEqual([67])
    expect(ids('vN')).toEqual([67])
    expect(ids('猴子')).toEqual([62])
    expect(ids('Wukong')).toEqual([62])
    expect(ids('狗頭')).toEqual([75])
    expect(ids('vn 猴子')).toEqual([])
  })

  it('中文与主站一样按输入长度匹配昵称或英雄全拼，其他语言仅按文字匹配', () => {
    const heroes = mapped([
      { id: 67, name: '薇恩', title: '暗夜猎手', alias: 'Vayne' },
      { id: 62, name: '孙悟空', title: '齐天大圣', alias: 'MonkeyKing' },
      { id: 81, name: '伊泽瑞尔', title: '探险家', alias: 'Ezreal' },
    ])
    const ids = (search: string, locale = 'zh-CN') =>
      filterChampionRankings(heroes, search, locale).map(row => row.championId)
    for (const term of ['hz', 'houzi', 'SWK', 'qtds', '６２', 'MonkeyKing hz']) expect(ids(term)).toEqual([62])
    expect(ids('weien')).toEqual([67])
    expect(ids('weien', 'zh-TW')).toEqual([67])
    expect(ids('sw')).toEqual([])
    expect(ids('swk', 'en-US')).toEqual([])
    expect(ids('vn', 'en-US')).toEqual([67])
    expect(ids('ez哥')).toEqual([81])
  })

  it('filters names, aliases and titles locally with case, width, whitespace and combined terms', () => {
    const rows = mapped([{ id: 103, name: '阿狸', alias: 'Ahri', title: '九尾妖狐' }, { id: 63, name: '布兰德', alias: 'Brand', title: '复仇焰魂' }])
    for (const search of [' 阿狸 ', 'ＡＨＲＩ', '妖狐', 'ahri 九尾']) {
      expect(filterChampionRankings(rows, search).map((row) => row.championId)).toEqual([103])
    }
    expect(filterChampionRankings(rows, 'missing')).toEqual([])
    expect(filterChampionRankings(rows, ' ')).toBe(rows)
    expect(rows).toHaveLength(2)
  })

  it.each(['tier', 'winRate', 'pickRate'] as const)('sorts %s with null last in both directions and stable ID ties', (key) => {
    const rows = mapped([make(3), make(2, { tier: 1, winRate: 0, pickRate: 0, games: 0 }), make(1, { tier: 1, winRate: 0, pickRate: 0, games: 0 }), make(4, { tier: 2, winRate: 1, pickRate: 1, games: 100 })])
    expect(sortChampionRankings(rows, key, 'ascending').map((row) => row.championId)).toEqual([1, 2, 4, 3])
    expect(sortChampionRankings(rows, key, 'descending').map((row) => row.championId)).toEqual([4, 1, 2, 3])
    expect(rows.map((row) => row.championId)).toEqual([3, 2, 1, 4])
  })
})
