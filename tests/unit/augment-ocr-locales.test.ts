import { afterEach, describe, expect, it, vi } from 'vitest'

describe('localized augment OCR loading', () => {
  afterEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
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
