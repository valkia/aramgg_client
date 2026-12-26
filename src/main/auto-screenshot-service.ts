// @ts-nocheck
/**
 * 定时截图服务
 * 功能：定期自动截图、分析和识别海克斯卡片
 *
 * 【重要说明】
 * 浮窗位置已调整到屏幕顶部(top: 2%)，与OCR识别区域(从25%开始)完全不重叠
 * 因此截图时无需隐藏浮窗，避免了闪烁问题
 */

import { CAPTURE_THUMBNAIL_SIZE, captureScreenshot } from './screenshot.ts'
import { captureWindowsGame, stopWindowsGameCapture, warmupWindowsGameCapture } from './modules/windows-game-capture.ts'
import {
    FULL_OCR_BACKOFF_MS,
    GATE_CAPTURE_THUMBNAIL_SIZE,
    NATIVE_SELECTION_INTERVAL_MS,
    candidateGateInterval,
    nativeCaptureInterval,
    resolveCandidateStreak,
    resolveCaptureStage,
    resolveCaptureModeAfterAnalysis,
    resolveFullOcrBackoffUntil,
    resolveGameflowCaptureInterval,
    resolveGameflowNextCaptureDelay,
    sampleCaptureCpu,
    shouldQueueFullCapture,
    shouldActivateSelectionCapture,
} from './auto-screenshot-policy.ts'
import { analyzeScreenshot, analyzeScreenshotGate, warmupImageAnalyzer } from './image-analyzer.ts'
import { isAugmentSlotIndex } from '../shared/augment-slots.ts'
import { BrowserWindow } from 'electron'
import fs from 'fs-extra'
import path from 'path'
import logger from './modules/logger.ts'
import {
    applyAugmentSidePanelWindowLayout,
    applyFloatingWindowLayout,
    ensureAugmentOverlayWindows,
    raiseOverlayWindow,
    refreshVisibleAugmentOverlayOrder,
} from './modules/window-manager.ts'
import { shouldRaiseOverlayWindow } from './modules/overlay-window-state.ts'
import store from './modules/app-store.ts'
import { createTencentAugmentSource } from './services/augments/tencent-augment-runtime.ts'
import { isGameDiagnosticsEnabled } from './services/diagnostics/diagnostic-settings.ts'
import { getPartialOcrScreenshotDir } from './modules/app-paths.ts'
import { MAX_LIVE_ADVISOR_OWNED_AUGMENTS } from '../shared/live-advisor-types.ts'
import {
    createInitialPartialAugmentSelection,
    getAugmentIds,
    getAugmentSlotIds,
    mergePartialAugments,
} from './augment-partial-merge.ts'
import {
    shouldShowAugmentSidePanel,
    shouldShowAugmentTopOverlay,
} from './modules/user-preferences.ts'

const AUTO_SCREENSHOT_SUMMARY_INTERVAL_MS = 2 * 60 * 1000
const ANALYSIS_MISS_LOG_INTERVAL_MS = 60 * 1000
const PARTIAL_OCR_SAVE_INTERVAL_MS = 10000
const PARTIAL_OCR_MAX_FILES = 60
const VISIBLE_AUGMENT_NO_MATCH_GRACE_MS = 1800
const VISIBLE_AUGMENT_PARTIAL_GRACE_MS = 2500
const VISIBLE_AUGMENT_NO_MATCH_MISSES_BEFORE_CLEAR = 2
const VISIBLE_AUGMENT_PARTIAL_MISSES_BEFORE_CLEAR = 3
const FULL_DETECTION_DIAGNOSTIC_REPEAT_MS = 30 * 1000
const MANUAL_AUGMENT_HIDE_MIN_SUPPRESS_MS = 3000

function getSafeTimestampForFile() {
    return logger.toBeijingISOString().replace(/[:.]/g, '-').replace('+08-00', '+0800')
}

function getAugmentSummary(augments = []) {
    return augments.map((aug, index) => {
        if (aug?.missing) {
            return `empty-slot-${aug.detectedSlot ?? index}`
        }

        return `${aug?.name || 'unknown'}(${aug?.id || 'no-id'})`
    }).join(', ') || 'none'
}

function getSlotFingerprints(slotDiagnostics = []) {
    const fingerprints = []
    for (const diagnostic of slotDiagnostics || []) {
        const slot = diagnostic?.slot
        if (isAugmentSlotIndex(slot) && diagnostic.titleFingerprint) {
            fingerprints[slot] = diagnostic.titleFingerprint
        }
    }
    return fingerprints
}

function summarizeSlotDiagnostics(slotDiagnostics = []) {
    return slotDiagnostics.map(diagnostic => {
        return {
            slot: diagnostic.slot,
            matchedId: diagnostic.matchedId ?? null,
            matchedName: diagnostic.matchedName || null,
            rejectedMatchedId: diagnostic.rejectedMatchedId ?? null,
            rejectReason: diagnostic.rejectReason || null,
            text: diagnostic.text || '',
            titleFingerprint: diagnostic.titleFingerprint || null,
            ocrEngine: diagnostic.ocrEngine || null,
        }
    })
}

function summarizeRerollButtons(rerollButtons) {
    if (!rerollButtons) {
        return null
    }

    return {
        visible: rerollButtons.visible === true,
        activeSlots: rerollButtons.activeSlots || [],
        requiredSlots: rerollButtons.requiredSlots ?? null,
        reason: rerollButtons.reason || null,
        samples: (rerollButtons.samples || []).map((sample, slot) => ({
            slot,
            active: sample.active === true,
            buttonLikeRatio: Number((Number(sample.buttonLikeRatio || 0) * 100).toFixed(2)),
            darkRatio: Number((Number(sample.darkRatio || 0) * 100).toFixed(1)),
        })),
    }
}

function summarizeTitleActivity(titleActivity) {
    if (!titleActivity) {
        return null
    }

    return {
        likely: titleActivity.likely === true,
        strongTitleRegions: titleActivity.strongTitleRegions ?? null,
        weakCardRegions: titleActivity.weakCardRegions ?? null,
        samples: (titleActivity.samples || []).map((sample, slot) => ({
            slot,
            brightRatio: Number((Number(sample.brightRatio || 0) * 100).toFixed(2)),
            darkRatio: Number((Number(sample.darkRatio || 0) * 100).toFixed(1)),
        })),
    }
}

function summarizeAugmentGate(gate) {
    if (!gate) {
        return null
    }

    return {
        ocrSkippedReason: gate.ocrSkippedReason || null,
        titleActivity: summarizeTitleActivity(gate.titleActivity),
        rerollButtons: summarizeRerollButtons(gate.rerollButtons),
    }
}

function getChangedSlots(currentIds = [], previousIds = []) {
    const changed = []
    for (let slot = 0; slot < Math.max(currentIds.length, previousIds.length); slot++) {
        if (currentIds[slot] !== previousIds[slot]) {
            changed.push(slot)
        }
    }
    return changed
}

function getPayloadAugmentIds(augments = []) {
    return augments
        .filter(augment => augment && !augment.missing)
        .map(augment => Number(augment?.id ?? augment?.augmentId))
        .filter(id => Number.isSafeInteger(id) && id > 0)
}

function isConfirmedAugmentSelectionUi(analysis = {}) {
    const gate = analysis.augmentGate || {}
    return gate.ocrSkippedReason == null &&
        gate.titleActivity?.likely === true &&
        gate.rerollButtons?.visible === true
}

class AutoScreenshotService {
    constructor() {
        this.tencentSelectionRevision = 0
        this.tencentPickSuppressUntil = 0
        this.tencentCaptureRequested = false
        this.tencentCaptureUntil = 0
        this.tencentCandidateTiming = null
        this.tencentSource = createTencentAugmentSource(details => {
            if (!this.isRunning || !this.enableAnalysis || this.gameflowPhase !== 'InProgress') return
            this.tencentSelectionRevision++
            this.tencentPickSuppressUntil = Date.now() + 2000
            this.tencentCaptureRequested = false
            this.tencentCaptureUntil = 0
            logger.info('[tencent augments]', { event: 'selection-completed',
                observedAt: new Date(details.at).toISOString(), candidateIndex: details.index,
                augmentKey: details.key, selectedAugmentId: details.id, idSource: 'local-catalogue',
            })
            const pickedId = Number(details.id)
            if (Number.isSafeInteger(pickedId) && pickedId > 0 && !this.sessionSelectedAugmentIds.includes(pickedId)) {
                this.sessionSelectedAugmentIds = [...this.sessionSelectedAugmentIds, pickedId]
                    .slice(-MAX_LIVE_ADVISOR_OWNED_AUGMENTS)
                logger.info('[live-advisor] session selected augments updated', {
                    pickedId,
                    myAugments: this.sessionSelectedAugmentIds,
                })
                this._emitLiveAdvisorAugmentChange('selection-completed')
            }
            this.clearAugmentState('tencent-selection-completed')
        }, timing => this._onTencentCandidatesReady(timing), () => this._onStatAnvilOpened())
        this.isRunning = false
        this.intervalId = null
        this.interval = 5000 // 默认5秒
        this.minInterval = 200
        this.stableDetectionInterval = null
        this.idleInterval = null
        this._resetNativeTiming()
        this.allowLayoutRetry = false
        this.lastGateConfirmed = false
        this.selectionTiming = null
        this.captureMode = 'idle'
        this.candidateStreak = 0
        this.pendingFullCapture = false
        this.fullOcrCooldownUntil = 0
        this.gateScreenshotCount = 0
        this.fullOcrScreenshotCount = 0
        this.fullOcrBackoffSkips = 0
        this.automaticThumbnailSize = null
        this.maxScreenshots = 50 // 保留字段但已不再使用（截图直接使用内存 Buffer）
        this.screenshotCount = 0
        this.lastScreenshotTime = null
        this.enableAnalysis = true // 是否启用自动分析
        this.gameflowPhase = null
        this.controlOwner = null
        this.analysisCount = 0 // 分析次数
        this.detectionCount = 0 // 成功检测次数
        this.isCapturing = false
        this.isAnalyzing = false
        this.runId = 0
        this.pendingAnalysisBuffer = null
        this.droppedAnalysisCount = 0
        this.analysisBackpressureSkipCount = 0
        this.lastAnalysisTime = null
        this.lastAnalysisDuration = 0
        this.captureTimeoutMs = 2500
        // Capture the Mac game window even when it is on a secondary display.
        this.preferScreenCapture = process.platform !== 'darwin'
        this.lastSummaryLogAt = 0
        this.lastAnalysisMissLogAt = 0
        this.lastAnalysisMissKey = ''
        this.analysisMissRepeatCount = 0
        this.lastPartialOcrSaveAt = 0
        this.partialOcrSaveInFlight = false
        this.partialOcrSaveCount = 0
        this.lastDetectedAugmentAt = 0
        this.visibleAugmentMissCount = 0
        this.startedAt = 0
        this.firstCaptureLogged = false
        this.firstDetectionLogged = false
        this.performanceMetrics = {
            captureTime: [], // 截图耗时数组
            memoryUsage: [],  // 内存使用量
        }
        // 上一次检测到的海克斯ID列表（用于判断是否需要更新显示）
        this.lastDetectedAugmentIds = []
        this.lastDetectedAugments = []
        this.lastDetectedAugmentSlotFingerprints = []
        this.sessionSelectedAugmentIds = []
        this.liveAdvisorListeners = new Set()
        this.lastFullDetectionDiagnosticKey = ''
        this.lastFullDetectionDiagnosticLogAt = 0
        this.manualHiddenAugmentIds = []
        this.manualHiddenAugmentUntil = 0
        this.lastManualHiddenSuppressLogAt = 0
    }

