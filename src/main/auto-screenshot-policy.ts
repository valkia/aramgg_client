import { cpus } from 'node:os'

export type AutomaticCaptureMode = 'idle' | 'active-selection'
export type AutomaticCaptureStage = 'gate' | 'full'

export const GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS = 500
export const GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS = 1500
export const GAMEFLOW_CAPTURE_THUMBNAIL_SIZE = { width: 1024, height: 576 } as const
export const GATE_CAPTURE_THUMBNAIL_SIZE = { width: 640, height: 360 } as const
export const SELECTION_CANDIDATE_STREAK_THRESHOLD = 2
export const FULL_OCR_BACKOFF_MS = 4000
export const NATIVE_SELECTION_INTERVAL_MS = 120

type CpuSample = {
    at: number
    idle: number
    total: number
    busy: boolean
    utilization: number | null
}

// Read cumulative CPU times at most once per two seconds of native capture.
// Different entry/exit thresholds keep a busy game from toggling the rate.
export function sampleCaptureCpu(previous: CpuSample | null, now = performance.now(), read = cpus): CpuSample {
    if (previous && now - previous.at < 2000) return previous
    let idle = 0, total = 0
    try {
        for (const { times } of read()) {
            idle += times.idle
            total += times.idle + times.user + times.nice + times.sys + times.irq
        }
    } catch {
        // Capture duration still controls the interval if CPU counters are unavailable.
        return { at: now, idle: 0, total: 0, busy: false, utilization: null }
    }
    const elapsed = previous ? total - previous.total : 0
    const idleDelta = previous ? idle - previous.idle : 0
    const utilization = previous?.total && elapsed > 0 && idleDelta >= 0 && idleDelta <= elapsed
        ? 1 - idleDelta / elapsed : null
    const busy = utilization != null && (previous?.busy ? utilization > 0.70 : utilization >= 0.85)
    return { at: now, idle, total, utilization, busy }
}

export function nativeCaptureInterval(workMs: number, configuredMs: number, mode: AutomaticCaptureMode, busy = false): number {
    const floorMs = mode === 'idle' ? (busy ? 333 : 250) : (busy ? 500 : NATIVE_SELECTION_INTERVAL_MS)
    return Math.min(configuredMs, Math.max(floorMs, Math.ceil(workMs * 4)))
}

// A mapped offer can precede the visible cards. Limit faster probes to the opening animation.
export function candidateGateInterval(intervalMs: number, workMs: number | null, ageMs: number): number {
    if (workMs == null || !(ageMs >= 0 && ageMs < 1200)) return intervalMs
    return Math.min(intervalMs, Math.max(150, Math.ceil(workMs * 3)))
}

export function resolveGameflowCaptureInterval(
    mode: AutomaticCaptureMode,
    activeIntervalMs = GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS,
    idleIntervalMs = GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS
): number {
    return mode === 'active-selection' ? activeIntervalMs : idleIntervalMs
}

export function resolveGameflowNextCaptureDelay({
    mode,
    pendingFullCapture,
    fullOcrCooldownUntil = 0,
    now = Date.now(),
    intervalMs,
    elapsedMs,
}: {
    mode: AutomaticCaptureMode
    pendingFullCapture: boolean
    fullOcrCooldownUntil?: number
    now?: number
    intervalMs: number
    elapsedMs: number
}): number {
    const fullCaptureReady = mode === 'idle' && resolveCaptureStage({
        mode,
        pendingFullCapture,
        fullOcrCooldownUntil,
        now,
    }) === 'full'

    return fullCaptureReady ? 0 : Math.max(0, intervalMs - elapsedMs)
}

export function resolveCaptureModeAfterAnalysis({
    currentMode,
    confirmedSelectionUi,
    hasVisibleAugments,
}: {
    currentMode: AutomaticCaptureMode
    confirmedSelectionUi: boolean
    hasVisibleAugments: boolean
}): AutomaticCaptureMode {
    if (confirmedSelectionUi) {
        return 'active-selection'
    }

    return hasVisibleAugments ? currentMode : 'idle'
}

export function shouldActivateSelectionCapture({
    confirmedSelectionUi,
    recognizedAugmentCount,
    hasVisibleAugments,
}: {
    confirmedSelectionUi: boolean
    recognizedAugmentCount: number
    hasVisibleAugments: boolean
}): boolean {
    return confirmedSelectionUi && (recognizedAugmentCount > 0 || hasVisibleAugments)
}

export function resolveCaptureStage({
    mode,
    pendingFullCapture,
    fullOcrCooldownUntil = 0,
    now = Date.now(),
}: {
    mode: AutomaticCaptureMode
    pendingFullCapture: boolean
    fullOcrCooldownUntil?: number
    now?: number
}): AutomaticCaptureStage {
    if (mode === 'active-selection') {
        return 'full'
    }

    if (pendingFullCapture && (!fullOcrCooldownUntil || now >= fullOcrCooldownUntil)) {
        return 'full'
    }

    return 'gate'
}

export function resolveCandidateStreak({
    gateLikely,
    rerollVisible,
    currentStreak,
}: {
    gateLikely: boolean
    rerollVisible: boolean
    currentStreak: number
}): number {
    return gateLikely && rerollVisible ? currentStreak + 1 : 0
}

export function shouldQueueFullCapture({
    candidateStreak,
    confirmedLayout = false,
    fullOcrCooldownUntil = 0,
    now = Date.now(),
}: {
    candidateStreak: number
    confirmedLayout?: boolean
    fullOcrCooldownUntil?: number
    now?: number
}): boolean {
    const requiredFrames = confirmedLayout ? 1 : SELECTION_CANDIDATE_STREAK_THRESHOLD
    return candidateStreak >= requiredFrames &&
        (!fullOcrCooldownUntil || now >= fullOcrCooldownUntil)
}

export function resolveFullOcrBackoffUntil(now = Date.now()): number {
    return now + FULL_OCR_BACKOFF_MS
}
