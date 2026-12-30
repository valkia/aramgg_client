// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import LiveAdvisorPanel from '../../src/renderer/components/LiveAdvisorPanel.vue'
import LiveAdvisorQuickCard from '../../src/renderer/components/live-advisor/LiveAdvisorQuickCard.vue'
import LiveAdvisorConfig from '../../src/renderer/components/LiveAdvisorConfig.vue'
import LiveAdvisorRecap from '../../src/renderer/components/LiveAdvisorRecap.vue'
import Select from '../../src/renderer/components/ui/select/Select.vue'
import { messages } from '../../src/renderer/i18n/messages.ts'
import { indexShopItems } from '../../src/renderer/service/item-recipe.ts'
import { findSharedPassive } from '../../src/renderer/service/advisor-shop.ts'

const mocks = vi.hoisted(() => ({
  listeners: new Map<string, Set<(value: unknown) => void>>(),
  getRecap: vi.fn(),
  getRecapHistory: vi.fn(),
  clearRecaps: vi.fn(),
  setRecapLimit: vi.fn(),
  deleteRecap: vi.fn(),
  getKeyStatus: vi.fn(),
  getMatchSnapshot: vi.fn(),
  getSession: vi.fn(),
  refreshQuota: vi.fn(),
  openExternal: vi.fn(),
  preview: vi.fn(),
  savePreference: vi.fn(),
  analyze: vi.fn(),
}))

vi.mock('../../src/renderer/native/electron-api.ts', () => ({
  hasElectronAPI: () => true,
  electronAPI: {
    shell: { openExternal: mocks.openExternal },
    diagnostics: { testShowQuickGuide: mocks.preview },
    store: { get: async (key: string) => key === 'liveAdvisor.showQuickAdvice' ? false : undefined, set: mocks.savePreference },
    events: {
      on: (channel: string, listener: (value: unknown) => void) => {
        if (!mocks.listeners.has(channel)) mocks.listeners.set(channel, new Set())
        mocks.listeners.get(channel)!.add(listener)
        return () => mocks.listeners.get(channel)?.delete(listener)
      },
    },
    liveAdvisor: {
      analyze: mocks.analyze,
      getRecap: mocks.getRecap,
      getRecapHistory: mocks.getRecapHistory,
      clearRecaps: mocks.clearRecaps,
      setRecapLimit: mocks.setRecapLimit,
      deleteRecap: mocks.deleteRecap,
      getKeyStatus: mocks.getKeyStatus,
      getMatchSnapshot: mocks.getMatchSnapshot,
      getSession: mocks.getSession,
      refreshQuota: mocks.refreshQuota,
    },
  },
}))

const LOCAL_AUGMENTS = [
  { id: 101, name: '白银强力', rarity: 'kSilver', winRate: 0.56, iconPath: 'silver.png' },
  { id: 102, name: '白银次选', rarity: 'kSilver', winRate: 0.53, iconPath: 'silver2.png' },
  { id: 201, name: '黄金首选', rarity: 'kGold', winRate: 0.59, iconPath: 'gold.png' },
  { id: 301, name: '棱彩首选', rarity: 'kPrismatic', winRate: 0.62, iconPath: 'pris.png' },
  { id: 302, name: '棱彩次选', rarity: 'kPrismatic', winRate: 0.58, iconPath: 'pris2.png' },
]

let wrapper: VueWrapper | undefined
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  mocks.listeners.clear()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function makeI18n() {
  return createI18n({ legacy: false, locale: 'zh-CN', messages })
}

