import { describe, expect, it } from 'vitest'
import { indexShopItems, quoteRecipe } from '../../src/renderer/service/item-recipe.ts'
import { selectGuideBuild } from '../../src/renderer/service/guide-build.ts'

const items = [
  { id: 1036, priceTotal: 350 }, { id: 1018, priceTotal: 600 }, { id: 3123, priceTotal: 800 },
  { id: 3035, priceTotal: 1450, price: 750, from: [1036, 1036] },
  { id: 3033, priceTotal: 3000, price: 150, from: [3123, 3035, 1018] },
]
const catalog = indexShopItems(items)

describe('local item recipes', () => {
  it.each([
    [[1036], 2650], [[1036, 1036], 2300], [[1036, 1036, 1036], 2300],
    [[3035, 1036, 1036], 1550], [[3035, 3123, 1018], 150],
  ] as const)('consumes each owned slot once, including nested components %j', (inventory, cost) => {
    expect(quoteRecipe(catalog, 3033, [...inventory], 3000)?.cost).toBe(cost)
  })

  it('leaves unverified prices alone for mismatched prices, missing parts and corrupt cycles', () => {
    expect(quoteRecipe(catalog, 3033, [3123], 3200)).toBeNull()
    for (const from of [[3123, 999], [3123, 9999], [3123, 3123]]) {
      const invalid = indexShopItems([...items, { id: 9999, priceTotal: 3000, price: 100, from }])
      expect(quoteRecipe(invalid, 9999, [3123])).toBeNull()
    }
  })

  it('uses component investment to resolve ties while prioritizing completed core items', () => {
    const routes = [{ coreItems: [{ items: [3072, 3031] }] }, { coreItems: [{ items: [3033, 3006] }] }]
    expect(selectGuideBuild(routes, [3123], items)).toMatchObject({ next: 3033, cost: 2200 })
    expect(selectGuideBuild(routes, [3072, 3123], items).next).toBe(3031)
    expect(selectGuideBuild(routes, [9999], items).next).toBe(3072)
  })
})
