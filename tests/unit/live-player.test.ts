import { describe, expect, it } from 'vitest'
import { resolveLivePlayer } from '../../src/main/services/live-player.ts'
import { buildSnapshotFromLiveClientData, readLiveAdvisorPlayer } from '../../src/main/services/live-advisor/live-snapshot.ts'

const roster = [{ championId: 81 }, { championId: 22 }]
const players = [
  { riotId: '同名#OTHER', summonerName: '同名', championId: 22, team: 'CHAOS', isDead: true, items: [{ itemID: 6672 }] },
  { riotIdGameName: '同名', riotIdTagLine: 'ME', championId: 81, team: 'ORDER', isDead: false, items: [{ itemID: 3042 }] },
]
const live = (activePlayer: object) => ({ activePlayer, allPlayers: players, gameData: { gameMode: 'KIWI', gameTime: 77 } })

describe('local player resolution across match surfaces', () => {
  it('prefers the complete Riot ID over a name shared with the first enemy', () => {
    const allGameData = live({ riotId: ' 同名 # me ', summonerName: '同名' })
    expect(readLiveAdvisorPlayer(allGameData)).toMatchObject({ isDead: false, itemIds: [3042] })
    const snapshot = buildSnapshotFromLiveClientData({ allGameData, locale: 'zh-CN', roster })
    expect(snapshot?.request).toMatchObject({ myChampion: 81, myItems: [3042], enemyChampions: [22], enemyKeyItems: [6672] })
    expect(JSON.stringify(snapshot)).not.toMatch(/同名|OTHER|# me/)
    expect(resolveLivePlayer(players, {}, { summoner: { gameName: '同名', tagLine: '#ME' } }).index).toBe(1)
  })

  it.each([{ summonerName: '同名' }, { riotId: '同名#THIRD' }])('skips ambiguous and conflicting records even with a fallback', active => {
    const allGameData = live(active)
    expect(readLiveAdvisorPlayer(allGameData)).toBeNull()
    expect(buildSnapshotFromLiveClientData({ allGameData, locale: 'zh-CN', roster, fallbackChampionId: 22 })).toBeNull()
  })

  it('preserves accented names and tag boundaries, and allows only a unique fallback', () => {
    expect(resolveLivePlayer([{ riotId: 'A#BC' }, { riotId: 'AB#C' }], { riotId: 'AB#C' }).index).toBe(1)
    expect(resolveLivePlayer([{ riotId: 'Zoë#1' }, { riotId: 'Zoé#2' }], { summonerName: 'Zoe\u0301' }).index).toBe(1)
    expect(resolveLivePlayer(players, {}, { fallback: player => player.championId === 81 })).toEqual({ index: 1, matchedBy: 'fallback-champion' })
    expect(resolveLivePlayer(players, {}, { fallback: () => true }).index).toBe(-1)
    expect(resolveLivePlayer([{ puuid: 'other', summonerName: 'Name' }], { puuid: 'mine', summonerName: 'Name' }).index).toBe(-1)
  })
})
