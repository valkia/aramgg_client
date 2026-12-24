import type { SupportedDataLocale } from '../../shared/ipc-contract.ts'
import { liveAdvisorEnUS } from './live-advisor/en-us.ts'
import { liveAdvisorKoKR } from './live-advisor/ko-kr.ts'
import { liveAdvisorZhCN } from './live-advisor/zh-cn.ts'
import { liveAdvisorZhTW } from './live-advisor/zh-tw.ts'

export const liveAdvisorMessages: Record<SupportedDataLocale, Record<string, unknown>> = {
  'zh-CN': liveAdvisorZhCN,
  'zh-MY': liveAdvisorZhCN,
  'en-US': liveAdvisorEnUS,
  'zh-TW': liveAdvisorZhTW,
  'ko-KR': liveAdvisorKoKR,
}
