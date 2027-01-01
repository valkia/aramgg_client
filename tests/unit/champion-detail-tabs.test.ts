// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import AugmentWinrateOverlay from '../../src/renderer/components/AugmentWinrateOverlay.vue'
import PatchTrendsPanel from '../../src/renderer/components/PatchTrendsPanel.vue'
import LiveAdvisorPanel from '../../src/renderer/components/LiveAdvisorPanel.vue'
import { messages } from '../../src/renderer/i18n/messages.ts'
import { buildChampionPatchEvidence } from '../../src/main/services/patch-evidence.ts'
import type { SupportedDataLocale } from '../../src/shared/ipc-contract.ts'
import type { LiveAdvisorKeyStatus, LiveAdvisorKeyStatusResult } from '../../src/shared/live-advisor-types.ts'

const { loadChampionData, handlers, getLocale, liveAdvisor, windows } = vi.hoisted(() => ({
  loadChampionData: vi.fn(),
  getLocale: vi.fn(),
  liveAdvisor: { getKeyStatus: vi.fn(), getMatchSnapshot: vi.fn(), getSession: vi.fn(), analyze: vi.fn() },
  windows: { hidePopup: vi.fn(), setQuickGuideDragging: vi.fn() },
  handlers: new Map<string, (data: unknown) => void>(),
}))
vi.mock('../../src/renderer/native/electron-api.ts', () => ({
  hasElectronAPI: () => true,
  electronAPI: {
    locale: { get: getLocale },
    store: { get: async () => false },
    diagnostics: { logRendererInfo: vi.fn() },
    events: { on: (name: string, handler: (data: unknown) => void) => {
      handlers.set(name, handler)
      return () => handlers.delete(name)
    } },
    winrate: { loadChampionData },
    liveAdvisor,
    windows,
  },
}))

function detail(championId = 103, locale: SupportedDataLocale = 'zh-CN') {
  const stats = { championId, name: `Champion ${championId}`, alias: championId === 103 ? 'Ahri' : 'Brand', title: '', iconUrl: null, tier: 3, winRate: championId === 103 ? 0.5272 : 0.5, pickRate: 0.0524, numGames: null, gamePatch: '16.15', statsDate: '2026-07-30', source: 'tencent', region: 'CN' }
  return { success: true, locale, data: {
    stats,
    patchEvidence: buildChampionPatchEvidence(stats, { locale, dataVersion: '16.15.2' }),
    championName: { nameCN: stats.name, nameEN: stats.name },
    augments: [{ id: 1002, name: `${locale} augment`, rarity: 'kGold' }],
    augmentStats: { 1002: { win_rate: 0.55, tier: 2 } },
    augmentTrios: [
      { augmentIds: ['10', '11', '1003'], winRate: 0.64, games: 154, augments: [{ name: 'One' }, { name: 'Two' }, { name: 'Three' }] },
      { augmentIds: [10, 12, 1003], winRate: 1, games: 1 },
      { augmentIds: [10, 10, 1002], winRate: 1, games: 200 },
      { augmentIds: [10, 11, 1002], winRate: null, games: 200 },
      { augmentIds: [10, 1002, 1004], winRate: 0.95, games: 200 },
    ],
    builds: [{ coreItems: [{ itemIds: [3084, 3111, 2502], games: 100, winRate: 0.55 }] }],
    items: {},
  } }
}

let wrapper: VueWrapper | undefined
beforeEach(() => {
  handlers.clear()
  liveAdvisor.getSession.mockResolvedValue({ revision: 0, snapshot: null, trigger: null, analyzing: false, result: null })
  getLocale.mockResolvedValue({ locale: 'zh-CN' })
  loadChampionData.mockImplementation(async (id: number) => detail(id))
  vi.spyOn(console, 'info').mockImplementation(() => {})
})
afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.unstubAllGlobals() })