describe('live advisor UI redesign & tier augment targets', () => {
  it('唯一候选被判跳过时，速查保留卡名和来源且不标首选', () => {
    const i18n = makeI18n()
    wrapper = mount(LiveAdvisorQuickCard, {
      props: { statusText: '', topThreat: null, nextItem: null, destinyPick: false, tierPicks: [], showOnlineCandidates: true,
        candidateChoices: [{ id: 1047, name: '关键暴击', metric: '1', verdict: 'skip', detail: '暴击率已满 · 首彩局' }] },
      global: { plugins: [i18n] },
    })
    expect(wrapper.get('li').text()).toContain(i18n.global.t('liveAdvisor.verdicts.skip'))
    expect(wrapper.get('li').text()).not.toContain(i18n.global.t('liveAdvisor.verdicts.best'))
    expect(wrapper.get('li').attributes('title')).toContain('首彩局')
  })

  it('browses saved matches without jumping on updates and confirms irreversible history changes', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getRecap: mocks.getRecap, getRecapHistory: mocks.getRecapHistory } })
    const makeEntry = (endedAt: number) => ({
      endedAt, championName: 'Hero ' + endedAt, championId: 119, outcome: endedAt === 2 ? 'victory' : 'unknown',
      durationSeconds: 900, itemIds: [2052, 220013, 3031, 3031, 3072], augments: [], decisions: [], timeline: [],
    })
    const entries = [makeEntry(2), makeEntry(1)]
    mocks.getRecapHistory.mockImplementation(async () => ({ entries: [...entries], limit: 20 }))
    wrapper = mount(LiveAdvisorRecap, { global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.get('summary').text()).toContain('Hero 2')
    expect(wrapper.text()).toContain('最近 2 局 · 1 胜 0 负')
    expect(wrapper.findAll('img[alt=""]')).toHaveLength(3)
    const selects = () => wrapper!.findAllComponents(Select)
    selects()[0].vm.$emit('update:modelValue', 1)
    await flushPromises()
    expect(wrapper.get('summary').text()).toContain('Hero 1')
    selects()[1].vm.$emit('update:modelValue', 1)
    await flushPromises()
    expect(wrapper.text()).toContain('将删除最早的 1 局')
    expect(mocks.setRecapLimit).not.toHaveBeenCalled()
    entries.unshift(makeEntry(3))
    for (const cb of mocks.listeners.get('live-advisor-recap-ready')!) cb(entries[0])
    await flushPromises()
    expect(wrapper.get('summary').text()).toContain('Hero 1')
    expect(wrapper.find('[data-action="confirm"]').exists()).toBe(false)
    mocks.deleteRecap.mockImplementationOnce(async () => { entries.pop(); return { success: true } })
    await wrapper.get('[data-action="delete"]').trigger('click')
    await flushPromises()
    expect(mocks.deleteRecap).toHaveBeenCalledWith(1)
    expect(wrapper.get('summary').text()).toContain('Hero 3')
    await wrapper.get('[data-action="clear"]').trigger('click')
    await wrapper.get('[data-action="cancel"]').trigger('click')
    expect(mocks.clearRecaps).not.toHaveBeenCalled()
    await wrapper.get('[data-action="clear"]').trigger('click')
    mocks.clearRecaps.mockImplementationOnce(async ids => {
      const received = structuredClone(ids)
      if (received.length === entries.length) entries.splice(0)
      return { success: true }
    })
    await wrapper.get('[data-action="confirm"]').trigger('click')
    await flushPromises()
    expect(mocks.clearRecaps).toHaveBeenCalledWith([3, 2])
    expect(wrapper.text()).toContain('暂无已采集的对局')
    expect(mocks.analyze).not.toHaveBeenCalled()
  })

  it.each([false, true])('filters incompatible advice, highlights late stacking and respects the Heartsteel quest compact=%s', async compact => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true } })
    const snapshot = {
      source: 'live-client', capturedAt: 100, locale: 'zh-CN', request: { myChampion: 119, myItems: [3036] },
      summary: { myChampionId: 119, gold: 900, gameTimeSeconds: 810 },
    }
    const data = {
      meta: { dataVersion: '16.24.4' }, matchSummary: { enemyProfile: { threats: [] }, allyProfile: {} },
      itemRecommendation: { nextItems: [
        { id: 3033, name: '凡性的提醒', priority: 'counter', score: 98, reasons: [] },
        { id: 3084, name: '心之钢', priority: 'core', score: 96, reasons: ['持续作战'] },
      ] },
    }
    const state = { revision: 1, snapshot, trigger: 'death', analyzing: false, result: { success: true, data, snapshot } }
    mocks.getSession.mockResolvedValue(state)
    wrapper = mount(LiveAdvisorPanel, { props: { compact, championId: 119 }, global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.text()).not.toContain('凡性的提醒')
    expect(wrapper.text()).toContain('心之钢')
    expect(wrapper.text()).toContain('剩余时间可能不足')
    const next = { ...snapshot, request: { ...snapshot.request, myAugments: [1152] } }
    for (const cb of mocks.listeners.get('live-advisor-session-changed')!) cb({ ...state, revision: 2, snapshot: next })
    await flushPromises()
    expect(wrapper.text()).not.toContain('剩余时间可能不足')
    expect(wrapper.text()).toContain('持续作战')
    expect(data.itemRecommendation.nextItems).toHaveLength(2)
  })

  it('recognizes named passives in the active language and excludes nested recipe parts', () => {
    const description = { en_us: '<passive>Spellblade</passive>', zh_cn: '<passive>咒刃</passive>' }
    const catalog = indexShopItems([
      { id: 1, name: '待购', from: [2], description },
      { id: 2, name: '中间件', from: [3], description },
      { id: 3, name: '小件', from: [], description },
      { id: 4, name: '已有成装', from: [], description: '<passive>咒刃：</passive>' },
      { id: 5, name: '仅在正文中提到', from: [], description: '咒刃' },
    ])
    expect(findSharedPassive(catalog, 1, [1, 2, 3, 5])).toBeNull()
    expect(findSharedPassive(catalog, 1, [3, 4])).toEqual({ name: '已有成装', passive: '咒刃' })
  })

  it.each([false, true])('quotes an upgrade, refreshes the shop and retains the original reasons compact=%s', async compact => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true } })
    const snapshot = {
      source: 'live-client', capturedAt: 100, locale: 'zh-CN', request: { myChampion: 119, myItems: [3035] },
      summary: { myChampionId: 119, gold: 900 },
      inventory: { itemIds: [3035], alliesWithAntiHeal: 1, alliesWithThorns: 1, alliesWithShieldBreak: 2 },
    }
    const item = { id: 3033, name: '凡性的提醒', priceTotal: 3000, score: 90, priority: 'urgent_counter',
      reasons: ['敌方有高回复'], componentTip: { id: 3123, name: '死刑宣告', priceTotal: 800 } }
    const data = {
      meta: { dataVersion: '16.24.4' }, matchSummary: { enemyProfile: { threats: ['high_heal'] }, allyProfile: {} },
      itemRecommendation: { nextItems: [item, { ...item, id: 6695, name: '巨蛇之牙', componentTip: null }] },
    }
    const state = { revision: 1, snapshot, trigger: 'death', analyzing: false, result: { success: true, data, snapshot } }
    const shop = { version: '16.24.4', catalog: indexShopItems([
      { id: 3033, priceTotal: 3000, price: 150, from: [3123, 3035, 1018] },
      { id: 3123, priceTotal: 800 }, { id: 3035, priceTotal: 1450 }, { id: 1018, priceTotal: 600 },
    ]) }
    mocks.getSession.mockResolvedValue(state)
    wrapper = mount(LiveAdvisorPanel, { props: { compact, championId: 119, shop }, global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.text()).toContain('合成需 1550g')
    expect(wrapper.text()).toContain('死刑宣告')
    expect(wrapper.text()).toContain('1 名队友带伤害触发的重伤')
    if (!compact) {
      expect(wrapper.text()).toContain('还差 650g')
      expect(wrapper.text()).toContain('需被普攻才触发')
      expect(wrapper.text()).toContain('2 名队友带破盾装备')
      expect(wrapper.text()).toContain('敌方有高回复')
    }
    const next = { ...snapshot, capturedAt: 101, summary: { myChampionId: 119, gold: 1550 } }
    for (const cb of mocks.listeners.get('live-advisor-session-changed')!) cb({ ...state, revision: 2, snapshot: next })
    await flushPromises()
    expect(wrapper.text()).not.toContain('死刑宣告')
    if (!compact) expect(wrapper.text()).toContain('当前金币可直接购买')
    expect(item.componentTip.name).toBe('死刑宣告')
    expect(item.reasons).toEqual(['敌方有高回复'])
    const full = { ...next, summary: { ...next.summary, gold: 3500 },
      inventory: { ...snapshot.inventory, itemIds: [1036, 1036, 1036, 1036, 1036, 1036] } }
    const update = (revision: number, itemIds: number[]) => {
      const latest = { ...full, inventory: { ...full.inventory, itemIds } }
      for (const cb of mocks.listeners.get('live-advisor-session-changed')!) cb({ ...state, revision, snapshot: latest })
    }
    update(3, full.inventory.itemIds)
    await flushPromises()
    expect(wrapper.text()).toContain('背包已满')
    expect(wrapper.text()).not.toContain('当前金币可直接购买')
    expect(wrapper.text()).not.toContain('死刑宣告')
    update(4, [3035, 1036, 1036, 1036, 1036, 1036])
    await flushPromises()
    expect(wrapper.text()).toContain('合成需 1550g')
    if (!compact) expect(wrapper.text().match(/当前金币可直接购买/g)).toHaveLength(1)
    await wrapper.setProps({ shop: { ...shop, version: '16.15.2' } })
    expect(wrapper.text()).not.toContain('合成需')
    expect(wrapper.text()).not.toContain('当前金币可直接购买')
    expect(mocks.analyze).not.toHaveBeenCalled()
  })

  it.each([true, false])('选中命运之武器时突出触发原因并保留紧急出装理由，之后阵亡不再标记 compact=%s', async compact => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true } })
    const snapshot = {
      source: 'live-client', capturedAt: 100, locale: 'zh-CN', request: { myChampion: 119, myAugments: [3081] },
      summary: { myChampionId: 119, myChampionName: '德莱文', enemyCount: 5, myItemCount: 1, candidateAugmentCount: 0 },
    }
    const data = {
      meta: { publicPatch: '26.24', latencyMs: 30 }, matchSummary: { enemyProfile: { threats: ['high_heal'] }, allyProfile: {} },
      itemRecommendation: { nextItems: [{ id: 3033, name: '凡性的提醒', score: 88, priority: 'urgent_counter', reasons: ['需要重伤压制回血'] }] },
    }
    const session = { revision: 1, snapshot, trigger: 'destiny', analyzing: false, result: { success: true, data, snapshot, trigger: 'destiny' } }
    mocks.getSession.mockResolvedValue(session)
    mocks.getMatchSnapshot.mockResolvedValue({ success: true, data: snapshot })
    wrapper = mount(LiveAdvisorPanel, { props: { compact, championId: 119, localAugments: LOCAL_AUGMENTS }, global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.findAll(compact ? 'h3' : 'h4').some(title => title.text().includes('选中命运之武器'))).toBe(true)
    expect(wrapper.text()).toContain('凡性的提醒')
    expect(wrapper.text()).toContain('需要重伤压制回血')
    expect(wrapper.text()).not.toContain('白银强力')
    for (const cb of mocks.listeners.get('live-advisor-session-changed')!) cb({ ...session, revision: 2, trigger: 'respawn' })
    await flushPromises()
    expect(wrapper.text()).toContain('选中命运之武器')
    for (const cb of mocks.listeners.get('live-advisor-session-changed')!) {
      cb({ ...session, revision: 3, trigger: 'death', result: { ...session.result, trigger: 'death' } })
    }
    await flushPromises()
    expect(wrapper.text()).not.toContain('选中命运之武器')
    expect(mocks.analyze).not.toHaveBeenCalled()
  })

  it('首页未配置 Key 时可免费预览，无任何分析请求', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: {} })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: false, apiOrigin: 'https://data.dtodo.cn' } })
    mocks.preview.mockResolvedValue({ success: true })
    wrapper = mount(LiveAdvisorConfig, { global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.text()).toContain('免费获取 API Key')
    expect(wrapper.text()).toContain('本地推荐')
    expect(wrapper.text()).not.toContain('测试连接')
    await wrapper.findAll('button').find(b => b.text().includes('不扣点'))!.trigger('click')
    await flushPromises()
    expect(mocks.preview).toHaveBeenCalledOnce()
    expect(mocks.analyze).not.toHaveBeenCalled()
  })

  it('读取已关闭的弹窗设置，切换仅保存本地偏好', async () => {
    vi.stubGlobal('electronAPI', { store: {}, liveAdvisor: {} })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true, apiOrigin: 'https://data.dtodo.cn' } })
    wrapper = mount(LiveAdvisorConfig, { global: { plugins: [makeI18n()] } })
    await flushPromises()
    const toggle = wrapper.findAll('input[type=checkbox]')[1]
    expect((toggle.element as HTMLInputElement).checked).toBe(false)
    await toggle.setValue(true)
    expect(mocks.savePreference).toHaveBeenCalledExactlyOnceWith('liveAdvisor.showQuickAdvice', true)
    expect(mocks.analyze).not.toHaveBeenCalled()
  })

  it('关闭自动分析会保留 Key 和手动分析，写入失败恢复复选框', async () => {
    vi.stubGlobal('electronAPI', { store: {}, liveAdvisor: {} })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true, maskedKey: 'hx_live_****' } })
    wrapper = mount(LiveAdvisorConfig, { global: { plugins: [makeI18n()] } })
    await flushPromises()
    const toggle = wrapper.get<HTMLInputElement>('input[type=checkbox]')
    expect(toggle.element.checked).toBe(true)
    await toggle.setValue(false)
    await flushPromises()
    expect(mocks.savePreference).toHaveBeenCalledExactlyOnceWith('liveAdvisor.autoRequests', false)
    expect(wrapper.text()).toContain('手动分析')
    expect(wrapper.text()).toContain('hx_live_****')
    expect(wrapper.text()).not.toContain('关闭后仍会分析')
    mocks.savePreference.mockRejectedValueOnce(new Error('store'))
    await toggle.setValue(true)
    await flushPromises()
    expect(toggle.element.checked).toBe(false)
    expect(wrapper.text()).toContain('无法读写决策设置')
    expect(mocks.analyze).not.toHaveBeenCalled()
  })
  it('额度不足时保留本地候选，管理额度返回只刷新一次，恢复后移除提示', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true, apiOrigin: 'https://data.dtodo.cn' } })
    const snapshot = {
      source: 'live-client', capturedAt: 100, locale: 'zh-CN',
      request: { myChampion: 119, myAugments: [], candidateAugments: [101, 102] },
      summary: { myChampionId: 119, myChampionName: '德莱文', enemyCount: 5, myItemCount: 2, candidateAugmentCount: 2 },
    }
    mocks.getMatchSnapshot.mockResolvedValue({ success: true, data: snapshot })
    const session = {
      revision: 1, snapshot, trigger: 'augments', analyzing: false, quotaResetAt: Date.now() + 120000,
      result: { success: false, errorCode: 'quota_exceeded', httpStatus: 429 },
    }
    mocks.getSession.mockResolvedValue(session)
    mocks.refreshQuota.mockResolvedValueOnce({ success: false, error: 'quota_exceeded' })
      .mockRejectedValueOnce(new Error('offline'))
    const panel = mount(LiveAdvisorPanel, {
      props: { championId: 119, localAugments: LOCAL_AUGMENTS }, global: { plugins: [makeI18n()] },
    })
    wrapper = panel
    await flushPromises()
    expect(panel.text()).toContain('已暂停自动分析')
    expect(panel.text()).toContain('北京时间 08:00')
    expect(panel.text()).toContain('白银强力')
    expect(panel.text()).toContain('白银次选')
    const button = (name: string) => panel.findAll('button').find(b => b.text().includes(name))!
    await button('刷新额度').trigger('click')
    await flushPromises()
    expect(panel.text()).toContain('不足 3 点')
    await button('管理额度').trigger('click')
    expect(mocks.openExternal).toHaveBeenCalledWith('https://data.dtodo.cn/developer.html?locale=zh-CN&source=client&action=topup&reason=advisor_quota&billing_tab=pack&sku=pack_5000')
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    window.dispatchEvent(new Event('focus'))
    expect(mocks.refreshQuota).toHaveBeenCalledTimes(2)
    expect(panel.text()).toContain('未能确认剩余额度')
    for (const cb of mocks.listeners.get('live-advisor-session-changed')!) {
      cb({ ...session, revision: 2, quotaResetAt: null, result: null })
    }
    await flushPromises()
    expect(panel.text()).not.toContain('暂停自动分析')
    expect(panel.text()).toContain('白银强力')
  })

  it.each(['zh-CN', 'zh-TW', 'en-US', 'ko-KR'])('快捷卡片和设置显示恢复时间 %s', async locale => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true, storageMode: 'safeStorage', apiOrigin: 'https://data.dtodo.cn' } })
    mocks.getSession.mockResolvedValue({ revision: 3, snapshot: null, trigger: null, analyzing: false, result: null, quotaResetAt: Date.now() + 60000 })
    const options = { plugins: [createI18n({ legacy: false, locale, messages })] }
    const reset = locale === 'en-US' ? '00:00 UTC' : locale === 'ko-KR' ? '한국 시간 09:00' : '08:00'
    wrapper = mount(LiveAdvisorPanel, { props: { compact: true, localAugments: LOCAL_AUGMENTS }, global: options })
    await flushPromises()
    expect(wrapper.text()).toContain(reset)
    expect(wrapper.text()).toContain('白银强力')
    wrapper.unmount()
    wrapper = mount(LiveAdvisorConfig, { global: options })
    await flushPromises()
    expect(wrapper.text()).toContain(reset)
    expect(mocks.refreshQuota).not.toHaveBeenCalled()
  })

  it('shows 1 recommended augment per rarity tier before choices appear and excludes owned picks', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: true, maskedKey: 'hx_live_****1234', storageMode: 'safeStorage', encryptionAvailable: true, apiOrigin: 'https://data.dtodo.cn' } })
    mocks.getMatchSnapshot.mockResolvedValue({
      success: true,
      data: {
        source: 'live-client',
        capturedAt: 100,
        locale: 'zh-CN',
        request: { myChampion: 119, myAugments: [301], candidateAugments: [] },
        summary: { myChampionId: 119, myChampionName: '德莱文', allyCount: 4, enemyCount: 5, myItemCount: 2, enemyItemCount: 4, myAugmentCount: 1, candidateAugmentCount: 0, gold: 900, gameTimeSeconds: 120, killsDiff: 0 },
      },
    })
    mocks.getSession.mockResolvedValue({ revision: 0, snapshot: null, trigger: null, analyzing: false, result: null })

    wrapper = mount(LiveAdvisorPanel, {
      props: { championId: 119, localAugments: LOCAL_AUGMENTS },
      global: { plugins: [makeI18n()] },
    })
    await flushPromises()

    expect(wrapper.text()).toContain('下一轮海克斯推荐 · 三品质各 1')
    expect(wrapper.text()).toContain('白银强力')
    expect(wrapper.text()).toContain('黄金首选')
    // 已选 301(棱彩首选) 自动排除，改推棱彩次选 302
    expect(wrapper.text()).toContain('棱彩次选')
    expect(wrapper.text()).not.toContain('棱彩首选')
  })

  it('shows 3-tier targets in compact 304px quick guide when no candidates are active', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getSession: mocks.getSession } })
    mocks.getKeyStatus.mockResolvedValue({ success: true, data: { configured: false, maskedKey: null, storageMode: 'none', encryptionAvailable: false, apiOrigin: 'https://data.dtodo.cn' } })
    mocks.getSession.mockResolvedValue({ revision: 0, snapshot: null, trigger: null, analyzing: false, result: null })

    wrapper = mount(LiveAdvisorPanel, {
      props: { championId: 119, localAugments: LOCAL_AUGMENTS, compact: true },
      global: { plugins: [makeI18n()] },
    })
    await flushPromises()

    const quick = wrapper.get('[data-testid="quick-live-advice"]')
    expect(quick.text()).toContain('下轮推荐 · 白/金/彩')
    expect(quick.text()).toContain('白银强力')
    expect(quick.text()).toContain('黄金首选')
    expect(quick.text()).toContain('棱彩首选')
  })

  it('recognizes upgraded items, items sold later, and missing final items separately', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getRecap: mocks.getRecap } })
    mocks.getRecap.mockResolvedValueOnce({
      championId: 119, endedAt: 1796820000000, outcome: 'victory', itemIds: [323042], augments: [], timeline: [],
      decisions: [
        { id: 3004, name: '魔宗' }, { id: 3031, name: '无尽之刃', observedAtSeconds: 371 }, { id: 6333, name: '死亡之舞' },
      ].map(item => ({ trigger: 'death', item, gameTimeSeconds: 100, gold: null, killsDiff: null, pickedAugmentId: null })),
    })
    wrapper = mount(LiveAdvisorRecap, { global: { plugins: [makeI18n()] } })
    await flushPromises()
    expect(wrapper.text()).toContain('采纳 2/3（67%）')
    expect(wrapper.text()).toContain('✓ 6:11 已持有')
    expect(wrapper.text()).toContain('× 终局未持有')
    expect(wrapper.text()).toContain('✓ 为按建议合成')
  })

  it('renders post-game recap with final build, adoption verdicts, and diverged-only filter', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor: { getRecap: mocks.getRecap } })
    mocks.getRecap.mockResolvedValueOnce({
      championId: 157,
      championName: '亚索',
      endedAt: 1796820000000,
      durationSeconds: 1065,
      outcome: 'defeat',
      kills: 8,
      deaths: 11,
      assists: 14,
      itemIds: [3006, 3153, 6333],
      augments: [{ id: 1058, name: '秘术冲拳' }, { id: 2001, name: '玻璃大炮' }],
      enemyThreats: ['high_heal', 'heavy_cc'],
      timeline: [],
      lastAdvice: null,
      decisions: [
        {
          trigger: 'augments', gameTimeSeconds: 192, gold: 1100, killsDiff: -2, item: null,
          augment: { id: 3048, name: '弹跳蜜蜂', reason: '高胜率协同' },
          pickedAugmentId: 2001,
        },
        {
          trigger: 'death', gameTimeSeconds: 505, gold: 1480, killsDiff: -5,
          item: { id: 6333, name: '死亡之舞', reason: '提升进场容错' },
          augment: null, pickedAugmentId: null,
        },
      ],
    })

    wrapper = mount(LiveAdvisorRecap, { global: { plugins: [makeI18n()] } })
    await flushPromises()

    const details = wrapper.get<HTMLDetailsElement>('[data-testid="last-match-recap"]')
    expect(details.element.open).toBe(true)
    expect(details.text()).toContain('2.0 KDA')
    expect(details.text()).toContain('高回复')
    expect(details.text()).toContain('本局已选海克斯（2/5）')
    expect(details.text()).toContain('采纳 1/2（50%）')
    expect(details.text()).toContain('↔ 改选 玻璃大炮')
    expect(details.text()).toContain('✓ 后续已出')

    const divergedTab = details.findAll('[role="tab"]').find(btn => btn.text().includes('只看分歧'))!
    await divergedTab.trigger('click')
    expect(details.findAll('ol > li')).toHaveLength(1)
    expect(details.text()).toContain('弹跳蜜蜂')
    expect(details.text()).not.toContain('死亡之舞')
  })
})