    /**
     * 启动定时截图
     * @param {number} intervalMs - 截图间隔（毫秒）
     * @returns {boolean} 是否成功启动
     */
    async start(intervalMs = 5000, owner = 'manual') {
        if (this.isRunning) {
            if (owner === 'manual') {
                this.controlOwner = 'manual'
                stopWindowsGameCapture()
            }
            logger.info('Auto screenshot already running')
            return false
        }

        this.interval = Math.max(intervalMs, this.minInterval)
        if (owner === 'manual') {
            this.stableDetectionInterval = null
        }
        this.runId++
        this.isRunning = true
        this.tencentPickSuppressUntil = 0
        this.tencentCaptureRequested = false
        this.tencentCaptureUntil = 0
        this.tencentCandidateTiming = null
        this.controlOwner = owner
        this._syncGameSources()
        this._resetNativeTiming()
        this.allowLayoutRetry = false
        this.lastGateConfirmed = false
        this.selectionTiming = null
        this.captureMode = owner === 'gameflow' ? 'idle' : 'manual'
        this.candidateStreak = 0
        this.pendingFullCapture = false
        this.fullOcrCooldownUntil = 0
        this.gateScreenshotCount = 0
        this.fullOcrScreenshotCount = 0
        this.fullOcrBackoffSkips = 0
        this.screenshotCount = 0
        this.analysisCount = 0
        this.detectionCount = 0
        this.isCapturing = false
        this.isAnalyzing = false
        this.pendingAnalysisBuffer = null
        this.droppedAnalysisCount = 0
        this.analysisBackpressureSkipCount = 0
        this.lastScreenshotTime = null
        this.lastAnalysisTime = null
        this.lastAnalysisDuration = 0
        this.lastSummaryLogAt = 0
        this.lastAnalysisMissLogAt = 0
        this.lastAnalysisMissKey = ''
        this.analysisMissRepeatCount = 0
        this.lastPartialOcrSaveAt = 0
        this.partialOcrSaveInFlight = false
        this.partialOcrSaveCount = 0
        this.lastDetectedAugmentAt = 0
        this.visibleAugmentMissCount = 0
        this.lastDetectedAugmentIds = []
        this.lastDetectedAugments = []
        this.lastDetectedAugmentSlotFingerprints = []
        if (this.gameflowPhase !== 'InProgress') {
            this.sessionSelectedAugmentIds = []
        }
        this.lastFullDetectionDiagnosticKey = ''
        this.lastFullDetectionDiagnosticLogAt = 0
        this.manualHiddenAugmentIds = []
        this.manualHiddenAugmentUntil = 0
        this.lastManualHiddenSuppressLogAt = 0
        this.startedAt = Date.now()
        this.firstCaptureLogged = false
        this.firstDetectionLogged = false
        this.performanceMetrics = {
            captureTime: [],
            memoryUsage: [],
        }

        logger.info('Auto screenshot service started', {
            intervalMs: this.interval,
            idleIntervalMs: this.idleInterval,
            captureMode: this.captureMode,
            thumbnailSize: this._getCurrentThumbnailSize(),
            owner,
        })
        void warmupImageAnalyzer()

        this._scheduleNextCapture(0, this.runId)

        return true
    }

    /**
     * 停止定时截图
     * @returns {boolean} 是否成功停止
     */
    stop(owner = 'manual') {
        if (!this.isRunning) {
            logger.info('Auto screenshot not running')
            return false
        }

        if (owner === 'gameflow' && this.controlOwner === 'manual') {
            logger.info('Auto screenshot is manually controlled; gameflow stop ignored')
            return false
        }

        clearTimeout(this.intervalId)
        this.tencentSource.stop()
        stopWindowsGameCapture()
        this._resetNativeTiming()
        this.tencentCaptureRequested = false
        this.tencentCaptureUntil = 0
        this.isRunning = false
        this.runId++
        this.intervalId = null
        this.pendingAnalysisBuffer = null
        this.controlOwner = null
        this.captureMode = 'idle'
        this.isCapturing = false
        this.isAnalyzing = false

        const runDurationMs = this.startedAt ? Date.now() - this.startedAt : 0
        logger.info(`Auto screenshot service stopped by ${owner}. screenshots=${this.screenshotCount}, analyses=${this.analysisCount}, detections=${this.detectionCount}, replacedPendingAnalyses=${this.droppedAnalysisCount}, backpressureSkippedCaptures=${this.analysisBackpressureSkipCount}, duration=${runDurationMs}ms`)
        return true
    }

    _syncGameSources() {
        const active = this.isRunning && this.enableAnalysis && this.gameflowPhase === 'InProgress'
        if (active) this.tencentSource.start()
        else {
            this.tencentSource.stop()
            this._resetNativeTiming()
            this.tencentCaptureRequested = false
            this.tencentCaptureUntil = 0
        }
        if (active && this.controlOwner === 'gameflow' && this.preferScreenCapture) warmupWindowsGameCapture()
        else stopWindowsGameCapture()
    }

    /**
     * 同步 LCU gameflow 阶段。实际对局的 InProgress 允许 OCR；None 保留游戏窗口兜底。
     */
    setGameflowPhase(phase) {
        this.gameflowPhase = phase || null
        this._syncGameSources()

        if (phase && phase !== 'InProgress' && phase !== 'None') {
            this.pendingAnalysisBuffer = null
            this.candidateStreak = 0
            this.pendingFullCapture = false
            this.fullOcrCooldownUntil = 0
            if (this.sessionSelectedAugmentIds.length > 0) {
                logger.info('[live-advisor] session selected augments cleared', {
                    reason: `gameflow-${phase}`,
                    previousAugments: this.sessionSelectedAugmentIds,
                })
            }
            this.sessionSelectedAugmentIds = []
            this._emitLiveAdvisorAugmentChange(`gameflow-${phase}`)
            this._setCaptureMode('idle', `gameflow-${phase}`)
            if (this.lastDetectedAugmentIds.length > 0) {
                this.clearAugmentState(`gameflow-${phase}`)
            }
        }
    }

    isAnalysisAllowedByGameflow() {
        return !this.gameflowPhase || this.gameflowPhase === 'InProgress' || this.gameflowPhase === 'None'
    }

    getLiveAdvisorAugmentState() {
        const candidateAugments = (this.lastDetectedAugmentIds || [])
            .map(id => Number(id))
            .filter(id => Number.isSafeInteger(id) && id > 0)
            .slice(0, 4)
        return {
            myAugments: [...this.sessionSelectedAugmentIds],
            candidateAugments,
            observedAt: this.lastDetectedAugmentAt || null,
        }
    }

    onLiveAdvisorAugmentChange(listener: (reason: string) => void) {
        if (typeof listener !== 'function') return () => {}
        this.liveAdvisorListeners.add(listener)
        return () => {
            this.liveAdvisorListeners.delete(listener)
        }
    }

    _emitLiveAdvisorAugmentChange(reason: string) {
        for (const listener of this.liveAdvisorListeners) {
            try {
                listener(reason)
            } catch (error) {
                logger.debug('[live-advisor] augment change listener failed', error?.message || String(error))
            }
        }
    }

    restoreSessionSelectedAugments(ids: number[] = []) {
        const normalized = []
        const seen = new Set()
        for (const raw of Array.isArray(ids) ? ids : []) {
            const id = Number(raw)
            if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
            seen.add(id)
            normalized.push(id)
            if (normalized.length >= MAX_LIVE_ADVISOR_OWNED_AUGMENTS) break
        }
        if (normalized.length === 0) return false
        const merged = [...normalized]
        for (const existing of this.sessionSelectedAugmentIds) {
            if (!seen.has(existing) && merged.length < MAX_LIVE_ADVISOR_OWNED_AUGMENTS) {
                seen.add(existing)
                merged.push(existing)
            }
        }
        if (merged.join(',') === this.sessionSelectedAugmentIds.join(',')) return false
        this.sessionSelectedAugmentIds = merged
        logger.info('[live-advisor] session selected augments restored', {
            myAugments: this.sessionSelectedAugmentIds,
        })
        return true
    }

    _isCurrentAnalysisRun(runId) {
        return this.isRunning &&
            runId === this.runId &&
            this.enableAnalysis &&
            this.isAnalysisAllowedByGameflow()
    }

    clearAugmentState(reason = 'gameflow-cleared', notify = true) {
        this.selectionTiming = null
        const previousIds = this.lastDetectedAugmentIds
        const ageMs = this.lastDetectedAugmentAt ? Date.now() - this.lastDetectedAugmentAt : null
        this.lastDetectedAugmentIds = []
        this.lastDetectedAugments = []
        this.lastDetectedAugmentSlotFingerprints = []
        this.lastFullDetectionDiagnosticKey = ''
        this.lastFullDetectionDiagnosticLogAt = 0
        this.manualHiddenAugmentIds = []
        this.manualHiddenAugmentUntil = 0
        this.lastManualHiddenSuppressLogAt = 0
        this.lastDetectedAugmentAt = 0
        this.visibleAugmentMissCount = 0
        this.pendingAnalysisBuffer = null
        this.candidateStreak = 0
        this.pendingFullCapture = false
        this.fullOcrCooldownUntil = 0
        this._setCaptureMode('idle', reason)
        logger.debug('Augment state cleared', {
            reason,
            previousIds,
            ageMs,
        })
        if (notify) {
            this._notifyAugmentCleared(reason)
            this._emitLiveAdvisorAugmentChange(reason)
        }
    }

    /**
     * 安排下一次截图。使用 setTimeout 串行调度，避免截图任务堆积。
     * @private
     */
    _scheduleNextCapture(delayMs = this.interval, runId = this.runId) {
        if (!this.isRunning || runId !== this.runId || this.intervalId) {
            return
        }

        this.intervalId = setTimeout(async () => {
            this.intervalId = null
            if (!this.isRunning || runId !== this.runId) {
                return
            }

            const cycleStart = performance.now()

            await this._captureScreenshot(runId)
            if (!this.isRunning || runId !== this.runId) {
                return
            }

            const elapsed = performance.now() - cycleStart
            const activeInterval = this._getCurrentCaptureInterval()
            const nextDelay = this.controlOwner === 'gameflow'
                ? resolveGameflowNextCaptureDelay({
                    mode: this.captureMode,
                    pendingFullCapture: this.pendingFullCapture,
                    fullOcrCooldownUntil: this.fullOcrCooldownUntil,
                    intervalMs: activeInterval,
                    elapsedMs: elapsed,
                })
                : Math.max(0, activeInterval - elapsed)
            this._scheduleNextCapture(nextDelay, runId)
        }, delayMs)
    }

