// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import LiveAdvisorPanel from '../../src/renderer/components/LiveAdvisorPanel.vue'
import LiveAdvisorRecap from '../../src/renderer/components/LiveAdvisorRecap.vue'
import { messages } from '../../src/renderer/i18n/messages.ts'

const mocks = vi.hoisted(() => ({
  listeners: new Map<string, Set<(value: unknown) => void>>(),
  getRecap: vi.fn(),
  deleteRecap: vi.fn(),
  getKeyStatus: vi.fn(),
  getMatchSnapshot: vi.fn(),
  getSession: vi.fn(),
}))

vi.mock('../../src/renderer/native/electron-api.ts', () => ({
  hasElectronAPI: () => true,
  electronAPI: {
    events: {
      on: (channel: string, listener: (value: unknown) => void) => {
        if (!mocks.listeners.has(channel)) mocks.listeners.set(channel, new Set())
        mocks.listeners.get(channel)!.add(listener)
        return () => mocks.listeners.get(channel)?.delete(listener)
      },
    },
    liveAdvisor: {
      getRecap: mocks.getRecap,
      deleteRecap: mocks.deleteRecap,
      getKeyStatus: mocks.getKeyStatus,
      getMatchSnapshot: mocks.getMatchSnapshot,
      getSession: mocks.getSession,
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
