import { describe, expect, it, vi } from 'vitest'
import axios from 'axios'
import { buildChampionLookup, resolveChampionEntry, collectPlayerIdentityTokens } from '../../src/main/services/live-advisor/helpers/snapshot-helpers.ts'
import {
  LiveAdvisorApiKeyStore,
  maskApiKey,
  validateApiKeyFormat,
  type KeyValueStoreAdapter,
  type SafeStorageAdapter,
} from '../../src/main/services/live-advisor/api-key-store.ts'
import {
  buildFallbackMatchSnapshot,
  buildSnapshotFromLiveClientData,
  type RosterChampionEntry,
} from '../../src/main/services/live-advisor/live-snapshot.ts'
import {
  checkAdvisorCredits,
  extractAdvisorQuotaHeaders,
  mapClientLocaleToApiLocale,
  requestLiveMatchAdvice,
} from '../../src/main/services/live-advisor/advisor-client.ts'

function makeMemoryStore(): KeyValueStoreAdapter & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: (key) => data.get(key),
    set: (key, value) => { data.set(key, value) },
    delete: (key) => { data.delete(key) },
  }
}

function makeFakeSafeStorage(available = true): SafeStorageAdapter {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
    decryptString: (buf) => {
      const text = buf.toString('utf8')
      if (!text.startsWith('enc:')) throw new Error('bad cipher')
      return text.slice(4)
    },
  }
}

const SAMPLE_ROSTER: RosterChampionEntry[] = [
  { championId: 81, alias: 'Ezreal', name: '伊泽瑞尔' },
  { championId: 54, alias: 'Malphite', name: '墨菲特' },
  { championId: 16, alias: 'Soraka', name: '索拉卡' },
  { championId: 266, alias: 'Aatrox', name: '亚托克斯' },
  { championId: 36, alias: 'DrMundo', name: '蒙多医生' },
  { championId: 99, alias: 'Lux', name: '拉克丝' },
  { championId: 51, alias: 'Caitlyn', name: '凯特琳' },
]

describe('LiveAdvisorApiKeyStore', () => {
  it('未配置或已清除 Key 时不探测系统钥匙串，读取加密状态时只探测一次', () => {
    const store = makeMemoryStore()
    const safeStorage = makeFakeSafeStorage()
    const probe = vi.spyOn(safeStorage, 'isEncryptionAvailable')
    const keyStore = new LiveAdvisorApiKeyStore({ store, safeStorage, apiOrigin: 'https://data.dtodo.cn' })
    expect(keyStore.getStatus()).toMatchObject({ configured: false, encryptionAvailable: null })
    expect(keyStore.readPlainKey()).toBeNull()
    expect(probe).not.toHaveBeenCalled()

    expect(keyStore.saveKey('hx_live_secret_token_987654').ok).toBe(true)
    probe.mockClear()
    expect(keyStore.getStatus()).toMatchObject({ configured: true, encryptionAvailable: true })
    expect(probe).toHaveBeenCalledTimes(1)
    probe.mockClear()
    expect(keyStore.clearKey().configured).toBe(false)
    expect(keyStore.getStatus().configured).toBe(false)
    expect(probe).not.toHaveBeenCalled()
  })

  it('validates format and masks personal keys safely', () => {
    expect(validateApiKeyFormat('hx_live_abcdefgh12345678')).toBe('hx_live_abcdefgh12345678')
    expect(validateApiKeyFormat('  hx_live_abcdefgh12345678  ')).toBe('hx_live_abcdefgh12345678')
    expect(validateApiKeyFormat('sk_invalid')).toBeNull()
    expect(validateApiKeyFormat('hx_live_short')).toBeNull()
    expect(validateApiKeyFormat('hx_live_has space 123456')).toBeNull()
    expect(maskApiKey('hx_live_abcdefgh12345678')).toBe('hx_live_****5678')
  })

  it('encrypts with safeStorage when available and never exposes plaintext in status', () => {
    const store = makeMemoryStore()
    const keyStore = new LiveAdvisorApiKeyStore({
      store,
      safeStorage: makeFakeSafeStorage(true),
      apiOrigin: 'https://data.dtodo.cn',
    })

    const saved = keyStore.saveKey('hx_live_secret_token_987654')
    expect(saved.ok).toBe(true)
    if (saved.ok) {
      expect(saved.status.configured).toBe(true)
      expect(saved.status.storageMode).toBe('safeStorage')
      expect(saved.status.maskedKey).toBe('hx_live_****7654')
    }
    const rawStored = JSON.stringify(store.data.get('liveAdvisor.apiKeyRecord'))
    expect(rawStored).not.toContain('hx_live_secret_token_987654')
    expect(keyStore.readPlainKey()).toBe('hx_live_secret_token_987654')

    const cleared = keyStore.clearKey()
    expect(cleared.configured).toBe(false)
    expect(keyStore.readPlainKey()).toBeNull()
  })

  it('falls back gracefully when OS safeStorage is unavailable', () => {
    const store = makeMemoryStore()
    const keyStore = new LiveAdvisorApiKeyStore({
      store,
      safeStorage: makeFakeSafeStorage(false),
      apiOrigin: 'https://data.dtodo.cn',
    })
    const saved = keyStore.saveKey('hx_live_fallback_token_112233')
    expect(saved.ok).toBe(true)
    if (saved.ok) {
      expect(saved.status.storageMode).toBe('plain-fallback')
      expect(saved.status.maskedKey).toBe('hx_live_****2233')
    }
    expect(keyStore.readPlainKey()).toBe('hx_live_fallback_token_112233')
  })
})

