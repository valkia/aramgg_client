import type { SupportedDataLocale } from '../../shared/ipc-contract.ts'
import { liveAdvisorEnUS } from './live-advisor/en-us.ts'
import { liveAdvisorKoKR } from './live-advisor/ko-kr.ts'
import { liveAdvisorZhCN } from './live-advisor/zh-cn.ts'
import { liveAdvisorZhTW } from './live-advisor/zh-tw.ts'

export const liveAdvisorMessages: Record<SupportedDataLocale, Record<string, unknown>> = {
  'zh-CN': liveAdvisorZhCN,
  'zh-MY': {
    ...liveAdvisorZhCN,
    whenShown: '选卡或阵亡时自动分析。选中命定武器后额外推荐一次出装。每次成功消耗 3 点，可在英雄攻略的「实时决策」查看详情。',
    privacyNote: '配置 Key 后，阵亡、出现待选增幅装置或选中命定武器时自动分析。每次成功消耗 3 点，仅发送匿名英雄、装备、增幅装置 ID 和对局数据。',
    triggers: { ...liveAdvisorZhCN.triggers, destiny: '选中命定武器' },
  },
  'en-US': liveAdvisorEnUS,
  'zh-TW': liveAdvisorZhTW,
  'ko-KR': liveAdvisorKoKR,
}
