import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type LCUService from '../../src/main/services/lcu/lcu-service.ts'
import {
  capturePostGameShareSnapshot,
  createMockPostGameSharePosterData,
  getLatestPostGameSharePosterData,
  preparePostGameSharePosterData,
  resetPostGameShareSnapshot,
} from '../../src/main/services/post-game-share.ts'

vi.mock('electron', () => ({ net: {} }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { info: vi.fn(), debug: vi.fn(), warn: vi.fn() } }))
vi.mock('../../src/main/data-loader.ts', () => ({
  getDataLocale: () => 'zh-CN',
  loadItems: async () => [],
  getChampionAugmentStats: async () => [],
  loadAugmentDetail: async () => Object.fromEntries([3078, 2111, 1115, 1225].map(id => [id, { id, name: String(id) }])),
  loadChampionName: async (id: number) => ({ nameCN: id === 67 ? '薇恩' : '凯特琳' }),
  loadChampionRoster: async () => [{ championId: 51, alias: 'Caitlyn' }, { championId: 67, alias: 'Vayne' }],
}))

const me = { puuid: 'local', gameName: 'Player', tagLine: 'ME' }
const scores = { kills: 6, deaths: 3, assists: 5 }
const self = { riotId: 'Player#ME', rawChampionName: 'game_character_displayname_Vayne', scores }
const other = { riotId: 'Player#OTHER', championId: 51, scores: { ...scores, kills: 47 } }
const live = { activePlayer: { riotId: 'Player#ME' }, allPlayers: [other, self] }
const final = {
  puuid: 'local', championId: 67, stats: { ...scores, kills: 7 },
  augments: [3078, 2111, 1115, 1225], win: true,
}
const response = (data: unknown) => ({ status: 200, data })
const waiting = 'LCU phase WaitingForStats'
const preEnd = 'LCU phase PreEndOfGame'

function service() {
  const board = vi.fn().mockResolvedValue(null)
  const fallback = vi.fn().mockResolvedValue(null)
  const sample = vi.fn().mockResolvedValue(response(live))
  const account = vi.fn().mockResolvedValue(me)
  const lcu = {
    getCurrentSummoner: account,
    getLiveClientAllGameData: sample,
    getReadOnlyJsonEndpoint: async (endpoint: string) => {
      if (endpoint === '/lol-gameflow/v1/session') {
        return response({ gameData: { gameId: 100, playerChampionSelections: [{ championId: 51 }, { championId: 67 }] } })
      }
      return endpoint.endsWith('/eog-stats-block') ? board() : fallback()
    },
  } as unknown as LCUService
  return { lcu, board, fallback, sample, account }
}

beforeEach(() => {
  resetPostGameShareSnapshot('test')
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }))
})
afterEach(() => vi.unstubAllGlobals())