    _resetNativeTiming() {
        this.nativeIdleInterval = null
        this.fastGateWorkMs = null
        this.nativeFullCaptureMs = null
        this.captureCpu = null
        this.nextEarlyConfirmationAt = 0
    }

    _getCurrentCaptureInterval() {
        if (this.controlOwner === 'gameflow') {
            const now = Date.now()
            if (this.captureMode === 'idle' && now < this.tencentCaptureUntil && this.tencentSource.getCandidates()) {
                const interval = Math.min(this.interval, this.nativeIdleInterval ?? 500, 500)
                return candidateGateInterval(interval, this.fastGateWorkMs, now - this.tencentCandidateTiming?.observedAt)
            }
            const activeInterval = this.nativeFullCaptureMs == null || this.lastAnalysisDuration <= 0
                ? this.interval
                : nativeCaptureInterval(this.nativeFullCaptureMs + this.lastAnalysisDuration,
                    this.interval, 'active-selection', this.captureCpu?.busy)
            return resolveGameflowCaptureInterval(
                this.captureMode,
                activeInterval,
                this.nativeIdleInterval ?? (this.idleInterval || this.interval)
            )
        }

        if (this.lastDetectedAugmentIds.length > 0 && this.stableDetectionInterval) {
            return this.stableDetectionInterval
        }

        return this.interval
    }

    _getCurrentThumbnailSize() {
        if (this.controlOwner === 'gameflow' && this.automaticThumbnailSize) {
            return { ...this.automaticThumbnailSize }
        }

        return { ...CAPTURE_THUMBNAIL_SIZE }
    }

    _getCurrentGateThumbnailSize() {
        return { ...GATE_CAPTURE_THUMBNAIL_SIZE }
    }

    _setCaptureMode(mode, reason) {
        if (this.controlOwner !== 'gameflow' || this.captureMode === mode) {
            return
        }

        const previousMode = this.captureMode
        this.captureMode = mode
        if (mode === 'active-selection') {
            this.candidateStreak = 0
            this.pendingFullCapture = false
            this.fullOcrCooldownUntil = 0
        }
        logger.info('Auto screenshot capture mode changed', {
            previousMode,
            captureMode: mode,
            activeIntervalMs: this._getCurrentCaptureInterval(),
            reason,
        })

        if (this.isRunning && this.intervalId) {
            clearTimeout(this.intervalId)
            this.intervalId = null
            this._scheduleNextCapture(this._getCurrentCaptureInterval(), this.runId)
        }
    }

    _onStatAnvilOpened() {
        if (!this.isRunning || !this.enableAnalysis || this.gameflowPhase !== 'InProgress') return
        this.tencentSelectionRevision++
        this.tencentCaptureRequested = false
        this.tencentCaptureUntil = 0
        this.tencentCandidateTiming = null
        this.clearAugmentState('stat-anvil', this.lastDetectedAugmentIds.length > 0)
    }

    _onTencentCandidatesReady(timing) {
        if (!this.isRunning || !this.enableAnalysis || this.gameflowPhase !== 'InProgress') return
        this.tencentSelectionRevision++
        this.tencentCandidateTiming = timing
        this.tencentCaptureRequested = true
        this.tencentCaptureUntil = Date.now() + 2000
        this.pendingAnalysisBuffer = null
        if (isGameDiagnosticsEnabled()) logger.debug('[tencent augments]', { event: 'capture-requested',
            observedAt: new Date(timing.observedAt).toISOString(),
            readerDelayMs: timing.receivedAt - timing.observedAt,
            captureBusy: this.isCapturing, analysisBusy: this.isAnalyzing,
        })
        this._wakeTencentCapture()
    }

    _wakeTencentCapture() {
        if (!this.tencentCaptureRequested || !this.isRunning || !this.enableAnalysis
            || this.gameflowPhase !== 'InProgress' || this.isCapturing || this.isAnalyzing) return
        clearTimeout(this.intervalId)
        this.intervalId = null
        this._scheduleNextCapture(0, this.runId)
    }

    /**
     * 内部方法：执行单次截图
     * 【注意】浮窗已调整到屏幕顶部，与OCR区域不重叠，无需隐藏
     * @private
     */
    async _captureScreenshot(runId = this.runId) {
        if (this.controlOwner === 'gameflow' && this.tencentSource.isStatAnvilActive()) {
            this.pendingFullCapture = false
            return { success: false, error: 'stat-anvil' }
        }
        if (this.isCapturing) {
            logger.debug('Auto screenshot capture skipped because previous capture is still running')
            return {
                success: false,
                error: 'capture-in-progress',
            }
        }

        if (this.enableAnalysis && this.isAnalysisAllowedByGameflow() && this.isAnalyzing) {
            this.analysisBackpressureSkipCount++
            logger.debug('Auto screenshot capture skipped because OCR analysis is still running')
            return {
                success: false,
                error: 'analysis-backpressure',
            }
        }

        const startTime = performance.now()
        this.isCapturing = true

        try {
            if (this.lastDetectedAugmentIds.length > 0) refreshVisibleAugmentOverlayOrder()
            const tencentGate = this.enableAnalysis && this.controlOwner === 'gameflow'
                && this.tencentCaptureRequested && !!this.tencentSource.getCandidates()
            this.tencentCaptureRequested = false
            const stage = tencentGate ? 'gate' : this.enableAnalysis && this.controlOwner === 'gameflow'
                ? resolveCaptureStage({
                    mode: this.captureMode,
                    pendingFullCapture: this.pendingFullCapture,
                    fullOcrCooldownUntil: this.fullOcrCooldownUntil,
                    now: Date.now(),
                })
                : 'full'
            if (stage === 'full' && this.controlOwner === 'gameflow' && this.captureMode === 'idle') {
                // 门禁升级只允许消费一次；后续是否再次升级由新的门禁帧决定。
                this.pendingFullCapture = false
                this.candidateStreak = 0
            }
            if (stage === 'gate' && this.pendingFullCapture && this.fullOcrCooldownUntil > Date.now()) {
                this.fullOcrBackoffSkips++
            }
            const thumbnailSize = stage === 'gate'
                ? this._getCurrentGateThumbnailSize()
                : this._getCurrentThumbnailSize()
            const automatic = this.controlOwner === 'gameflow' && this.gameflowPhase === 'InProgress' && this.enableAnalysis
            const revision = this.tencentSelectionRevision
            const stale = () => !this.isRunning || runId !== this.runId || (automatic && (
                !this.enableAnalysis || this.gameflowPhase !== 'InProgress' || revision !== this.tencentSelectionRevision
            ))
            const native = automatic && this.preferScreenCapture
                ? await captureWindowsGame(thumbnailSize.width, thumbnailSize.height)
                : null
            // A reroll queued a fresh small gate. Don't block it with a full desktop fallback.
            if (stale()) return { success: false, error: 'capture-stopped' }
            const result = native ? {
                success: true, buffer: native, backend: 'win32-gdi', sourceMs: native.readMs, encodeMs: 0,
            } : await captureScreenshot({
                preferScreen: this.preferScreenCapture,
                timeoutMs: this.captureTimeoutMs,
                thumbnailSize,
            })

            if (stale()) {
                return {
                    success: false,
                    error: 'capture-stopped',
                }
            }

            const endTime = performance.now()
            const captureTimeMs = endTime - startTime
            const nativeCapture = automatic && result.success && (native || result.backend === 'screen-capture-kit')
            this.captureCpu = nativeCapture ? sampleCaptureCpu(this.captureCpu) : null
            this.fastGateWorkMs = null
            this.nativeFullCaptureMs = stage === 'full' && native ? captureTimeMs : null
            if (stage === 'gate') {
                this.nativeIdleInterval = nativeCapture
                    ? nativeCaptureInterval(captureTimeMs, this.idleInterval || this.interval, 'idle', this.captureCpu.busy)
                    : null
            }

            if (result.success) {
                this.screenshotCount++
                this.lastScreenshotTime = Date.now()

                // 记录性能数据
                this._recordPerformance(captureTimeMs)

                logger.debug(`[Auto Screenshot ${this.screenshotCount}] captured in ${captureTimeMs.toFixed(2)}ms`)
                if (!this.firstCaptureLogged) {
                    this.firstCaptureLogged = true
                    logger.info('Auto screenshot first capture completed', {
                        backend: result.backend, sourceMs: result.sourceMs, encodeMs: result.encodeMs,
                        captureTimeMs: Number(captureTimeMs.toFixed(1)),
                        sinceStartMs: this.startedAt ? Date.now() - this.startedAt : 0,
                        preferScreenCapture: this.preferScreenCapture,
                        captureMode: this.captureMode,
                        stage,
                        thumbnailSize,
                    })
                } else if (captureTimeMs > 1000) {
                    logger.warn('Auto screenshot slow capture', {
                        backend: result.backend, sourceMs: result.sourceMs, encodeMs: result.encodeMs,
                        captureTimeMs: Number(captureTimeMs.toFixed(1)),
                        screenshotCount: this.screenshotCount,
                        preferScreenCapture: this.preferScreenCapture,
                    })
                }
                this._logPerformanceSummary()

                if (stage === 'gate') {
                    this.gateScreenshotCount++
                    if (this.enableAnalysis && this.isAnalysisAllowedByGameflow()) {
                        const waitingForVisibility = await this._analyzeGateScreenshot(result.buffer, runId, {
                            startTime, backend: result.backend, gateCaptureMs: Math.round(captureTimeMs),
                        })
                        if (nativeCapture && this._isCurrentAnalysisRun(runId) && this.captureCpu) {
                            const workMs = performance.now() - startTime
                            this.nativeIdleInterval = nativeCaptureInterval(
                                workMs, this.idleInterval || this.interval, 'idle', this.captureCpu.busy)
                            const now = Date.now()
                            if (waitingForVisibility && native && !this.captureCpu.busy && this.captureCpu.utilization != null &&
                                this.captureMode === 'idle' && now < this.tencentCaptureUntil && workMs <= 80) {
                                this.fastGateWorkMs = workMs
                            }
                            // A weak first frame still needs a second small frame. Bound
                            // the extra work even when HUD elements flicker repeatedly.
                            if (native && this.captureMode === 'idle' && this.candidateStreak === 1 &&
                                !this.pendingFullCapture && now >= this.fullOcrCooldownUntil &&
                                now >= this.nextEarlyConfirmationAt && workMs <= 80) {
                                this.nativeIdleInterval = NATIVE_SELECTION_INTERVAL_MS
                                this.nextEarlyConfirmationAt = now + FULL_OCR_BACKOFF_MS
                            }
                        }
                    }
                } else {
                    if (this.controlOwner === 'gameflow') {
                        this.fullOcrScreenshotCount++
                    }
                }

                if (stage !== 'gate' && this.enableAnalysis) {
                    if (this.selectionTiming) this.selectionTiming.fullCaptureMs = Math.round(captureTimeMs)
                    this._queueAnalysis(result.buffer)
                }

                return {
                    ...result,
                    stage,
                }
            } else {
                logger.error('Auto screenshot failed:', result.error)
                return result
            }
        } catch (error) {
            logger.error('Auto screenshot error:', error)
            return {
                success: false,
                error: error.message,
            }
        } finally {
            if (runId === this.runId) {
                this.isCapturing = false
                this._wakeTencentCapture()
            }
        }
    }

