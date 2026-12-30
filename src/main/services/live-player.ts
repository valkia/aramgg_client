type Player = Record<string, unknown>

function normalize(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
    : ''
}

export function collectPlayerIdentityTokens(player: Player): Set<string> {
  const names = new Set<string>()
  const gameName = player.riotIdGameName || player.gameName || player.summonerName
  const tag = normalize(player.riotIdTagLine || player.tagLine).replace(/^#/, '').trim()
  for (const field of [player.riotId, gameName, player.summonerName, player.displayName, player.internalName]) {
    if (typeof field !== 'string') continue
    const [name, suffix] = normalize(field).split('#').map(part => part.trim())
    if (!name) continue
    names.add(name)
    const line = suffix || (field === gameName ? tag : '')
    if (line) names.add(`${name}#${line}`)
  }
  return names
}

// These identifiers stay local to the match. Only the selected index leaves the resolver.
export function collectIdentityCandidates(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const player = value as Player
  const ids: string[] = []
  for (const [kind, raw] of [['puuid', player.puuid], ['summoner', player.summonerId]]) {
    const id = normalize(raw)
    if (id && id !== '0') ids.push(`${kind}:${id}`)
  }
  for (const token of collectPlayerIdentityTokens(player)) {
    ids.push((token.includes('#') ? 'riot:' : 'name:') + token)
  }
  return ids
}

export function matchIdentity(candidate: string[], known: string[]): number {
  for (const prefix of ['puuid:', 'summoner:', 'riot:']) {
    const id = candidate.find(item => item.startsWith(prefix))
    if (id && known.some(item => item.startsWith(prefix))) return known.includes(id) ? 2 : -1
  }
  return candidate.some(id => known.includes(id)) ? 1 : 0
}

export function resolveLivePlayer(
  players: Player[],
  active: Player,
  options: { summoner?: Player | null; fallback?: (player: Player) => boolean } = {},
) {
  const known = collectIdentityCandidates(active)
  if (options.summoner) {
    const account = collectIdentityCandidates({ ...options.summoner, displayName: options.summoner.displayName || options.summoner.name })
    if (matchIdentity(account, known) >= 0) known.push(...account)
  }
  const scores = players.map(player => matchIdentity(collectIdentityCandidates(player), known))
  const best = Math.max(0, ...scores)
  if (best > 0) {
    const index = scores.indexOf(best)
    // A bare name is safe only if it identifies a single player on either team.
    if (index === scores.lastIndexOf(best)) return { index, matchedBy: 'identity' as const }
  } else if (options.fallback) {
    const fallback = options.fallback
    const matches = players.map((player, i) => scores[i] === 0 && fallback(player))
    const index = matches.indexOf(true)
    if (index >= 0 && index === matches.lastIndexOf(true)) return { index, matchedBy: 'fallback-champion' as const }
  }
  return { index: -1, matchedBy: 'none' as const }
}