describe('buildSnapshotFromLiveClientData', () => {
  it('matches Korean champion and player names without collapsing distinct Hangul prefixes', () => {
    const roster = buildChampionLookup([{ championId: 4, nameCN: '트위스티드 페이트' }])
    expect(resolveChampionEntry({ championName: '트위스티드페이트' }, roster)?.championId).toBe(4)
    expect(collectPlayerIdentityTokens({ summonerName: '아리1' })).toContain('아리1')
    expect(collectPlayerIdentityTokens({ summonerName: '가렌1' })).not.toContain('아리1')
  })

  it('extracts anonymous champion/item/gold/augment payload and strips player identifiers', () => {
    const allGameData = {
      activePlayer: {
        riotId: 'MySecretPlayer#CN1',
        summonerName: 'MySecretPlayer',
        currentGold: 1845.7,
      },
      gameData: { gameTime: 485.2 },
      allPlayers: [
        {
          riotId: 'MySecretPlayer#CN1',
          team: 'ORDER',
          rawChampionName: 'game_character_displayname_Ezreal',
          championName: '伊泽瑞尔',
          scores: { kills: 7 },
          items: [{ itemID: 3042 }, { itemID: 3158 }, { itemID: 3042 }],
        },
        {
          riotId: 'AllyOne#CN1',
          team: 'ORDER',
          rawChampionName: 'game_character_displayname_Malphite',
          scores: { kills: 5 },
          items: [{ itemID: 3118 }],
        },
        {
          riotId: 'EnemyOne#CN1',
          team: 'CHAOS',
          rawChampionName: 'game_character_displayname_Soraka',
          scores: { kills: 1 },
          items: [{ itemID: 3075 }, { itemID: 2052 }, { itemID: 3340 }],
        },
        {
          riotId: 'EnemyTwo#CN1',
          team: 'CHAOS',
          rawChampionName: 'game_character_displayname_Aatrox',
          scores: { kills: 3 },
          items: [{ itemID: 3065 }, { itemID: 3075 }],
        },
      ],
    }

    const snapshot = buildSnapshotFromLiveClientData({
      allGameData,
      roster: SAMPLE_ROSTER.map(champion => ({ ...champion, championId: String(champion.championId) })),
      fallbackChampionId: 81,
      augmentState: {
        myAugments: [1390, 3051, 2062, 1048, 3075],
        candidateAugments: [3048, 1001, 1133, 1373],
      },
      locale: 'zh-CN',
      now: 1700000000000,
    })

    expect(snapshot).not.toBeNull()
    expect(snapshot!.source).toBe('live-client')
    expect(snapshot!.request).toEqual({
      myChampion: 81,
      allyChampions: [54],
      enemyChampions: [16, 266],
      myAugments: [1390, 3051, 2062, 1048, 3075],
      candidateAugments: [3048, 1001, 1133, 1373],
      myItems: [3042, 3158],
      enemyKeyItems: [3075, 3065],
      gold: 1845,
      gameState: {
        gameTimeSeconds: 485,
        phase: 'mid',
        advantage: 'ahead',
        killsDiff: 8,
      },
    })
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain('MySecretPlayer')
    expect(serialized).not.toContain('EnemyOne')
    expect(serialized).not.toContain('CN1')
  })

  it('builds a sample fallback snapshot when no match is active', () => {
    const sample = buildFallbackMatchSnapshot({
      championId: 81,
      source: 'sample',
      roster: SAMPLE_ROSTER,
      locale: 'en-US',
      useSampleEnemies: true,
      augmentState: { myAugments: [1390, 3051, 2062, 1048, 3075], candidateAugments: [] },
    })
    expect(sample.request.myChampion).toBe(81)
    expect(sample.request.enemyChampions?.length).toBe(5)
    expect(sample.summary.myChampionName).toBe('伊泽瑞尔')
    expect(sample.summary.myAugmentCount).toBe(5)
    expect(sample.request.myAugments).toEqual([1390, 3051, 2062, 1048, 3075])
  })
})