    /**
     * 分析小尺寸门禁帧，只判断是否像海克斯选择界面。
     * @private
     */
    async _analyzeGateScreenshot(imageBuffer, runId = this.runId, timing = null) {
        try {
            const revision = this.tencentSelectionRevision
            const gateResult = await analyzeScreenshotGate(imageBuffer)
            if (!this._isCurrentAnalysisRun(runId) || revision !== this.tencentSelectionRevision) {
                logger.debug('Discarded stale augment selection gate result', {
                    runId,
                    currentRunId: this.runId,
                })
                return
            }
            if (!gateResult.success) {
                this.selectionTiming = null
                logger.debug('Augment selection gate analysis failed', {
                    error: gateResult.error,
                })
                this.candidateStreak = 0
                this.pendingFullCapture = false
                return
            }

            const gateLikely = gateResult.likely === true
            const rerollVisible = gateResult.rerollVisible === true
            if (!gateLikely || !rerollVisible) this.selectionTiming = null
            else if (!this.selectionTiming && !this.lastDetectedAugmentIds.length) this.selectionTiming = timing
            const candidates = this.tencentSource.getCandidates()
            if (candidates) {
                if (isGameDiagnosticsEnabled()) logger.debug('[tencent augments]', { event: 'visibility-checked', likely: gateLikely,
                    rerollVisible, durationMs: gateResult.durationMs, captureMode: this.captureMode,
                    strongTitleRegions: gateResult.strongTitleRegions ?? null,
                    weakCardRegions: gateResult.weakCardRegions ?? null,
                })
                if (gateLikely && rerollVisible && candidates.length === gateResult.slotCount) {
                    // Fresh native candidates plus one visible gate need no title OCR/full-size recapture.
                    await this._analyzeScreenshot(imageBuffer, runId, { gateResult, tencentOnly: true })
                    return
                }
            }
            this.candidateStreak = resolveCandidateStreak({
                gateLikely,
                rerollVisible,
                currentStreak: this.candidateStreak,
            })
            // 腾讯候选与小图槽位不一致时仍需连续确认，避免动画帧触发错误布局。
            const confirmedLayout = !candidates && gateResult.confirmedLayout === true
            // 弱候选的高清帧连标题或按钮都没有时，真正的选卡界面可提前再试一次。
            if (this.allowLayoutRetry && confirmedLayout && this.candidateStreak > 0 && this.nativeIdleInterval) {
                this.fullOcrCooldownUntil = 0
            }
            this.pendingFullCapture = shouldQueueFullCapture({
                candidateStreak: this.candidateStreak,
                confirmedLayout,
                fullOcrCooldownUntil: this.fullOcrCooldownUntil,
                now: Date.now(),
            })
            if (this.pendingFullCapture) {
                this.allowLayoutRetry = false
                this.lastGateConfirmed = confirmedLayout
            }
            if (this.pendingFullCapture && candidates && candidates.length !== gateResult.slotCount) {
                logger.info('[tencent augments] checking full-size frame after slot count mismatch', {
                    candidateCount: candidates.length, gateSlotCount: gateResult.slotCount,
                })
            }

            logger.debug('Augment selection gate frame analyzed', {
                runId,
                likely: gateLikely,
                rerollVisible,
                confirmedLayout: gateResult.confirmedLayout,
                candidateStreak: this.candidateStreak,
                pendingFullCapture: this.pendingFullCapture,
                durationMs: gateResult.durationMs,
            })
            return !!candidates && (!gateLikely || !rerollVisible)
        } catch (error) {
            if (!this._isCurrentAnalysisRun(runId)) {
                return
            }
            logger.error('Augment selection gate analysis error:', error)
            this.candidateStreak = 0
            this.pendingFullCapture = false
        }
    }

    /**
     * 进入完整 OCR 冷却，避免对普通 HUD 反复执行 PaddleOCR。
     * @private
     */
    _enterFullOcrBackoff(reason, skippedBeforeOcr = false) {
        this.selectionTiming = null
        this.allowLayoutRetry = skippedBeforeOcr && !this.lastGateConfirmed
        this.fullOcrCooldownUntil = resolveFullOcrBackoffUntil()
        this.candidateStreak = 0
        this.pendingFullCapture = false
        logger.debug('Full OCR backoff engaged', {
            reason,
            until: this.fullOcrCooldownUntil,
        })
    }

    _returnToGateAfterFullOcrMiss(reason, skippedBeforeOcr = false) {
        if (this.controlOwner === 'gameflow' && this.captureMode === 'idle') {
            this._enterFullOcrBackoff(reason, skippedBeforeOcr)
        }
    }

    /**
     * OCR 只保留一个正在运行的任务；忙碌时用最新截图替换待分析截图。
     * @private
     */
    _queueAnalysis(imageBuffer) {
        if (!this.isRunning || !this.enableAnalysis || !imageBuffer || !this.isAnalysisAllowedByGameflow()) {
            return
        }

        if (this.isAnalyzing) {
            this.pendingAnalysisBuffer = imageBuffer
            this.droppedAnalysisCount++
            logger.debug('OCR analysis busy; replaced pending analysis buffer with latest screenshot')
            return
        }

        void this._drainAnalysisQueue(imageBuffer, this.runId)
    }

    /**
     * 串行消费 OCR 队列，队列最多保留最新一帧。
     * @private
     */
    async _drainAnalysisQueue(initialBuffer, runId = this.runId) {
        this.isAnalyzing = true
        let currentBuffer = initialBuffer

        try {
            while (
                currentBuffer &&
                this.isRunning &&
                runId === this.runId &&
                this.enableAnalysis &&
                this.isAnalysisAllowedByGameflow()
            ) {
                const startTime = performance.now()
                await this._analyzeScreenshot(currentBuffer, runId)
                if (!this._isCurrentAnalysisRun(runId)) {
                    break
                }
                this.lastAnalysisDuration = performance.now() - startTime
                this.lastAnalysisTime = Date.now()

                currentBuffer = this.pendingAnalysisBuffer
                this.pendingAnalysisBuffer = null
            }
        } finally {
            if (runId === this.runId) {
                this.isAnalyzing = false
                this._wakeTencentCapture()

                if (this.pendingAnalysisBuffer && this.isRunning && this.enableAnalysis) {
                    const latestBuffer = this.pendingAnalysisBuffer
                    this.pendingAnalysisBuffer = null
                    void this._drainAnalysisQueue(latestBuffer, runId)
                }
            }
        }
    }

