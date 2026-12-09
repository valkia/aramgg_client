import axios, { type AxiosProxyConfig } from 'axios'
import { resolveTrustedClientDataUrl } from '../../../shared/client-data-security.ts'
import type { SupportedDataLocale } from '../../../shared/ipc-contract.ts'
import type {
  LiveAdvisorAnalyzeResult,
  LiveAdvisorErrorCode,
  LiveAdvisorMatchSnapshot,
  LiveAdvisorQuotaInfo,
  LiveAdvisorRequestInput,
  LiveAdvisorResponse,
} from '../../../shared/live-advisor-types.ts'

const DEFAULT_TIMEOUT_MS = 45_000
type AdvisorTransport = NonNullable<LiveAdvisorAnalyzeResult['transport']>

export function mapClientLocaleToApiLocale(locale: SupportedDataLocale): 'zh-CN' | 'zh-TW' | 'en' {
  if (locale === 'zh-TW') return 'zh-TW'
  if (locale === 'en-US') return 'en'
  return 'zh-CN'
}

function parseIntHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name)
  if (raw == null || raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

export function extractAdvisorQuotaHeaders(headers: Headers): LiveAdvisorQuotaInfo {
  return {
    creditsCost: parseIntHeader(headers, 'x-credits-cost'),
    creditsUsedToday: parseIntHeader(headers, 'x-credits-used-today'),
    creditsDaily: parseIntHeader(headers, 'x-credits-daily'),
    creditsRemaining: parseIntHeader(headers, 'x-credits-remaining'),
    bonusCreditsRemaining: parseIntHeader(headers, 'x-credits-bonus-remaining'),
    creditSource: headers.get('x-credits-source'),
    advisorTier: headers.get('x-advisor-tier'),
    remaining1m: parseIntHeader(headers, 'x-advisor-remaining-1m'),
    remaining10m: parseIntHeader(headers, 'x-advisor-remaining-10m'),
    retryAfterSeconds: parseIntHeader(headers, 'retry-after'),
  }
}

function classifyHttpError(status: number, bodyError: string | null): LiveAdvisorErrorCode {
  if (status === 401 || bodyError === 'invalid_api_key') return 'invalid_api_key'
  if (status === 429) {
    if (bodyError === 'quota_exceeded') return 'quota_exceeded'
    return 'rate_limited'
  }
  if (status === 503) {
    return bodyError === 'advisor_rate_limit_unavailable' ? 'advisor_rate_limit_unavailable' : 'service_unavailable'
  }
  if (status >= 400 && status < 500) return 'bad_request'
  return 'upstream_error'
}

function selectTransport(url: string, configuredProxy: string | undefined, fetchOverride: boolean): AdvisorTransport {
  if (fetchOverride) return 'injected'
  if (url.startsWith('http:')) return 'direct'
  if (configuredProxy) return 'configured-proxy'
  const hasEnvironmentProxy = [
    'https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY', 'all_proxy', 'ALL_PROXY',
  ].some(name => Boolean(process.env[name]))
  if (hasEnvironmentProxy) return 'environment-settings'
  return process.versions.electron ? 'system-network' : 'direct'
}

function parseConfiguredProxy(value: string): AxiosProxyConfig {
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Live advisor proxy must be an HTTP or HTTPS proxy URL')
  }
  return {
    protocol: url.protocol,
    host: url.hostname,
    port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
    ...(url.username || url.password ? { auth: {
      username: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    } } : {}),
  }
}

