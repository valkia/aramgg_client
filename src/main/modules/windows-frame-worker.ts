import { captureWindowsFrame, loadWindowsCaptureApi } from './windows-frame.ts'

const api = loadWindowsCaptureApi()
process.parentPort.on('message', ({ data }) => {
    const { width, height } = data
    const start = performance.now()
    const pixels = captureWindowsFrame(api, width, height)
    process.parentPort.postMessage({ pixels, readMs: Math.round(performance.now() - start) })
})
process.parentPort.postMessage({ ready: true })