    /**
     * 内部方法：分析截图
     * @private
     */
    async _analyzeScreenshot(imageBuffer, runId = this.runId, { gateResult = null, tencentOnly = false } = {}) {
        try {
            const selectionRevision = this.tencentSelectionRevision
            if (Date.now() < this.tencentPickSuppressUntil || this.tencentSource.isStatAnvilActive()) return
            this.analysisCount++
            const analysisStart = performance.now()
            let analysisResult = null
            if (this.tencentSource.getCandidates()) {
                // 693 is candidate availability, not panel visibility. Keep the visual gate.
                try {
                    const gate = gateResult || await analyzeScreenshotGate(imageBuffer)
                    const candidates = this.tencentSource.getCandidates()
                    if (gate.success && gate.likely && gate.rerollVisible && candidates && candidates.length === gate.slotCount) {
                        analysisResult = {
                            success: true, timestamp: Date.now(), recognitionSource: 'tencent-log',
                            analysis: {
                                slotCount: candidates.length, cardCount: candidates.length, confidence: 1, isAugmentPhase: true, augments: candidates,
                                slotDiagnostics: [],
                                augmentGate: { ocrSkippedReason: null, titleActivity: { likely: true }, rerollButtons: { visible: true } },
                            },
                        }
                    }
                } catch { /* The optional gate must not prevent the existing OCR fallback. */ }
            }
            if (selectionRevision !== this.tencentSelectionRevision || (!analysisResult && tencentOnly)) return
            if (!analysisResult) analysisResult = await analyzeScreenshot(imageBuffer)
            // A pick can arrive while OCR/gating is awaiting a result.
            if (selectionRevision !== this.tencentSelectionRevision || Date.now() < this.tencentPickSuppressUntil) return
            const analysisDuration = performance.now() - analysisStart
            if (!this._isCurrentAnalysisRun(runId)) {
                logger.debug('Discarded stale augment OCR result', {
                    runId,
                    currentRunId: this.runId,
                })
                return
            }

            if (!analysisResult.success) {
                this._logAnalysisMiss('analysis-failed', {
                    error: analysisResult.error || 'unknown',
                    durationMs: analysisDuration,
                })
                this._returnToGateAfterFullOcrMiss('analysis-failed')
                return  // 分析失败，不继续处理
            }

            this.lastAnalysisDuration = analysisDuration
            if (this.selectionTiming) {
                this.selectionTiming.analysisMs = Math.round(analysisDuration)
                this.selectionTiming.directTitles = analysisResult.analysis.augmentGate?.directTitles || 0
                this.selectionTiming.reusedTitles = analysisResult.analysis.augmentGate?.reusedTitles || 0
            }
            const { slotCount, cardCount, confidence, isAugmentPhase, augments } = analysisResult.analysis
            const hasVisibleAugments = this.lastDetectedAugmentIds.length > 0
            const sameLayout = this.lastDetectedAugments.length === slotCount
            if (hasVisibleAugments && (cardCount > 0 ||
                analysisResult.analysis.augmentGate?.cardFramesVisible === true)) {
                refreshVisibleAugmentOverlayOrder()
            }
            const confirmedSelectionUi = shouldActivateSelectionCapture({
                confirmedSelectionUi: isConfirmedAugmentSelectionUi(analysisResult.analysis),
                recognizedAugmentCount: cardCount,
                hasVisibleAugments,
            })
            this._setCaptureMode(resolveCaptureModeAfterAnalysis({
                currentMode: this.captureMode,
                confirmedSelectionUi,
                hasVisibleAugments,
            }), confirmedSelectionUi ? 'confirmed-selection-ui' : 'selection-ui-not-confirmed')
            if (!confirmedSelectionUi && !hasVisibleAugments) {
                const skipped = analysisResult.analysis.augmentGate?.ocrSkippedReason
                this._returnToGateAfterFullOcrMiss(
                    cardCount === 0 ? 'no-augments-detected' : 'selection-ui-not-confirmed',
                    skipped === 'no-likely-title-activity' || skipped === 'no-visible-reroll-buttons'
                )
            }

            if (cardCount > 0 && cardCount < slotCount) {
                this._savePartialOcrScreenshot(imageBuffer, analysisResult, analysisDuration, runId)
            }

            if (isGameDiagnosticsEnabled() && isConfirmedAugmentSelectionUi(analysisResult.analysis)) {
                const candidateSlots = Array(slotCount).fill(null)
                const observedAugments = Array.isArray(augments) ? augments : []
                observedAugments.forEach((augment, index) => {
                    const slot = Number.isInteger(augment?.detectedSlot) ? augment.detectedSlot : index
                    if (isAugmentSlotIndex(slot, slotCount) && !augment?.missing) candidateSlots[slot] = augment?.id ?? null
                })
                logger.debug('Augment selection UI observed', {
                    candidateSlots, slotCount, cardCount, confidence, recognitionSource: analysisResult.recognitionSource || 'ocr',
                })
            }

            if (cardCount === slotCount && isAugmentPhase && confidence > 0.9) {
                const normalizedAugments = augments
                // 检查是否与上次检测到的海克斯相同（避免重复通知）
                const currentIds = getAugmentIds(normalizedAugments)
                const changedSlots = getChangedSlots(getAugmentSlotIds(normalizedAugments), getAugmentSlotIds(this.lastDetectedAugments))
                this._logFullDetectionDiagnostics({
                    analysisResult,
                    augments: normalizedAugments,
                    currentIds,
                    changedSlots,
                    analysisDuration,
                    changed: changedSlots.length > 0,
                })

                if (changedSlots.length > 0) {
                    // 新的海克斯组合，更新显示
                    this.detectionCount++
                    this.lastDetectedAugmentIds = currentIds
                    this.lastDetectedAugments = normalizedAugments
                    this.lastDetectedAugmentSlotFingerprints = getSlotFingerprints(analysisResult.analysis.slotDiagnostics)
                    this.lastDetectedAugmentAt = Date.now()
                    this.visibleAugmentMissCount = 0
                    if (analysisResult.recognitionSource === 'tencent-log') {
                        this.tencentCaptureUntil = 0
                        if (isGameDiagnosticsEnabled()) logger.debug('[tencent augments]', { event: 'candidates-applied',
                            candidateSlots: normalizedAugments.map(augment => augment.id),
                            augmentKeys: normalizedAugments.map(augment => augment.key),
                            visibilitySource: 'screenshot-gate',
                            eventToAppliedMs: this.tencentCandidateTiming ? Date.now() - this.tencentCandidateTiming.observedAt : null,
                            readerToAppliedMs: this.tencentCandidateTiming ? Date.now() - this.tencentCandidateTiming.receivedAt : null,
                        })
                    }

                    logger.info(`Augment detected: source=${analysisResult.recognitionSource || 'ocr'}, count=${cardCount}, confidence=${(confidence * 100).toFixed(1)}%, duration=${analysisDuration.toFixed(1)}ms, augments=${getAugmentSummary(normalizedAugments)}`)
                    this._logFirstDetectionLatency('full', analysisDuration)
                    this._notifyAugmentDetected({
                        ...analysisResult,
                        analysis: {
                            ...analysisResult.analysis,
                            augments: normalizedAugments,
                        },
                    }, runId)
                } else {
                    // 与上次相同，跳过通知
                    this.lastDetectedAugmentAt = Date.now()
                    this.visibleAugmentMissCount = 0
                    logger.debug(`[自动分析 ${this.analysisCount}] 海克斯未变化，跳过通知`)
                }
            } else {
                // 检测结果不满足通知条件
                if (cardCount < slotCount) {
                    // 切换或刷新时可能只读到部分标题。
                    // 保留上一轮已显示结果，只有连续 miss 超过宽限才清空。
                    const hadVisibleAugmentOverlay = this.lastDetectedAugmentIds.length > 0
                    const partialMerge = this._mergePartialAugments(
                        augments,
                        analysisResult.analysis.slotDiagnostics || [],
                        slotCount
                    )
                    if (partialMerge) {
                        const mergedAugments = partialMerge.augments
                        this.detectionCount++
                        this.lastDetectedAugments = mergedAugments
                        this.lastDetectedAugmentIds = getAugmentIds(mergedAugments)
                        this.lastDetectedAugmentSlotFingerprints = getSlotFingerprints(analysisResult.analysis.slotDiagnostics)
                        this.lastDetectedAugmentAt = Date.now()
                        this.visibleAugmentMissCount = 0
                        logger.info(`Augment partial update accepted: count=${cardCount}, confidence=${(confidence * 100).toFixed(1)}%, duration=${analysisDuration.toFixed(1)}ms, reason=${partialMerge.reason}, clearedSlots=${partialMerge.changedUnmatchedSlots.join(',') || 'none'}, augments=${getAugmentSummary(mergedAugments)}`)
                        this._logFirstDetectionLatency('partial', analysisDuration)
                        this._notifyAugmentDetected({
                            ...analysisResult,
                            analysis: {
                                ...analysisResult.analysis,
                                augments: mergedAugments,
                                cardCount: mergedAugments.length,
                                partialUpdate: true,
                            },
                        }, runId)
                        return
                    }

                    const initialPartial = isConfirmedAugmentSelectionUi(analysisResult.analysis)
                        ? createInitialPartialAugmentSelection({
                            slotCount,
                            augments,
                            slotDiagnostics: analysisResult.analysis.slotDiagnostics || [],
                        })
                        : null

                    if (initialPartial) {
                        const partialAugments = initialPartial.augments
                        const currentIds = getAugmentIds(partialAugments)
                        const currentSlots = getAugmentSlotIds(partialAugments)
                        const previousSlots = getAugmentSlotIds(this.lastDetectedAugments)
                        const knownSubsetOfPrevious = sameLayout && currentSlots.every((id, slot) => id === null || id === previousSlots[slot])

                        if (!getChangedSlots(currentSlots, previousSlots).length) {
                            this.lastDetectedAugmentAt = Date.now()
                            this.visibleAugmentMissCount = 0
                            logger.debug(`[自动分析 ${this.analysisCount}] Partial augment selection unchanged, skipping notification`)
                            return
                        }

                        if (!knownSubsetOfPrevious) {
                            this.detectionCount++
                            this.lastDetectedAugments = partialAugments
                            this.lastDetectedAugmentIds = currentIds
                            this.lastDetectedAugmentSlotFingerprints = getSlotFingerprints(analysisResult.analysis.slotDiagnostics)
                            this.lastDetectedAugmentAt = Date.now()
                            this.visibleAugmentMissCount = 0
                            logger.info(`Augment partial initial accepted: count=${cardCount}, known=${currentIds.length}, confidence=${(confidence * 100).toFixed(1)}%, duration=${analysisDuration.toFixed(1)}ms, reason=${initialPartial.reason}, missingSlots=${initialPartial.missingSlots.join(',') || 'none'}, augments=${getAugmentSummary(partialAugments)}`)
                            this._logFirstDetectionLatency('partial', analysisDuration)
                            this._notifyAugmentDetected({
                                ...analysisResult,
                                analysis: {
                                    ...analysisResult.analysis,
                                    augments: partialAugments,
                                    cardCount: partialAugments.length,
                                    partialUpdate: true,
                                    partialReason: initialPartial.reason,
                                },
                            }, runId)
                            return
                        }
                    }

                    this._logAnalysisMiss('insufficient-augments', {
                        cardCount,
                        confidence,
                        isAugmentPhase,
                        durationMs: analysisDuration,
                        augments,
                    })

                    const shouldClearVisibleAugments = this._shouldClearVisibleAugmentsAfterMiss({
                        cardCount,
                        augments,
                        cardFramesVisible: analysisResult.analysis.augmentGate?.cardFramesVisible === true,
                    })

                    if (hadVisibleAugmentOverlay && shouldClearVisibleAugments) {
                        const clearReason = cardCount === 0
                            ? 'no-augments-detected'
                            : `partial-augments-detected-count-${cardCount}`
                        const ageMs = this.lastDetectedAugmentAt ? Date.now() - this.lastDetectedAugmentAt : null
                        logger.info('Augment overlay cleared after OCR miss', {
                            reason: clearReason,
                            previousIds: this.lastDetectedAugmentIds,
                            ageMs,
                            cardCount,
                            ocrSkippedReason: analysisResult.analysis.augmentGate?.ocrSkippedReason ?? null,
                            cardFramesVisible: analysisResult.analysis.augmentGate?.cardFramesVisible === true,
                        })
                        this.lastDetectedAugmentIds = []
                        this.lastDetectedAugments = []
                        this.lastDetectedAugmentSlotFingerprints = []
                        this.lastDetectedAugmentAt = 0
                        this.visibleAugmentMissCount = 0
                        this._setCaptureMode('idle', clearReason)
                        this._enterFullOcrBackoff(clearReason)
                        this._notifyAugmentCleared(clearReason)
                    }
                } else if (!isAugmentPhase) {
                    this._logAnalysisMiss('phase-validation-failed', {
                        cardCount,
                        confidence,
                        isAugmentPhase,
                        durationMs: analysisDuration,
                        augments,
                    })
                } else if (confidence <= 0.9) {
                    this._logAnalysisMiss('low-confidence', {
                        cardCount,
                        confidence,
                        isAugmentPhase,
                        durationMs: analysisDuration,
                        augments,
                    })
                }
            }
        } catch (error) {
            if (!this._isCurrentAnalysisRun(runId)) {
                return
            }
            this._returnToGateAfterFullOcrMiss('analysis-error')
            logger.error('Auto screenshot analysis error:', error)
        }
    }

    _logPerformanceSummary(force = false) {
        const now = Date.now()
        if (!force && now - this.lastSummaryLogAt < AUTO_SCREENSHOT_SUMMARY_INTERVAL_MS) {
            return
        }

        this.lastSummaryLogAt = now
        const stats = this.getPerformanceStats()
        logger.info(`Auto screenshot summary: screenshots=${stats.screenshotCount}, gateScreenshots=${stats.gateScreenshotCount}, fullOcrScreenshots=${stats.fullOcrScreenshotCount}, analyses=${stats.analysisCount}, detections=${stats.detectionCount}, replacedPendingAnalyses=${stats.droppedAnalysisCount}, backpressureSkippedCaptures=${stats.analysisBackpressureSkipCount}, fullOcrBackoffSkips=${stats.fullOcrBackoffSkips}, mode=${stats.captureMode}, interval=${stats.activeInterval}ms, thumbnail=${stats.thumbnailSize.width}x${stats.thumbnailSize.height}, avgCapture=${stats.averageCaptureTime}ms, lastAnalysis=${stats.lastAnalysisDuration || 0}ms`)
    }

    _shouldClearVisibleAugmentsAfterMiss({ cardCount, augments = [], cardFramesVisible = false }) {
        if (this.lastDetectedAugmentIds.length === 0) {
            this.visibleAugmentMissCount = 0
            return false
        }

        if (cardFramesVisible) {
            this.visibleAugmentMissCount = 0
            logger.debug('Retaining augment overlay while card frames remain visible', { cardCount })
            return false
        }

        this.visibleAugmentMissCount++

        const elapsedSinceLastDetection = Date.now() - this.lastDetectedAugmentAt
        const detectedIds = new Set(getAugmentIds(augments))
        const hasPreviousId = this.lastDetectedAugmentIds.some(id => detectedIds.has(id))

        if (cardCount > 0 && hasPreviousId) {
            logger.debug(`Retaining augment overlay during partial OCR frame: count=${cardCount}, misses=${this.visibleAugmentMissCount}, elapsed=${elapsedSinceLastDetection}ms`)
            return false
        }

        const graceMs = cardCount === 0
            ? VISIBLE_AUGMENT_NO_MATCH_GRACE_MS
            : VISIBLE_AUGMENT_PARTIAL_GRACE_MS
        const missThreshold = cardCount === 0
            ? VISIBLE_AUGMENT_NO_MATCH_MISSES_BEFORE_CLEAR
            : VISIBLE_AUGMENT_PARTIAL_MISSES_BEFORE_CLEAR

        if (elapsedSinceLastDetection < graceMs || this.visibleAugmentMissCount < missThreshold) {
            logger.debug(`Retaining augment overlay after transient OCR miss: count=${cardCount}, misses=${this.visibleAugmentMissCount}/${missThreshold}, elapsed=${elapsedSinceLastDetection}/${graceMs}ms`)
            return false
        }

        return true
    }

