import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createItemSets, installAramItemSetForChampion } from '../../src/main/services/item-sets/item-set-installer.ts'
import { getDataLocale, loadChampionBuild, loadChampionName } from '../../src/main/data-loader.ts'

const syncItemSets = vi.hoisted(() => vi.fn())

vi.mock('../../src/main/modules/logger.ts', () => ({
  default: { info: vi.fn(), warn: vi.fn() },
}))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({
  getLCUServiceInstance: () => ({ syncItemSets }),
}))
vi.mock('../../src/main/data-loader.ts', () => ({
  getDataLocale: vi.fn(),
  loadChampionBuild: vi.fn(),
  loadChampionName: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(getDataLocale).mockReturnValue('zh-CN')
  syncItemSets.mockResolvedValue({ success: true, method: 'put' })
})

describe('ARAM item set builder', () => {
  const firstBuild = {
    tags: { style: 'AP' },
    patch: '16.12',
    games: 1000,
    winRate: 0.54,
    startingItems: [{ itemIds: [1056, 2003], games: 160, winRate: 0.52 }],
    coreItems: [{ itemIds: [6653, 3020, 4645], games: 500, winRate: 0.55 }],
    itemExtensions: [{ itemIds: [3089], games: 90, winRate: 0.56 }],
    situationalItems: [{ itemId: 3157, games: 120, winRate: 0.57 }],
  }

  const secondBuild = {
    tags: { style: 'Burn' },
    games: 900,
    winRate: 0.53,
    coreItems: [{ itemIds: [6655, 3020, 4646], games: 420, winRate: 0.54 }],
  }

  it('creates one LCU item set per trusted build variant', () => {
    const result = createItemSets(
      { championId: 1, alias: 'Annie' },
      { nameCN: '安妮', nameEN: 'Annie', title: '黑暗之女' },
      { builds: [firstBuild, secondBuild] }
    )

    expect(result.totalBuilds).toBe(2)
    expect(result.skippedBuilds).toEqual([])
    expect(result.itemSets).toHaveLength(2)
    expect(result.itemSets.map(set => set.title)).toEqual(['ARAMGG 安妮 · 法强流', 'ARAMGG 安妮 · 灼烧流'])
    expect(result.itemSets[0].blocks.map(block => block.type)).toEqual([
      '出门装 ① · 胜率 52.0%',
      '核心装备 ① · 胜率 55.0%',
      '后续出装',
      '灵活备选',
    ])
  })

  it.each([
    ['zh-CN', '金克丝', '核心装备 ① · 胜率 47.7% · 选取率 71.1%', '灼烧流'],
    ['zh-MY', '吉茵珂丝', '核心装备 ① · 胜率 47.7% · 选取率 71.1%', '灼烧流'],
    ['zh-TW', '吉茵珂絲', '核心裝備 ① · 勝率 47.7% · 選取率 71.1%', '灼燒流'],
    ['en-US', 'Jinx', 'Core ① · Win 47.7% · Pick 71.1%', 'Burn'],
    ['ko-KR', '징크스', '핵심 아이템 ① · 승률 47.7% · 선택률 71.1%', '지속 피해'],
  ] as const)('uses the %s data name and shop labels without source, mode or patch', (locale, name, core, style) => {
    const result = createItemSets(
      { championId: 222 },
      { nameCN: name, nameEN: 'Jinx' },
      [{
        patch: '16.24', tags: { primary_tags_f3pie: 'ARAM Mayhem' }, tier: '1', role: 'ALL',
        coreItems: [{ itemIds: [3031, 3085], games: 121524, pickRate: 0.7112, winRate: 0.4766 }],
      }, { ...secondBuild, buildTags: 'ARAM Mayhem, AP, Burn' }],
      locale,
    )
    expect(result.itemSets.map(set => set.title)).toEqual([`ARAMGG ${name}`, `ARAMGG ${name} · ${style}`])
    expect(result.itemSets[0].blocks).toEqual([{
      type: core, items: [{ id: '3031', count: 1 }, { id: '3085', count: 1 }],
    }])
  })

  it('numbers only the matching visible titles of accepted routes, keeping recommendation order', () => {
    const { itemSets } = createItemSets({ championId: 1, nameCN: '安妮' }, null, [
      { ...firstBuild, tags: {}, tier: 'Tencent' },
      { tags: { style: 'Other' }, coreItems: [] },
      { ...secondBuild, tags: { source: 'ARAM Mayhem' } },
      firstBuild,
    ])
    expect(itemSets.map(set => set.title)).toEqual(['ARAMGG 安妮 ①', 'ARAMGG 安妮 ②', 'ARAMGG 安妮 · 法强流'])
    expect(itemSets[0].blocks[1].items).toEqual(itemSets[2].blocks[1].items)
    expect(itemSets[1].blocks[0].items[0].id).toBe('6655')
  })

  it('also accepts a raw builds array', () => {
    const result = createItemSets(
      { championId: 1, alias: 'Annie' },
      null,
      [firstBuild, secondBuild]
    )

    expect(result.itemSets).toHaveLength(2)
  })

  it('accepts the current Tencent build when only recommendation rates are available', () => {
    const result = createItemSets(
      { championId: 35, alias: 'Shaco' },
      null,
      [{
        patch: '16.15',
        tier: 'Tencent',
        games: 0,
        startingItems: [{ itemIds: [3802], games: 0, pickRate: 0.1638, winRate: 0.5155 }],
        coreItems: [{ itemIds: [126697, 6676, 3031], games: 0, pickRate: 0.161, winRate: 0.4337 }],
        fullItems: [{ itemIds: [126697, 3031, 3036, 3508, 6676, 6699], games: 0, pickRate: 0.0297, winRate: 0.505 }],
        itemExtensions: [],
        situationalItems: [{ itemId: 3020, games: 0, pickRate: 0.1306, winRate: 0.4893 }],
      }]
    )

    expect(result.skippedBuilds).toEqual([])
    expect(result.itemSets).toHaveLength(1)
    expect(result.itemSets[0].title).toBe('ARAMGG Shaco')
    expect(result.itemSets[0].blocks.map(block => block.type)).toEqual([
      '出门装 ① · 胜率 51.6% · 选取率 16.4%',
      '核心装备 ① · 胜率 43.4% · 选取率 16.1%',
      '六神装 ① · 胜率 50.5% · 选取率 3.0%',
      '灵活备选',
    ])
  })

  it('keeps ranked sequences, accepts percentage units and omits unavailable stats', () => {
    const result = createItemSets({ championId: 1, alias: 'Annie' }, null, [{
      ...firstBuild, startingItems: [],
      coreItems: [
        { itemIds: [11], games: 99, winRate: 0 },
        { itemIds: [22], games: 222, win_rate: 53.21, pick_rate: 6.28 },
      ],
    }])
    expect(result.itemSets[0].blocks.slice(0, 2)).toEqual([
      { type: '核心装备 ① · 胜率 53.2% · 选取率 6.3%', items: [{ id: '22', count: 1 }] },
      { type: '核心装备 ②', items: [{ id: '11', count: 1 }] },
    ])
  })

  it('manual and preloaded installs use the same English display name, stable UIDs and internal key', async () => {
    vi.mocked(getDataLocale).mockReturnValue('en-US')
    const championName = { nameCN: 'MonkeyKing', nameEN: 'MonkeyKing', title: 'Wukong' }
    const builds = [firstBuild, secondBuild]
    vi.mocked(loadChampionBuild).mockResolvedValue({ builds })
    vi.mocked(loadChampionName).mockResolvedValue(championName)
    const result = await installAramItemSetForChampion({ championId: 62 })
    await installAramItemSetForChampion({ championId: 62, builds, championName })
    expect(loadChampionBuild).toHaveBeenCalledExactlyOnceWith(62, 'en-US')
    expect(loadChampionName).toHaveBeenCalledExactlyOnceWith(62, 'en-US')
    expect(result).toMatchObject({ success: true, championKey: 'MonkeyKing' })
    expect(syncItemSets.mock.calls[0][0]).toMatchObject([
      { uid: 'aramgg-aram-current', title: 'ARAMGG Wukong · AP', associatedChampions: [62] },
      { uid: 'aramgg-aram-current-2', title: 'ARAMGG Wukong · Burn', associatedChampions: [62] },
    ])
    expect(syncItemSets.mock.calls[1][0]).toEqual(syncItemSets.mock.calls[0][0])
  })

  it('does not write or clear sets if the active locale changes while data loads', async () => {
    vi.mocked(loadChampionName).mockResolvedValue({ nameCN: '安妮', nameEN: 'Annie' })
    vi.mocked(loadChampionBuild).mockResolvedValue({ builds: [firstBuild] })
    const pending = installAramItemSetForChampion({ championId: 1 })
    vi.mocked(getDataLocale).mockReturnValue('ko-KR')
    expect(await pending).toMatchObject({ skipped: true, reason: 'locale-changed' })
    expect(syncItemSets).not.toHaveBeenCalled()
  })

  it('still rejects builds without game counts or recommendation rates', () => {
    const result = createItemSets(
      { championId: 35, alias: 'Shaco' },
      null,
      [{ coreItems: [{ itemIds: [6676, 3031, 3036], games: 0, pickRate: 0 }] }]
    )

    expect(result.itemSets).toHaveLength(0)
    expect(result.skippedBuilds).toHaveLength(1)
  })
})
