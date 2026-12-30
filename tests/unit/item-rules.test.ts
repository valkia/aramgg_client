import { describe, expect, it } from 'vitest'
import { conflictsWithItems, lateStackRisk } from '../../src/shared/item-rules.ts'
import { remainingItemAdvice } from '../../src/shared/owned-items.ts'
import type { LiveAdvisorResponse } from '../../src/shared/live-advisor-types.ts'
import { selectGuideBuild } from '../../src/renderer/service/guide-build.ts'

const context = { version: '16.24.4' }
const blocked = (held: number, target: number, augments: number[] = []) =>
  conflictsWithItems(target, [held], { ...context, augments })
const advice = (ids: number[]) => ({
  meta: { dataVersion: context.version },
  itemRecommendation: { nextItems: ids.map(id => ({ id, name: String(id), reasons: [] })) },
} as unknown as LiveAdvisorResponse)
const choices = (ids: number[], items: number[], augments: number[] = []) =>
  remainingItemAdvice(advice(ids), items, augments).itemRecommendation!.nextItems.map(item => item.id)

describe('Mayhem item groups', () => {
  it.each([
    [3036, 3033], [3033, 6694], [3071, 3036], [3302, 3071], [3302, 3137], [3135, 8010],
    [3074, 6631], [3748, 6698], [3053, 3156], [323040, 6673], [3068, 6664], [3078, 3100], [3814, 3102],
    [3003, 3004], [3119, 2526], [3177, 2051],
  ])('blocks conflicting finished items in both directions (%i, %i)', (a, b) => {
    expect(blocked(a, b)).toBe(true)
    expect(blocked(b, a)).toBe(true)
  })

  it('keeps upgrades legal, including components that are not ingredients of the whole group', () => {
    for (const [part, target] of [[3035, 3033], [4630, 3137], [3155, 3156], [3077, 6631], [3057, 3078], [3070, 3004]]) {
      expect(blocked(part, target)).toBe(false)
      expect(blocked(target, part)).toBe(true)
    }
    expect(blocked(3035, 3071)).toBe(true)
    expect(blocked(4630, 3302)).toBe(true)
    expect(blocked(3036, 3135)).toBe(false)
    expect(blocked(3036, 6609)).toBe(false)
    expect(blocked(3031, 3083)).toBe(false)
    expect(blocked(3031, 4645)).toBe(false)
    expect(blocked(123036, 3033)).toBe(false)
  })

  it('limits quest exceptions to the actual ingredients until the merged item exists', () => {
    expect(choices([3074, 6698, 6631], [3748], [2141])).toEqual([3074, 6698])
    expect(choices([3074, 6698], [226668], [2141])).toEqual([])
    expect(choices([6664], [3068], [2141])).toEqual([])
    expect(choices([6664], [3068], [1361])).toEqual([6664])
    expect(choices([6664], [223069], [1361])).toEqual([])
    expect(choices([3157, 3089], [228002])).toEqual([])
    expect(choices([3157, 3089], [])).toEqual([3157, 3089])
  })

  it('distinguishes stacked Tears while reserving at most one new line per plan', () => {
    expect(choices([3003, 3004, 3119, 2526, 3110], [])).toEqual([3003, 3110])
    expect(choices([3119, 3003, 2526, 3110], [3004])).toEqual([3110])
    expect(choices([3004, 3119, 3003, 3110], [323042])).toEqual([3119, 3110])
    expect(choices([2526, 3004], [322530])).toEqual([3004])
    expect(choices([3003, 3053, 3004], [3040])).toEqual([3004])
  })

  it('checks the latest selection for in-flight advice and offline routes even with an empty bag', () => {
    const ids = [2512, 3050, 3073, 3118, 6696, 3161, 6675]
    expect(choices(ids, [])).toEqual(ids)
    expect(choices(ids, [], [1004])).toEqual([3161, 6675])
    const routes = [{ fullItems: [{ items: ids }] }]
    expect(selectGuideBuild(routes, [], [], { ...context, augments: [1004] }).core).toEqual([3161, 6675])
    expect(conflictsWithItems(3118, [], { version: '17.1', augments: [1004] })).toBe(false)
  })

  it('drops a conflicting tip without losing a legal item or modifying the original', () => {
    const original = advice([3033, 6694, 6609])
    const items = original.itemRecommendation!.nextItems
    items[2].componentTip = { id: 3035, name: 'Whisper', iconUrl: null, priceTotal: 1450, reason: 'test' }
    const filtered = remainingItemAdvice(original, [3036]).itemRecommendation!.nextItems
    expect(filtered.map(item => item.id)).toEqual([6609])
    expect(filtered[0].componentTip).toBeUndefined()
    expect(items).toHaveLength(3)
    expect(items[2].componentTip?.id).toBe(3035)
  })

  it('uses only reviewed data or public patch versions, and never guesses an unknown patch', () => {
    for (const version of ['16.15.2', '26.24']) expect(conflictsWithItems(3033, [3036], { version })).toBe(true)
    for (const version of [undefined, '16.241', '17.1.0']) expect(conflictsWithItems(3033, [3036], { version })).toBe(false)
  })

  it('chooses a compatible route on equal matches and applies rules to fourth and fifth slots', () => {
    const routes = [
      { fullItems: [{ items: [3072, 3033, 3006, 6694] }] },
      { fullItems: [{ items: [3072, 3031, 3006, 3074, 6698, 3153] }] },
    ]
    const build = selectGuideBuild(routes, [3072, 3036], [], context)
    expect(build.route).toBe(routes[1])
    expect(build.core).toEqual([3031, 3006])
    expect(build.later).toEqual([3074, 3153])
    expect(selectGuideBuild(routes, [3072, 3036], [], { ...context, augments: [2141] }).later).toEqual([3074, 6698, 3153])
  })
})

describe('late stacking warnings', () => {
  it('warns on a fresh line at twelve minutes or three finished major items, preserving quest and Tear progress', () => {
    const late = { ...context, gameTimeSeconds: 720 }
    expect(lateStackRisk(3084, [], { ...context, gameTimeSeconds: 719 }, 2)).toBe(false)
    expect(lateStackRisk(3084, [], late, 0)).toBe(true)
    expect(lateStackRisk(3084, [], { ...late, augments: [1152] }, 4)).toBe(false)
    expect(lateStackRisk(6657, [], context, 3)).toBe(true)
    expect(lateStackRisk(3004, [3070], late, 3)).toBe(false)
    expect(lateStackRisk(3004, [3040], late, 3)).toBe(true)
    expect(lateStackRisk(3031, [], late, 3)).toBe(false)
  })

  it('counts finished items only and does not count already-owned items twice in a route', () => {
    const items = [3072, 3031, 3153, 6657, 3084, 3006, 1036].map(id => ({
      id, priceTotal: id === 1036 ? 350 : 3000, categories: id === 3006 ? ['Boots'] : [],
    }))
    const routes = [{ fullItems: [{ items: [3072, 3031, 3084, 6657] }] }]
    const build = selectGuideBuild(routes, [3072, 1036, 3006], items, context)
    expect([...build.late]).toEqual([6657])
    expect(selectGuideBuild(routes, [3072, 3031, 3153], items, context).late.has(3084)).toBe(true)
  })
})