    _mergePartialAugments(augments = [], slotDiagnostics = [], slotCount) {
        return mergePartialAugments({
            slotCount,
            augments,
            slotDiagnostics,
            lastDetectedAugmentIds: this.lastDetectedAugmentIds,
            lastDetectedAugments: this.lastDetectedAugments,
            lastDetectedSlotFingerprints: this.lastDetectedAugmentSlotFingerprints,
        })
    }

    _logFirstDetectionLatency(kind, analysisDuration) {
        if (this.firstDetectionLogged) {
            return
        }

        this.firstDetectionLogged = true
        logger.info('Auto screenshot first augment detection latency', {
            kind,
            sinceStartMs: this.startedAt ? Date.now() - this.startedAt : 0,
            screenshots: this.screenshotCount,
            analyses: this.analysisCount,
            analysisDurationMs: Number(analysisDuration.toFixed(1)),
        })
    }

    _logFullDetectionDiagnostics({
        analysisResult,
        augments = [],
        currentIds = [],
        changedSlots = [],
        analysisDuration = 0,
        changed = false,
    }) {
        if (!isGameDiagnosticsEnabled()) return
        const now = Date.now()
        const slotFingerprints = getSlotFingerprints(analysisResult.analysis.slotDiagnostics || [])
        const recognitionSource = analysisResult.recognitionSource || 'ocr'
        const diagnosticKey = `${recognitionSource}:${currentIds.join(',')}:${slotFingerprints.join(',')}`

        if (
            !changed &&
            diagnosticKey === this.lastFullDetectionDiagnosticKey &&
            now - this.lastFullDetectionDiagnosticLogAt < FULL_DETECTION_DIAGNOSTIC_REPEAT_MS
        ) {
            return
        }

        this.lastFullDetectionDiagnosticKey = diagnosticKey
        this.lastFullDetectionDiagnosticLogAt = now

        logger.debug('Augment full detection diagnostics', {
            recognitionSource,
            changed,
            changedSlots,
            currentIds,
            previousIds: this.lastDetectedAugmentIds,
            augments: augments.map((augment, index) => ({
                slot: Number.isInteger(augment?.detectedSlot) ? augment.detectedSlot : index,
                id: augment?.id ?? null,
                name: augment?.name || '',
                rarity: augment?.rarity || 'unknown',
            })),
            slotFingerprints,
            slotDiagnostics: summarizeSlotDiagnostics(analysisResult.analysis.slotDiagnostics || []),
            rerollButtons: summarizeRerollButtons(analysisResult.analysis.rerollButtons),
            gate: summarizeAugmentGate(analysisResult.analysis.augmentGate),
            analysisDurationMs: Number(analysisDuration.toFixed(1)),
            sinceStartMs: this.startedAt ? now - this.startedAt : 0,
            screenshotCount: this.screenshotCount,
            analysisCount: this.analysisCount,
        })
    }

    _logAnalysisMiss(reason, details = {}) {
        const now = Date.now()
        const cardCount = details.cardCount ?? 'n/a'
        const confidence = Number(details.confidence || 0)
        const key = `${reason}:${cardCount}:${Math.round(confidence * 100)}`

        if (key === this.lastAnalysisMissKey) {
            this.analysisMissRepeatCount++
        } else {
            this.lastAnalysisMissKey = key
            this.analysisMissRepeatCount = 1
        }

        if (now - this.lastAnalysisMissLogAt < ANALYSIS_MISS_LOG_INTERVAL_MS && this.analysisMissRepeatCount > 1) {
            return
        }

        this.lastAnalysisMissLogAt = now
        logger.debug(`Augment analysis not accepted: reason=${reason}, count=${cardCount}, confidence=${(confidence * 100).toFixed(1)}%, duration=${Number(details.durationMs || 0).toFixed(1)}ms, repeats=${this.analysisMissRepeatCount}, augments=${getAugmentSummary(details.augments)}`)
    }

    _savePartialOcrScreenshot(imageBuffer, analysisResult, analysisDuration, runId = this.runId) {
        if (!isGameDiagnosticsEnabled()) return
        const now = Date.now()
        if (this.partialOcrSaveInFlight || now - this.lastPartialOcrSaveAt < PARTIAL_OCR_SAVE_INTERVAL_MS) {
            return
        }

        this.partialOcrSaveInFlight = true
        this.lastPartialOcrSaveAt = now

        const { cardCount, confidence, augments } = analysisResult.analysis
        const filename = `partial-ocr-${getSafeTimestampForFile()}-count${cardCount}-analysis${this.analysisCount}.png`
        const dir = getPartialOcrScreenshotDir()
        const filePath = path.join(dir, filename)

        void (async () => {
            try {
                await fs.ensureDir(dir)
                if (Buffer.isBuffer(imageBuffer)) {
                    await fs.writeFile(filePath, imageBuffer)
                } else {
                    const { default: sharp } = await import('sharp')
                    const { buffer, width, height, channels } = imageBuffer
                    await sharp(buffer, { raw: { width, height, channels } }).png().toFile(filePath)
                }
                if (!this._isCurrentAnalysisRun(runId)) {
                    return
                }
                this.partialOcrSaveCount++
                logger.info(`Saved partial OCR screenshot: count=${cardCount}, confidence=${(confidence * 100).toFixed(1)}%, duration=${analysisDuration.toFixed(1)}ms, path=${filePath}, augments=${getAugmentSummary(augments)}`)
                await this._cleanupPartialOcrScreenshots(dir)
            } catch (error) {
                if (this._isCurrentAnalysisRun(runId)) {
                    logger.warn('Failed to save partial OCR screenshot:', error.message)
                }
            } finally {
                if (runId === this.runId) {
                    this.partialOcrSaveInFlight = false
                }
            }
        })()
    }

    async _cleanupPartialOcrScreenshots(dir) {
        try {
            const files = await fs.readdir(dir)
            const screenshotFiles = []

            for (const file of files) {
                if (!file.startsWith('partial-ocr-') || !file.endsWith('.png')) {
                    continue
                }

                const filePath = path.join(dir, file)
                const stats = await fs.stat(filePath)
                screenshotFiles.push({ filePath, mtimeMs: stats.mtimeMs })
            }

            screenshotFiles.sort((a, b) => b.mtimeMs - a.mtimeMs)
            const staleFiles = screenshotFiles.slice(PARTIAL_OCR_MAX_FILES)

            await Promise.all(staleFiles.map(file => fs.remove(file.filePath)))
        } catch (error) {
            logger.debug('Failed to clean partial OCR screenshots:', error.message)
        }
    }

    _isCurrentAugmentPayload(winrateData) {
        return !getChangedSlots(getAugmentSlotIds(winrateData?.augments), getAugmentSlotIds(this.lastDetectedAugments)).length
    }

    suppressCurrentAugmentOverlay(reason = 'manual-hide') {
        const now = Date.now()
        this.manualHiddenAugmentIds = getAugmentSlotIds(this.lastDetectedAugments)
        this.manualHiddenAugmentUntil = now + MANUAL_AUGMENT_HIDE_MIN_SUPPRESS_MS
        this.lastManualHiddenSuppressLogAt = 0

        logger.info('Augment overlay manually hidden; suppressing immediate reshows', {
            reason,
            augmentIds: this.manualHiddenAugmentIds,
            suppressUntil: this.manualHiddenAugmentUntil,
        })
    }

    _isManualHiddenAugmentSuppressed(winrateData) {
        const payloadIds = getAugmentSlotIds(winrateData?.augments)
        if (!payloadIds.some(Boolean)) {
            return false
        }

        const now = Date.now()
        const minimumSuppressActive = now < this.manualHiddenAugmentUntil
        const sameHiddenSelection = this.manualHiddenAugmentIds.length > 0 &&
            !getChangedSlots(payloadIds, this.manualHiddenAugmentIds).length

        if (!minimumSuppressActive && !sameHiddenSelection) {
            if (this.manualHiddenAugmentIds.length > 0) {
                this.manualHiddenAugmentIds = []
                this.manualHiddenAugmentUntil = 0
            }
            return false
        }

        if (now - this.lastManualHiddenSuppressLogAt > 5000) {
            this.lastManualHiddenSuppressLogAt = now
            logger.info('Augment notification suppressed after manual hide', {
                payloadIds,
                hiddenIds: this.manualHiddenAugmentIds,
                minimumSuppressActive,
                sameHiddenSelection,
            })
        }

        return true
    }

    async _loadAugmentWinratePayload(winrateData) {
        const championId = winrateData.championId
        const augmentIds = getPayloadAugmentIds(winrateData.augments)
        if (!championId || augmentIds.length === 0) {
            return null
        }

        const startedAt = Date.now()
        try {
            const { getChampionAugmentStats } = await import('./data-loader.ts')
            const augmentStats = await getChampionAugmentStats(championId)
            const augmentIdSet = new Set(augmentIds)
            const statById = new Map(
                augmentStats
                    .filter(augment => augmentIdSet.has(Number(augment.augmentId ?? augment.id)))
                    .map(augment => [Number(augment.augmentId ?? augment.id), augment])
            )
            const enrichedAugments = winrateData.augments.map(augment => {
                const augmentId = Number(augment?.id ?? augment?.augmentId)
                const stat = statById.get(augmentId)
                if (!stat || augment?.missing) {
                    return augment
                }

                return {
                    ...augment,
                    ...stat,
                    id: stat.id || stat.augmentId || augment.id,
                    augmentId: stat.augmentId || stat.id || augment.id,
                    detectedSlot: augment.detectedSlot,
                    missing: false,
                }
            })

            logger.debug('Augment winrate enriched in main', {
                championId,
                augmentIds,
                resultCount: statById.size,
                durationMs: Date.now() - startedAt,
            })

            return {
                ...winrateData,
                augments: enrichedAugments,
                winrateInMain: true,
                winratePending: false,
                winrateResultCount: statById.size,
            }
        } catch (error) {
            logger.warn('Failed to enrich augment winrate in main:', error.message)
            return {
                ...winrateData,
                winrateInMain: true,
                winratePending: false,
                winrateError: error.message,
            }
        }
    }

