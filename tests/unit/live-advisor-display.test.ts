import { afterEach, describe, expect, it, vi } from 'vitest'
import { createDisplayReceipts } from '../../src/main/services/live-advisor/display-receipt.ts'
import { observePaintedAdvice } from '../../src/renderer/components/live-advisor/painted.ts'
import { advisorDisplaySampleRate, initAnalyticsService, setAnalyticsEnabled } from '../../src/main/services/analytics-service.ts'
import { loadDataApiConfig } from '../../src/main/data-loader.ts'

vi.mock('../../src/main/modules/app-store.ts', () => ({ default: new Map() }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { debug: vi.fn() } }))
vi.mock('../../src/main/data-loader.ts', () => ({ loadDataApiConfig: vi.fn() }))

const ticket = 'f'.repeat(32) + '.1798200000000.' + 'b'.repeat(64)
describe('实时建议回执', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })
  it('零采样、打包验收和关闭统计时不请求回执', async () => {
    vi.mocked(loadDataApiConfig).mockResolvedValue({ analytics: { enabled: true, sampleRate: 0 } } as Awaited<ReturnType<typeof loadDataApiConfig>>)
    await initAnalyticsService()
    expect(advisorDisplaySampleRate()).toBe(0)
    vi.mocked(loadDataApiConfig).mockResolvedValue({ analytics: { enabled: true, sampleRate: 0.5 } } as Awaited<ReturnType<typeof loadDataApiConfig>>)
    await setAnalyticsEnabled(true)
    expect(advisorDisplaySampleRate()).toBe(0.5)
    vi.stubEnv('ARAMGG_RELEASE_SMOKE_TEST', '1')
    expect(advisorDisplaySampleRate()).toBe(0)
    vi.stubEnv('ARAMGG_RELEASE_SMOKE_TEST', '0')
    await setAnalyticsEnabled(false)
    expect(advisorDisplaySampleRate()).toBe(0)
  })
  it('旧窗口关闭后其他窗口仍可展示，重复渲染不多算，异步入库只重发回执', async () => {
    vi.useFakeTimers()
    const send = vi.fn().mockResolvedValueOnce(202).mockResolvedValue(204)
    const receipts = createDisplayReceipts(send, () => true)
    receipts.begin('local', ticket)
    receipts.report('local', 'closed')
    receipts.report('local', 'visible')
    receipts.report('local', 'visible')
    await vi.advanceTimersByTimeAsync(20000)
    expect(send.mock.calls).toEqual([[ticket,'visible:lt1s'],[ticket,'visible:lt1s']])
  })
  it('隐藏超时与提前关闭分开，关闭统计、非法票据、未知观察号都不上报', async () => {
    vi.useFakeTimers()
    const send = vi.fn().mockResolvedValue(204)
    let enabled = true
    const receipts = createDisplayReceipts(send, () => enabled)
    receipts.begin('wrong', 'wrong')
    receipts.report('other', 'visible')
    receipts.begin('hidden', ticket)
    receipts.begin('closed', ticket)
    receipts.report('closed', 'closed')
    await vi.advanceTimersByTimeAsync(15000)
    enabled = false
    receipts.begin('disabled', ticket)
    receipts.report('disabled', 'visible')
    expect(send.mock.calls.map(c => c[1])).toEqual(['timeout:ge5s','closed:lt1s'])
  })
  it('切入前台时仍在屏外不算，确认同一节点连续两帧后仅报一次', async () => {
    vi.useFakeTimers()
    const doc = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
    vi.stubGlobal('document', doc)
    vi.stubGlobal('window', { innerWidth: 800, innerHeight: 600 })
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 16))
    vi.stubGlobal('cancelAnimationFrame', clearTimeout)
    let intersect!: (ratio: number) => void
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: Partial<IntersectionObserverEntry>[]) => void) {
        intersect = ratio => cb([{ isIntersecting: ratio > 0, intersectionRatio: ratio }])
      }
      observe() {}
      disconnect() {}
    })
    const el = { isConnected: true, getBoundingClientRect: () => ({ width: 100, height: 20, left: 50, top: 50 }) } as Element
    const report = vi.fn()
    const close = observePaintedAdvice(() => el, report)
    intersect(1)
    await vi.advanceTimersByTimeAsync(60)
    intersect(0)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60)
    intersect(1)
    await vi.advanceTimersByTimeAsync(16)
    expect(report).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(16)
    intersect(1)
    close()
    expect(report.mock.calls).toEqual([['visible']])
    const early = observePaintedAdvice(() => el, report)
    intersect(1)
    early()
    await vi.advanceTimersByTimeAsync(100)
    expect(report.mock.calls).toEqual([['visible'], ['closed']])
  })
})