async function render(locale: SupportedDataLocale = 'zh-CN', variant = 'popup') {
  getLocale.mockResolvedValue({ locale })
  loadChampionData.mockImplementation(async (id: number) => detail(id, locale))
  const i18n = createI18n({ legacy: false, locale, messages })
  wrapper = mount(AugmentWinrateOverlay, {
    props: { variant },
    global: { plugins: [i18n], stubs: { AramBenchRecommendation: true } },
  })
  await flushPromises()
  await show(103)
  return { view: wrapper, i18n }
}

async function show(championId: number) {
  await (wrapper!.vm as unknown as { showOverlay: (data: unknown) => Promise<void> }).showOverlay({ championId })
  await flushPromises()
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => { resolve = complete })
  return { promise, resolve }
}

describe('champion detail tabs', () => {
  it.each([
    ['zh-CN', ['海克斯', '出装', '版本改动', '实时决策']],
    ['en-US', ['Augments', 'Builds', 'Patch changes', 'Live advice']],
    ['zh-TW', ['增幅裝置', '出裝', '版本改動', '即時決策']],
  ] as const)('keeps augments as the default and mounts the whole patch panel only inside the third tab in %s', async (locale, labels) => {
    const { view } = await render(locale)
    const tabs = view.findAll('.tabs-list .tab-btn')
    expect(tabs.map((tab) => tab.text())).toEqual(labels)
    expect(view.get('.tab-btn.active').text()).toBe(labels[0])
    expect(view.find('.augment-card').exists()).toBe(true)
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.findAll('.stat-strip .stat-box')).toHaveLength(2)
    expect(view.get('.stat-strip').text()).toContain('52.7%')
    expect(view.get('.stat-strip').text()).toContain('5.2%')
    expect(view.get('.stat-strip').text()).not.toMatch(/场次|場次|Games/)

    await tabs[1].trigger('click')
    expect(view.find('.build-route').exists()).toBe(true)
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.get('.build-route').text()).toContain(locale === 'en-US' ? '100 games' : locale === 'zh-CN' ? '100 场' : '100 場')

    await tabs[2].trigger('click')
    const patch = view.getComponent(PatchTrendsPanel)
    expect(view.get('.tab-btn.active').text()).toBe(labels[2])
    expect(patch.element.parentElement).toBe(view.get('.tab-content > .tab-panel').element)
    expect(patch.find('[data-testid="patch-notes"]').exists()).toBe(true)
    expect(patch.find('[data-testid="patch-history"]').exists()).toBe(true)
    expect(patch.get('[data-testid="trend-delta"]').text()).toContain('+0.53')
    expect(view.find('.augment-card').exists()).toBe(false)
    expect(view.find('.build-route').exists()).toBe(false)
    expect(loadChampionData).toHaveBeenCalledTimes(1)

    await tabs[0].trigger('click')
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.find('.augment-card').exists()).toBe(true)
  })

  it('keeps the side panel limited to its original two tabs even when patch evidence is available', async () => {
    const { view } = await render('zh-CN', 'side-panel')
    expect(view.findAll('.tab-btn').map((tab) => tab.text())).toEqual(['海克斯', '出装'])
    await view.findAll('.tab-btn')[1].trigger('click')
    expect(view.find('.build-route').exists()).toBe(true)
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    await show(103)
    expect(view.get('.tab-btn.active').text()).toBe('出装')
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
  })

  it('shows detected side-panel cards without a champion and restores champion data when available', async () => {
    const { view } = await render('en-US', 'side-panel')
    await view.findAll('.tab-btn')[1].trigger('click')
    const augments = [
      { id: 10, name: 'Left', detectedSlot: 0 },
      { id: null, missing: true, detectedSlot: 1 },
      { id: 12, name: 'Right', detectedSlot: 2 },
    ]
    const detected = handlers.get('augment-detected')!
    detected({ dataSource: 'auto-analysis', championId: null, augments })
    await flushPromises()
    expect(view.get('.tab-btn.active').text()).toBe('Augments')
    expect(view.findAll('.augment-name').map(row => row.text())).toEqual(['Left', 'Right'])
    expect(view.find('.no-data').exists()).toBe(false)
    expect(view.find('.augment-rate').exists()).toBe(false)
    expect(loadChampionData).toHaveBeenCalledTimes(1)

    detected({ dataSource: 'auto-analysis', championId: 63, augments })
    await flushPromises()
    expect(view.get('.augment-name').text()).toBe('en-US augment')
    expect(view.get('.augment-rate').text()).toContain('55.0%')
    expect(loadChampionData).toHaveBeenCalledTimes(2)
  })

  it('enables manual in-game analysis when a key is saved while the panel is open', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    const noKey: LiveAdvisorKeyStatus = {
      configured: false, maskedKey: null, storageMode: 'none',
      encryptionAvailable: true, apiOrigin: 'https://data.dtodo.cn',
    }
    const initialStatus = deferred<LiveAdvisorKeyStatusResult>()
    liveAdvisor.getKeyStatus.mockReturnValueOnce(initialStatus.promise)
    liveAdvisor.getMatchSnapshot.mockResolvedValue({ success: true, data: {
      source: 'live-client', summary: { myChampionName: 'Ahri', enemyCount: 5, myItemCount: 1, candidateAugmentCount: 0 },
    } })
    liveAdvisor.analyze.mockResolvedValue({ success: false, errorCode: 'live_match_unavailable' })

    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'in-game', dataSource: 'current-champion' })
    await flushPromises()
    expect(view.get('[data-testid="in-game-guide"]').exists()).toBe(true)
    const tabs = view.findAll('.in-game-tabs .tab-btn')
    expect(tabs.map(tab => tab.text())).toEqual(['局内速查', '实时决策'])
    await tabs[1].trigger('click')
    const panel = view.getComponent(LiveAdvisorPanel)
    const analyzeButton = () => panel.findAll('button').find(button => button.text() === '分析当前局势')!
    expect(analyzeButton().attributes('disabled')).toBeDefined()

    const keyChanged = handlers.get('live-advisor-key-status-changed')!
    keyChanged({ ...noKey, configured: true, maskedKey: 'hx_live_****1234', storageMode: 'safeStorage' })
    initialStatus.resolve({ success: true, data: noKey })
    await flushPromises()
    expect(analyzeButton().attributes('disabled')).toBeUndefined()
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()

    await analyzeButton().trigger('click')
    await flushPromises()
    expect(liveAdvisor.analyze).toHaveBeenCalledWith({ fallbackChampionId: 103, useSampleMatch: false })
    expect(panel.get('[role="alert"]').text()).toContain('暂时读不到实时对局数据')
    keyChanged(noKey)
    await flushPromises()
    expect(analyzeButton().attributes('disabled')).toBeDefined()

    handlers.get('for-popup')!({ championId: 103, presentation: 'tab-guide' })
    await flushPromises()
    expect(view.get('[data-testid="in-game-guide"]').exists()).toBe(true)
    expect(view.find('.in-game-tabs').exists()).toBe(false)
    expect(view.get('[data-testid="quick-live-advice"]').text()).toContain('实时决策')
    expect(view.find('button').exists()).toBe(false)
    expect(view.find('[title="长按标题栏拖动"]').exists()).toBe(false)
    expect(handlers.has('live-advisor-key-status-changed')).toBe(true)
  })

  it('reuses the live session on tab changes and does not flash empty cards on another Tab press', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    liveAdvisor.getKeyStatus.mockResolvedValue({ success: false })
    const { view } = await render()
    const present = handlers.get('for-popup')!
    present({ championId: 103, presentation: 'in-game' })
    await flushPromises()
    const tabs = view.findAll('.in-game-tabs .tab-btn')
    for (const i of [1, 0, 1]) await tabs[i].trigger('click')
    await flushPromises()
    expect(liveAdvisor.getMatchSnapshot).not.toHaveBeenCalled()
    expect(liveAdvisor.getSession).toHaveBeenCalledOnce()
    present({ championId: 103, presentation: 'tab-guide' })
    await flushPromises()
    const row = view.get('[data-testid="quick-live-advice"] li').element
    present({ championId: 103, presentation: 'tab-guide' })
    await flushPromises()
    expect(view.get('[data-testid="quick-live-advice"] li').element).toBe(row)
    expect(loadChampionData).toHaveBeenCalledOnce()
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()
  })

  it('keeps the same guide visible during a refresh and if the refresh fails', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    const { view } = await render()
    const showGuide = () => handlers.get('for-popup')!({ championId: 103, presentation: 'tab-guide' })
    showGuide()
    await flushPromises()
    const row = view.get('[data-testid="quick-live-advice"] li').element
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 16_000)
    const refresh = deferred<ReturnType<typeof detail>>()
    loadChampionData.mockReturnValueOnce(refresh.promise)
    showGuide()
    await flushPromises()
    expect(loadChampionData).toHaveBeenCalledTimes(2)
    expect(view.get('[data-testid="quick-live-advice"] li').element).toBe(row)
    expect(view.get('[data-testid="in-game-guide"]').text()).toContain('3084')
    const refreshed = detail()
    refreshed.data.augments[0].name = 'Refreshed augment'
    refresh.resolve(refreshed)
    await flushPromises()
    expect(view.text()).toContain('Refreshed augment')

    clock.mockReturnValue(now + 32_000)
    loadChampionData.mockResolvedValueOnce({ success: false })
    showGuide()
    await flushPromises()
    expect(loadChampionData).toHaveBeenCalledTimes(3)
    expect(view.text()).toContain('Refreshed augment')
  })

  it('removes the previous guide immediately when the data language or champion changes', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    const { view } = await render()
    const present = handlers.get('for-popup')!
    present({ championId: 103, presentation: 'tab-guide' })
    await flushPromises()
    expect(view.text()).toContain('zh-CN augment')
    const localized = deferred<ReturnType<typeof detail>>()
    loadChampionData.mockReturnValueOnce(localized.promise)
    handlers.get('locale-changed')!({ locale: 'en-US' })
    await flushPromises()
    expect(view.text()).not.toContain('zh-CN augment')
    localized.resolve(detail(103, 'en-US'))
    await flushPromises()
    expect(view.text()).toContain('en-US augment')

    const next = deferred<ReturnType<typeof detail>>()
    loadChampionData.mockReturnValueOnce(next.promise)
    present({ championId: 63, presentation: 'tab-guide' })
    await flushPromises()
    expect(view.text()).not.toContain('en-US augment')
    next.resolve(detail(63, 'en-US'))
    await flushPromises()
    expect(view.text()).toContain('Champion 63')
  })

  it('uses only the latest matching live inventory, and clears it between games', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    const initial = deferred<unknown>()
    liveAdvisor.getSession.mockReturnValueOnce(initial.promise)
    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'in-game' })
    await flushPromises()
    const guide = view.get('[data-testid="in-game-guide"]')
    const update = handlers.get('live-advisor-session-changed')!
    const snapshot = { source: 'live-client', summary: { myChampionId: 103 }, request: { myItems: [3084], myAugments: [1002] } }
    update({ revision: 3, snapshot })
    initial.resolve({ revision: 2, snapshot: null })
    await flushPromises()
    expect(guide.text()).toContain('还需购买的核心装备')
    expect(guide.text()).not.toMatch(/3084|zh-CN augment/)
    expect(guide.text()).toContain('3111')
    for (const [index, other] of [{ ...snapshot, summary: { myChampionId: 22 } }, { ...snapshot, source: 'sample' }, null].entries()) {
      update({ revision: 4 + index, snapshot: other })
      await flushPromises()
      expect(guide.text()).toContain('3084')
      expect(guide.text()).toContain('zh-CN augment')
    }
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()
  })

  it('shows online advice beside the build and replaces stale choices with the current local candidates', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    liveAdvisor.getKeyStatus.mockResolvedValue({ success: false })
    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'quick-guide' })
    await flushPromises()
    const snapshot = {
      source: 'live-client', capturedAt: 100, summary: { myChampionId: 103, gameTimeSeconds: 95 },
      request: { candidateAugments: [1001, 1003, 1004] },
    }
    const update = handlers.get('live-advisor-session-changed')!
    update({
      revision: 1, snapshot, analyzing: false, trigger: 'augments',
      result: { success: true, snapshot, data: {
        itemRecommendation: { nextItems: [{ id: 3031, name: 'Advice item', reasons: ['Item reason'] }] },
        augmentRecommendation: { candidates: [{ found: true, id: 1003, name: 'Advice augment' }] },
      } },
    })
    await flushPromises()
    const compact = view.get('[data-testid="quick-live-advice"]')
    expect(compact.text()).toContain('Advice item')
    expect(compact.text()).toContain('Advice augment')
    expect(view.get('[data-testid="in-game-guide"]').exists()).toBe(true)
    update({ revision: 2, snapshot: { ...snapshot, capturedAt: 101, request: { candidateAugments: [1002] } } })
    await flushPromises()
    expect(compact.text()).toContain('Advice item')
    expect(compact.text()).toContain('zh-CN augment')
    expect(compact.text()).not.toContain('Advice augment')
    update({ revision: 3, snapshot: { ...snapshot, capturedAt: 102, request: { myItems: [3031] } } })
    await flushPromises()
    expect(compact.text()).not.toContain('Advice item')
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()
  })

  it('allows a long press on the quick header and closes the overlay from the header button', async () => {
    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'quick-guide', dataSource: 'quick-guide-test' })
    await flushPromises()
    expect(view.get('[data-testid="quick-live-advice"]').text()).toContain('示例')
    const handle = view.get<HTMLElement>('[title="长按标题栏拖动"]')
    handle.element.setPointerCapture = vi.fn()
    vi.useFakeTimers()
    try {
      await handle.trigger('pointerdown', { button: 0, pointerId: 1 })
      await vi.advanceTimersByTimeAsync(279)
      expect(windows.setQuickGuideDragging).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(windows.setQuickGuideDragging).toHaveBeenCalledWith(true)
      await handle.trigger('pointerup', { button: 0, pointerId: 1 })
      expect(windows.setQuickGuideDragging).toHaveBeenLastCalledWith(false)
      await view.get('button[aria-label="关闭"]').trigger('click')
      expect(windows.hidePopup).toHaveBeenCalledWith('quick-guide')
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows local candidates as soon as an in-game snapshot arrives', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    liveAdvisor.getKeyStatus.mockResolvedValue({ success: false })
    liveAdvisor.getMatchSnapshot.mockResolvedValue({ success: true, data: null })
    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'in-game' })
    await flushPromises()
    await view.findAll('.in-game-tabs .tab-btn')[1].trigger('click')
    await flushPromises()
    handlers.get('live-advisor-session-changed')!({ revision: 1, trigger: 'augments', analyzing: false, result: null,
      snapshot: { source: 'live-client', capturedAt: 100, summary: { myChampionId: 103, enemyCount: 5, myItemCount: 2, candidateAugmentCount: 3 },
        request: { candidateAugments: [1003, 1002, 1004] } },
    })
    await flushPromises()

    const panel = view.getComponent(LiveAdvisorPanel)
    expect(panel.text()).toContain('候选海克斯 · 本英雄胜率')
    expect(panel.findAll('li')).toHaveLength(3)
    expect(panel.findAll('li')[0].text()).toContain('55.0%')
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()
  })

  it('shows the largest exact trio sample without reranking, and removes it on reroll', async () => {
    vi.stubGlobal('electronAPI', { liveAdvisor })
    liveAdvisor.getKeyStatus.mockResolvedValue({ success: false })
    liveAdvisor.getMatchSnapshot.mockResolvedValue({ success: true, data: null })
    const { view } = await render()
    handlers.get('for-popup')!({ championId: 103, presentation: 'in-game' })
    await flushPromises()
    await view.findAll('.in-game-tabs .tab-btn')[1].trigger('click')
    await flushPromises()
    const panel = view.getComponent(LiveAdvisorPanel)
    const send = async (revision: number, myAugments: number[], candidateAugments: number[]) => {
      handlers.get('live-advisor-session-changed')!({ revision, trigger: 'augments', analyzing: false, result: null,
        snapshot: { source: 'live-client', capturedAt: revision, summary: { myChampionId: 103, candidateAugmentCount: candidateAugments.length },
          request: { myAugments, candidateAugments } },
      })
      await flushPromises()
    }
    await send(1, [10], [1002, 1003, 1004])
    expect(panel.text()).not.toContain('命中三组合')
    await send(2, [10, 11, 12], [1003, 1002, 1004])
    expect(panel.findAll('li')[0].text()).toContain('55.0%')
    expect(panel.findAll('li')[1].text()).toContain('One + Two + Three（64.0% · 154 场）')
    expect(panel.text().match(/命中三组合/g)).toHaveLength(1)
    await send(3, [10, 11], [1002, 1004])
    expect(panel.text()).not.toContain('命中三组合')
    expect(liveAdvisor.analyze).not.toHaveBeenCalled()
  })

  it('resets to augments and clears the old patch evidence while a new hero loads', async () => {
    const { view } = await render()
    await view.findAll('.tab-btn')[2].trigger('click')
    expect(view.getComponent(PatchTrendsPanel).props('evidence').championId).toBe(103)
    const next = deferred<ReturnType<typeof detail>>()
    loadChampionData.mockReturnValueOnce(next.promise)
    const loading = show(63)
    await flushPromises()
    expect(view.get('.tab-btn.active').text()).toBe('海克斯')
    await view.findAll('.tab-btn')[2].trigger('click')
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.get('.tab-panel [role="status"]').text()).toBe('读取中')

    next.resolve(detail(63))
    await loading
    expect(view.getComponent(PatchTrendsPanel).props('championId')).toBe(63)
    expect(view.getComponent(PatchTrendsPanel).props('evidence').championId).toBe(63)
    expect(view.getComponent(PatchTrendsPanel).find('section').exists()).toBe(true)
    expect(view.getComponent(PatchTrendsPanel).get('tbody tr:last-child td').text()).toBe('50.00%')
  })

  it('clears evidence on locale commit and rejects an old hero response after localized data arrives', async () => {
    const { view, i18n } = await render()
    await view.findAll('.tab-btn')[2].trigger('click')
    const oldLocale = deferred<ReturnType<typeof detail>>()
    const newLocale = deferred<ReturnType<typeof detail>>()
    loadChampionData.mockReturnValueOnce(oldLocale.promise).mockReturnValueOnce(newLocale.promise)
    const oldLoading = show(63)
    await flushPromises()
    i18n.global.locale.value = 'en-US'
    handlers.get('locale-changed')!({ locale: 'en-US' })
    await flushPromises()
    expect(view.get('.tab-btn.active').text()).toBe('Augments')
    await view.findAll('.tab-btn')[2].trigger('click')
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.get('.tab-panel [role="status"]').text()).toBe('Loading')

    newLocale.resolve(detail(63, 'en-US'))
    await flushPromises()
    expect(view.getComponent(PatchTrendsPanel).props('evidence').locale).toBe('en-US')
    expect(view.getComponent(PatchTrendsPanel).find('section').exists()).toBe(true)
    oldLocale.resolve(detail(63, 'zh-CN'))
    await oldLoading
    expect(view.getComponent(PatchTrendsPanel).props('evidence').locale).toBe('en-US')
    expect(view.get('.tab-btn.active').text()).toBe('Patch changes')
  })

  it.each(['missing', 'failed'])('shows the existing no-data state when evidence is %s', async (state) => {
    const { view } = await render()
    if (state === 'failed') loadChampionData.mockRejectedValueOnce(new Error('fixture unavailable'))
    else {
      const result = detail(63)
      result.data.patchEvidence = null
      loadChampionData.mockResolvedValueOnce(result)
    }
    await show(63)
    await view.findAll('.tab-btn')[2].trigger('click')
    expect(view.findComponent(PatchTrendsPanel).exists()).toBe(false)
    expect(view.get('.tab-panel [role="status"]').text()).toBe('无可用数据')
  })
})
