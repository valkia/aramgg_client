import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveCaptureStage } from '../../src/main/auto-screenshot-policy.ts'

const mocks = vi.hoisted(() => ({
  tencentSource: { start: vi.fn(), stop: vi.fn(), getCandidates: vi.fn(() => null), isStatAnvilActive: vi.fn(() => false) },
  onStatAnvil: null as null | (() => void),
  onTencentSelection: null as null | ((details: { at: number; index: number; key: string | null; id: number | null }) => void),
  onTencentCandidates: null as null | ((timing: { observedAt: number; receivedAt: number }) => void),
  captureScreenshot: vi.fn(),
  captureWindowsGame: vi.fn(),
  warmupWindowsGameCapture: vi.fn(),
  stopWindowsGameCapture: vi.fn(),
  analyzeScreenshot: vi.fn(),
  analyzeScreenshotGate: vi.fn(),
  warmupImageAnalyzer: vi.fn(),
  prepareWindows: vi.fn(),
  getPreference: vi.fn((): number | null => null),
  windows: [] as any[],
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    toBeijingISOString: vi.fn(() => '2026-08-30T12:00:00.000+08:00'),
  },
}))

vi.mock('../../src/main/services/augments/tencent-augment-runtime.ts', () => ({
  createTencentAugmentSource: (selected, candidatesReady, statAnvilOpened) => {
    mocks.onTencentSelection = selected
    mocks.onTencentCandidates = candidatesReady
    mocks.onStatAnvil = statAnvilOpened
    return mocks.tencentSource
  },
}))

vi.mock('../../src/main/screenshot.ts', () => ({
  CAPTURE_THUMBNAIL_SIZE: { width: 1280, height: 720 },
  captureScreenshot: mocks.captureScreenshot,
}))

vi.mock('../../src/main/modules/windows-game-capture.ts', () => ({
  captureWindowsGame: mocks.captureWindowsGame,
  warmupWindowsGameCapture: mocks.warmupWindowsGameCapture,
  stopWindowsGameCapture: mocks.stopWindowsGameCapture,
}))

vi.mock('../../src/main/image-analyzer.ts', () => ({
  analyzeScreenshot: mocks.analyzeScreenshot,
  analyzeScreenshotGate: mocks.analyzeScreenshotGate,
  warmupImageAnalyzer: mocks.warmupImageAnalyzer,
}))

vi.mock('electron', () => ({
  BrowserWindow: {
    getAllWindows: vi.fn(() => mocks.windows),
  },
}))

vi.mock('fs-extra', () => ({
  default: {
    ensureDir: vi.fn(),
    writeFile: vi.fn(),
    readdir: vi.fn(async () => []),
    stat: vi.fn(),
    remove: vi.fn(),
  },
}))

vi.mock('../../src/main/modules/logger.ts', () => ({ default: mocks.logger }))
vi.mock('../../src/main/modules/window-manager.ts', () => ({
  applyAugmentSidePanelWindowLayout: vi.fn(),
  applyFloatingWindowLayout: vi.fn(),
  raiseOverlayWindow: vi.fn(),
  refreshVisibleAugmentOverlayOrder: vi.fn(),
  ensureAugmentOverlayWindows: mocks.prepareWindows,
}))
vi.mock('../../src/main/modules/overlay-window-state.ts', () => ({
  shouldRaiseOverlayWindow: vi.fn(() => false),
}))
vi.mock('../../src/main/modules/app-store.ts', () => ({
  default: { get: mocks.getPreference },
}))
vi.mock('../../src/main/modules/app-paths.ts', () => ({
  getPartialOcrScreenshotDir: vi.fn(() => '/tmp/aramgg-client-ocr-test'),
}))
vi.mock('../../src/main/modules/user-preferences.ts', () => ({
  shouldShowAugmentSidePanel: vi.fn(() => true),
  shouldShowAugmentTopOverlay: vi.fn(() => true),
}))

import autoScreenshotService from '../../src/main/auto-screenshot-service.ts'

const createRunningIdleService = () => {
  autoScreenshotService.reset()
  autoScreenshotService.isRunning = true
  autoScreenshotService.controlOwner = 'gameflow'
  autoScreenshotService.captureMode = 'idle'
  autoScreenshotService.gameflowPhase = 'InProgress'
  autoScreenshotService.enableAnalysis = true
  autoScreenshotService.automaticThumbnailSize = { width: 1024, height: 576 }
  autoScreenshotService.pendingFullCapture = true
  autoScreenshotService.candidateStreak = 2
  return autoScreenshotService
}

const expectNextCaptureToUseGate = (service) => {
  expect(resolveCaptureStage({
    mode: service.captureMode,
    pendingFullCapture: service.pendingFullCapture,
    fullOcrCooldownUntil: service.fullOcrCooldownUntil,
    now: Date.now(),
  })).toBe('gate')
}