async function postAdvisorRequest(
  url: string,
  body: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  options: { transport: AdvisorTransport; proxyUrl?: string; fetchOverride?: typeof globalThis.fetch },
): Promise<{ status: number; headers: Headers; payload: unknown }> {
  const { transport, proxyUrl, fetchOverride } = options

  let fetchFn: ((input: string, init: Parameters<typeof globalThis.fetch>[1]) => Promise<Response>) | undefined = fetchOverride
  if (transport === 'system-network') {
    const { net } = await import('electron')
    fetchFn = net.fetch.bind(net)
  }
  if (fetchFn) {
    const response = await fetchFn(url, { method: 'POST', headers, body, signal, redirect: 'error' })
    const payload: unknown = await response.json().catch(() => null)
    signal.throwIfAborted()
    return { status: response.status, headers: response.headers, payload }
  }

  // Axios honors environment proxy settings and uses a CONNECT tunnel for HTTPS.
  const proxy = transport === 'configured-proxy' && proxyUrl ? parseConfiguredProxy(proxyUrl) : undefined
  const response = await axios.post<unknown>(url, body, {
    headers,
    signal,
    maxRedirects: 0,
    validateStatus: () => true,
    proxy: transport === 'direct' ? false : proxy,
  })
  const responseHeaders = new Headers()
  for (const [key, value] of Object.entries(response.headers)) {
    if (typeof value === 'string') responseHeaders.set(key, value)
  }
  return { status: response.status, headers: responseHeaders, payload: response.data }
}

export async function requestLiveMatchAdvice(params: {
  apiOrigin: string
  apiKey: string
  locale: SupportedDataLocale
  requestBody: LiveAdvisorRequestInput
  snapshot: LiveAdvisorMatchSnapshot
  fetchImpl?: typeof globalThis.fetch
  timeoutMs?: number
}): Promise<LiveAdvisorAnalyzeResult> {
  const apiLocale = mapClientLocaleToApiLocale(params.locale)
  const endpointUrl = resolveTrustedClientDataUrl(`/api/v1/${apiLocale}/advise`, params.apiOrigin)
  const proxyUrl = process.env.ARAMGG_LIVE_ADVISOR_PROXY_URL?.trim()
  const transport = selectTransport(endpointUrl, proxyUrl, Boolean(params.fetchImpl))
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new globalThis.AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const { status, headers, payload } = await postAdvisorRequest(
      endpointUrl,
      JSON.stringify(params.requestBody),
      {
        authorization: `Bearer ${params.apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      controller.signal,
      { transport, proxyUrl, fetchOverride: params.fetchImpl },
    )

    const quota = extractAdvisorQuotaHeaders(headers)
    const serverTiming = headers.get('x-advisor-timing')

    if (status < 200 || status >= 300) {
      const errorObj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
      const bodyError = typeof errorObj?.error === 'string' ? errorObj.error : null
      const bodyDetail = typeof errorObj?.message === 'string' ? errorObj.message.slice(0, 180) : null
      if (typeof errorObj?.retryAfterSeconds === 'number' && quota.retryAfterSeconds == null) {
        quota.retryAfterSeconds = errorObj.retryAfterSeconds
      }
      return {
        success: false,
        snapshot: params.snapshot,
        transport,
        serverTiming,
        quota,
        httpStatus: status,
        errorCode: classifyHttpError(status, bodyError),
        error: bodyError ? (bodyDetail ? `${bodyError}: ${bodyDetail}` : bodyError) : `HTTP ${status}`,
      }
    }

    if (!payload || typeof payload !== 'object') {
      return {
        success: false,
        snapshot: params.snapshot,
        transport,
        serverTiming,
        quota,
        httpStatus: status,
        errorCode: 'upstream_error',
        error: 'Empty advisor response',
      }
    }

    return {
      success: true,
      data: payload as LiveAdvisorResponse,
      snapshot: params.snapshot,
      transport,
      serverTiming,
      quota,
      httpStatus: status,
    }
  } catch (error) {
    const timedOut = controller.signal.aborted
    const message = timedOut
      ? `Request timed out after ${timeoutMs}ms`
      : error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error)
    return {
      success: false,
      snapshot: params.snapshot,
      transport,
      errorCode: timedOut ? 'request_timeout' : 'network_error',
      error: message,
    }
  } finally {
    globalThis.clearTimeout(timer)
  }
}
