import type { SupportedDataLocale } from '../../../shared/ipc-contract.ts'

// These strings are written to the League shop, outside the Vue renderer.
const simplified = {
  starter: '出门装', core: '核心装备', full: '六神装', next: '后续出装', situational: '灵活备选',
  win: '胜率', pick: '选取率',
  styles: {
    burn: '灼烧流', tank: '坦克流', crit: '暴击流', lethality: '穿甲流', onhit: '特效流',
    attackspeed: '攻速流', poke: '消耗流', ap: '法强流', ad: '物攻流',
  },
}

export type ItemSetLabels = typeof simplified

export const itemSetLabels: Record<SupportedDataLocale, ItemSetLabels> = {
  'zh-CN': simplified,
  'zh-MY': simplified,
  'zh-TW': {
    starter: '起始裝備', core: '核心裝備', full: '六神裝', next: '後續裝備', situational: '備選裝備',
    win: '勝率', pick: '選取率',
    styles: {
      burn: '灼燒流', tank: '坦克流', crit: '暴擊流', lethality: '致命流', onhit: '命中流',
      attackspeed: '攻速流', poke: '消耗流', ap: '魔攻流', ad: '物攻流',
    },
  },
  'en-US': {
    starter: 'Starter', core: 'Core', full: 'Full build', next: 'Next items', situational: 'Situational',
    win: 'Win', pick: 'Pick',
    styles: {
      burn: 'Burn', tank: 'Tank', crit: 'Crit', lethality: 'Lethality', onhit: 'On-hit',
      attackspeed: 'Attack speed', poke: 'Poke', ap: 'AP', ad: 'AD',
    },
  },
  'ko-KR': {
    starter: '시작 아이템', core: '핵심 아이템', full: '최종 빌드', next: '후반 아이템', situational: '대체 아이템',
    win: '승률', pick: '선택률',
    styles: {
      burn: '지속 피해', tank: '탱커', crit: '치명타', lethality: '물리 관통력', onhit: '적중 시 효과',
      attackspeed: '공격 속도', poke: '포킹', ap: '주문력', ad: '공격력',
    },
  },
}

export function getBuildStyle(tags: string[], labels: ItemSetLabels): string {
  // Only recognized playstyles belong in the title. Prefer a specific style over AP/AD.
  const keys = tags.map(tag => tag.toLowerCase().replace(/[\s_-]/g, ''))
  for (const [key, label] of Object.entries(labels.styles)) {
    if (keys.includes(key)) return label
  }
  return ''
}

export function formatItemSetIndex(index: number): string {
  return '①②③④⑤'[index] ?? String(index + 1)
}
