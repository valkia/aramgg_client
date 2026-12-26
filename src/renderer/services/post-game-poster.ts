import type { SupportedDataLocale } from '../../shared/ipc-contract.ts'
import { championVoiceLine } from '../i18n/year-in-review-lines.ts'

type Translate = (key: string, values?: Record<string, string | number>) => string

export interface PostGamePoster {
  status?: string
  result?: string
  gameMode?: string
  queueName?: string
  durationSeconds?: number | null
  summonerName?: string
  stats?: {
    kills?: unknown
    deaths?: unknown
    assists?: unknown
    kda?: number | null
    damageDealtToChampions?: number | null
    damageTaken?: number | null
    goldEarned?: number | null
  }
  champion?: {
    id?: string | number | null
    name?: string
    title?: string
    nameEN?: string
    imageDataUrl?: string | null
  }
  augments?: { name?: string; rarity?: string; imageDataUrl?: string | null }[]
  items?: { id: number; name: string; imageDataUrl?: string | null }[]
}

function championName(poster: PostGamePoster, locale: SupportedDataLocale, t: Translate) {
  const name = poster.champion?.name?.trim()
  const title = poster.champion?.title?.trim()
  if (!name) return title || t('postGame.championFallback')
  if (!title || title.includes(name) || name.includes(title)) return name
  return locale === 'en-US' ? name + ', ' + title : title + ' ' + name
}

function duration(value?: number | null) {
  if (!value || !Number.isFinite(value) || value < 0) return ''
  const seconds = Math.floor(value)
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
}

export function postGameContent(poster: PostGamePoster, locale: SupportedDataLocale, t: Translate, showName: boolean) {
  const stats = poster.stats ?? {}
  const number = new Intl.NumberFormat(locale)
  const amount = (value?: number | null) => value != null && Number.isFinite(value) ? number.format(value) : '—'
  const result = poster.result === 'victory' || poster.result === 'defeat' ? poster.result : 'result'
  const id = Number(poster.champion?.id) || 0
  const champion = championName(poster, locale, t)
  const name = showName ? poster.summonerName?.trim() || '' : ''
  const voice = championVoiceLine(id, locale)
  const picks = Array.isArray(poster.augments) ? poster.augments : []
  // Older match snapshots can contain a generated name such as "海克斯 1082".
  // Filter once so missing metadata never shifts a later icon onto the wrong label.
  const visible = picks.flatMap(pick => {
    const name = pick?.name?.trim()
    if (!name || /^(?:未知海克斯|(?:海克斯|Augment)\s*#?\s*\d+|#?\d+)$/i.test(name)) return []
    return [{ name, image: pick.imageDataUrl }]
  }).slice(0, 6)
  const items = Array.isArray(poster.items) ? poster.items.filter(item => item?.name?.trim()).slice(0, 6) : []
  const mode = (poster.gameMode || poster.queueName || 'ARAM').toUpperCase()
  const mayhem = mode === 'KIWI' || mode === 'ARAM_MAYHEM' || (mode === 'ARAM' && picks.length > 0)
  return {
    kind: 'postGame' as const,
    heading: mayhem ? t('yearInReview.mode') : poster.queueName || mode,
    page: duration(poster.durationSeconds),
    category: t('postGame.' + result),
    badge: [name, champion].filter(Boolean).join('  ·  '),
    champion, name, portraits: [id],
    title: [stats.kills, stats.deaths, stats.assists].join('/'),
    line: voice ? t('yearInReview.voiceLine', { line: voice }) : '',
    augments: visible.map(pick => pick.name),
    augmentIcons: visible.map(pick => pick.image),
    items: items.map(item => item.name),
    itemIcons: items.map(item => item.imageDataUrl),
    metrics: [
      [t('postGame.damage'), amount(stats.damageDealtToChampions)],
      [t('postGame.damageTaken'), amount(stats.damageTaken)],
      [t('postGame.gold'), amount(stats.goldEarned)],
      ['KDA', stats.kda != null && Number.isFinite(stats.kda) ? stats.kda.toFixed(2) : '—'],
    ],
  }
}

export type PostGameContent = ReturnType<typeof postGameContent>
