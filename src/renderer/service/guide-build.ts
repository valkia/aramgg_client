import { itemFamily } from '../../shared/owned-items.ts'
import { conflictsWithItems, lateStackRisk, type ShopContext } from '../../shared/item-rules.ts'
import { indexShopItems, isMajorItem, quoteRecipe, type ShopItem } from './item-recipe.ts'

type ItemId = number | string
type BuildRoute = {
  coreItems?: { items: ItemId[] }[]
  fullItems?: { items: ItemId[] }[]
  itemExtensions?: { itemId: ItemId; coreItemIds?: ItemId[] }[]
  situationalItems?: { itemId: ItemId }[]
}

/** Keep a single build and its skill order. Ties follow the existing popularity order. */
export function selectGuideBuild<T extends BuildRoute>(
  routes: T[], ownedIds: number[], items: Record<string, ShopItem> | ShopItem[],
  context: ShopContext = {},
) {
  const owned = new Set(ownedIds.map(itemFamily))
  const catalog = indexShopItems(items)
  const purchaseId = (id: ItemId): ItemId => {
    const base = itemFamily(id)
    return catalog.get(Number(id))?.inStore === false && catalog.get(base)?.inStore === true ? base : id
  }
  const boots = new Set<number>()
  for (const [id, item] of catalog) {
    if (id !== 1001 && item.categories?.includes('Boots')) boots.add(id)
  }
  const hasBoots = ownedIds.some(id => boots.has(id))
  const covered = (id: ItemId) => owned.has(itemFamily(id)) || (hasBoots && boots.has(Number(id)))
  let route = routes[0]
  let combination: ItemId[] = []
  let individual = false
  let continuation: ItemId[] = []
  let best = -1
  let bestCredit = 0
  let blocked = 0
  const quotes = new Map<number, ReturnType<typeof quoteRecipe>>()
  const quote = (id: ItemId) => {
    const key = Number(id)
    if (!quotes.has(key)) quotes.set(key, quoteRecipe(catalog, key, ownedIds))
    return quotes.get(key)
  }
  for (const option of routes) {
    const coreRecords = option.coreItems ?? []
    const fullRecords = option.fullItems ?? []
    // Some locale feeds report popular individual purchases instead of actual combinations.
    const singles = coreRecords.length > 1 && coreRecords.every(record => record.items.length === 1)
    const useFull = !coreRecords.length || (singles && fullRecords.some(record => record.items.length >= 3))
    const records = useFull ? fullRecords
      : singles ? [{ items: coreRecords.flatMap(record => record.items) }] : coreRecords
    for (const record of records) {
      const seen = new Set<number>()
      const available = [...ownedIds]
      let conflicts = 0
      const ids = record.items.map(purchaseId).filter(id => {
        const family = itemFamily(id)
        if (seen.has(family)) return false
        seen.add(family)
        if (!covered(id)) {
          if (conflictsWithItems(family, available, context)) {
            conflicts++
            return false
          }
          available.push(family)
        }
        return true
      })
      const core = ids.slice(0, 3)
      if (!core.length && !conflicts) continue
      // Boots alone do not determine a champion's build path.
      const hits = new Set(core.filter(id => !boots.has(Number(id)) && owned.has(itemFamily(id))).map(itemFamily)).size
      // Break ties by the largest investment in a single unfinished item.
      // Summing quotes would spend the same component on several items.
      const credit = Math.max(0, ...core.map(id =>
        covered(id) || boots.has(Number(id)) ? 0 : quote(id)?.discount ?? 0))
      if (hits > best || (hits === best && (conflicts < blocked || (conflicts === blocked && credit > bestCredit)))) {
        best = hits
        blocked = conflicts
        bestCredit = credit
        route = option
        combination = core
        individual = !useFull && singles
        continuation = useFull ? ids.slice(3) : []
      }
    }
  }

  const core = combination.filter(id => !covered(id))
  const coreIds = new Set(combination.map(itemFamily))
  const planned = new Set(coreIds)
  const available = [...ownedIds, ...core.map(itemFamily)]
  const later: ItemId[] = []
  const alternatives = !continuation.length && !route?.itemExtensions?.length
  const options: NonNullable<BuildRoute['itemExtensions']> = alternatives ? route?.situationalItems ?? [] :
    [...continuation.map(itemId => ({ itemId })), ...(route?.itemExtensions ?? [])]
  for (const { itemId, coreItemIds } of options) {
    if (coreItemIds?.length && !coreItemIds.every(id => coreIds.has(itemFamily(id)))) continue
    if (covered(itemId) || planned.has(itemFamily(itemId))) continue
    if (conflictsWithItems(itemFamily(itemId), available, context)) {
      blocked++
      continue
    }
    planned.add(itemFamily(itemId))
    available.push(itemFamily(itemId))
    later.push(purchaseId(itemId))
    if (later.length === 3) break
  }
  const next = core[0] ?? later[0]
  const cost = next != null ? quote(next)?.cost : undefined
  const late = new Set<ItemId>()
  let completed = ownedIds.filter(id => isMajorItem(catalog, id)).length
  for (const id of [...core, ...later]) {
    if (lateStackRisk(itemFamily(id), ownedIds, context, completed)) late.add(id)
    if (isMajorItem(catalog, Number(id)) && (core.includes(id) ? !individual : !alternatives)) completed++
  }
  return {
    route, core, later, next, cost, individual, alternatives, late, blocked,
    complete: (combination.length > 0 || later.length > 0) && !core.length, started: core.length < combination.length,
  }
}
