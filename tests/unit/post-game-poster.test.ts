import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { messages, type AppLocale } from '../../src/renderer/i18n/messages.ts'
import { postGameContent, type PostGamePoster } from '../../src/renderer/services/post-game-poster.ts'

function card(input: PostGamePoster, locale: AppLocale = 'zh-CN', showName = false) {
  const { t } = createI18n({ legacy: false, locale, messages }).global
  return postGameContent(input, locale, t, showName)
}

describe('post-game poster', () => {
  it('keeps named picks and their icons aligned without displaying rarity or padding', () => {
    const poster = card({ augments: [
      { name: '珠光护手', rarity: 'kPrismatic', imageDataUrl: 'first' },
      { name: '海克斯 #1082', imageDataUrl: 'unknown' },
      { name: '  ' }, { name: '未知海克斯' }, { name: '海克斯 9999' },
      { name: ' 残暴之力 ', rarity: 'kSilver', imageDataUrl: 'last' },
    ] })
    expect(poster.augments).toEqual(['珠光护手', '残暴之力'])
    expect(poster.augmentIcons).toEqual(['first', 'last'])
    expect(JSON.stringify(poster)).not.toMatch(/棱彩|白银|kPrismatic|kSilver/)
  })

  it('keeps each equipped copy and preserves the position of an unavailable item icon', () => {
    const sword = { id: 1036, name: '长剑', imageDataUrl: 'sword' }
    const poster = card({ items: [
      sword, { id: 0, name: '' }, { id: 3006, name: '狂战士胫甲', imageDataUrl: null }, sword,
    ] })
    expect(poster.items).toEqual(['长剑', '狂战士胫甲', '长剑'])
    expect(poster.itemIcons).toEqual(['sword', null, 'sword'])
    expect(card({}).items).toEqual([])
  })

  it('distinguishes missing stats from zero and keeps non-Mayhem queues intact', () => {
    const poster = card({
      queueName: 'ARAM', result: 'defeat', durationSeconds: 599.8,
      stats: { kills: 0, deaths: 5, assists: 0, damageDealtToChampions: 0, damageTaken: null, goldEarned: 13450, kda: 0 },
    })
    expect(poster).toMatchObject({ heading: 'ARAM', page: '09:59', title: '0/5/0', category: '惜败', augments: [], line: '' })
    expect(poster.metrics.map(([, value]) => value)).toEqual(['0', '—', '13,450', '0.00'])
  })

  it.each(Object.keys(messages) as AppLocale[])('localizes %s and only includes the nickname on request', locale => {
    const game = {
      gameMode: 'KIWI', result: 'victory', summonerName: 'PrivatePlayer',
      champion: { id: 222, name: 'Jinx', title: 'Jinx' }, stats: { kills: 16, deaths: 3, assists: 17 },
    }
    const poster = card(game, locale)
    expect(poster.heading).toBe(messages[locale].yearInReview.mode)
    expect(poster.category).toBe(messages[locale].postGame.victory)
    expect(poster.badge).toBe('Jinx')
    // The TW and MY clients use the English champion voice pack.
    expect(poster.line).toContain(locale === 'zh-CN' ? '笑一下' : locale === 'ko-KR' ? '웃어봐' : 'Smile')
    expect(JSON.stringify(poster)).not.toContain(game.summonerName)
    expect(card(game, locale, true).badge).toContain(game.summonerName)
  })
})