    async _sendAugmentDetectedPayload(winrateData, notifyMode = 'detected', expectedRunId = this.runId) {
        try {
            if (!this.isRunning || expectedRunId !== this.runId || !this._isCurrentAugmentPayload(winrateData)) return
            const readyStartedAt = Date.now()
            await ensureAugmentOverlayWindows()
            const windowReadyWaitMs = Date.now() - readyStartedAt
            if (!this.isRunning || expectedRunId !== this.runId || !this._isCurrentAugmentPayload(winrateData)) return
            if (this._isManualHiddenAugmentSuppressed(winrateData)) {
                return
            }

            const windows = BrowserWindow.getAllWindows()
            // 查找浮动窗口并显示
            const floatingWindow = windows.find(win => {
                const url = win.webContents.getURL()
                return url.includes('floating-overlay')
            })
            const sidePanelWindow = windows.find(win => {
                const url = win.webContents.getURL()
                return url.includes('augment-side-panel')
            })
            let sentToOverlay = false

            if (floatingWindow && !floatingWindow.isDestroyed() && shouldShowAugmentTopOverlay()) {
                if (process.platform === 'darwin' || shouldRaiseOverlayWindow(floatingWindow)) {
                    applyFloatingWindowLayout()
                    logger.info('✨ 显示海克斯浮动窗口')
                    raiseOverlayWindow(floatingWindow, 'floating')
                }
                // 发送数据到浮动窗口
                floatingWindow.webContents.send('augment-detected', winrateData)
                sentToOverlay = true
            } else if (floatingWindow && !floatingWindow.isDestroyed() && floatingWindow.isVisible() && !shouldShowAugmentTopOverlay()) {
                floatingWindow.hide()
            }

            if (sidePanelWindow && !sidePanelWindow.isDestroyed() && shouldShowAugmentSidePanel()) {
                if (process.platform === 'darwin' || shouldRaiseOverlayWindow(sidePanelWindow)) {
                    applyAugmentSidePanelWindowLayout()
                    logger.info('✨ 显示海克斯右侧推荐列表')
                    raiseOverlayWindow(sidePanelWindow, 'augment-side-panel')
                }
                sidePanelWindow.webContents.send('augment-detected', winrateData)
                sentToOverlay = true
            } else if (sidePanelWindow && !sidePanelWindow.isDestroyed() && sidePanelWindow.isVisible() && !shouldShowAugmentSidePanel()) {
                sidePanelWindow.hide()
            }

            if (!sentToOverlay && shouldShowAugmentTopOverlay()) {
                logger.warn('⚠️ 未找到可用海克斯浮窗，将数据发送给所有窗口')
                // 如果找不到浮动窗口，发送给所有窗口
                windows.forEach(window => {
                    if (!window.isDestroyed()) {
                        window.webContents.send('augment-detected', winrateData)
                    }
                })
            }

            if (sentToOverlay && this.selectionTiming) {
                const { startTime, ...stages } = this.selectionTiming
                this.selectionTiming = null
                logger.info('Augment first overlay notification', {
                    ...stages, windowReadyWaitMs, gateStartToSendMs: Math.round(performance.now() - startTime),
                })
            }
            logger.debug('Augment detection notification sent', {
                championId: winrateData.championId || null,
                augmentIds: winrateData.augments.map(augment => augment.id),
                partialUpdate: winrateData.partialUpdate,
                analysisConfidence: winrateData.analysisConfidence,
                notifyMode,
                winrateInMain: winrateData.winrateInMain === true,
                winratePending: winrateData.winratePending === true,
                winrateResultCount: winrateData.winrateResultCount ?? null,
                floatingWindowFound: !!floatingWindow && !floatingWindow.isDestroyed(),
                windowReadyWaitMs,
                sinceAnalysisMs: Number.isFinite(winrateData.timestamp) ? Date.now() - winrateData.timestamp : null,
                sinceStartMs: this.startedAt ? Date.now() - this.startedAt : 0,
                sinceLastCaptureMs: this.lastScreenshotTime ? Date.now() - this.lastScreenshotTime : 0,
            })
        } catch (error) {
            logger.error('Failed to notify windows:', error)
        }
    }

    /**
     * 通知所有窗口有新的海克斯检测
     * @private
     */
    async _notifyAugmentDetected(analysisResult, runId = this.runId) {
        try {
            if (!this._isCurrentAnalysisRun(runId)) {
                return
            }
            this._emitLiveAdvisorAugmentChange('candidates-detected')
            // 从store中获取缓存的英雄ID
            const championId = store.get('lastSelectedChampionId')

            if (!championId) {
                logger.warn('⚠️ 未找到缓存的英雄ID，海克斯推荐可能无法显示胜率数据')
            } else {
                logger.debug(`📌 使用缓存的英雄ID: ${championId}`)
            }

            const baseWinrateData = {
                success: true,
                gamePhase: 'augment-select',
                championId: championId || null, // 添加英雄ID
                augments: analysisResult.analysis.augments.map((aug, index) => ({
                    id: aug.id ?? null,
                    name: aug.name || '',
                    rarity: aug.rarity || 'unknown',
                    confidence: aug.confidence ?? null,
                    detectedSlot: Number.isInteger(aug.detectedSlot) ? aug.detectedSlot : index,
                    missing: aug.missing === true,
                })),
                analysisConfidence: analysisResult.analysis.confidence,
                partialUpdate: analysisResult.analysis.partialUpdate === true,
                analysisDiagnostics: {
                    gateStartedAt: this.selectionTiming
                        ? Date.now() - Math.round(performance.now() - this.selectionTiming.startTime) : null,
                    slots: summarizeSlotDiagnostics(analysisResult.analysis.slotDiagnostics || []),
                    rerollButtons: summarizeRerollButtons(analysisResult.analysis.rerollButtons),
                    gate: summarizeAugmentGate(analysisResult.analysis.augmentGate),
                },
                timestamp: analysisResult.timestamp,
                dataSource: 'auto-analysis',
                winrateInMain: false,
                winratePending: false,
            }

            const shouldEnrichWinrate = !!championId && getPayloadAugmentIds(baseWinrateData.augments).length > 0
            if (!shouldEnrichWinrate) {
                this._sendAugmentDetectedPayload(baseWinrateData, 'detected', runId)
                return
            }

            // A cached lookup can finish in this turn. Do not hold the first
            // overlay for disk I/O, and never let pending overwrite late stats.
            const timeoutToken = Symbol('augment-winrate-pending')
            const enrichPromise = this._loadAugmentWinratePayload(baseWinrateData)
            const quickPayload = await Promise.race([
                enrichPromise,
                new Promise(resolve => setImmediate(() => resolve(timeoutToken))),
            ])
            if (!this._isCurrentAnalysisRun(runId)) {
                return
            }

            if (quickPayload && quickPayload !== timeoutToken) {
                this._sendAugmentDetectedPayload(quickPayload, 'main-winrate-inline', runId)
                return
            }

            await this._sendAugmentDetectedPayload({
                ...baseWinrateData,
                winratePending: true,
            }, 'main-winrate-pending', runId)

            enrichPromise.then((enrichedPayload) => {
                if (!this._isCurrentAnalysisRun(runId) ||
                    !enrichedPayload || !this._isCurrentAugmentPayload(enrichedPayload)) {
                    return
                }

                this._sendAugmentDetectedPayload(enrichedPayload, 'main-winrate-late', runId)
            }).catch(error => {
                if (this._isCurrentAnalysisRun(runId)) {
                    logger.warn('Late augment winrate enrichment failed:', error.message)
                }
            })
        } catch (error) {
            logger.error('Failed to notify windows:', error)
        }
    }

    /**
     * Notify renderers that the augment selection has disappeared.
     * @private
     */
    _notifyAugmentCleared(reason = 'unknown') {
        try {
            const windows = BrowserWindow.getAllWindows()
            const payload = {
                success: true,
                gamePhase: 'augment-cleared',
                reason,
                timestamp: Date.now(),
                dataSource: 'auto-analysis',
            }

            windows.forEach(window => {
                if (!window.isDestroyed()) {
                    window.webContents.send('augment-cleared', payload)
                }
            })

            const floatingWindow = windows.find(win => {
                const url = win.webContents.getURL()
                return url.includes('floating-overlay')
            })
            const wasFloatingWindowVisible = !!floatingWindow && !floatingWindow.isDestroyed() && floatingWindow.isVisible()
            // Mac 被游戏遮挡的面板 isVisible() 可能为 false，仍需显式隐藏。
            if (floatingWindow && !floatingWindow.isDestroyed() &&
                (wasFloatingWindowVisible || process.platform === 'darwin')) {
                floatingWindow.hide()
                logger.debug('Hidden augment floating window after selection disappeared')
            }

            const sidePanelWindow = windows.find(win => {
                const url = win.webContents.getURL()
                return url.includes('augment-side-panel')
            })
            const wasSidePanelWindowVisible = !!sidePanelWindow && !sidePanelWindow.isDestroyed() && sidePanelWindow.isVisible()
            if (sidePanelWindow && !sidePanelWindow.isDestroyed() &&
                (wasSidePanelWindowVisible || process.platform === 'darwin')) {
                sidePanelWindow.hide()
                logger.debug('Hidden augment side panel window after selection disappeared')
            }

            logger.debug('Augment clear notification sent', {
                reason,
                windowCount: windows.length,
                floatingWindowWasVisible: wasFloatingWindowVisible,
                sidePanelWindowWasVisible: wasSidePanelWindowVisible,
            })
        } catch (error) {
            logger.error('Failed to notify augment cleared:', error)
        }
    }

    /**
     * 记录性能指标
     * @private
     */
    _recordPerformance(captureTimeMs) {
        this.performanceMetrics.captureTime.push(captureTimeMs)

        // 只保留最近100条记录
        if (this.performanceMetrics.captureTime.length > 100) {
            this.performanceMetrics.captureTime.shift()
        }

        // 获取内存使用情况
        if (process.memoryUsage) {
            const memUsage = process.memoryUsage()
            this.performanceMetrics.memoryUsage.push(memUsage.heapUsed / 1024 / 1024) // MB

            if (this.performanceMetrics.memoryUsage.length > 100) {
                this.performanceMetrics.memoryUsage.shift()
            }
        }
    }

