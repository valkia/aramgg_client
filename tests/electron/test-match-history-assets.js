import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { mock } from 'node:test'

// Run with: node --experimental-transform-types tests/electron/test-match-history-assets.js
const originalCwd = process.cwd()
const fixtureRoot = await mkdtemp(path.join(os.tmpdir(), 'aramgg-match-assets-'))
const dataVersion = 'match-assets-fixture-v1'
const locales = ['zh-CN', 'en-US', 'zh-TW', 'ko-KR', 'zh-MY']
const names = ['鞋子', 'Boots', '鞋子', '장화', '鞋子']
const descriptions = ['移动速度', 'Move speed', '跑速', '이동 속도', '移动速度']
const championNames = ['蒙多医生', 'Dr. Mundo', '蒙多醫生', '문도 박사', '蒙多医生']
const retiredNames = ['残暴之力', 'The Brutalizer', '兇殘之柄', '야수화', '残暴之力']
const retiredIcon = 'https://cdn.dtodo.cn/hextech/augment-icons/thebrutalizer_large.png'
const puuid = '11111111-1111-1111-1111-111111111111'
const attemptedUrls = []
const summaryRequests = []
const { getReviewYear } = await import('../../src/shared/year-in-review.ts')
const reviewYear = getReviewYear()
let requestCount = 10

async function writeJson(filePath, payload) {
  await mkdir(path.dirname(filePath), { recursive: true })
  await writeFile(filePath, JSON.stringify(payload), 'utf8')
}

