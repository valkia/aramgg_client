export type ShopContext = {
  version?: string | null
  augments?: number[]
  gameTimeSeconds?: number | null
}

// Verified against the 16.15 and 16.24 Mayhem catalogues. Public patches start with 26.
export function supportsShopRules(version?: string | null) {
  return /^(?:16|26)\.(?:15|24)(?:\.\d+)*$/.test(version ?? '')
}

// Keep evolved Tears distinct here. Their next purchase can start a different Tear line.
const tear = [3070, 2526, 3003, 3004, 3119]
const hydras = [3077, 3074, 3748, 6698]
const immolate = [6660, 3068, 6664]
const ultimateItems = new Set([2512, 3050, 3073, 3118, 6696])
const groups = [
  [3035, 3033, 3036, 3071, 3302, 6694], // armor penetration
  [4630, 3135, 3137, 3302, 8010], // Terminus occupies both penetration groups
  [3155, 3156, 3053, 6673, 2525, 3003, 3040, 323040], // Lifeline
  [3057, 3078, 3100, 3508, 6662, 2510],
  [4632, 3102, 3814],
  [2051, 3112, 3177, 3184],
  [...hydras, 6631, 226668],
  [...immolate, 223069],
  [228002, 3089], [228002, 3157, 2420, 2421],
  tear,
]
const upgrades = new Map<number, number[]>([
  [3035, [3033, 3036, 6694]], [4630, [3135, 3137]], [3155, [3156]], [4632, [3102]],
  [3057, [2510, 3078, 3100, 3508, 6662]], [3077, [3074, 3748, 6631, 6698]],
  [6660, [3068, 6664]], [3070, [2526, 3003, 3004, 3119]], [2420, [3157]], [2421, [3157]],
])

export function questAllowsPair(held: number, target: number, augments: number[] = []) {
  return (augments.includes(2141) && hydras.includes(held) && hydras.includes(target)) ||
    (augments.includes(1361) && immolate.includes(held) && immolate.includes(target))
}

// Callers compare a purchase ID, never an unavailable evolved target.
export function conflictsWithItems(target: number, existing: number[], context: ShopContext) {
  if (!supportsShopRules(context.version)) return false
  // A new selection can arrive while the previous shop response is in flight.
  if (context.augments?.includes(1004) && ultimateItems.has(target)) return true
  return existing.some(held => held !== target &&
    groups.some(group => group.includes(held) && group.includes(target)) &&
    !upgrades.get(held)?.includes(target) && !questAllowsPair(held, target, context.augments))
}

export const LATE_STACK_SECONDS = 12 * 60

// Slot four or 12 minutes is a caution, not a prediction of when the game will end.
export function lateStackRisk(id: number, owned: number[], context: ShopContext, completed: number) {
  if (!supportsShopRules(context.version) || (completed < 3 && (context.gameTimeSeconds ?? 0) < LATE_STACK_SECONDS)) return false
  if (id === 3084) return !context.augments?.includes(1152)
  if (id === 6657) return true
  return tear.includes(id) && !owned.includes(3070)
}
