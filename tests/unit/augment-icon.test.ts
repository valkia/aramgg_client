import { describe, expect, it } from 'vitest'
import { getAugmentIconFallback, getAugmentIconUrl } from '../../src/shared/augment-icon.ts'

const cdn = 'https://cdn.dtodo.cn/hextech/augment-icons/'
const placeholder = 'data:image/svg+xml,placeholder'

describe('augment icons', () => {
  it.each(['slimetime', 'steadfastpresence', 'fortified', 'mysticguard'])('uses the restored large PNG for %s and falls back only on error', name => {
    const original = `${cdn}${name}_large.png`
    expect(getAugmentIconUrl(original)).toBe(original)
    const small = getAugmentIconFallback(original, placeholder)
    expect(small).toBe(`${cdn}${name}_small.png`)
    expect(getAugmentIconFallback(small!, placeholder)).toBe(placeholder)
  })

  it('stops at the local placeholder and handles icons without size variants', () => {
    expect(getAugmentIconFallback(placeholder, placeholder)).toBeNull()
    expect(getAugmentIconFallback(cdn + 'genericabilityaugmenticon_silver.png', placeholder)).toBe(placeholder)
  })

  it('preserves relative game paths and leaves unrelated resources alone', () => {
    expect(getAugmentIconUrl('Assets\\Test.png')).toMatch(/\/global\/default\/assets\/test\.png$/)
    for (const url of ['https://example.org/fortified_large.png', 'https://cdn.dtodo.cn/hextech/item-icons/123.png',
      cdn + '../fortified_large.png', cdn + 'fortified_large.png?version=1']) {
      expect(getAugmentIconUrl(url)).toBe(url)
      expect(getAugmentIconFallback(url, placeholder)).toBeNull()
    }
  })
})
