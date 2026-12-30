// @vitest-environment happy-dom
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key }) }))
vi.mock('../../src/renderer/service/cdn', () => ({ getChampionSquareIconUrl: () => '', getAugmentIconUrl: () => '' }))
import InGameGuide from '../../src/renderer/components/InGameGuide.vue'

describe('in-game quick guide', () => {
  it('keeps a complete core combination and limits each rarity to two ranked picks', () => {
    const wrapper = mount(InGameGuide, { props: {
      championId: 89, championName: 'Leona', itemName: (id: string) => `Item ${id}`, itemIcon: () => '',
      routes: [{ coreItems: [{ items: ['1', '2', '3'] }, { items: ['7', '8', '9'] }],
        itemExtensions: [{ itemId: '2' }, { itemId: '4' }, { itemId: '5' }], skillOrders: [{ skillOrder: [1, 2, 3, 2, 2, 4] }] }],
      augments: ['kSilver', 'kGold', 'kPrismatic'].flatMap(rarity => [1, 2, 3, 4].map(id => ({ rarity, id: `${rarity}${id}`, name: `${rarity} pick ${id}` }))),
    } })
    const content = wrapper.text()
    for (const id of ['1', '2', '3', '4', '5']) expect(content).toContain(`Item ${id}`)
    expect(content).not.toContain('Item 7')
    expect(content.match(/Item 2/g)).toHaveLength(1)
    for (const rarity of ['kSilver', 'kGold', 'kPrismatic']) {
      expect(content).toContain(`${rarity} pick 1`)
      expect(content).toContain(`${rarity} pick 2`)
      expect(content).not.toContain(`${rarity} pick 3`)
    }
    expect(content).toContain('augment.rarities.prismatic')
    expect(wrapper.findAll('button, a')).toHaveLength(0)
    wrapper.unmount()
  })
  it('shows no-data feedback without fabricating a build', () => {
    const wrapper = mount(InGameGuide, { props: { championId: 89, itemName: () => '', itemIcon: () => '' } })
    expect(wrapper.text()).toContain('augment.noBuilds')
    expect(wrapper.text()).not.toContain('augment.skillOrder')
    wrapper.unmount()
  })

  it('keeps single-item statistics separate from complete builds and shows alternatives after owning the core', async () => {
    const wrapper = mount(InGameGuide, { props: {
      championId: 81, itemName: (id: string) => `Item ${id}`, itemIcon: () => '', compact: true,
      routes: [{ coreItems: [6676, 3042, 126697].map(id => ({ items: [id] })),
        situationalItems: [6697, 3036, 3053].map(itemId => ({ itemId })) }],
      items: [{ id: 3004, inStore: true }, { id: 3042, inStore: false }], ownedItems: [6676],
    } })
    expect(wrapper.text()).toContain('inGameGuide.common')
    expect(wrapper.text()).not.toContain('inGameGuide.complete')
    expect(wrapper.text().match(/Item \d+/g)).toEqual(['Item 3004', 'Item 126697'])
    await wrapper.setProps({ ownedItems: [6676, 323042, 6697] })
    expect(wrapper.text()).toContain('augment.alternativeItems')
    expect(wrapper.text().match(/Item \d+/g)).toEqual(['Item 3036', 'Item 3053'])
    wrapper.unmount()
  })

  it('prefers a matching full sequence over independent picks and keeps its own fourth and fifth items', () => {
    const wrapper = mount(InGameGuide, { props: {
      championId: 81, itemName: (id: string) => `Item ${id}`, itemIcon: () => '', compact: true,
      routes: [{ coreItems: [6676, 3042, 126697].map(id => ({ items: [id] })),
        fullItems: [{ items: [101, 102, 103, 104] }, { items: [201, 202, 203, 204, 205] }] }],
      ownedItems: [202, 201, 203],
    } })
    expect(wrapper.text().match(/Item \d+/g)).toEqual(['Item 204', 'Item 205'])
    wrapper.unmount()
  })

  it('follows one matching build through upgrades and filters incompatible extensions and confirmed augments', async () => {
    const wrapper = mount(InGameGuide, { props: {
      championId: 81, itemName: (id: string) => `Item ${id}`, itemIcon: () => '',
      routes: [
        { title: 'Default', coreItems: [{ items: ['3124', '3006', '3153'] }] },
        { title: 'Alternate', coreItems: [{ items: ['3004', '3111', '126697'] }],
          itemExtensions: [{ itemId: '6666', coreItemIds: [3004, 3111, 3333] }, { itemId: '6697' }, { itemId: '3031' }] },
      ],
      items: [3006, 3111].map(id => ({ id, categories: ['Boots'] })),
      ownedItems: [3006], ownedAugments: [1001],
      augments: [{ augmentId: '1001', rarity: 'kGold', name: 'Picked' }, { id: 1002, rarity: 'kGold', name: 'Available' }],
    } })
    expect(wrapper.text()).toContain('Default')
    expect(wrapper.text()).not.toContain('Picked')
    expect(wrapper.text()).toContain('Available')
    await wrapper.setProps({ ownedItems: [3006, 323042] })
    expect(wrapper.text()).toContain('Alternate')
    expect(wrapper.text()).toContain('inGameGuide.remaining')
    expect(wrapper.text().match(/Item \d+/g)).toEqual(['Item 126697', 'Item 3031'])
    await wrapper.setProps({ compact: true, ownedItems: [3006, 323042, 6697] })
    expect(wrapper.text()).toContain('augment.laterItems')
    expect(wrapper.text().match(/Item \d+/g)).toEqual(['Item 3031'])
    await wrapper.setProps({ ownedItems: [3006, 323042, 6697, 3031] })
    expect(wrapper.text()).toContain('inGameGuide.complete')
    await wrapper.setProps({ compact: false, ownedItems: [], ownedAugments: [1, 2, 3, 4, 5] })
    expect(wrapper.text()).toContain('Default')
    expect(wrapper.text()).not.toContain('Available')
    wrapper.unmount()
  })
})
