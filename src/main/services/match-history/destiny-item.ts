// 与战绩服务的首件清单同步。保留基础成装，排除鞋子、任务奖励和自动进化形态。
const legendary = new Set<number>([
  2065, 2501, 2502, 2503, 2504, 2510, 2512, 2517, 2520, 2522, 2523, 2524,
  2525, 2526, 3001, 3002, 3003, 3004, 3026, 3031, 3032, 3033, 3036, 3041,
  3046, 3050, 3053, 3065, 3068, 3071, 3072, 3073, 3074, 3075, 3078, 3083,
  3084, 3085, 3087, 3089, 3091, 3094, 3095, 3097, 3100, 3102, 3107, 3109,
  3110, 3115, 3116, 3118, 3119, 3124, 3135, 3137, 3139, 3142, 3143, 3146,
  3152, 3153, 3156, 3157, 3161, 3165, 3168, 3179, 3181, 3190, 3193, 3222,
  3302, 3504, 3508, 3742, 3748, 3814, 4004, 4005, 4401, 4628, 4629, 4633,
  4636, 4637, 4644, 4645, 4646, 6035, 6333, 6609, 6610, 6616, 6617, 6620,
  6621, 6630, 6631, 6632, 6653, 6655, 6656, 6657, 6662, 6664, 6665, 6667,
  6671, 6672, 6673, 6675, 6676, 6691, 6692, 6693, 6694, 6695, 6696, 6697,
  6698, 6699, 6700, 6701, 8001, 8010, 8020, 123430, 124011, 126697,
])
const evolvedFrom = new Map([[3040, 3003], [3042, 3004], [3121, 3119], [2530, 2526]])

export function validDestinyItem(id: unknown, items: unknown[]): id is number {
  return typeof id === 'number' && legendary.has(id)
    && items.some(item => typeof item === 'number' && (evolvedFrom.get(item) ?? item) === id)
}

// 数组可能保留已撤销的购买。首项缺失、重复、未知或路线未保留时不能顺延到下一项。
export function inferDestinyItem(player: Record<string, unknown>, history: unknown): number | undefined {
  if (![player.playerAugment1, player.playerAugment2, player.playerAugment3, player.playerAugment4].includes(3081)
    || !Array.isArray(history) || !history.length) return
  const first: unknown = history[0]
  if (history.indexOf(first, 1) !== -1 || !history.every(id => Number.isSafeInteger(id) && id > 0)) return
  const slots = [player.item0, player.item1, player.item2, player.item3, player.item4, player.item5, player.item6]
  return validDestinyItem(first, slots) ? first : undefined
}
