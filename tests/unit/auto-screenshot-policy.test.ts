import { describe, expect, it } from 'vitest'
import {
  FULL_OCR_BACKOFF_MS,
  GATE_CAPTURE_THUMBNAIL_SIZE,
  GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS,
  GAMEFLOW_CAPTURE_THUMBNAIL_SIZE,
  GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS,
  candidateGateInterval,
  nativeCaptureInterval,
  resolveCandidateStreak,
  resolveCaptureStage,
  resolveCaptureModeAfterAnalysis,
  resolveFullOcrBackoffUntil,
  resolveGameflowCaptureInterval,
  resolveGameflowNextCaptureDelay,
  sampleCaptureCpu,
  SELECTION_CANDIDATE_STREAK_THRESHOLD,
  shouldQueueFullCapture,
  shouldActivateSelectionCapture,
} from '../../src/main/auto-screenshot-policy.ts'

describe('automatic screenshot policy', () => {
  it('bounds extra checks to a fresh candidate and preserves faster existing schedules', () => {
    expect(candidateGateInterval(250, 45, 70)).toBe(150)
    expect(candidateGateInterval(250, 65, 1199)).toBe(195)
    expect(candidateGateInterval(120, 60, 300)).toBe(120)
    expect(candidateGateInterval(250, 60, 1200)).toBe(250)
    expect(candidateGateInterval(250, 60, -1)).toBe(250)
    expect(candidateGateInterval(500, null, 50)).toBe(500)
  })

  it('bounds native polling on fast frames and backs off on slow displays', () => {
    expect(nativeCaptureInterval(15, 1500, 'idle')).toBe(250)
    expect(nativeCaptureInterval(120, 1500, 'idle')).toBe(480)
    expect(nativeCaptureInterval(1000, 1500, 'idle')).toBe(1500)
    expect(nativeCaptureInterval(20, 500, 'active-selection')).toBe(120)
    expect(nativeCaptureInterval(250, 500, 'active-selection')).toBe(500)
    expect(nativeCaptureInterval(10, 1500, 'idle', true)).toBe(333)
    expect(nativeCaptureInterval(10, 500, 'active-selection', true)).toBe(500)
  })

  it('samples system CPU sparingly and waits for load to subside before speeding up', () => {
    const cpu = (idle: number, user: number) => () => [
      { model: 'test', speed: 0, times: { idle, user, sys: 0, irq: 0, nice: 0 } },
    ]
    const first = sampleCaptureCpu(null, 0, cpu(200, 800))
    expect(first.utilization).toBeNull()
    expect(sampleCaptureCpu(first, 1999, cpu(200, 1800))).toBe(first)
    const busy = sampleCaptureCpu(first, 2000, cpu(350, 1650))
    expect(busy.busy).toBe(true)
    const steady = sampleCaptureCpu(busy, 4000, cpu(550, 2450))
    expect(steady.busy).toBe(true)
    const cool = sampleCaptureCpu(steady, 6000, cpu(850, 3150))
    expect(cool.busy).toBe(false)
    expect(sampleCaptureCpu(cool, 8000, cpu(1050, 3950)).busy).toBe(false)
    expect(sampleCaptureCpu(busy, 4000, () => { throw Error('unavailable') }).utilization).toBeNull()
  })

  it('uses the reduced automatic thumbnail and adaptive intervals', () => {
    expect(GAMEFLOW_CAPTURE_THUMBNAIL_SIZE).toEqual({ width: 1024, height: 576 })
    expect(resolveGameflowCaptureInterval('idle')).toBe(GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS)
    expect(resolveGameflowCaptureInterval('active-selection')).toBe(
      GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS,
    )
  })

  it('enters active mode for a confirmed selection and retains it through transient misses', () => {
    const active = resolveCaptureModeAfterAnalysis({
      currentMode: 'idle',
      confirmedSelectionUi: true,
      hasVisibleAugments: false,
    })
    const retained = resolveCaptureModeAfterAnalysis({
      currentMode: active,
      confirmedSelectionUi: false,
      hasVisibleAugments: true,
    })

    expect(active).toBe('active-selection')
    expect(retained).toBe('active-selection')
  })

  it('returns to idle after the visible augment state has cleared', () => {
    expect(resolveCaptureModeAfterAnalysis({
      currentMode: 'active-selection',
      confirmedSelectionUi: false,
      hasVisibleAugments: false,
    })).toBe('idle')
  })

  it('stays idle when a gate-like frame has no recognized or visible augments', () => {
    expect(shouldActivateSelectionCapture({
      confirmedSelectionUi: true,
      recognizedAugmentCount: 0,
      hasVisibleAugments: false,
    })).toBe(false)
    expect(resolveCaptureModeAfterAnalysis({
      currentMode: 'idle',
      confirmedSelectionUi: false,
      hasVisibleAugments: false,
    })).toBe('idle')
  })

  it('activates after the gate and at least one augment are both confirmed', () => {
    expect(shouldActivateSelectionCapture({
      confirmedSelectionUi: true,
      recognizedAugmentCount: 1,
      hasVisibleAugments: false,
    })).toBe(true)
  })

  it('keeps the gate thumbnail independent from the OCR thumbnail', () => {
    expect(GATE_CAPTURE_THUMBNAIL_SIZE).toEqual({ width: 640, height: 360 })
    expect(GAMEFLOW_CAPTURE_THUMBNAIL_SIZE).toEqual({ width: 1024, height: 576 })
  })

  it('stays on gate frames until a full capture is queued', () => {
    expect(resolveCaptureStage({
      mode: 'idle',
      pendingFullCapture: false,
    })).toBe('gate')
    expect(resolveCaptureStage({
      mode: 'idle',
      pendingFullCapture: true,
    })).toBe('full')
    expect(resolveCaptureStage({
      mode: 'active-selection',
      pendingFullCapture: false,
    })).toBe('full')
  })

  it('does not upgrade while the full OCR cooldown is active', () => {
    const now = 1000
    expect(resolveCaptureStage({
      mode: 'idle',
      pendingFullCapture: true,
      fullOcrCooldownUntil: now + FULL_OCR_BACKOFF_MS,
      now,
    })).toBe('gate')
    expect(resolveCaptureStage({
      mode: 'idle',
      pendingFullCapture: true,
      fullOcrCooldownUntil: now,
      now,
    })).toBe('full')
  })

  it('runs a queued full capture immediately after gate confirmation', () => {
    const now = 1000

    expect(resolveGameflowNextCaptureDelay({
      mode: 'idle',
      pendingFullCapture: true,
      fullOcrCooldownUntil: 0,
      now,
      intervalMs: GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS,
      elapsedMs: 520,
    })).toBe(0)
    expect(resolveGameflowNextCaptureDelay({
      mode: 'idle',
      pendingFullCapture: false,
      now,
      intervalMs: GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS,
      elapsedMs: 520,
    })).toBe(GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS - 520)
    expect(resolveGameflowNextCaptureDelay({
      mode: 'idle',
      pendingFullCapture: true,
      fullOcrCooldownUntil: now + FULL_OCR_BACKOFF_MS,
      now,
      intervalMs: GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS,
      elapsedMs: 520,
    })).toBe(GAMEFLOW_IDLE_CAPTURE_INTERVAL_MS - 520)
    expect(resolveGameflowNextCaptureDelay({
      mode: 'active-selection',
      pendingFullCapture: true,
      now,
      intervalMs: GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS,
      elapsedMs: 120,
    })).toBe(GAMEFLOW_ACTIVE_CAPTURE_INTERVAL_MS - 120)
  })

  it('tracks consecutive gate candidates and queues full capture at the threshold', () => {
    const first = resolveCandidateStreak({
      gateLikely: true,
      rerollVisible: true,
      currentStreak: 0,
    })
    const second = resolveCandidateStreak({
      gateLikely: true,
      rerollVisible: true,
      currentStreak: first,
    })

    expect(first).toBe(1)
    expect(second).toBe(SELECTION_CANDIDATE_STREAK_THRESHOLD)
    expect(shouldQueueFullCapture({
      candidateStreak: second,
      fullOcrCooldownUntil: 0,
    })).toBe(true)
    expect(shouldQueueFullCapture({
      candidateStreak: second,
      fullOcrCooldownUntil: Date.now() + FULL_OCR_BACKOFF_MS,
    })).toBe(false)
  })

  it('resets the candidate streak when the gate stops looking like a selection', () => {
    expect(resolveCandidateStreak({
      gateLikely: true,
      rerollVisible: false,
      currentStreak: 2,
    })).toBe(0)
    expect(resolveCandidateStreak({
      gateLikely: false,
      rerollVisible: true,
      currentStreak: 2,
    })).toBe(0)
  })

  it('computes a future full OCR backoff timestamp', () => {
    const now = 1000
    expect(resolveFullOcrBackoffUntil(now)).toBe(now + FULL_OCR_BACKOFF_MS)
  })
})