describe('advisor-client', () => {
  it('刷新额度只发送鉴权 HEAD，合并每日和永久额度，拒绝不明或重定向响应', async () => {
    const headers = { 'x-credits-cost': '0', 'x-credits-remaining': '2', 'x-credits-bonus-remaining': '1' }
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { headers }))
      .mockResolvedValueOnce(new Response(null, { headers: { ...headers, 'x-credits-bonus-remaining': '0' } }))
      .mockResolvedValueOnce(new Response(null, { headers: { 'x-credits-remaining': '5' } }))
      .mockResolvedValueOnce(new Response(null, { status: 302, headers }))
    const params = { apiOrigin: 'https://data.dtodo.cn', apiKey: 'test', locale: 'en-US' as const, fetchImpl }
    expect(await checkAdvisorCredits(params)).toBe(true)
    expect(await checkAdvisorCredits(params)).toBe(false)
    expect(await checkAdvisorCredits(params)).toBeNull()
    expect(await checkAdvisorCredits(params)).toBeNull()
    expect(fetchImpl).toHaveBeenCalledTimes(4)
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(url).toBe('https://data.dtodo.cn/api/v1/en/champions.json')
      expect(new Headers(init?.headers).get('x-aramgg-client-version')).toMatch(/^\d+\.\d+\.\d+$/)
      expect(init).toMatchObject({ method: 'HEAD', redirect: 'error', headers: { authorization: 'Bearer test' } })
      expect(init?.body).toBeUndefined()
    }
  })
  it('uses the workspace proxy for HTTPS and bypasses it for local HTTP', async () => {
    const snapshot = buildFallbackMatchSnapshot({
      championId: 81, source: 'sample', roster: SAMPLE_ROSTER, locale: 'zh-CN',
    })
    const params = {
      apiKey: 'hx_live_test_key_123456', locale: 'zh-CN' as const, requestBody: snapshot.request, snapshot,
    }
    vi.stubEnv('ARAMGG_LIVE_ADVISOR_PROXY_URL', 'http://127.0.0.1:7897')
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ status: 401, data: {}, headers: {} })
    try {
      const remote = await requestLiveMatchAdvice({ ...params, apiOrigin: 'https://data.dtodo.cn' })
      const local = await requestLiveMatchAdvice({ ...params, apiOrigin: 'http://127.0.0.1:8788' })
      expect(remote.transport).toBe('configured-proxy')
      expect(local.transport).toBe('direct')
      expect(post.mock.calls.map(([, , options]) => options?.proxy)).toEqual([
        { protocol: 'http:', host: '127.0.0.1', port: 7897 }, false,
      ])
    } finally {
      post.mockRestore()
      vi.unstubAllEnvs()
    }
  })

  it('uses the proxy-aware HTTP transport for analysis and does not follow redirects', async () => {
    const snapshot = buildFallbackMatchSnapshot({
      championId: 81, source: 'sample', roster: SAMPLE_ROSTER, locale: 'zh-CN',
    })
    const post = vi.spyOn(axios, 'post').mockResolvedValue({
      status: 302, data: '', headers: { location: 'https://other.example/advise' },
    })
    try {
      const result = await requestLiveMatchAdvice({
        apiOrigin: 'https://data.dtodo.cn', apiKey: 'hx_live_test_key_123456', locale: 'zh-CN',
        requestBody: snapshot.request, snapshot,
      })

      expect(result).toMatchObject({ success: false, httpStatus: 302 })
      expect(post).toHaveBeenCalledExactlyOnceWith(
        'https://data.dtodo.cn/api/v1/zh-CN/advise', JSON.stringify(snapshot.request),
        expect.objectContaining({ maxRedirects: 0, headers: expect.objectContaining({ authorization: 'Bearer hx_live_test_key_123456' }) }),
      )
    } finally {
      post.mockRestore()
    }
  })

  it('reports a timed-out request and performs no automatic retry', async () => {
    const snapshot = buildFallbackMatchSnapshot({
      championId: 81, source: 'sample', roster: SAMPLE_ROSTER, locale: 'zh-CN',
    })
    const fetchImpl = vi.fn<typeof globalThis.fetch>((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
    }))

    const result = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn', apiKey: 'hx_live_test_key_123456', locale: 'zh-CN',
      requestBody: snapshot.request, snapshot, fetchImpl, timeoutMs: 10,
    })

    expect(result).toMatchObject({ success: false, errorCode: 'request_timeout', error: 'Request timed out after 10ms' })
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  it('accepts an analysis response that takes more than 20 seconds', async () => {
    const snapshot = buildFallbackMatchSnapshot({
      championId: 119, source: 'sample', roster: SAMPLE_ROSTER, locale: 'zh-CN',
    })
    vi.useFakeTimers()
    try {
      const fetchImpl = vi.fn<typeof globalThis.fetch>(() => new Promise(resolve => {
        setTimeout(() => resolve(Response.json({ champion: { id: 119 } })), 27_234)
      }))
      const pending = requestLiveMatchAdvice({
        apiOrigin: 'https://data.dtodo.cn', apiKey: 'hx_live_test_key_123456', locale: 'zh-CN',
        requestBody: snapshot.request, snapshot, fetchImpl,
      })

      await vi.advanceTimersByTimeAsync(27_234)
      expect(await pending).toMatchObject({ success: true, httpStatus: 200, data: { champion: { id: 119 } } })
      expect(fetchImpl).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('maps client locales and parses quota headers accurately', async () => {
    expect(mapClientLocaleToApiLocale('zh-CN')).toBe('zh-CN')
    expect(mapClientLocaleToApiLocale('zh-TW')).toBe('zh-TW')
    expect(mapClientLocaleToApiLocale('en-US')).toBe('en')
    expect(mapClientLocaleToApiLocale('ko-KR')).toBe('ko')

    const headers = new Headers({
      'x-credits-cost': '2',
      'x-credits-used-today': '14',
      'x-credits-daily': '200',
      'x-credits-remaining': '186',
      'x-credits-bonus-remaining': '5000',
      'x-credits-source': 'daily',
      'x-advisor-tier': 'paid_unlocked',
    })
    expect(extractAdvisorQuotaHeaders(headers)).toMatchObject({
      creditsCost: 2,
      creditsRemaining: 186,
      bonusCreditsRemaining: 5000,
      advisorTier: 'paid_unlocked',
    })

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          meta: { locale: 'en', gamePatch: '16.23', publicPatch: '26.23', dataVersion: '16.23.6', engineVersion: 'advisor-v1', confidence: 'high', phase: 'mid', advantage: 'even', latencyMs: 32 },
          champion: { id: 81, name: 'Ezreal', alias: 'Ezreal', damageType: 'hybrid' },
          matchSummary: { enemyProfile: { sampleSize: 5, adShare: 0.4, apShare: 0.6, tankCount: 1, highHealCount: 2, heavyShieldCount: 0, burstThreat: 'medium', threats: ['high_heal'] }, allyProfile: { sampleSize: 5, hasFrontline: true, adShare: 0.5, apShare: 0.5, gaps: [] }, matchedBuildPath: null },
          sourceUrl: 'https://aramgg.com/en/champion-stats/81',
        }),
        { status: 200, headers },
      ),
    )

    const snapshot = buildFallbackMatchSnapshot({
      championId: 81,
      source: 'sample',
      roster: SAMPLE_ROSTER,
      locale: 'en-US',
      useSampleEnemies: true,
    })
    const result = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn',
      apiKey: 'hx_live_test_key_123456',
      locale: 'en-US',
      requestBody: snapshot.request,
      snapshot,
      fetchImpl: mockFetch as unknown as typeof globalThis.fetch,
    })

    expect(result.success).toBe(true)
    expect(mockFetch).toHaveBeenCalledWith(
      'https://data.dtodo.cn/api/v1/en/advise',
      expect.objectContaining({
        method: 'POST',
        redirect: 'error',
        headers: expect.objectContaining({ authorization: 'Bearer hx_live_test_key_123456' }),
      }),
    )
    expect(result.quota?.creditsRemaining).toBe(186)
  })

  it('only opts in for sampled live requests and keeps the receipt out of renderer results', async () => {
    const sample = buildFallbackMatchSnapshot({
      championId: 81, source: 'sample', roster: SAMPLE_ROSTER, locale: 'zh-CN', useSampleEnemies: true,
    })
    const live = { ...sample, source: 'live-client' as const }
    const flags: (string | null)[] = []
    const onReceipt = vi.fn()
    const params = {
      apiOrigin: 'https://data.dtodo.cn', apiKey: 'test', locale: 'zh-CN' as const, requestBody: sample.request,
      fetchImpl: async (_url: unknown, init?: RequestInit) => {
        flags.push(new Headers(init?.headers).get('x-aramgg-advisor-display'))
        return Response.json({ meta: {} }, { headers: { 'x-aramgg-advisor-receipt': 'opaque-test-receipt' } })
      },
    }
    await requestLiveMatchAdvice({ ...params, snapshot: sample, onReceipt })
    await requestLiveMatchAdvice({ ...params, snapshot: live })
    const result = await requestLiveMatchAdvice({ ...params, snapshot: live, onReceipt })
    expect(flags).toEqual([null, null, 'live-v1'])
    expect(onReceipt.mock.calls).toEqual([['opaque-test-receipt']])
    expect(result.success).toBe(true)
    expect(JSON.stringify(result)).not.toContain('opaque-test-receipt')
  })

  it('normalizes 401, 429 rate-limit, and 503 responses', async () => {
    const snapshot = buildFallbackMatchSnapshot({
      championId: 81,
      source: 'sample',
      roster: SAMPLE_ROSTER,
      locale: 'zh-CN',
      useSampleEnemies: true,
    })

    const rateLimitedFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'advisor_rate_limit_exceeded', retryAfterSeconds: 42 }), {
        status: 429,
        headers: { 'retry-after': '42' },
      }),
    )
    const rateRes = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn',
      apiKey: 'hx_live_test_key_123456',
      locale: 'zh-CN',
      requestBody: snapshot.request,
      snapshot,
      fetchImpl: rateLimitedFetch as unknown as typeof globalThis.fetch,
    })
    expect(rateRes.success).toBe(false)
    expect(rateRes.errorCode).toBe('rate_limited')
    expect(rateRes.quota?.retryAfterSeconds).toBe(42)

    const unauthFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_api_key' }), { status: 401 }),
    )
    const unauthRes = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn',
      apiKey: 'hx_live_bad_key_123456',
      locale: 'zh-CN',
      requestBody: snapshot.request,
      snapshot,
      fetchImpl: unauthFetch as unknown as typeof globalThis.fetch,
    })
    expect(unauthRes.errorCode).toBe('invalid_api_key')

    const limiterUnavailable = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn',
      apiKey: 'hx_live_test_key_123456',
      locale: 'zh-CN',
      requestBody: snapshot.request,
      snapshot,
      fetchImpl: async () => Response.json({ error: 'advisor_rate_limit_unavailable' }, {
        status: 503,
        headers: { 'retry-after': '5' },
      }),
    })
    expect(limiterUnavailable).toMatchObject({
      success: false,
      httpStatus: 503,
      errorCode: 'advisor_rate_limit_unavailable',
      quota: { retryAfterSeconds: 5 },
    })

    const genericUnavailable = await requestLiveMatchAdvice({
      apiOrigin: 'https://data.dtodo.cn',
      apiKey: 'hx_live_test_key_123456',
      locale: 'zh-CN',
      requestBody: snapshot.request,
      snapshot,
      fetchImpl: async () => new Response('Service unavailable', { status: 503 }),
    })
    expect(genericUnavailable.errorCode).toBe('service_unavailable')
  })
})
