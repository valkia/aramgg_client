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

const DEFAULT_TIMEOUT_MS = 8000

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
  if (status === 503 || bodyError === 'advisor_rate_limit_unavailable') return 'service_unavailable'
  if (status >= 400 && status < 500) return 'bad_request'
  return 'upstream_error'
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
  const fetchFn = params.fetchImpl ?? globalThis.fetch
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const controller = new globalThis.AbortController()
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs)

  try {
    const response = await fetchFn(endpointUrl, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${params.apiKey}`,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify(params.requestBody),
      redirect: 'error',
      signal: controller.signal,
    })

    const quota = extractAdvisorQuotaHeaders(response.headers)
    let payload: unknown = null
    try {
      payload = await response.json()
    } catch {
      payload = null
    }

    if (!response.ok) {
      const errorObj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null
      const bodyError = typeof errorObj?.error === 'string' ? errorObj.error : null
      const bodyDetail = typeof errorObj?.message === 'string' ? errorObj.message.slice(0, 180) : null
      if (typeof errorObj?.retryAfterSeconds === 'number' && quota.retryAfterSeconds == null) {
        quota.retryAfterSeconds = errorObj.retryAfterSeconds
      }
      return {
        success: false,
        snapshot: params.snapshot,
        quota,
        httpStatus: response.status,
        errorCode: classifyHttpError(response.status, bodyError),
        error: bodyError ? (bodyDetail ? `${bodyError}: ${bodyDetail}` : bodyError) : `HTTP ${response.status}`,
      }
    }

    if (!payload || typeof payload !== 'object') {
      return {
        success: false,
        snapshot: params.snapshot,
        quota,
        httpStatus: response.status,
        errorCode: 'upstream_error',
        error: 'Empty advisor response',
      }
    }

    return {
      success: true,
      data: payload as LiveAdvisorResponse,
      snapshot: params.snapshot,
      quota,
      httpStatus: response.status,
    }
  } catch (error) {
    const isAbort = error instanceof Error && error.name === 'AbortError'
    const message = isAbort
      ? `Request timed out after ${timeoutMs}ms`
      : error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error)
    return {
      success: false,
      snapshot: params.snapshot,
      errorCode: 'network_error',
      error: message,
    }
  } finally {
    globalThis.clearTimeout(timer)
  }
}
