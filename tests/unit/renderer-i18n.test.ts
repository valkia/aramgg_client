import { afterEach, describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import {
  DEFAULT_APP_LOCALE,
  normalizeAppLocale,
  setAppLocale,
  SUPPORTED_APP_LOCALES,
  translate,
} from '../../src/renderer/i18n/index.ts'
import { messages } from '../../src/renderer/i18n/messages.ts'
import { mapClientLocaleToApiLocale } from '../../src/shared/api-locale.ts'
import {
  formatAugmentWinRate,
  formatDataSource,
  getLocalizedText,
} from '../../src/renderer/service/overlay-formatters.ts'

function collectLeafKeys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') {
    return [prefix]
  }

  return Object.entries(value)
    .flatMap(([key, child]) => collectLeafKeys(child, prefix ? `${prefix}.${key}` : key))
    .sort()
}

afterEach(() => {
  setAppLocale(DEFAULT_APP_LOCALE)
})

describe('renderer i18n', () => {
  it('keeps the locale contract aligned with client data locales', () => {
    expect(SUPPORTED_APP_LOCALES).toEqual(['zh-CN', 'en-US', 'zh-TW', 'ko-KR', 'zh-MY'])
    expect(normalizeAppLocale('en-GB')).toBe('en-US')
    expect(normalizeAppLocale('zh-Hant')).toBe('zh-TW')
    expect(normalizeAppLocale('ko_KR')).toBe('ko-KR')
    expect(normalizeAppLocale('zh_MY')).toBe('zh-MY')
    expect(normalizeAppLocale('zh-Hans-MY')).toBe('zh-MY')
    expect(normalizeAppLocale('ko')).toBe('ko-KR')
    expect(normalizeAppLocale('ko-US')).toBe('ko-KR')
    expect(normalizeAppLocale('ko-Kore-KR')).toBe('ko-KR')
    expect(normalizeAppLocale('kok')).toBe(DEFAULT_APP_LOCALE)
    expect(SUPPORTED_APP_LOCALES.map(mapClientLocaleToApiLocale)).toEqual(['zh-CN', 'en', 'zh-TW', 'ko', 'zh-MY'])
    expect(normalizeAppLocale('unsupported')).toBe(DEFAULT_APP_LOCALE)
  })

  it('keeps every locale message tree structurally complete', () => {
    const expectedKeys = collectLeafKeys(messages['zh-CN'])

    expect(collectLeafKeys(messages['en-US'])).toEqual(expectedKeys)
    expect(collectLeafKeys(messages['zh-TW'])).toEqual(expectedKeys)
    expect(collectLeafKeys(messages['ko-KR'])).toEqual(expectedKeys)
    expect(collectLeafKeys(messages['zh-MY'])).toEqual(expectedKeys)
    for (const key of expectedKeys) {
      const leaf = (tree: unknown) => key.split('.').reduce((node: any, part) => node[part], tree)
      // The same parameter can appear in multiple plural forms.
      const placeholders = (text: string) => new Set(text.match(/\{[^}]+\}/g) ?? [])
      const expected = placeholders(String(leaf(messages['en-US'])))
      const locales = key.startsWith('yearInReview.') ? SUPPORTED_APP_LOCALES : ['ko-KR'] as const
      for (const locale of locales) {
        const text = String(leaf(messages[locale]))
        expect(text.trim(), locale + ' ' + key).not.toBe('')
        expect(placeholders(text), locale + ' ' + key).toEqual(expected)
      }
    }
  })

  it('switches interface text and data-derived labels together', () => {
    const localizedValue = {
      zh_CN: '中文说明',
      en_US: 'English description',
      zh_TW: '繁體說明',
      ko_KR: '한국어 설명',
    }

    setAppLocale('en-US')
    expect(translate('display.appLanguage')).toBe('Interface and data language')
    expect(formatAugmentWinRate(null)).toBe('Insufficient games')
    expect(formatDataSource('remote')).toBe('Remote data')
    expect(getLocalizedText(localizedValue)).toBe('English description')

    setAppLocale('zh-TW')
    expect(translate('display.appLanguage')).toBe('介面與資料語言')
    expect(formatAugmentWinRate(null)).toBe('場次不足')
    expect(formatDataSource('remote')).toBe('遠端資料')
    expect(getLocalizedText(localizedValue)).toBe('繁體說明')

    setAppLocale('ko-KR')
    expect(translate('display.appLanguage')).toBe('화면 및 데이터 언어')
    expect(formatAugmentWinRate(null)).toBe('표본 부족')
    expect(formatDataSource('remote')).toBe('원격 데이터')
    expect(getLocalizedText(localizedValue)).toBe('한국어 설명')
    expect(getLocalizedText({ ko_kr: '장화', zh_CN: '鞋子' })).toBe('장화')
  })

  it('does not keep locale loading blocked on the remote version refresh', async () => {
    const source = await readFile(
      new URL('../../src/renderer/components/Display.vue', import.meta.url),
      'utf8',
    )
    const changeLocaleBlock = source.slice(
      source.indexOf('const changeLocale = async'),
      source.indexOf('const setManualPathStatus'),
    )

    expect(changeLocaleBlock).not.toContain('await loadVersionInfo()')
    expect(changeLocaleBlock).toContain("trackAnalyticsEvent('language_switch'")
    expect(changeLocaleBlock).toContain("trackAnalyticsEvent('language_switch_failure'")
    expect(source).not.toContain('cursor: wait')
    expect(source).toContain('class="locale-loading-icon"')
  })
})
