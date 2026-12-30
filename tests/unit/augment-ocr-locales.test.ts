import { afterEach, describe, expect, it, vi } from 'vitest'

describe('localized augment OCR loading', () => {
  afterEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('reserves exact slots, rejects equally close titles, and recovers only a known dropped prefix', async () => {
    vi.doMock('../../src/main/data-loader.ts', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../src/main/data-loader.ts')>(),
      getDataLocale: () => 'zh-CN',
      loadAugmentBaseForOcrLocale: async (locale: string) => ({
        locale, augments: locale !== 'zh-CN' ? [] : [
          { id: 1001, name: '一板一眼' }, { id: 1002, name: '金色甲' }, { id: 1003, name: '金色乙' },
          { id: 1004, name: '速度恶魔' }, { id: 1005, name: 'RISE' },
        ],
      }),
    }))
    const analyzer = await import('../../src/main/image-analyzer.ts')
    try {
      const frame = await analyzer.buildOrderedTitleAugmentResult(
        ['速度恶磨', '金色丙', '板一眼', '速度恶魔'], [], { regions: [{}, {}, {}, {}] }, 'paddleocr', 'zh-CN')
      expect(frame.slotDiagnostics.map(slot => slot.matchedId)).toEqual([null, null, '1001', '1004'])
      expect(frame.augments.map(item => item.detectedSlot)).toEqual([2, 3])
      expect(await analyzer.matchAugmentDatabase('金色甲', 'zh-CN')).toMatchObject([{ id: '1002', confidence: 0.95 }])
      expect(await analyzer.matchAugmentDatabase('速度恶磨', 'zh-CN')).toMatchObject([{ id: '1004', confidence: 0.8 }])
      expect(await analyzer.matchAugmentDatabase('板一言', 'zh-CN')).toEqual([])
      expect(await analyzer.matchAugmentDatabase('rise', 'zh-CN')).toMatchObject([{ id: '1005', name: 'RISE', confidence: 0.95 }])
    } finally {
      await analyzer.shutdownImageAnalyzer()
    }
  })

  it('matches Korean game titles even when the interface is English and other locales are pending', async () => {
    vi.stubEnv('ARAMGG_OCR_LOCALE', '')
    const get = vi.fn(async () => ({ status: 200, data: { locale: 'ko_KR', webLanguage: 'en-US' } }))
    vi.doMock('axios', () => ({ default: { get } }))
    vi.doMock('../../src/main/services/lcu/process-auth-discovery.ts', () => ({
      discoverLcuAuthFromProcess: vi.fn(async () => ['fixture', 1234]),
    }))
    vi.doMock('../../src/main/data-loader.ts', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../src/main/data-loader.ts')>(),
      getDataLocale: () => 'en-US',
      loadAugmentBaseForOcrLocale: async (locale: string) => {
        if (locale === 'en-US') return new Promise(() => {})
        return { locale, augments: [{ id: 1170, name: locale === 'ko-KR' ? '조준경 부착' : '万用瞄准镜' }] }
      },
    }))
    const { matchAugmentDatabase, shutdownImageAnalyzer } = await import('../../src/main/image-analyzer.ts')
    try {
      expect(await matchAugmentDatabase('조준경부착')).toMatchObject([{ id: '1170', name: '조준경 부착' }])
      expect(await matchAugmentDatabase('万用瞄准镜')).toEqual([])
      expect(get).toHaveBeenCalledTimes(1)
    } finally {
      await shutdownImageAnalyzer()
      vi.unstubAllEnvs()
      vi.doUnmock('axios')
    }
  })

  it.each(['en-US', 'ko-KR'] as const)('keeps cross-locale shared titles like RISE matchable for both ko-KR and en-US (loaded from %s first)', async (initialLocale) => {
    vi.stubEnv('ARAMGG_OCR_LOCALE', '')
    const loadLocale = vi.fn(async (locale: string) => ({
      locale,
      dataVersion: `16.24.4-${locale}`,
      augments: [{
        id: 3159,
        name: locale === 'en-US' || locale === 'ko-KR' ? 'RISE' : '崛起',
        rarity: 'kPrismatic',
        iconPath: null,
      }],
    }))

    vi.doMock('../../src/main/data-loader.ts', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../src/main/data-loader.ts')>(),
      getDataLocale: () => initialLocale,
      loadAugmentBaseForOcrLocale: loadLocale,
    }))
    vi.doMock('../../src/main/services/lcu/process-auth-discovery.ts', () => ({
      discoverLcuAuthFromProcess: vi.fn(async () => [null, null]),
    }))

    const { matchAugmentDatabase, shutdownImageAnalyzer } = await import('../../src/main/image-analyzer.ts')
    try {
      await matchAugmentDatabase('RISE', initialLocale)
      // 等待后台语种加载完毕，确保合并后缓存去重不会丢弃任一域。
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(loadLocale).toHaveBeenCalledTimes(5)

      expect(await matchAugmentDatabase('RISE', 'ko-KR')).toMatchObject([
        { id: '3159', name: 'RISE', matchLocale: 'ko-KR' },
      ])
      expect(await matchAugmentDatabase('RISE', 'en-US')).toMatchObject([
        { id: '3159', name: 'RISE', matchLocale: 'en-US' },
      ])
    } finally {
      await shutdownImageAnalyzer()
      vi.unstubAllEnvs()
    }
  })

  it('按 LCU 选择马来西亚中文，同名卡仅在同轮品质明确时匹配并保留槽位', async () => {
    vi.stubEnv('ARAMGG_OCR_LOCALE', '')
    vi.doMock('axios', () => ({ default: { get: async () => ({ status: 200, data: { locale: 'zh_MY' } }) } }))
    vi.doMock('../../src/main/services/lcu/process-auth-discovery.ts', () => ({
      discoverLcuAuthFromProcess: async () => ['fixture', 1234],
    }))
    vi.doMock('../../src/main/data-loader.ts', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../src/main/data-loader.ts')>(),
      getDataLocale: () => 'en-US',
      loadAugmentBaseForOcrLocale: async (locale: string) => ({
        locale, augments: locale !== 'zh-MY' ? [] : [
          { id: 2076, name: '坚定不移', rarity: 'kSilver' },
          { id: 3263, name: '坚定不移', rarity: 'kGold' },
          { id: 10, name: '白银甲', rarity: 'kSilver' },
          { id: 11, name: '白银乙', rarity: 'kSilver' },
          { id: 12, name: '黄金甲', rarity: 'kGold' },
          { id: 13, name: '黄金乙', rarity: 'kGold' },
        ],
      }),
    }))
    const analyzer = await import('../../src/main/image-analyzer.ts')
    const scan = async (left: string, right: string) => {
      const result = await analyzer.buildOrderedTitleAugmentResult(
        [left, '坚定不移', right], [], { regions: [{}, {}, {}] }, 'paddleocr', 'zh-MY')
      return result.slotDiagnostics.map(slot => slot.matchedId)
    }
    try {
      expect(await analyzer.matchAugmentDatabase('白银甲')).toMatchObject([{ matchLocale: 'zh-MY' }])
      expect(await analyzer.matchAugmentDatabase('坚定不移')).toEqual([])
      expect(await scan('白银甲', '白银乙')).toEqual(['10', '2076', '11'])
      expect(await scan('黄金甲', '黄金乙')).toEqual(['12', '3263', '13'])
      expect(await scan('白银甲', '黄金乙')).toEqual(['10', null, '13'])
      expect(await scan('', '黄金乙')).toEqual([null, null, '13'])
    } finally {
      await analyzer.shutdownImageAnalyzer()
      vi.unstubAllEnvs()
      vi.doUnmock('axios')
    }
  })

  it('只在马来西亚中文标题恰好漏读首字时恢复一曲红人，保留原始识别文本和卡位', async () => {
    vi.doMock('../../src/main/data-loader.ts', async (importOriginal) => ({
      ...await importOriginal<typeof import('../../src/main/data-loader.ts')>(),
      getDataLocale: () => 'en-US',
      loadAugmentBaseForOcrLocale: async (locale: string) => ({
        locale, augments: locale !== 'zh-MY' ? [] : [
          { id: 3058, name: '挠痒怪兽' },
          { id: 3060, name: '一曲红人' },
          { id: 3071, name: '铜管轰击' },
        ],
      }),
    }))
    const analyzer = await import('../../src/main/image-analyzer.ts')
    try {
      for (const text of ['一曲红人', '曲红人', '- 曲红人']) {
        const result = await analyzer.buildOrderedTitleAugmentResult(
          ['挠痒怪兽', text, '', '铜管轰击'], [], { regions: [{}, {}, {}, {}] }, 'paddleocr', 'zh-MY')
        expect(result.slotDiagnostics.map(slot => slot.matchedId)).toEqual(['3058', '3060', null, '3071'])
        expect(result.slotDiagnostics[1]).toMatchObject({ text, matchedName: '一曲红人' })
      }
      for (const text of ['红人', '曲红', '曲虹人', '曲红人的技能']) {
        expect(await analyzer.matchAugmentDatabase(text, 'zh-MY')).toEqual([])
      }
      expect(await analyzer.matchAugmentDatabase('曲红人', 'zh-CN')).toEqual([])
    } finally {
      await analyzer.shutdownImageAnalyzer()
    }
  })

  it('does not wait for background locales before matching the current language', async () => {
    const never = new Promise<any>(() => {})
    const loadLocale = vi.fn(async (locale: string) => {
      if (locale !== 'zh-CN') {
        return never
      }

      return {
        locale,
        dataVersion: '16.13.3-zh',
        augments: [{
          id: 1001,
          name: 'Scoped Weapons',
          rarity: 'kGold',
          iconPath: null,
        }],
      }
    })

    vi.doMock('../../src/main/data-loader.ts', () => ({
      DEFAULT_DATA_LOCALE: 'zh-CN',
      SUPPORTED_DATA_LOCALES: [
        { code: 'zh-CN' },
        { code: 'en-US' },
        { code: 'zh-TW' },
        { code: 'ko-KR' },
      ],
      getDataLocale: () => 'zh-CN',
      loadAugmentBaseForOcrLocale: loadLocale,
      tryNormalizeDataLocale: () => null,
    }))
    vi.doMock('../../src/main/services/lcu/process-auth-discovery.ts', () => ({
      discoverLcuAuthFromProcess: vi.fn(async () => [null, null]),
    }))

    const { matchAugmentDatabase, shutdownImageAnalyzer } = await import('../../src/main/image-analyzer.ts')
    try {
      const result = await Promise.race([
        matchAugmentDatabase('Scoped Weapons'),
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error('OCR waited for background locales')), 100)
        }),
      ])

      expect(result).toMatchObject([{ id: '1001', name: 'Scoped Weapons' }])
      expect(loadLocale).toHaveBeenCalledWith('zh-CN')
      expect(loadLocale).toHaveBeenCalledWith('en-US')
      expect(loadLocale).toHaveBeenCalledWith('zh-TW')
      expect(loadLocale).toHaveBeenCalledWith('ko-KR')
    } finally {
      await shutdownImageAnalyzer()
    }
  })
})
