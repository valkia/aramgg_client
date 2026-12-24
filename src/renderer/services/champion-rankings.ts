import { ref } from 'vue'
import PinyinMatch from 'pinyin-match'
import { getChampionNicknames } from './champion-nicknames.ts'
import type { ChampionRankingEntry } from '../../shared/ipc-contract.ts'

export type ChampionSortKey = 'tier' | 'winRate' | 'pickRate'
export type ChampionSortDirection = 'ascending' | 'descending'

export const championNameRegistry = ref<Record<number, string>>({})

export function publishChampionNames(rows: ChampionRankingEntry[]): void {
  const next: Record<number, string> = {}
  for (const row of rows) {
    if (row.championId && (row.name || row.alias)) {
      next[row.championId] = row.name || row.alias
    }
  }
  championNameRegistry.value = next
}

const searchText = (value: string): string => value.normalize('NFKC').toLocaleLowerCase().trim()

// 主站 src/data/champion-nicknames.ts 的离线副本之外，补充繁体输入和悟空的英文名。
const extraNames: Record<number, string> = {
  11: '劍聖', 12: '牛頭', 17: '提百萬', 21: '女槍', 23: '蠻王 蠻子', 27: '煉金',
  31: '大蟲子', 33: '龍龜', 34: '冰鳥 鳳凰', 38: '卡薩', 40: '風女', 41: '船長 海盜',
  42: '飛機', 44: '寶石', 50: '烏鴉', 53: '機器人', 54: '石頭人', 56: '夢魘',
  57: '大樹', 58: '鱷魚', 61: '發條', 62: 'Wukong 大聖 大圣', 72: '蠍子', 74: '大頭',
  75: '狗頭', 82: '鐵男 金屬', 86: '大寶劍 草叢倫', 99: '光輝', 102: '龍女', 104: '男槍',
  105: '小魚人', 107: '獅子狗', 113: '豬妹 豬女', 114: '劍姬', 115: '炸彈人',
  120: '人馬', 122: '諾手', 136: '龍王 太空龍', 157: '快樂風男', 164: '青鋼影',
  234: '破敗王', 236: '奧巴馬', 266: '劍魔', 350: '貓咪', 420: '觸手媽', 421: '挖掘機',
}

export function filterChampionRankings(rows: ChampionRankingEntry[], keyword: string, locale = 'zh-CN'): ChampionRankingEntry[] {
  const terms = searchText(keyword).split(/\s+/).filter(Boolean)
  if (!terms.length) return rows
  const chinese = locale.startsWith('zh')
  return rows.filter((row) => {
    const nicknames = getChampionNicknames(String(row.championId))
    const names = [row.name, row.title, ...(row.searchAliases ?? []), ...nicknames]
    const haystack = searchText([...names, row.alias, row.championId, extraNames[row.championId]].join(' '))
    return terms.every((term) => {
      if (haystack.includes(term)) return true
      if (!chinese) return false
      // 与主站英雄榜一致，短拼音只搜索昵称，避免单个字母匹配大量称号。
      const targets = term.length >= 3 ? names : nicknames
      return targets.length > 0 && Boolean(PinyinMatch.match(targets.join(' '), term))
    })
  })
}

export function sortChampionRankings(
  rows: ChampionRankingEntry[], key: ChampionSortKey, direction: ChampionSortDirection
): ChampionRankingEntry[] {
  return [...rows].sort((left, right) => {
    const a = left[key]
    const b = right[key]
    if (a === null && b !== null) return 1
    if (a !== null && b === null) return -1
    const compared = a !== null && b !== null ? a - b : 0
    return (direction === 'ascending' ? compared : -compared) || left.championId - right.championId
  })
}
