import type { SupportedDataLocale } from './ipc-contract.ts'

export const API_LOCALES = {
  'zh-CN': 'zh-CN',
  'zh-TW': 'zh-TW',
  'zh-MY': 'zh-MY',
  'en-US': 'en',
  'ko-KR': 'ko',
} as const satisfies Record<SupportedDataLocale, string>

export function mapClientLocaleToApiLocale(locale: string) {
  return Object.hasOwn(API_LOCALES, locale) ? API_LOCALES[locale as SupportedDataLocale] : 'zh-CN'
}
