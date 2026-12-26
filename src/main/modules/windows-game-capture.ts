import { utilityProcess, type UtilityProcess } from 'electron'
import { fileURLToPath } from 'node:url'
import { isWindowsGameFrontmost } from './windows-game-window.ts'
import logger from './logger.ts'

const STARTUP_TIMEOUT_MS = 3000
const READY_WAIT_MS = 200
const FRAME_TIMEOUT_MS = 600
const RETRY_DELAYS_MS = [0, 5000, 30_000]

type Frame = { pixels: Uint8Array | null; readMs: number }
type CaptureWorker = {
    child: UtilityProcess
    startup: NodeJS.Timeout | null
    onReady: (() => void) | null
    pending: ((frame: Frame | null) => void) | null
}
let worker: CaptureWorker | null = null
let retryAt = 0
let failures = 0

function disposeWorker() {
    const current = worker
    worker = null
    if (current?.startup) clearTimeout(current.startup)
    current?.pending?.(null)
    current?.child.kill()
}

export function stopWindowsGameCapture() {
    failures = 0
    retryAt = 0
    disposeWorker()
}

function fail(reason: string) {
    const retryMs = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]
    failures++
    retryAt = Date.now() + retryMs
    logger.warn('[capture] Windows frame unavailable, using Electron', { reason, retryMs })
    disposeWorker()
    // The next reroll can arrive immediately. Preload one replacement, then back off.
    if (failures === 1) warmupWindowsGameCapture()
}

// Loading the native bindings does not read any pixels. Keep it off the first frame's deadline.
export function warmupWindowsGameCapture() {
    if (process.platform !== 'win32' || worker || Date.now() < retryAt) return
    try {
        const start = performance.now()
        const entry = fileURLToPath(new URL('./windows-frame-worker.js', import.meta.url))
        const child = utilityProcess.fork(entry, [], { serviceName: 'ARAMGG game capture' })
        const current: CaptureWorker = {
            child, pending: null, onReady: null,
            startup: setTimeout(() => fail('startup timeout'), STARTUP_TIMEOUT_MS),
        }
        worker = current
        child.on('message', (message: Frame | { ready: true }) => {
            if (worker !== current) return
            if ('ready' in message) {
                if (!current.startup) return
                clearTimeout(current.startup)
                current.startup = null
                logger.info('[capture] Windows worker ready', { startupMs: Math.round(performance.now() - start) })
                current.onReady?.()
            } else current.pending?.(message)
        })
        child.on('exit', () => { if (worker === current) fail('exit') })
        child.on('error', () => { if (worker === current) fail('worker error') })
    } catch {
        fail('launch failed')
    }
}

function requestFrame(current: CaptureWorker, width: number, height: number) {
    return new Promise<Frame | null>((resolve) => {
        let timeout: NodeJS.Timeout
        current.pending = value => {
            clearTimeout(timeout)
            current.onReady = null
            current.pending = null
            resolve(value)
        }
        const request = () => {
            timeout = setTimeout(() => fail('frame timeout'), FRAME_TIMEOUT_MS)
            try {
                current.child.postMessage({ width, height })
            } catch {
                fail('send failed')
            }
        }
        if (!current.startup) return request()
        // A cold worker can finish loading in the background even if this frame falls back.
        timeout = setTimeout(() => current.pending?.(null), READY_WAIT_MS)
        current.onReady = () => {
            clearTimeout(timeout)
            if (isWindowsGameFrontmost()) request()
            else current.pending?.(null)
        }
    })
}

export async function captureWindowsGame(width: number, height: number) {
    if (worker?.pending || Date.now() < retryAt || !isWindowsGameFrontmost()) return null
    if (!worker) warmupWindowsGameCapture()
    const current = worker
    if (!current) return null
    const frame = await requestFrame(current, width, height)
    if (worker !== current || !frame || !isWindowsGameFrontmost()) return null
    if (!(frame.pixels instanceof Uint8Array) || frame.pixels.byteLength !== width * height * 4) {
        fail('empty frame')
        return null
    }
    failures = 0
    const { pixels } = frame
    return {
        buffer: Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
        width, height, channels: 4 as const, readMs: frame.readMs,
    }
}