try {
  mock.method(os, 'homedir', () => fixtureRoot)
  // Local foreground data must still work when every remote check is unavailable.
  mock.method(globalThis, 'fetch', async (url) => {
    attemptedUrls.push(String(url))
    throw new Error('Network disabled in the match-history asset fixture')
  })
  process.chdir(fixtureRoot)
  for (const [index, locale] of locales.entries()) {
    const dataRoot = path.join(fixtureRoot, '.aramgg_client', 'data')
    const pointerName = locale === 'zh-CN' ? 'current.json' : `current.${locale}.json`
    const versionDir = locale === 'zh-CN'
      ? path.join(dataRoot, 'versions', dataVersion)
      : path.join(dataRoot, 'versions', locale, dataVersion)
    await writeJson(path.join(dataRoot, pointerName), { locale, dataVersion })
    await writeJson(path.join(versionDir, 'manifest.json'), {
      locale, dataVersion, files: ['champions.json', 'items.json', 'augments.json'].map((file) => ({ path: file })),
    })
    const champion = locale === 'en-US' ? { id: 36, name: 'DrMundo', title: 'Dr. Mundo' }
      : { id: 36, name: championNames[index], title: 'fixture title' }
    await writeJson(path.join(versionDir, 'champions.json'), { champions: [champion] })
    await writeJson(path.join(versionDir, 'champion-shards', 'index.json'), { shards: [] })
    await writeJson(path.join(versionDir, 'items.json'), { items: [{ id: 1001, name: names[index], description: descriptions[index] }] })
    await writeJson(path.join(versionDir, 'augments.json'), { augments: [{ id: 18, name: `Lotus ${locale}`, description: descriptions[index], rarity: 1 }] })
  }

  const { default: logger } = await import('../../src/main/modules/logger.ts')
  mock.method(logger, 'warn', () => {})
  const { loadItems, setDataLocale } = await import('../../src/main/data-loader.ts')
  const { default: axios } = await import('axios')
  // Exercise the real SGP compaction + query mapping while blocking the network boundary.
  mock.method(axios, 'get', async (url, options) => {
    if (url === retiredIcon) return { data: Buffer.from('89504e470d0a1a0a', 'hex') }
    assert.equal(url, `https://hn1-k8s-sgp.lol.qq.com:21019/match-history-query/v1/products/lol/player/${puuid}/SUMMARY`)
    assert.deepEqual(options.params, { startIndex: 0, count: requestCount, tag: 'q_2400', tagsQueryType: 'AND' })
    summaryRequests.push(url)
    return { data: { games: [{ json: {
      gameId: 1, gameCreation: new Date(reviewYear, 0, 1).getTime(), gameDuration: 900, gameMode: 'KIWI', queueId: 2400,
      participants: Array.from({ length: 10 }, (_, index) => ({
        participantId: index + 1, puuid: index === 0 ? puuid : `other-player-${index}`, championId: 36,
        teamId: index < 5 ? 100 : 200, win: index < 5, item0: 1001, item1: 9999, playerAugment1: 18, playerAugment2: 1082,
        kills: 2, deaths: 1, assists: 4, totalDamageDealtToChampions: 1_000, totalDamageTaken: 2_000,
        totalHeal: 300, totalHealsOnTeammates: 50, damageDealtToTurrets: 700, damageDealtToBuildings: 900,
        goldEarned: 6_000, totalMinionsKilled: 45, neutralMinionsKilled: 0, summoner1Id: 4, summoner2Id: 32,
      })),
    } }] } }
  })
  const { HextechAramQueryService } = await import('../../src/main/services/match-history/hextech-aram-query-service.ts')
  const { buildScoreboardTeams } = await import('../../src/renderer/services/match-history-insights.ts')
  const service = new HextechAramQueryService({
    getCurrentSummoner: async () => ({ puuid, platformId: 'HN1' }),
    getEntitlementsAccessToken: async () => 'isolated-fixture-token',
  })

  for (const [index, locale] of locales.entries()) {
    setDataLocale(locale)
    assert.equal((await loadItems(locale))[0].name.en_us, names[index])
    const match = (await service.queryCurrent()).matches[0]
    assert.equal(match.championName, championNames[index])
    assert.deepEqual(match.items, [
      { id: 1001, name: names[index], description: descriptions[index] }, { id: 9999 },
    ])
    assert.deepEqual(match.augments, [
      { id: 18, name: `Lotus ${locale}`, description: descriptions[index], rarity: 'kGold' },
      { id: 1082, name: retiredNames[index], iconUrl: retiredIcon },
    ])
    assert.deepEqual(match.participants[0].items, match.items)
    assert.deepEqual(match.participants[0].augments, match.augments)
    assert.equal(match.participants.length, 10)
    const player = buildScoreboardTeams(match.participants, match.gameDuration)[0].players[0]
    for (const [key, expected] of Object.entries({ totalHeal: 300, damageToTurrets: 700, spell1Id: 4, spell2Id: 32,
      damageShare: 20, takenShare: 20, healShare: 20, goldPerMinute: 400, csPerMinute: 3, killParticipation: 60 })) {
      assert.equal(player[key], expected, key)
    }
  }
  assert.equal(summaryRequests.length, locales.length, 'Only one existing SGP SUMMARY request per page; no per-match requests')
  requestCount = 200
  for (const [index, locale] of locales.entries()) {
    setDataLocale(locale)
    const review = await service.yearInReview(reviewYear, new AbortController().signal)
    assert.equal(review.stats.games, 1)
    assert.equal(review.stats.months[0], 1)
    assert.equal(review.stats.favoriteChampion.name, championNames[index])
    assert.equal(review.stats.favoriteAugment.name, `Lotus ${locale}`)
    assert.equal(review.stats.uniqueAugments, 2)
    assert.deepEqual(review.stats.augmentProgress, { tried: 1, total: 1 })
    assert.equal(review.stats.highlight.augments[1].name, retiredNames[index])
    assert.match(review.stats.highlight.augments[1].image, /^data:image\/png;base64,/)
    assert.equal(review.stats.highlight.kills, 2)
    assert.equal(review.partial, null)
    assert.equal(JSON.stringify(review).includes(puuid), false)
  }
  assert.equal(summaryRequests.length, locales.length * 2, 'One SGP request per short annual history')
  assert.ok(attemptedUrls.every((url) => /\/config(?:\?|$)/.test(url)), 'Only background config checks may attempt network access')
  console.log('Match-history assets, scoreboard and annual fixtures passed for', locales.join(', '))
} finally {
  mock.restoreAll()
  process.chdir(originalCwd)
  await rm(fixtureRoot, { recursive: true, force: true })
}
