type ItemId = number | string
export type ShopItem = {
  id?: ItemId
  itemId?: ItemId
  name?: unknown
  description?: unknown
  price?: number
  priceTotal?: number
  from?: ItemId[]
  to?: ItemId[]
  categories?: string[]
  inStore?: boolean
}
export type ShopCatalog = Map<number, ShopItem>

export function isMajorItem(catalog: ShopCatalog, id: number) {
  const item = catalog.get(id)
  return !!item && !item.categories?.includes('Boots') && !item.to?.length && (item.priceTotal ?? 0) >= 2000
}

export function indexShopItems(items: Record<string, ShopItem> | ShopItem[]): ShopCatalog {
  const catalog: ShopCatalog = new Map()
  for (const item of Object.values(items)) {
    const id = Number(item?.id ?? item?.itemId)
    if (Number.isSafeInteger(id) && id > 0) catalog.set(id, item)
  }
  return catalog
}

/** Price for one purchase. A completed component consumes that branch of the recipe. */
export function quoteRecipe(catalog: ShopCatalog, id: number, inventory: number[], expectedTotal?: number | null) {
  const target = catalog.get(id)
  const total = target?.priceTotal
  if (!target || target.inStore === false || !total || !Number.isSafeInteger(total) || total <= 0 ||
      (expectedTotal != null && expectedTotal !== total) || !target.from?.length || !inventory.length) return null

  const available = inventory.slice()
  const path = new Set<number>()
  let budget = 64
  function credit(key: number): number | null {
    if (path.has(key) || --budget < 0) return null
    const item = catalog.get(key)
    const price = item?.priceTotal
    if (!item || !price || !Number.isSafeInteger(price) || price <= 0) return null
    const slot = available.indexOf(key)
    if (slot >= 0) {
      available.splice(slot, 1)
      return price
    }
    if (!item.from?.length) return 0
    if (!Array.isArray(item.from)) return null
    path.add(key)
    let parts = 0
    let used = 0
    for (const part of item.from) {
      const partId = Number(part)
      const value = catalog.get(partId)?.priceTotal
      const amount = credit(partId)
      if (amount == null || value == null) return null
      parts += value
      used += amount
    }
    path.delete(key)
    if (parts > price || (item.price != null && parts + item.price !== price)) return null
    return used
  }

  const discount = credit(id)
  if (!discount || discount >= total) return null
  return { discount, cost: total - discount }
}