    /**
     * 获取性能统计
     * @returns {Object} 性能指标
     */
    getPerformanceStats() {
        const captureTimes = this.performanceMetrics.captureTime
        const memoryUsages = this.performanceMetrics.memoryUsage

        if (captureTimes.length === 0) {
            return {
                isRunning: this.isRunning,
                screenshotCount: this.screenshotCount,
                analysisCount: this.analysisCount,
                detectionCount: this.detectionCount,
                droppedAnalysisCount: this.droppedAnalysisCount,
                analysisBackpressureSkipCount: this.analysisBackpressureSkipCount,
                fullOcrBackoffSkips: this.fullOcrBackoffSkips,
                partialOcrSaveCount: this.partialOcrSaveCount,
                gateScreenshotCount: this.gateScreenshotCount,
                fullOcrScreenshotCount: this.fullOcrScreenshotCount,
                candidateStreak: this.candidateStreak,
                pendingFullCapture: this.pendingFullCapture,
                gameflowPhase: this.gameflowPhase,
                analysisPausedByGameflow: !this.isAnalysisAllowedByGameflow(),
                controlOwner: this.controlOwner,
                isCapturing: this.isCapturing,
                isAnalyzing: this.isAnalyzing,
                captureTimeoutMs: this.captureTimeoutMs,
                preferScreenCapture: this.preferScreenCapture,
                interval: this.interval,
                stableDetectionInterval: this.stableDetectionInterval,
                idleInterval: this.idleInterval,
                captureMode: this.captureMode,
                thumbnailSize: this._getCurrentThumbnailSize(),
                activeInterval: this._getCurrentCaptureInterval(),
                averageCaptureTime: 0,
                maxCaptureTime: 0,
                minCaptureTime: 0,
                averageMemory: 0,
                maxMemory: 0,
                performanceLevel: this._assessPerformanceLevel(0, 0),
            }
        }

        const avgCapture = captureTimes.reduce((a, b) => a + b, 0) / captureTimes.length
        const maxCapture = Math.max(...captureTimes)
        const minCapture = Math.min(...captureTimes)

        const avgMemory =
            memoryUsages.length > 0
                ? memoryUsages.reduce((a, b) => a + b, 0) / memoryUsages.length
                : 0
        const maxMemory = memoryUsages.length > 0 ? Math.max(...memoryUsages) : 0

        return {
            isRunning: this.isRunning,
            screenshotCount: this.screenshotCount,
            analysisCount: this.analysisCount,
            detectionCount: this.detectionCount,
            droppedAnalysisCount: this.droppedAnalysisCount,
            analysisBackpressureSkipCount: this.analysisBackpressureSkipCount,
            fullOcrBackoffSkips: this.fullOcrBackoffSkips,
            partialOcrSaveCount: this.partialOcrSaveCount,
            gateScreenshotCount: this.gateScreenshotCount,
            fullOcrScreenshotCount: this.fullOcrScreenshotCount,
            candidateStreak: this.candidateStreak,
            pendingFullCapture: this.pendingFullCapture,
            gameflowPhase: this.gameflowPhase,
            analysisPausedByGameflow: !this.isAnalysisAllowedByGameflow(),
            controlOwner: this.controlOwner,
            isCapturing: this.isCapturing,
            isAnalyzing: this.isAnalyzing,
            captureTimeoutMs: this.captureTimeoutMs,
            preferScreenCapture: this.preferScreenCapture,
            lastAnalysisTime: this.lastAnalysisTime,
            lastAnalysisDuration: parseFloat(this.lastAnalysisDuration.toFixed(2)),
            detectionRate: this.analysisCount > 0 ? (this.detectionCount / this.analysisCount * 100).toFixed(1) : 0,
            interval: this.interval,
            lastScreenshotTime: this.lastScreenshotTime,
            averageCaptureTime: parseFloat(avgCapture.toFixed(2)),
            maxCaptureTime: parseFloat(maxCapture.toFixed(2)),
            minCaptureTime: parseFloat(minCapture.toFixed(2)),
            averageMemory: parseFloat(avgMemory.toFixed(2)),
            maxMemory: parseFloat(maxMemory.toFixed(2)),
            performanceLevel: this._assessPerformanceLevel(avgCapture, avgMemory),
            stableDetectionInterval: this.stableDetectionInterval,
            idleInterval: this.idleInterval,
            captureMode: this.captureMode,
            thumbnailSize: this._getCurrentThumbnailSize(),
            activeInterval: this._getCurrentCaptureInterval(),
        }
    }

    /**
     * 评估性能等级
     * @private
     */
    _assessPerformanceLevel(captureTimeMs, memoryMB) {
        if (captureTimeMs < 100 && memoryMB < 200) {
            return {
                level: 'excellent',
                score: 95,
                label: '优秀 - 对游戏基本无影响',
                color: '#27ae60',
            }
        } else if (captureTimeMs < 200 && memoryMB < 300) {
            return {
                level: 'good',
                score: 85,
                label: '良好 - 对游戏影响很小',
                color: '#f39c12',
            }
        } else if (captureTimeMs < 500 && memoryMB < 500) {
            return {
                level: 'fair',
                score: 70,
                label: '一般 - 可能有轻微影响',
                color: '#e67e22',
            }
        } else {
            return {
                level: 'poor',
                score: 50,
                label: '较差 - 可能影响游戏性能',
                color: '#e74c3c',
            }
        }
    }

    /**
     * 设置配置
     * @param {Object} config - 配置对象
     */
    setConfig(config) {
        if (config.interval !== undefined && config.interval > 0) {
            this.interval = Math.max(config.interval, this.minInterval)
        }
        if (Object.prototype.hasOwnProperty.call(config, 'stableDetectionInterval')) {
            const stableDetectionInterval = Number(config.stableDetectionInterval)
            this.stableDetectionInterval = stableDetectionInterval > 0
                ? Math.max(stableDetectionInterval, this.minInterval)
                : null
        }
        if (Object.prototype.hasOwnProperty.call(config, 'idleInterval')) {
            const idleInterval = Number(config.idleInterval)
            this.idleInterval = idleInterval > 0
                ? Math.max(idleInterval, this.minInterval)
                : null
        }
        if (config.automaticThumbnailSize) {
            const width = Number(config.automaticThumbnailSize.width)
            const height = Number(config.automaticThumbnailSize.height)
            if (width > 0 && height > 0) {
                this.automaticThumbnailSize = { width, height }
            }
        }
        if (config.maxScreenshots !== undefined && config.maxScreenshots > 0) {
            this.maxScreenshots = config.maxScreenshots
        }
        if (config.enableAnalysis !== undefined) {
            this.enableAnalysis = config.enableAnalysis
        }
        if (config.captureTimeoutMs !== undefined && config.captureTimeoutMs > 0) {
            this.captureTimeoutMs = config.captureTimeoutMs
        }
        if (config.preferScreenCapture !== undefined) {
            this.preferScreenCapture = config.preferScreenCapture !== false
        }
        if (config.enableAnalysis !== undefined || config.preferScreenCapture !== undefined) this._syncGameSources()
    }

    /**
     * 获取当前配置
     */
    getConfig() {
        return {
            isRunning: this.isRunning,
            interval: this.interval,
            maxScreenshots: this.maxScreenshots,
            enableAnalysis: this.enableAnalysis,
            screenshotCount: this.screenshotCount,
            analysisCount: this.analysisCount,
            detectionCount: this.detectionCount,
            droppedAnalysisCount: this.droppedAnalysisCount,
            analysisBackpressureSkipCount: this.analysisBackpressureSkipCount,
            fullOcrBackoffSkips: this.fullOcrBackoffSkips,
            partialOcrSaveCount: this.partialOcrSaveCount,
            gateScreenshotCount: this.gateScreenshotCount,
            fullOcrScreenshotCount: this.fullOcrScreenshotCount,
            candidateStreak: this.candidateStreak,
            pendingFullCapture: this.pendingFullCapture,
            gameflowPhase: this.gameflowPhase,
            analysisPausedByGameflow: !this.isAnalysisAllowedByGameflow(),
            controlOwner: this.controlOwner,
            isCapturing: this.isCapturing,
            isAnalyzing: this.isAnalyzing,
            captureTimeoutMs: this.captureTimeoutMs,
            preferScreenCapture: this.preferScreenCapture,
            stableDetectionInterval: this.stableDetectionInterval,
            idleInterval: this.idleInterval,
            captureMode: this.captureMode,
            thumbnailSize: this._getCurrentThumbnailSize(),
            activeInterval: this._getCurrentCaptureInterval(),
            systemCpuPercent: this.captureCpu?.utilization == null
                ? null : Math.round(this.captureCpu.utilization * 100),
            cpuBackoff: this.captureCpu?.busy === true,
            lastAnalysisDuration: parseFloat(this.lastAnalysisDuration.toFixed(2)),
        }
    }

    getRecentAugmentDiagnostic() {
        const detectedAt = this.lastDetectedAugmentAt || null
        return {
            detectedAt,
            ageMs: detectedAt ? Date.now() - detectedAt : null,
            ids: [...this.lastDetectedAugmentIds],
            augments: this.lastDetectedAugments.map((augment, index) => ({
                slot: Number.isInteger(augment?.detectedSlot) ? augment.detectedSlot : index,
                id: augment?.id ?? augment?.augmentId ?? null,
                augmentId: augment?.augmentId ?? augment?.id ?? null,
                name: augment?.name || '',
                rarity: augment?.rarity || 'unknown',
                detectedSlot: Number.isInteger(augment?.detectedSlot) ? augment.detectedSlot : index,
                missing: Boolean(augment?.missing),
            })),
            slotFingerprints: [...this.lastDetectedAugmentSlotFingerprints],
        }
    }

    /**
     * 重置服务
     */
    reset() {
        this.stop()
        this.tencentSource.stop()
        this.tencentSelectionRevision++
        this.tencentPickSuppressUntil = 0
        this.tencentCaptureRequested = false
        this.tencentCaptureUntil = 0
        this.tencentCandidateTiming = null
        this.screenshotCount = 0
        this.analysisCount = 0
        this.detectionCount = 0
        this.droppedAnalysisCount = 0
        this.analysisBackpressureSkipCount = 0
        this.lastScreenshotTime = null
        this.lastAnalysisTime = null
        this.lastAnalysisDuration = 0
        this.lastSummaryLogAt = 0
        this.lastAnalysisMissLogAt = 0
        this.lastAnalysisMissKey = ''
        this.analysisMissRepeatCount = 0
        this.lastPartialOcrSaveAt = 0
        this.partialOcrSaveInFlight = false
        this.partialOcrSaveCount = 0
        this.pendingAnalysisBuffer = null
        this.stableDetectionInterval = null
        this.idleInterval = null
        this._resetNativeTiming()
        this.allowLayoutRetry = false
        this.lastGateConfirmed = false
        this.selectionTiming = null
        this.captureMode = 'idle'
        this.candidateStreak = 0
        this.pendingFullCapture = false
        this.fullOcrCooldownUntil = 0
        this.gateScreenshotCount = 0
        this.fullOcrScreenshotCount = 0
        this.fullOcrBackoffSkips = 0
        this.automaticThumbnailSize = null
        this.gameflowPhase = null
        this.controlOwner = null
        this.isCapturing = false
        this.isAnalyzing = false
        this.lastDetectedAugmentIds = []
        this.lastDetectedAugments = []
        this.lastDetectedAugmentSlotFingerprints = []
        this.sessionSelectedAugmentIds = []
        this.lastFullDetectionDiagnosticKey = ''
        this.lastFullDetectionDiagnosticLogAt = 0
        this.manualHiddenAugmentIds = []
        this.manualHiddenAugmentUntil = 0
        this.lastManualHiddenSuppressLogAt = 0
        this.lastDetectedAugmentAt = 0
        this.visibleAugmentMissCount = 0
        this.startedAt = 0
        this.firstCaptureLogged = false
        this.firstDetectionLogged = false
        this.runId++
        this.performanceMetrics = {
            captureTime: [],
            memoryUsage: [],
        }
    }
}

// 导出单例
export default new AutoScreenshotService()