describe.sequential('automatic screenshot service lifecycle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('ARAMGG_GAME_DIAGNOSTICS', undefined)
    mocks.tencentSource.getCandidates.mockReturnValue(null)
    mocks.tencentSource.isStatAnvilActive.mockReturnValue(false)
    mocks.getPreference.mockReturnValue(null)
    mocks.captureWindowsGame.mockResolvedValue(null)
    mocks.windows.length = 0
    mocks.prepareWindows.mockResolvedValue([])
  })

  afterEach(() => {
    autoScreenshotService.reset()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('skips stat anvils without spinning, then handles a fresh mapped offer immediately', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.preferScreenCapture = true
    service.restoreSessionSelectedAugments([1211, 1077, 3018, 3086])
    const clear = vi.spyOn(service, '_notifyAugmentCleared').mockImplementation(() => {})
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    const capture = vi.spyOn(service, '_captureScreenshot')
    mocks.tencentSource.isStatAnvilActive.mockReturnValue(true)
    mocks.onStatAnvil!()
    service._scheduleNextCapture(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(capture).toHaveBeenCalledTimes(2)
    expect(service.pendingFullCapture).toBe(false)
    expect(clear).not.toHaveBeenCalled()
    expect(mocks.captureWindowsGame).not.toHaveBeenCalled()
    expect(mocks.captureScreenshot).not.toHaveBeenCalled()
    await service._analyzeScreenshot(Buffer.from('stat-anvil'))
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(service.getLiveAdvisorAugmentState().myAugments).toEqual([1211, 1077, 3018, 3086])

    mocks.tencentSource.isStatAnvilActive.mockReturnValue(false)
    mocks.tencentSource.getCandidates.mockReturnValue([1, 2, 3].map(id => ({ id })))
    mocks.captureWindowsGame.mockResolvedValue({ width: 640, height: 360 })
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 3 })
    mocks.onTencentCandidates!({ observedAt: Date.now(), receivedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(0)
    expect(notify).toHaveBeenCalledOnce()
    expect(service.lastDetectedAugmentIds).toEqual(['1', '2', '3'])
  })

  it('drops pending OCR and clears a previous recommendation once when a stat anvil opens', async () => {
    const service = createRunningIdleService()
    service.captureMode = 'active-selection'
    service.lastDetectedAugmentIds = ['1', '2', '3']
    service.lastDetectedAugments = [1, 2, 3].map(id => ({ id }))
    service.pendingAnalysisBuffer = Buffer.from('pending')
    const clear = vi.spyOn(service, '_notifyAugmentCleared').mockImplementation(() => {})
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    let finish!: (value: unknown) => void
    mocks.analyzeScreenshot.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const pending = service._analyzeScreenshot(Buffer.from('old'))
    mocks.tencentSource.isStatAnvilActive.mockReturnValue(true)
    mocks.onStatAnvil!()
    mocks.onStatAnvil!()
    finish({ success: true, analysis: { slotCount: 3, cardCount: 3, confidence: 1,
      isAugmentPhase: true, augments: [{ id: 1 }, { id: 1404 }, { id: 3 }] } })
    await pending
    expect(clear).toHaveBeenCalledExactlyOnceWith('stat-anvil')
    expect(notify).not.toHaveBeenCalled()
    expect(service.pendingAnalysisBuffer).toBeNull()
    expect(service.captureMode).toBe('idle')
    expect(service.lastDetectedAugmentIds).toEqual([])
  })

  it('本人新选中时更新已选列表并通知一次，重复通知和恢复记录不算新选择', () => {
    const service = createRunningIdleService()
    const listener = vi.fn()
    const stop = service.onLiveAdvisorAugmentChange(listener)
    service.restoreSessionSelectedAugments([1211])
    for (const id of [3081, 3081]) mocks.onTencentSelection!({ at: Date.now(), index: 0, key: null, id })
    stop()
    expect(listener.mock.calls.filter(([reason]) => reason === 'selection-completed')).toHaveLength(1)
    expect(service.getLiveAdvisorAugmentState().myAugments).toEqual([1211, 3081])
  })

  it('keeps all five chosen augments in order until the match ends', () => {
    const service = createRunningIdleService()
    const picked = [1390, 3051, 2062, 1048, 3075]
    for (const id of [...picked, picked[0]]) {
      mocks.onTencentSelection!({ at: Date.now(), index: 0, key: null, id })
    }
    expect(service.getLiveAdvisorAugmentState().myAugments).toEqual(picked)
    service.setGameflowPhase('WaitingForStats')
    expect(service.getLiveAdvisorAugmentState().myAugments).toEqual([])
  })

  it('redisplays the same cards after repeated in-game collapse and expand cycles', async () => {
    const service = createRunningIdleService()
    let now = 100000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const detected = vi.spyOn(service, '_notifyAugmentDetected').mockImplementation(() => {})
    const cleared = vi.spyOn(service, '_notifyAugmentCleared').mockImplementation(() => {})
    const cards = {
      success: true,
      analysis: {
        slotCount: 3, cardCount: 3, confidence: 0.95, isAugmentPhase: true,
        augments: [{ id: 1 }, { id: 2 }, { id: 3 }],
        augmentGate: { titleActivity: { likely: true }, rerollButtons: { visible: true } },
      },
    }
    const collapsed = {
      success: true,
      analysis: {
        slotCount: 3, cardCount: 0, confidence: 0, isAugmentPhase: false, augments: [],
        augmentGate: { cardFramesVisible: false, ocrSkippedReason: 'no-likely-title-activity' },
      },
    }
    for (let cycle = 0; cycle < 3; cycle++) {
      mocks.analyzeScreenshot.mockResolvedValue(cards)
      await service._analyzeScreenshot(Buffer.from('expanded-game-cards'))
      expect(detected).toHaveBeenCalledTimes(cycle + 1)
      expect(service.captureMode).toBe('active-selection')
      now += 3000
      mocks.analyzeScreenshot.mockResolvedValue(collapsed)
      await service._analyzeScreenshot(Buffer.from('collapsed-game-cards'))
      await service._analyzeScreenshot(Buffer.from('collapsed-game-cards'))
      expect(cleared).toHaveBeenCalledTimes(cycle + 1)
      expect(service.lastDetectedAugmentIds).toEqual([])
      expect(service.captureMode).toBe('idle')
      now += 1000
    }
  })

  it('keeps recommendations through long tooltip occlusion and clears after cards disappear', async () => {
    const service = createRunningIdleService()
    service.captureMode = 'active-selection'
    service.lastDetectedAugmentIds = ['1', '2', '3']
    service.lastDetectedAugmentAt = Date.now() - 10000
    const clear = vi.spyOn(service, '_notifyAugmentCleared').mockImplementation(() => {})
    const result = {
      success: true,
      analysis: {
        slotCount: 3, cardCount: 0, confidence: 0, isAugmentPhase: false, augments: [],
        augmentGate: { cardFramesVisible: true, ocrSkippedReason: 'no-visible-reroll-buttons' },
      },
    }
    mocks.analyzeScreenshot.mockResolvedValue(result)
    for (let index = 0; index < 20; index++) {
      await service._analyzeScreenshot(Buffer.from('tooltip-frame'))
    }
    expect(clear).not.toHaveBeenCalled()
    expect(service.lastDetectedAugmentIds).toEqual(['1', '2', '3'])
    expect(service.captureMode).toBe('active-selection')
    expect(service.visibleAugmentMissCount).toBe(0)
    result.analysis.augmentGate.cardFramesVisible = false
    await service._analyzeScreenshot(Buffer.from('gameplay-frame'))
    expect(clear).not.toHaveBeenCalled()
    await service._analyzeScreenshot(Buffer.from('gameplay-frame'))
    expect(clear).toHaveBeenCalledTimes(1)
    expect(service.lastDetectedAugmentIds).toEqual([])
    expect(service.captureMode).toBe('idle')
  })

  it.each([
    { busy: false, gate: 60, check: 15, capture: 100, ocr: 852, cadence: 300, active: 500 },
    { busy: false, gate: 8, check: 4, capture: 12, ocr: 38, cadence: 250, active: 200 },
    { busy: false, gate: 8, check: 4, capture: 10, ocr: 15, cadence: 250, active: 120 },
    { busy: true, gate: 8, check: 4, capture: 12, ocr: 38, cadence: 333, active: 500 },
    { busy: true, gate: 60, check: 15, capture: 100, ocr: 852, cadence: 333, active: 500 },
    { busy: true, gate: 60, check: 15, capture: 100, ocr: 852, cadence: 333, active: 500, weak: true },
  ])('首轮识别时限，OCR $ocr ms，高负载 $busy，弱候选 $weak', async ({ busy, gate, check, capture, ocr, cadence, active, weak = false }) => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.pendingFullCapture = false
    service.candidateStreak = 0
    service.preferScreenCapture = true
    service.captureCpu = { at: performance.now(), busy, utilization: busy ? 0.9 : 0.5, idle: 100, total: 1000 }
    const start = Date.now()
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
    mocks.captureWindowsGame.mockImplementation(async (width: number) => {
      const empty = Date.now() === start
      await wait(width === 640 ? gate : capture)
      return { width, empty }
    })
    mocks.analyzeScreenshotGate.mockImplementation(async frame => {
      await wait(check)
      return { success: true, likely: !frame.empty, rerollVisible: !frame.empty, confirmedLayout: !frame.empty && !weak }
    })
    mocks.analyzeScreenshot.mockImplementation(async () => {
      await wait(ocr)
      return { success: true, timestamp: Date.now(), analysis: {
        slotCount: 3, cardCount: 3, augments: [{ id: 1 }, { id: 2 }, { id: 3 }],
        isAugmentPhase: true, confidence: 1,
        augmentGate: { titleActivity: { likely: true }, rerollButtons: { visible: true } },
      } }
    })
    mocks.getPreference.mockReturnValue(1)
    vi.spyOn(service, '_loadAugmentWinratePayload').mockImplementation(async data => {
      await wait(500)
      return { ...data, winrateInMain: true, winratePending: false }
    })
    const sent: number[] = []
    const pending: boolean[] = []
    mocks.windows.push({
      isDestroyed: () => false,
      webContents: { getURL: () => 'app://local/floating-overlay', send: (_, payload) => {
        sent.push(Date.now() - start)
        pending.push(payload.winratePending)
      } },
    })
    service._scheduleNextCapture(0, service.runId)
    const expected = cadence + (weak ? 120 : 0) + gate + check + capture + ocr
    await vi.advanceTimersByTimeAsync(expected + 5)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toBeLessThanOrEqual(expected + 5)
    expect(sent[0]).toBeLessThan(1500)
    expect(pending).toEqual([true])
    expect(mocks.logger.info).toHaveBeenCalledWith('Augment first overlay notification', expect.objectContaining({
      gateCaptureMs: gate, fullCaptureMs: capture, analysisMs: ocr, gateStartToSendMs: sent[0] - cadence,
    }))
    expect(mocks.captureWindowsGame.mock.calls.map(([width]) => width)).toEqual(
      weak ? [640, 640, 640, 1024] : [640, 640, 1024])
    expect(mocks.captureScreenshot).not.toHaveBeenCalled()
    expect(service._getCurrentCaptureInterval()).toBe(active)
    expect(service.getConfig().cpuBackoff).toBe(busy)
    expect(service.getConfig().systemCpuPercent).toBe(busy ? 90 : 50)
    await vi.advanceTimersByTimeAsync(500)
    expect(pending).toEqual([true, false])
    service.stop()
    expect(service.getConfig().systemCpuPercent).toBeNull()
    expect(mocks.stopWindowsGameCapture).toHaveBeenCalled()
  })

  it('only preloads native capture for automatic in-game analysis with screen capture enabled', async () => {
    vi.useFakeTimers()
    const service = autoScreenshotService
    service.reset()
    service.setGameflowPhase('GameStart')
    service.setConfig({ enableAnalysis: true, preferScreenCapture: true })
    await service.start(500, 'gameflow')
    expect(mocks.warmupWindowsGameCapture).not.toHaveBeenCalled()
    service.setGameflowPhase('InProgress')
    expect(mocks.warmupWindowsGameCapture).toHaveBeenCalledOnce()
    expect(mocks.captureWindowsGame).not.toHaveBeenCalled()
    mocks.stopWindowsGameCapture.mockClear()
    service.setConfig({ preferScreenCapture: false })
    expect(mocks.stopWindowsGameCapture).toHaveBeenCalledOnce()
    service.setConfig({ preferScreenCapture: true })
    expect(mocks.warmupWindowsGameCapture).toHaveBeenCalledTimes(2)
    service.stop()
    await service.start(500, 'manual')
    expect(mocks.warmupWindowsGameCapture).toHaveBeenCalledTimes(2)
  })

  it('优先检查连续重投的小图，放弃超时旧帧的整屏回退', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.preferScreenCapture = true
    service.captureMode = 'active-selection'
    service.interval = 500
    service.pendingFullCapture = false
    mocks.captureWindowsGame.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve(null), 600)))
    mocks.captureScreenshot.mockImplementation(() => new Promise(resolve =>
      setTimeout(() => resolve({ success: true, buffer: Buffer.from('gate') }), 730)))
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 3 })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    const reroll = (ids: number[]) => {
      mocks.tencentSource.getCandidates.mockReturnValue(ids.map(id => ({ id })))
      mocks.onTencentCandidates!({ observedAt: Date.now(), receivedAt: Date.now() })
    }
    service._scheduleNextCapture(0, service.runId)
    await vi.advanceTimersByTimeAsync(578)
    reroll([2083, 3078, 1336])
    await vi.advanceTimersByTimeAsync(1006)
    expect(service.lastDetectedAugmentIds).toEqual(['2083', '3078', '1336'])
    reroll([2083, 3078, 3116])
    await vi.advanceTimersByTimeAsync(1620)
    expect(service.lastDetectedAugmentIds).toEqual(['2083', '3078', '3116'])
    expect(notify).toHaveBeenCalledTimes(2)
    expect(mocks.captureScreenshot.mock.calls[0][0].thumbnailSize).toEqual({ width: 640, height: 360 })
    expect(mocks.analyzeScreenshotGate).toHaveBeenCalledTimes(2)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
  })

  it('does not start a desktop fallback if the game ended while a native request was pending', async () => {
    const service = createRunningIdleService()
    service.preferScreenCapture = true
    const capture = service._captureScreenshot()
    service.setGameflowPhase('WaitingForStats')
    expect(await capture).toMatchObject({ success: false, error: 'capture-stopped' })
    expect(mocks.captureScreenshot).not.toHaveBeenCalled()
  })

  it.each([
    { busy: false, visibleAt: 850, firstAt: 950 },
    { busy: true, visibleAt: 850, firstAt: 1049 },
  ])('候选先于界面出现时，按负载限时复查且仍等待可见按钮，busy=$busy', async ({ busy, visibleAt, firstAt }) => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.preferScreenCapture = true
    service.pendingFullCapture = false
    service.captureCpu = { at: performance.now(), busy, utilization: busy ? 0.95 : 0.2, idle: 50, total: 1000 }
    const start = Date.now()
    mocks.captureWindowsGame.mockImplementation(async width => {
      const visible = Date.now() - start >= visibleAt
      await new Promise(resolve => setTimeout(resolve, 50))
      return { width, visible }
    })
    mocks.tencentSource.getCandidates.mockReturnValue([1, 2, 3].map(id => ({ id })))
    mocks.analyzeScreenshotGate.mockImplementation(async frame => ({
      success: true, likely: true, rerollVisible: frame.visible, slotCount: 3,
    }))
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    mocks.onTencentCandidates!({ observedAt: start, receivedAt: start })
    await vi.advanceTimersByTimeAsync(firstAt - 1)
    expect(notify).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(notify).toHaveBeenCalledOnce()
    expect(mocks.captureWindowsGame.mock.calls.every(([width]) => width === 640)).toBe(true)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(service.captureMode).toBe('active-selection')
  })

  it('limits extra native probes and leaves unknown load, slow frames and failed gates alone', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.pendingFullCapture = false
    service.preferScreenCapture = true
    const start = Date.now()
    service.tencentCaptureUntil = start + 2000
    service.tencentCandidateTiming = { observedAt: start, receivedAt: start }
    mocks.tencentSource.getCandidates.mockReturnValue([1, 2, 3].map(id => ({ id })))
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: false, rerollVisible: false })
    const check = async (ms: number, utilization: number | null) => {
      service.captureCpu = { at: performance.now(), busy: false, utilization, idle: 50, total: 1000 }
      mocks.captureWindowsGame.mockImplementationOnce(() => new Promise(resolve => setTimeout(() => resolve({ width: 640 }), ms)))
      const capture = service._captureScreenshot()
      await vi.advanceTimersByTimeAsync(ms)
      await capture
      return service._getCurrentCaptureInterval()
    }
    expect(await check(50, null)).toBe(250)
    expect(await check(90, 0.2)).toBe(360)
    mocks.analyzeScreenshotGate.mockResolvedValueOnce({ success: false })
    expect(await check(50, 0.2)).toBe(250)
    expect(await check(50, 0.2)).toBe(150)
    await vi.advanceTimersByTimeAsync(1200)
    expect(service._getCurrentCaptureInterval()).toBe(250)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
  })

  it('整机高负载时腾讯新候选仍立即唤醒小图检查，无需 OCR', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.preferScreenCapture = true
    service.pendingFullCapture = false
    service.captureCpu = { at: performance.now(), busy: true, utilization: 0.95, idle: 50, total: 1000 }
    mocks.captureWindowsGame.mockResolvedValue({ width: 640, height: 360 })
    mocks.tencentSource.getCandidates.mockReturnValue([1, 2, 3].map(id => ({ id })))
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 3 })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    service._scheduleNextCapture(333, service.runId)
    mocks.onTencentCandidates!({ observedAt: Date.now(), receivedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.captureWindowsGame).toHaveBeenCalledExactlyOnceWith(640, 360)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledOnce()
    expect(service._getCurrentCaptureInterval()).toBe(500)
  })

  it('弱信号闪烁时四秒内只提前复查一次，冷却中不加速', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.pendingFullCapture = false
    service.candidateStreak = 0
    service.preferScreenCapture = true
    mocks.captureWindowsGame.mockResolvedValue({ width: 640, height: 360 })
    const check = async (visible: boolean) => {
      mocks.analyzeScreenshotGate.mockResolvedValueOnce({
        success: true, likely: visible, rerollVisible: visible, confirmedLayout: false,
      })
      await service._captureScreenshot()
      return service._getCurrentCaptureInterval()
    }
    expect(await check(true)).toBe(120)
    expect(await check(false)).toBe(250)
    expect(await check(true)).toBe(250)
    expect(await check(false)).toBe(250)
    await vi.advanceTimersByTimeAsync(4000)
    service.captureCpu = null
    service.fullOcrCooldownUntil = Date.now() + 1000
    expect(await check(true)).toBe(250)
    expect(await check(false)).toBe(250)
    await vi.advanceTimersByTimeAsync(1000)
    expect(await check(true)).toBe(120)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
  })

  it('快照不可用时退回原截图频率，避免反复请求桌面缩略图', async () => {
    const service = createRunningIdleService()
    service.preferScreenCapture = true
    service.pendingFullCapture = false
    service.idleInterval = 1500
    service.nativeIdleInterval = 250
    mocks.captureScreenshot.mockResolvedValueOnce({ success: true, buffer: Buffer.from('fallback'), backend: 'desktop-capturer' })
    mocks.analyzeScreenshotGate.mockResolvedValueOnce({ success: true, likely: false, rerollVisible: false })
    await service._captureScreenshot()
    expect(mocks.captureScreenshot).toHaveBeenCalledOnce()
    expect(service._getCurrentCaptureInterval()).toBe(1500)
  })

  it('弱候选未进入文字识别时允许新卡框提前重试一次，强候选失败后保持冷却', async () => {
    const service = createRunningIdleService()
    service.nativeIdleInterval = 250
    mocks.analyzeScreenshot.mockResolvedValue({ success: true, analysis: {
      slotCount: 3, cardCount: 0, augments: [], augmentGate: { ocrSkippedReason: 'no-visible-reroll-buttons' },
    } })
    const frame = Buffer.from('gate')
    await service._analyzeScreenshot(frame)
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(Date.now())
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, confirmedLayout: true })
    await service._analyzeGateScreenshot(frame)
    expect(service.pendingFullCapture).toBe(true)
    await service._analyzeScreenshot(frame)
    await service._analyzeGateScreenshot(frame)
    expect(service.pendingFullCapture).toBe(false)
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(Date.now())
  })

  it('无日志候选时，卡框、标题与重投按钮齐全的首帧立即触发高清 OCR', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.pendingFullCapture = false
    service.candidateStreak = 0
    const full = Buffer.from('full')
    mocks.captureScreenshot.mockResolvedValueOnce({ success: true, buffer: Buffer.from('gate') })
      .mockResolvedValueOnce({ success: true, buffer: full })
    mocks.analyzeScreenshotGate.mockResolvedValue({
      success: true, likely: true, rerollVisible: true, confirmedLayout: true, slotCount: 3,
    })
    mocks.analyzeScreenshot.mockResolvedValue({ success: false })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)

    service._scheduleNextCapture(0, service.runId)
    await vi.advanceTimersByTimeAsync(10)
    expect(mocks.captureScreenshot.mock.calls.map(([options]) => options.thumbnailSize.width)).toEqual([640, 1024])
    expect(mocks.analyzeScreenshot).toHaveBeenCalledExactlyOnceWith(full)
    expect(notify).not.toHaveBeenCalled()
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(Date.now())
    await service._analyzeGateScreenshot(Buffer.from('same-gate'))
    expectNextCaptureToUseGate(service)
    expect(service.pendingFullCapture).toBe(false)
  })

  it('普通候选仍要连续两帧，按钮消失会重新计数', async () => {
    const service = createRunningIdleService()
    service.pendingFullCapture = false
    service.candidateStreak = 0
    const gate = { success: true, likely: true, rerollVisible: true, confirmedLayout: false }
    const check = async result => {
      mocks.analyzeScreenshotGate.mockResolvedValueOnce(result)
      await service._analyzeGateScreenshot(Buffer.from('gate'))
      return service.pendingFullCapture
    }
    expect(await check(gate)).toBe(false)
    expect(await check({ ...gate, rerollVisible: false })).toBe(false)
    expect(await check(gate)).toBe(false)
    expect(await check(gate)).toBe(true)
  })

  it('wakes the idle timer and uses one small visibility frame despite the OCR cooldown', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    service.candidateStreak = 0
    service.pendingFullCapture = false
    service.fullOcrCooldownUntil = Date.now() + 4000
    const frame = Buffer.from('small-gate')
    mocks.tencentSource.getCandidates.mockReturnValue([1, 2, 3].map(id => ({ id, name: `Augment ${id}` })))
    mocks.captureScreenshot.mockResolvedValue({ success: true, buffer: frame })
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 3 })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    service._scheduleNextCapture(1500, service.runId)
    mocks.onTencentCandidates!({ observedAt: Date.now() - 100, receivedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.captureScreenshot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ thumbnailSize: { width: 640, height: 360 } }))
    expect(mocks.analyzeScreenshotGate).toHaveBeenCalledExactlyOnceWith(frame)
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(notify).toHaveBeenCalledTimes(1)
    expect(service.lastDetectedAugmentIds).toEqual(['1', '2', '3'])
    expect(service.captureMode).toBe('active-selection')
  })

  it('does not publish native candidates on a hidden panel, and bounds the faster retries', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    service.interval = 500
    service.idleInterval = 1500
    mocks.tencentSource.getCandidates.mockReturnValue([{ id: 1 }, { id: 2 }, { id: 3 }])
    mocks.captureScreenshot.mockResolvedValue({ success: true, buffer: Buffer.from('hidden') })
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: false, rerollVisible: false })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    mocks.onTencentCandidates!({ observedAt: Date.now(), receivedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(2000)
    expect(notify).not.toHaveBeenCalled()
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(service._getCurrentCaptureInterval()).toBe(1500)
  })

  it('does not reopen a selection that completes while the small gate is in flight', async () => {
    const service = createRunningIdleService()
    mocks.tencentSource.getCandidates.mockReturnValue([{ id: 1 }, { id: 2 }, { id: 3 }])
    let finish!: (value: unknown) => void
    mocks.analyzeScreenshotGate.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    const pending = service._analyzeGateScreenshot(Buffer.from('old-gate'))
    mocks.onTencentSelection!({ at: Date.now(), index: 2, key: 'test_3', id: 3 })
    expect(mocks.logger.info).toHaveBeenCalledWith('[tencent augments]', expect.objectContaining({ event: 'selection-completed', selectedAugmentId: 3 }))
    finish({ success: true, likely: true, rerollVisible: true })
    await pending
    expect(notify).not.toHaveBeenCalled()
    expect(service.lastDetectedAugmentIds).toEqual([])
  })

  it('waits for in-flight OCR before waking capture and discards its superseded result', async () => {
    vi.useFakeTimers()
    const service = createRunningIdleService()
    let finish!: (value: unknown) => void
    mocks.analyzeScreenshot.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const schedule = vi.spyOn(service, '_scheduleNextCapture')
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    const pending = service._drainAnalysisQueue(Buffer.from('old-frame'), service.runId)
    mocks.onTencentCandidates!({ observedAt: Date.now(), receivedAt: Date.now() })
    expect(schedule).not.toHaveBeenCalled()
    finish({ success: true, analysis: { slotCount: 3, cardCount: 3, confidence: 1, isAugmentPhase: true, augments: [{ id: 1 }, { id: 2 }, { id: 3 }] } })
    await pending
    expect(notify).not.toHaveBeenCalled()
    expect(schedule).toHaveBeenCalledExactlyOnceWith(0, service.runId)
  })

  it('does not run title OCR on a small frame when native candidates expire', async () => {
    const service = createRunningIdleService()
    mocks.tencentSource.getCandidates.mockReturnValue(null)
    await service._analyzeScreenshot(Buffer.from('small-gate'), service.runId, { gateResult: { success: true, likely: true, rerollVisible: true }, tencentOnly: true })
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
  })

  it('uses mapped Tencent candidates only after a visible selection gate, without title OCR', async () => {
    const service = createRunningIdleService()
    const candidates = [1, 2, 3, 4].map(id => ({ id, key: `test_${id}`, name: `Augment ${id}`, detectedSlot: id - 1 }))
    mocks.tencentSource.getCandidates.mockReturnValue(candidates)
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 4 })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    await service._analyzeScreenshot(Buffer.from('visible-selection'))
    expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
    expect(service.lastDetectedAugmentIds).toEqual(['1', '2', '3', '4'])
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({ recognitionSource: 'tencent-log' }), service.runId)
  })

  it('falls back to OCR when the log candidate count disagrees with the visible layout', async () => {
    const service = createRunningIdleService()
    mocks.tencentSource.getCandidates.mockReturnValue([{ id: 1 }, { id: 2 }, { id: 3 }])
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: true, rerollVisible: true, slotCount: 4 })
    mocks.analyzeScreenshot.mockResolvedValue({ success: false })
    const frame = Buffer.from('four visible slots')
    await service._analyzeScreenshot(frame)
    expect(mocks.analyzeScreenshot).toHaveBeenCalledWith(frame)
  })

  it.each([3, 4])('escalates a small-frame mismatch with %i native candidates to a full-size frame', async nativeCount => {
    const service = createRunningIdleService()
    service.pendingFullCapture = false
    service.candidateStreak = 0
    const native = [1, 2, 3, 4].slice(0, nativeCount).map((id, detectedSlot) => ({ id, detectedSlot }))
    mocks.tencentSource.getCandidates.mockReturnValue(native)
    const small = Buffer.from('small')
    const full = Buffer.from('full')
    const smallSlotCount = nativeCount === 4 ? 3 : 4
    mocks.analyzeScreenshotGate.mockImplementation(async frame => ({
      success: true, likely: true, rerollVisible: true, confirmedLayout: true, slotCount: frame === small ? smallSlotCount : 4,
    }))
    mocks.captureScreenshot.mockImplementation(async ({ thumbnailSize }) =>
      ({ success: true, buffer: thumbnailSize.width === 640 ? small : full }))
    const augments = [11, 12, 13, 14].map((id, detectedSlot) => ({ id, detectedSlot }))
    mocks.analyzeScreenshot.mockResolvedValue({ success: true, analysis: {
      slotCount: 4, cardCount: 4, augments, isAugmentPhase: true, confidence: 0.95,
      augmentGate: { titleActivity: { likely: true }, rerollButtons: { visible: true } },
    } })
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    expect((await service._captureScreenshot()).stage).toBe('gate')
    expect((await service._captureScreenshot()).stage).toBe('gate')
    expect(notify).not.toHaveBeenCalled()
    expect((await service._captureScreenshot()).stage).toBe('full')
    await vi.waitFor(() => expect(notify).toHaveBeenCalledTimes(1))
    if (nativeCount === 4) {
      expect(mocks.analyzeScreenshot).not.toHaveBeenCalled()
      expect(service.lastDetectedAugmentIds).toEqual(['1', '2', '3', '4'])
    } else {
      expect(mocks.analyzeScreenshot).toHaveBeenCalledExactlyOnceWith(full)
      expect(service.lastDetectedAugmentIds).toEqual(['11', '12', '13', '14'])
    }
  })

  it('publishes a partial four-slot offer between complete three-slot offers', async () => {
    const service = createRunningIdleService()
    vi.spyOn(service, '_savePartialOcrScreenshot').mockImplementation(() => {})
    const send = vi.spyOn(service, '_sendAugmentDetectedPayload').mockImplementation(() => {})
    const results = [[1, 2, 3], [1, 2, 3, null], [1, 2, 3, 4], [1, 2, 3]]
    for (const ids of results) {
      const augments = ids.flatMap((id, detectedSlot) => id === null ? [] : [{ id, detectedSlot }])
      const complete = ids.length === augments.length
      mocks.analyzeScreenshot.mockResolvedValue({ success: true, analysis: {
        slotCount: ids.length, cardCount: augments.length, isAugmentPhase: complete,
        confidence: complete ? 0.95 : 0.5, augments,
        augmentGate: { titleActivity: { likely: true }, rerollButtons: { visible: true } },
      } })
      await service._analyzeScreenshot(Buffer.from('selection frame'))
    }
    expect(send.mock.calls.map(([payload]) => payload.augments.map(augment => augment.id))).toEqual(results)
    const [partial] = send.mock.calls[1]
    expect(partial.augments[3]).toMatchObject({ id: null, missing: true, detectedSlot: 3 })
    expect(service._isCurrentAugmentPayload(partial)).toBe(false)
  })

  it('preserves OCR fallback when Tencent mapping is unavailable or the gate is absent', async () => {
    const service = createRunningIdleService()
    mocks.analyzeScreenshot.mockResolvedValue({ success: false, error: 'fixture-miss' })
    await service._analyzeScreenshot(Buffer.from('frame'))
    expect(mocks.analyzeScreenshot).toHaveBeenCalledTimes(1)
    mocks.tencentSource.getCandidates.mockReturnValue([{ id: 1 }, { id: 2 }, { id: 3 }])
    mocks.analyzeScreenshotGate.mockResolvedValue({ success: true, likely: false, rerollVisible: false })
    await service._analyzeScreenshot(Buffer.from('closed-panel'))
    expect(mocks.analyzeScreenshot).toHaveBeenCalledTimes(2)
  })

  it('does not reopen the overlay when a native pick arrives during title OCR', async () => {
    const service = createRunningIdleService()
    service.lastDetectedAugments = [1, 2, 3, 4].map((id, detectedSlot) => ({ id, detectedSlot }))
    service.lastDetectedAugmentIds = ['1', '2', '3', '4']
    let finish!: (result: unknown) => void
    mocks.analyzeScreenshot.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockResolvedValue(undefined)
    const pending = service._analyzeScreenshot(Buffer.from('old-frame'))
    mocks.onTencentSelection!({ at: Date.now(), index: 3, key: 'test_4', id: 4 })
    finish({ success: true, analysis: { slotCount: 4, cardCount: 4, confidence: 1, isAugmentPhase: true,
      augments: [1, 2, 3, 4].map((id, detectedSlot) => ({ id, detectedSlot })),
    } })
    await pending
    expect(service.lastDetectedAugmentIds).toEqual([])
    expect(notify).not.toHaveBeenCalled()
  })

  it('continues with OCR if the optional Tencent visibility gate throws', async () => {
    const service = createRunningIdleService()
    mocks.tencentSource.getCandidates.mockReturnValue([{ id: 1 }, { id: 2 }, { id: 3 }])
    mocks.analyzeScreenshotGate.mockRejectedValue(new Error('gate unavailable'))
    mocks.analyzeScreenshot.mockResolvedValue({ success: false, error: 'fixture-miss' })
    const frame = Buffer.from('frame')
    await service._analyzeScreenshot(frame)
    expect(mocks.analyzeScreenshot).toHaveBeenCalledWith(frame)
  })

  it('stops the optional source on phase exit and restarts it only in game', () => {
    const service = createRunningIdleService()
    service.setGameflowPhase('InProgress')
    expect(mocks.tencentSource.start).toHaveBeenCalledTimes(1)
    service.setGameflowPhase('ChampSelect')
    expect(mocks.tencentSource.stop).toHaveBeenCalled()
    expect(service.isAnalysisAllowedByGameflow()).toBe(false)
  })

  it('does not keep reading logs when analysis is disabled during a match', () => {
    const service = createRunningIdleService()
    service.setGameflowPhase('InProgress')
    expect(mocks.tencentSource.start).toHaveBeenCalledTimes(1)
    service.setConfig({ enableAnalysis: false })
    expect(mocks.tencentSource.stop).toHaveBeenCalled()
    service.setGameflowPhase('InProgress')
    expect(mocks.tencentSource.start).toHaveBeenCalledTimes(1)
    service.setConfig({ enableAnalysis: true })
    expect(mocks.tencentSource.start).toHaveBeenCalledTimes(2)
  })

  it('delivers the first detection only after the on-demand renderer is ready', async () => {
    const service = createRunningIdleService()
    const payload = { augments: [{ id: 1 }, { id: 2 }, { id: 3 }] }
    service.lastDetectedAugmentIds = ['1', '2', '3']
    service.lastDetectedAugments = payload.augments
    let ready!: () => void
    mocks.prepareWindows.mockReturnValue(new Promise<void>(resolve => { ready = resolve }))
    const send = vi.fn()
    mocks.windows.push({
      isDestroyed: () => false,
      webContents: { getURL: () => 'http://localhost/#/floating-overlay', send },
    })
    const pending = service._sendAugmentDetectedPayload(payload)
    expect(send).not.toHaveBeenCalled()
    ready()
    await pending
    expect(send).toHaveBeenCalledWith('augment-detected', payload)
  })

  it('does not deliver a detection if stopped while its window is loading', async () => {
    const service = createRunningIdleService()
    const payload = { augments: [{ id: 1 }, { id: 2 }, { id: 3 }] }
    service.lastDetectedAugmentIds = ['1', '2', '3']
    service.lastDetectedAugments = payload.augments
    let ready!: () => void
    mocks.prepareWindows.mockReturnValue(new Promise<void>(resolve => { ready = resolve }))
    const send = vi.fn()
    mocks.windows.push({
      isDestroyed: () => false,
      webContents: { getURL: () => 'http://localhost/#/floating-overlay', send },
    })
    const pending = service._sendAugmentDetectedPayload(payload)
    service.stop('gameflow')
    ready()
    await pending
    expect(send).not.toHaveBeenCalled()
  })

  it('does not deliver a stale detection into a restarted run with matching ids', async () => {
    const service = createRunningIdleService()
    const payload = { augments: [{ id: 1 }, { id: 2 }, { id: 3 }] }
    service.lastDetectedAugmentIds = ['1', '2', '3']
    const staleRunId = service.runId

    service.runId++
    await service._sendAugmentDetectedPayload(payload, 'detected', staleRunId)

    expect(mocks.prepareWindows).not.toHaveBeenCalled()
  })

  it('does not let a stale run occupy the restarted capture timer', () => {
    const service = createRunningIdleService()
    const staleRunId = service.runId

    service.runId++
    service._scheduleNextCapture(0, staleRunId)

    expect(service.intervalId).toBeNull()
  })

  it('ignores a gate result that finishes after the run has restarted', async () => {
    const service = createRunningIdleService()
    let resolveGate!: (value: any) => void
    mocks.analyzeScreenshotGate.mockReturnValue(new Promise(resolve => { resolveGate = resolve }))
    const staleRunId = service.runId
    const pending = service._analyzeGateScreenshot(Buffer.from('gate-frame'), staleRunId)

    service.runId++
    service.candidateStreak = 1
    service.pendingFullCapture = false
    resolveGate({ success: true, likely: true, rerollVisible: true, durationMs: 10 })
    await pending

    expect(service.candidateStreak).toBe(1)
    expect(service.pendingFullCapture).toBe(false)
  })

  it('ignores an OCR result that finishes after the run has restarted', async () => {
    const service = createRunningIdleService()
    let resolveAnalysis!: (value: any) => void
    mocks.analyzeScreenshot.mockReturnValue(new Promise(resolve => { resolveAnalysis = resolve }))
    const notify = vi.spyOn(service, '_notifyAugmentDetected').mockImplementation(() => {})
    const staleRunId = service.runId
    const pending = service._analyzeScreenshot(Buffer.from('full-frame'), staleRunId)

    service.runId++
    service.captureMode = 'idle'
    service.lastDetectedAugmentIds = []
    service.lastDetectedAugments = []
    service.detectionCount = 0
    resolveAnalysis({
      success: true,
      timestamp: Date.now(),
      analysis: {
        slotCount: 3, cardCount: 3,
        confidence: 0.95,
        isAugmentPhase: true,
        augments: [{ id: 1 }, { id: 2 }, { id: 3 }],
        slotDiagnostics: [],
        augmentGate: {
          ocrSkippedReason: null,
          titleActivity: { likely: true },
          rerollButtons: { visible: true },
        },
      },
    })
    await pending

    expect(service.captureMode).toBe('idle')
    expect(service.lastDetectedAugmentIds).toEqual([])
    expect(service.lastDetectedAugments).toEqual([])
    expect(service.detectionCount).toBe(0)
    expect(notify).not.toHaveBeenCalled()
  })

  it('consumes a queued full capture before starting OCR', async () => {
    const service = createRunningIdleService()
    const imageBuffer = Buffer.from('full-frame')
    mocks.captureScreenshot.mockResolvedValue({
      success: true,
      buffer: imageBuffer,
      width: 1024,
      height: 576,
    })
    const queueAnalysis = vi.spyOn(service, '_queueAnalysis').mockImplementation(() => {})

    const result = await service._captureScreenshot(service.runId)

    expect(result.stage).toBe('full')
    expect(service.pendingFullCapture).toBe(false)
    expect(service.candidateStreak).toBe(0)
    expect(queueAnalysis).toHaveBeenCalledWith(imageBuffer)
    expectNextCaptureToUseGate(service)
  })

  it('returns to gate backoff when full OCR reports failure', async () => {
    const service = createRunningIdleService()
    const startedAt = Date.now()
    mocks.analyzeScreenshot.mockResolvedValue({ success: false, error: 'ocr-failed' })

    await service._analyzeScreenshot(Buffer.from('full-frame'))

    expect(service.pendingFullCapture).toBe(false)
    expect(service.candidateStreak).toBe(0)
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(startedAt)
    expectNextCaptureToUseGate(service)
  })

  it('returns a gate false positive with no confirmed cards to backoff', async () => {
    const service = createRunningIdleService()
    const startedAt = Date.now()
    mocks.analyzeScreenshot.mockResolvedValue({
      success: true,
      timestamp: Date.now(),
      analysis: {
        slotCount: 3, cardCount: 0,
        confidence: 0,
        isAugmentPhase: false,
        augments: [],
        slotDiagnostics: [],
        augmentGate: {
          ocrSkippedReason: 'selection-ui-not-confirmed',
          titleActivity: { likely: false },
          rerollButtons: { visible: false },
        },
      },
    })

    await service._analyzeScreenshot(Buffer.from('false-positive-frame'))

    expect(service.captureMode).toBe('idle')
    expect(service.pendingFullCapture).toBe(false)
    expect(service.candidateStreak).toBe(0)
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(startedAt)
    expectNextCaptureToUseGate(service)
  })

  it('returns an unconfirmed partial recognition to gate backoff', async () => {
    const service = createRunningIdleService()
    const startedAt = Date.now()
    vi.spyOn(service, '_savePartialOcrScreenshot').mockImplementation(() => {})
    mocks.analyzeScreenshot.mockResolvedValue({
      success: true,
      timestamp: Date.now(),
      analysis: {
        slotCount: 3, cardCount: 1,
        confidence: 0.75,
        isAugmentPhase: false,
        augments: [{ id: 1, name: '测试海克斯', detectedSlot: 0 }],
        slotDiagnostics: [],
        augmentGate: {
          ocrSkippedReason: 'selection-ui-not-confirmed',
          titleActivity: { likely: false },
          rerollButtons: { visible: false },
        },
      },
    })

    await service._analyzeScreenshot(Buffer.from('partial-frame'))

    expect(service.captureMode).toBe('idle')
    expect(service.pendingFullCapture).toBe(false)
    expect(service.candidateStreak).toBe(0)
    expect(service.fullOcrCooldownUntil).toBeGreaterThan(startedAt)
    expectNextCaptureToUseGate(service)
  })

  it.each([undefined, '1'])('keeps partial slot diagnostics opt-in without changing recognition: %s', async (flag) => {
    vi.stubEnv('ARAMGG_GAME_DIAGNOSTICS', flag)
    const service = createRunningIdleService()
    vi.spyOn(service, '_savePartialOcrScreenshot').mockImplementation(() => {})
    mocks.analyzeScreenshot.mockResolvedValue({
      success: true, analysis: {
        slotCount: 3, cardCount: 2, confidence: 0.2, isAugmentPhase: true,
        augments: [{ id: 1413, detectedSlot: 0 }, { id: 1048, detectedSlot: 2 }],
        slotDiagnostics: [], augmentGate: { titleActivity: { likely: true }, rerollButtons: { visible: true } },
      },
    })
    await service._analyzeScreenshot(Buffer.from('partial-frame'))
    if (flag === '1') {
      expect(mocks.logger.debug).toHaveBeenCalledWith('Augment selection UI observed', {
        candidateSlots: [1413, null, 1048], slotCount: 3, cardCount: 2, confidence: 0.2, recognitionSource: 'ocr',
      })
    } else {
      expect(mocks.logger.debug.mock.calls.some(([message]) => message === 'Augment selection UI observed')).toBe(false)
    }
    expect(service.captureMode).toBe('active-selection')
  })
})