describe('post-game player and match ownership', () => {
  it('keeps the local champion from the first live KDA through the full scoreboard', async () => {
    const { lcu, sample, board } = service()
    sample.mockResolvedValueOnce(null)
    await capturePostGameShareSnapshot(lcu, 'heartbeat')
    const first = await preparePostGameSharePosterData(lcu, waiting)
    expect(first.data).toMatchObject({ status: 'partial', champion: { id: 67 }, stats: scores, augments: [] })
    sample.mockResolvedValue(null)
    board.mockResolvedValue(response({ gameId: 100, teams: [{ players: [other, final] }] }))
    const next = await preparePostGameSharePosterData(lcu, preEnd)
    expect(next.data).toMatchObject({ status: 'ready', result: 'victory', champion: { id: 67 }, stats: { kills: 7 } })
    expect(next.data.augments.map(a => a.id)).toEqual(final.augments)
  })

  it('does not guess from an unrelated row, ambiguous name, or team totals', async () => {
    const { lcu, sample, board } = service()
    sample.mockResolvedValue(response({ allPlayers: [
      { summonerName: 'Player', championId: 51, scores },
      { summonerName: 'Player', championId: 67, scores },
    ] }))
    board.mockResolvedValue(response({ teams: [{ isLocalPlayer: true, players: [other] }] }))
    expect((await preparePostGameSharePosterData(lcu, waiting)).data.status).toBe('unavailable')
  })

  it.each([
    { gameId: 99, localPlayer: final },
    { gameId: 100, localPlayer: { ...final, puuid: 'other', summonerName: 'Player' } },
    { gameId: 100, localPlayer: { ...final, championId: 51 } },
    { gameId: 100, players: [{ ...final, puuid: 'other' }] },
  ])('ignores conflicting stats, then tries the alternative scoreboard endpoint %#', async wrong => {
    const { lcu, board, fallback } = service()
    board.mockResolvedValue(response(wrong))
    fallback.mockResolvedValue(response({ localPlayer: { ...final, stats: { ...scores, kills: 8 } } }))
    const result = await preparePostGameSharePosterData(lcu, preEnd)
    expect(result.data).toMatchObject({ status: 'ready', champion: { id: 67 }, stats: { kills: 8 } })
    expect(fallback).toHaveBeenCalledOnce()
  })

  it('can identify a local scoreboard row after the game client has closed', async () => {
    const { lcu, sample, account, board } = service()
    sample.mockResolvedValue(null)
    account.mockResolvedValue(null)
    board.mockResolvedValue(response({ players: [other, { ...final, isLocalPlayer: true }] }))
    expect((await preparePostGameSharePosterData(lcu, preEnd)).data).toMatchObject({
      status: 'ready', champion: { id: 67 }, stats: { kills: 7 },
    })
  })

  it('uses the selected player’s team result even if the opponents are listed first', async () => {
    const { lcu, sample, board } = service()
    sample.mockResolvedValue(null)
    board.mockResolvedValue(response({ teams: [
      { win: true, players: [other] },
      { win: false, players: [{ ...final, win: undefined }] },
    ] }))
    expect((await preparePostGameSharePosterData(lcu, preEnd)).data).toMatchObject({
      status: 'ready', champion: { id: 67 }, result: 'defeat',
    })
  })

  it('drops the previous player’s snapshot when the account changes before settlement', async () => {
    const { lcu, account, board } = service()
    await capturePostGameShareSnapshot(lcu, 'heartbeat')
    account.mockResolvedValue({ ...me, puuid: 'another' })
    board.mockResolvedValue(response({ localPlayer: final }))
    expect((await preparePostGameSharePosterData(lcu, preEnd)).data.status).toBe('unavailable')
    expect(board).not.toHaveBeenCalled()
  })

  it('does not reuse an old game’s delayed response, poster cache or mock preview', async () => {
    const { lcu, board, sample } = service()
    let release!: (value: unknown) => void
    const pending = new Promise(resolve => { release = resolve })
    board.mockReturnValueOnce(pending)
    const old = preparePostGameSharePosterData(lcu, waiting)
    await vi.waitFor(() => expect(board).toHaveBeenCalledOnce())
    resetPostGameShareSnapshot('new game')
    sample.mockResolvedValue(null)
    expect((await createMockPostGameSharePosterData()).success).toBe(true)
    expect((await getLatestPostGameSharePosterData(lcu)).data.status).toBe('unavailable')
    release(response({ localPlayer: final }))
    expect((await old).data.status).toBe('unavailable')
    expect((await getLatestPostGameSharePosterData(lcu)).data.status).toBe('unavailable')
  })

  it('fetches the next phase even if the live-only poster is still pending', async () => {
    const { lcu, board } = service()
    board.mockResolvedValueOnce(null).mockResolvedValueOnce(response({ localPlayer: final }))
    const [first, next] = await Promise.all([
      preparePostGameSharePosterData(lcu, waiting),
      preparePostGameSharePosterData(lcu, preEnd),
    ])
    expect(first.data.status).toBe('partial')
    expect(next.data.status).toBe('ready')
    expect((await getLatestPostGameSharePosterData(lcu)).data).toBe(next.data)
  })
})
