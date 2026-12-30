import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type LCUService from '../../src/main/services/lcu/lcu-service.ts'
import {
  capturePostGameShareSnapshot, preparePostGameSharePosterData, resetPostGameShareSnapshot,
} from '../../src/main/services/post-game-share.ts'

const { fetchImage, loadItems } = vi.hoisted(() => ({ fetchImage: vi.fn(), loadItems: vi.fn() }))
vi.mock('electron', () => ({ net: { fetch: fetchImage } }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { debug: vi.fn(), info: vi.fn(), warn: vi.fn() } }))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: { get: () => undefined } }))
vi.mock('../../src/main/data-loader.ts', () => ({
  getDataLocale: () => 'zh-MY',
  loadItems,
  getChampionAugmentStats: async () => [],
  loadAugmentDetail: async () => ({}),
  loadChampionName: async () => ({ nameCN: '吉茵珂丝', nameEN: 'Jinx' }),
  loadChampionRoster: async () => [],
}))

const player = { championId: 222, riotId: 'Local#TEST', stats: { kills: 8, deaths: 2, assists: 14 } }
const opponent = { ...player, championId: 22, riotId: 'Enemy#TEST', items: [3072] }
const icon = 'https://cdn.dtodo.cn/hextech/item-icons/'

function client(live: unknown, end?: unknown, alternate?: unknown) {
  return {
    getLiveClientAllGameData: async () => live ? { status: 200, data: live } : null,
    getCurrentSummoner: async () => ({ riotId: player.riotId }),
    getReadOnlyJsonEndpoint: async (path: string) => {
      if (path === '/lol-gameflow/v1/session') return null
      const data = path.includes('gameclient-eog') ? alternate : end
      return data ? { status: 200, data } : null
    },
  } as unknown as LCUService
}

const liveGame = {
  activePlayer: { riotId: player.riotId },
  allPlayers: [opponent, { ...player, items: [
    { slot: 6, itemID: 3340 }, { slot: 3, itemID: 1036 }, { slot: 0, itemID: 3006 },
    { slot: 1, itemID: 1036, iconUrl: 'https://untrusted.invalid/1.png' },
  ] }],
}

beforeEach(() => {
  resetPostGameShareSnapshot('test')
  vi.stubGlobal('fetch', fetchImage)
  fetchImage.mockImplementation(async () => new Response(new Uint8Array([1, 2]), { headers: { 'Content-Type': 'image/png' } }))
  loadItems.mockResolvedValue([1036, 3006, 3031, 3072, 3340].map(id => ({
    id, name: { zh_my: 'Local ' + id, en_us: 'Other ' + id },
    iconUrl: id === 3031 ? 'https://untrusted.invalid/2.png' : icon + id + '.png',
  })))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('post-game equipment', () => {
  it('keeps the latest local inventory in slot order when final stats omit items', async () => {
    await capturePostGameShareSnapshot(client(liveGame), 'live')
    const { data } = await preparePostGameSharePosterData(client(null, { localPlayer: player }), 'end')
    expect(data.items.map(item => item.id)).toEqual([3006, 1036, 1036])
    expect(data.finalItemIds).toBeUndefined()
    expect(data.items[0]).toMatchObject({ name: 'Local 3006', imageDataUrl: 'data:image/png;base64,AQI=' })
    expect(loadItems).toHaveBeenCalledWith('zh-MY')
    expect(fetchImage.mock.calls.some(([url]) => url.includes('untrusted.invalid'))).toBe(false)
    resetPostGameShareSnapshot('next')
    const next = await preparePostGameSharePosterData(client(null, { localPlayer: player }), 'end')
    expect(next.data.items).toEqual([])
  })

  it('replaces sold items with the local final build, skipping empty, unknown and trinket slots', async () => {
    const end = { teams: [{ players: [opponent, { ...player, isLocalPlayer: true, items: [3031, 0, 999999, 3072, 0, 3006, 3340] }] }] }
    const { data } = await preparePostGameSharePosterData(client(liveGame, end), 'end')
    expect(data.items.map(item => item.id)).toEqual([3031, 3072, 3006])
    expect(data.finalItemIds).toEqual([3031, 999999, 3072, 3006])
    expect(data.items[0]).toMatchObject({ name: 'Local 3031', imageDataUrl: null })
    expect(fetchImage.mock.calls.some(([url]) => url.includes('untrusted.invalid'))).toBe(false)
  })

  it('matches the current summoner even when only the final scoreboard is available', async () => {
    const end = { teams: [{ players: [opponent, { ...player, items: [3006, 1036] }] }] }
    const { data } = await preparePostGameSharePosterData(client(null, end), 'end')
    expect(data.champion.id).toBe(player.championId)
    expect(data.items.map(item => item.id)).toEqual([3006, 1036])
  })

  it('does not restore sold gear when the final inventory explicitly clears all six slots', async () => {
    const end = { localPlayer: { ...player, items: [0, 0, 0, 0, 0, 0, 3340] } }
    const { data } = await preparePostGameSharePosterData(client(liveGame, end), 'end')
    expect(data.items).toEqual([])
    expect(data.finalItemIds).toEqual([])
  })

  it('fills in missing end-of-game slots without replacing the primary score', async () => {
    const other = { localPlayer: { ...player, stats: { ...player.stats, kills: 1, ITEM_3: 3006, ITEM0: 3031, ITEM6: 3340 } } }
    const { data } = await preparePostGameSharePosterData(client(liveGame, { localPlayer: player }, other), 'end')
    expect(data.items.map(item => item.id)).toEqual([3031, 3006])
    expect(data.stats.kills).toBe(8)
  })

  it('accepts equipment without scores from the same player on the secondary endpoint', async () => {
    const equipment = { localPlayer: { championId: 222, riotId: player.riotId, items: [3031] } }
    const { data } = await preparePostGameSharePosterData(client(liveGame, { localPlayer: player }, equipment), 'end')
    expect(data.items.map(item => item.id)).toEqual([3031])
    expect(data.stats.kills).toBe(8)
  })

  it('rejects same-name, different-tag equipment on both scoreboards', async () => {
    const wrong = { ...player, riotId: 'Local#OTHER', items: [3072], stats: { kills: 99 } }
    const end = { localPlayer: wrong, teams: [{ players: [player] }] }
    const { data } = await preparePostGameSharePosterData(client(liveGame, end, { localPlayer: wrong }), 'end')
    expect(data.items.map(item => item.id)).toEqual([3006, 1036, 1036])
    expect(data.stats.kills).toBe(8)
  })

  it('can still share the match if the localized catalog is unavailable', async () => {
    loadItems.mockRejectedValueOnce(new Error('not ready'))
    const result = await preparePostGameSharePosterData(client(liveGame), 'end')
    expect(result.success).toBe(true)
    expect(result.data.stats.kills).toBe(8)
    expect(result.data.items).toEqual([])
  })
})
