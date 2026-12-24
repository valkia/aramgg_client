import { utilityProcess, type UtilityProcess } from 'electron'
import { fileURLToPath } from 'node:url'
import { isWindowsGameFrontmost } from './windows-game-window.ts'
import logger from './logger.ts'

type Frame = { pixels: Uint8Array; readMs: number }
let worker: UtilityProcess | null = null
let pending: ((frame: Frame | null) => void) | null = null
let retryAt = 0

export function stopWindowsGameCapture() {
    const current = worker
    worker = null
    pending?.(null)
    current?.kill()
}

function fail(reason: string) {
    retryAt = Date.now() + 30_000
    logger.warn('[capture] Windows frame unavailable, using Electron', { reason })
    stopWindowsGameCapture()
}

export async function captureWindowsGame(width: number, height: number) {
    if (pending || Date.now() < retryAt || !isWindowsGameFrontmost()) return null
    try {
        if (!worker) {
            const entry = fileURLToPath(new URL('./windows-frame-worker.js', import.meta.url))
            const child = utilityProcess.fork(entry, [], { serviceName: 'ARAMGG game capture' })
            worker = child
            child.on('message', (frame: Frame) => {
                if (worker === child) pending?.(frame)
            })
            child.on('exit', () => { if (worker === child) fail('exit') })
            child.on('error', () => { if (worker === child) fail('worker error') })
        }
        const child = worker
        const frame = await new Promise<Frame | null>((resolve) => {
            const timeout = setTimeout(() => fail('timeout'), 600)
            pending = value => {
                clearTimeout(timeout)
                pending = null
                resolve(value)
            }
            child.postMessage({ width, height })
        })
        if (!frame || !isWindowsGameFrontmost()) return null
        if (!(frame.pixels instanceof Uint8Array) || frame.pixels.byteLength !== width * height * 4) {
            fail('empty frame')
            return null
        }
        const { pixels } = frame
        return {
            buffer: Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
            width, height, channels: 4 as const, readMs: frame.readMs,
        }
    } catch {
        fail('launch or send failed')
        return null
    }
}
