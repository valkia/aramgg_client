import type { LiveAdvisorMatchSnapshot, LiveAdvisorResponse } from '../../shared/live-advisor-types.ts'
import { counterEffect, itemFamily, remainingItemAdvice } from '../../shared/owned-items.ts'
import { lateStackRisk, questAllowsPair } from '../../shared/item-rules.ts'
import { isMajorItem, quoteRecipe, type ShopCatalog } from './item-recipe.ts'
import { getLocalizedText } from './overlay-formatters.ts'

export type LocalShop = { catalog: ShopCatalog; version?: string }

function passiveNames(description: unknown) {
  const text = getLocalizedText(description)
  return [...text.matchAll(/<passive>([^<>]{1,80})<\/passive>/gi)]
    .map(match => match[1].trim().replace(/[:：]$/, '').trim()).filter(Boolean)
}

// A named effect shared with a component that will be consumed is a normal upgrade.
export function findSharedPassive(catalog: ShopCatalog, targetId: number, owned: number[]) {
  const target = catalog.get(targetId)
  if (!target || !owned.length || !Array.isArray(target.from)) return null
  const names = new Set(passiveNames(target.description))
  if (!names.size) return null
  const parts = new Set<number>()
  const pending = [...target.from]
  while (pending.length) {
    const id = Number(pending.pop())
    const part = catalog.get(id)
    if (!part || id === targetId || parts.size >= 64) return null
    if (parts.has(id)) continue
    parts.add(id)
    if (Array.isArray(part.from)) {
      if (part.from.length > 64) return null
      pending.push(...part.from)
    }
  }
  for (const id of owned) {
    if (itemFamily(id) === itemFamily(targetId) || parts.has(id)) continue
    const item = catalog.get(id)
    const name = getLocalizedText(item?.name)
    if (!name) continue
    const passive = passiveNames(item?.description).find(effect => names.has(effect))
    if (passive) return { name, passive }
  }
  return null
}

/** Only the presentation changes. Results, diagnostic copies and the server's ranking stay intact. */
export function projectShopAdvice(
  original: LiveAdvisorResponse,
  snapshot: LiveAdvisorMatchSnapshot,
  shop: LocalShop | undefined,
  t: (key: string, values: Record<string, string | number>) => string,
) {
  const inventory = snapshot.inventory
  const owned = inventory?.itemIds ?? snapshot.request.myItems ?? []
  const inventoryFull = (inventory?.itemIds.length ?? 0) >= 6
  const augments = snapshot.request.myAugments
  const advice = remainingItemAdvice(original, owned, augments)
  const costs = new Map<number, number>()
  const plan = advice.itemRecommendation
  if (!plan) return { advice, costs, inventoryFull }
  const version = advice.meta?.dataVersion
  const catalog = shop && (!version || version === shop.version) ? shop.catalog : null
  const completed = catalog ? owned.filter(id => isMajorItem(catalog, id)).length : 0
  const context = {
    version: version || advice.meta?.gamePatch || advice.meta?.publicPatch,
    augments, gameTimeSeconds: snapshot.summary.gameTimeSeconds,
  }
  const gold = snapshot.summary.gold
  const nextItems = plan.nextItems.map(item => {
    const quote = catalog && item.priceTotal ? quoteRecipe(catalog, item.id, owned, item.priceTotal) : null
    if (quote) costs.set(item.id, quote.cost)
    const cost = quote?.cost ?? item.priceTotal
    const tip = item.componentTip
    const tipQuote = tip && catalog ? quoteRecipe(catalog, tip.id, owned, tip.priceTotal) : null
    const tipCost = tipQuote?.cost ?? tip?.priceTotal
    const hideTip = (inventoryFull && !tipQuote) ||
      (gold != null && ((cost != null && cost <= gold) || (tipCost != null && tipCost > gold)))

    const effect = counterEffect(item.id)
    const notes: string[] = []
    if (inventoryFull && !quote) notes.push(t('liveAdvisor.inventoryFull', {}))
    if (lateStackRisk(itemFamily(item.id), owned, context, completed)) notes.push(t('liveAdvisor.lateStack', {}))
    const shared = catalog && findSharedPassive(catalog, item.id, owned.filter(id => !questAllowsPair(id, item.id, augments)))
    if (shared) notes.push(t('liveAdvisor.sharedPassive', shared))
    if (inventory && (effect === 'antiHeal' || effect === 'thorns')) {
      if (inventory.alliesWithAntiHeal) notes.push(t('liveAdvisor.allyAntiHeal', { count: inventory.alliesWithAntiHeal }))
      if (inventory.alliesWithThorns) notes.push(t('liveAdvisor.allyThorns', { count: inventory.alliesWithThorns }))
    } else if (inventory?.alliesWithShieldBreak && effect === 'shieldBreak') {
      notes.push(t('liveAdvisor.allyShieldBreak', { count: inventory.alliesWithShieldBreak }))
    }
    if (!notes.length && !tipQuote && !(tip && hideTip)) return item
    return {
      ...item,
      componentTip: hideTip ? undefined : tip && tipQuote ? { ...tip, priceTotal: tipQuote.cost } : tip,
      reasons: [...new Set([...notes, ...(item.reasons ?? [])])],
    }
  })
  return { advice: { ...advice, itemRecommendation: { ...plan, nextItems } }, costs, inventoryFull }
}
