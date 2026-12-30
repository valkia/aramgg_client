import type { LiveAdvisorResponse } from './live-advisor-types.ts'
import { conflictsWithItems } from './item-rules.ts'

// Only equate variants present in the item catalogue and automatic transformations.
// Arbitrary six-digit IDs can also denote unrelated equipment.
const itemFamilies = new Map<number, number>([
  [126697, 6697], [322530, 2526], [2530, 2526], [326617, 6617], [667666, 6676],
  [3040, 3003], [323040, 3003], [3042, 3004], [323042, 3004], [3121, 3119], [323121, 3119],
])

export function itemFamily(id: number | string): number {
  const value = Number(id)
  return itemFamilies.get(value) ?? value
}

// Passive descriptions in client-data 16.15 / 16.24. Thorns requires being hit.
const antiHeal = new Set([3011, 3033, 3123, 3165, 3916, 6609])
export function counterEffect(id: number) {
  if (antiHeal.has(id)) return 'antiHeal'
  if (id === 3075 || id === 3076) return 'thorns'
  if (id === 6695) return 'shieldBreak'
  return null
}

export function remainingItemAdvice(advice: LiveAdvisorResponse, ownedIds: number[] = [], augments: number[] = []): LiveAdvisorResponse {
  const plan = advice.itemRecommendation
  if (!plan) return advice
  const version = advice.meta?.dataVersion || advice.meta?.gamePatch || advice.meta?.publicPatch
  const context = { version, augments }
  const owned = new Set(ownedIds.map(itemFamily))
  const planned = [...ownedIds]
  const nextItems = plan.nextItems.filter(item => {
    const family = itemFamily(item.id)
    if (owned.has(family) || conflictsWithItems(family, planned, context)) return false
    if (Number.isSafeInteger(family)) {
      planned.push(family)
      owned.add(family)
    }
    return true
  }).map(item => {
    const tip = item.componentTip
    if (!tip) return item
    const id = itemFamily(tip.id)
    return ownedIds.some(held => itemFamily(held) === id) || conflictsWithItems(id, ownedIds, context)
      ? { ...item, componentTip: undefined } : item
  })
  const boots = plan.bootsRecommendation
  const bootsRecommendation = boots && !boots.alreadyOwned && ownedIds.some(id => itemFamily(id) === itemFamily(boots.id)) ? null : boots
  return { ...advice, itemRecommendation: { nextItems, bootsRecommendation } }
}
