import axios from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LCUService } from '../../src/main/services/lcu/lcu-service.ts'

vi.mock('axios', () => ({ default: { get: vi.fn(), put: vi.fn(), post: vi.fn() } }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../../src/main/services/lcu/token-loader.ts', () => ({ getLcuToken: async () => ['test', '50000'] }))

const current = { uid: 'aramgg-aram-current', title: 'ARAMGG ARAM Vayne Core', associatedChampions: [67],
  blocks: [{ type: 'ARAMGG Core', items: [{ id: '123', count: 1 }] }] }
const localized = { ...current, title: 'ARAMGG 薇恩',
  blocks: [{ type: '核心装备 ① · 胜率 52.0%', items: current.blocks[0].items }] }
const personal = { uid: 'personal', title: 'Personal', blocks: current.blocks }
const sets = Array.from({ length: 163 }, (_, i) => ({ ...personal, uid: 'personal-' + i }))
const service = () => new LCUService({})
let saved: unknown[]
beforeEach(() => {
  saved = sets.slice()
  vi.mocked(axios.get).mockImplementation(async url => {
    if (String(url).endsWith('/sets')) return { status: 200, data: { itemSets: saved.slice(), accountId: 7 } }
    return { status: 200, data: { summonerId: 42 } }
  })
  vi.mocked(axios.put).mockResolvedValue({ status: 413 })
  vi.mocked(axios.post).mockImplementation(async (_url, set) => {
    saved.push(set)
    return { status: 201 }
  })
})
describe('LCU 装备同步', () => {
  it('改名时替换新旧托管方案，保留用户自建的同名方案、旧标题副本和复制的分组', async () => {
    const keep = [
      personal, { ...localized, uid: 'user-owned' }, { ...current, uid: 'user-copy' },
      { title: 'ARAMGG 我的出装', blocks: localized.blocks },
    ]
    saved = [
      current, { ...current, uid: undefined, title: 'ARAMGG ARAM Vayne Tencent 16.15' },
      { ...current, uid: 'aramgg-aram-current-2', title: 'ARAMGG ARAM Vayne ARAM Mayhem 16.24' },
      { ...localized, uid: 'aramgg-aram-fallback-67', title: 'ARAMGG 베인' }, ...keep,
    ]
    vi.mocked(axios.put).mockResolvedValue({ status: 204 })
    expect(await service().syncItemSet(localized)).toMatchObject({ success: true, removedCount: 4 })
    expect(axios.put).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      itemSets: [localized, ...keep],
    }), expect.anything())
    expect(axios.post).not.toHaveBeenCalled()
  })
  it.each([
    current, { ...current, uid: '' }, { ...localized, title: 'ARAMGG 베인' },
    { ...localized, blocks: current.blocks },
  ])('413 时已有旧版或异语言方案就不再追加，也不谎报已更新 $title', async previous => {
    saved.push(previous)
    expect(await service().syncItemSet(localized)).toMatchObject({ success: false, status: 413 })
    expect(axios.post).not.toHaveBeenCalled()
  })
  it('413 时可识别已写入的本地化主方案，不需要英文标题前缀', async () => {
    saved.push(localized)
    expect(await service().syncItemSet(localized)).toMatchObject({
      success: true, method: 'existing', writtenItemSetCount: 0,
    })
    expect(axios.post).not.toHaveBeenCalled()
  })
  it('163 套个人出装导致 413 时仅追加并回读首选，手动与自动并发也不重复', async () => {
    const client = service()
    const both = await Promise.all([client.syncItemSets([localized, { ...localized, uid: 'aramgg-next' }]), client.syncItemSet(localized)])
    expect(both[0]).toMatchObject({ method: 'post', success: true, writtenItemSetCount: 1, itemSetCount: 164, removedCount: 0 })
    expect(both[1]).toMatchObject({ method: 'existing', success: true, writtenItemSetCount: 0 })
    expect(axios.post).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/42/sets'),
      { ...localized, uid: 'aramgg-aram-fallback-67' }, expect.objectContaining({ proxy: false }))
    expect(saved.slice(0, 163)).toEqual(sets)
  })
  it('整库恢复后替换托管出装，保留玩家复制过的分组', async () => {
    saved = [personal, { ...current, uid: 'aramgg-aram-fallback-67' }]
    vi.mocked(axios.put).mockResolvedValue({ status: 204 })
    expect(await service().syncItemSet(current)).toMatchObject({ success: true, removedCount: 1, itemSetCount: 2 })
    expect(axios.put).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ itemSets: [current, personal] }), expect.anything())
    expect(axios.post).not.toHaveBeenCalled()
  })
  it('回读缺失、旧版本冲突和清空操作均不重复追加', async () => {
    vi.mocked(axios.post).mockResolvedValue({ status: 200 })
    const client = service()
    expect(await client.syncItemSet(current)).toMatchObject({ success: false, status: 413 })
    saved.push({ ...current, title: 'ARAMGG ARAM Vayne Older', uid: 'aramgg-aram-fallback-67' })
    expect(await client.syncItemSet(current)).toMatchObject({ success: false, status: 413 })
    expect(await client.syncItemSets([])).toMatchObject({ success: false, status: 413 })
    expect(axios.post).toHaveBeenCalledOnce()
  })
  it.each([{ status: 401, data: {} }, { status: 200, data: { itemSets: null } }])('读取异常时不覆盖玩家数据 %j', async response => {
    const client = service()
    await client.getAuthToken()
    vi.mocked(axios.get).mockResolvedValueOnce({ status: 200, data: { summonerId: 42 } }).mockResolvedValueOnce(response)
    expect((await client.syncItemSet(current)).success).toBe(false)
    expect(axios.put).not.toHaveBeenCalled()
    expect(axios.post).not.toHaveBeenCalled()
  })
  it('非 413 失败不切换写入方式', async () => {
    vi.mocked(axios.put).mockResolvedValue({ status: 403 })
    expect((await service().syncItemSet(current)).success).toBe(false)
    expect(axios.post).not.toHaveBeenCalled()
  })
})
