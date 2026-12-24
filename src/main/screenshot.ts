import { execFile } from 'child_process'
import { desktopCapturer, systemPreferences, type DesktopCapturerSource, type Size } from 'electron'
import { findGameWindowSource, hasDarwinGameProcess } from './modules/game-window-source.ts'
import logger from './modules/logger.ts'
import { captureMacGameWindow, getMacGameWindowInfo, requestMacScreenCaptureAccess } from './modules/mac-game-capture.ts'

let lastCaptureSourceKey: string | null = null
export const CAPTURE_THUMBNAIL_SIZE = { width: 1280, height: 720 }
const DEFAULT_CAPTURE_TIMEOUT_MS = 4000

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
    if (!timeoutMs || timeoutMs <= 0) {
        return promise
    }

    let timeoutId: NodeJS.Timeout | null = null
    const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => {
            reject(new Error(`${label} timed out after ${timeoutMs}ms`))
        }, timeoutMs)
    })

    return Promise.race([promise, timeoutPromise]).finally(() => {
        if (timeoutId) {
            clearTimeout(timeoutId)
        }
    })
}

/**
 * 查找游戏窗口
 * @param {Array} sources - desktopCapturer 返回的源列表
 * @returns {Object|null} 匹配的游戏窗口源，未找到返回 null
 */
const findGameWindow = (sources: DesktopCapturerSource[]) => findGameWindowSource(sources)

let screenCaptureAccessRequested = false

function checkScreenRecordingPermission(): void {
    if (process.platform === 'darwin' &&
        systemPreferences.getMediaAccessStatus('screen') === 'denied') {
        // macOS 上“未询问”也报告为 denied；每次运行主动请求一次，首次使用或重新签名后才会弹出系统授权框。
        if (!screenCaptureAccessRequested) {
            screenCaptureAccessRequested = true
            requestMacScreenCaptureAccess()
        }
        throw new Error('macOS Screen Recording permission is denied. Enable ARAMGG in System Settings > Privacy & Security > Screen Recording, then restart the app.')
    }
}

const isLolGameProcessRunning = (): Promise<boolean | null> => {
    if (process.platform === 'darwin') {
        return new Promise<boolean | null>((resolve) => {
            execFile('/bin/ps', ['-axww', '-o', 'comm='], { timeout: 3000 }, (error, stdout = '') => {
                if (error) { resolve(null); return }
                resolve(hasDarwinGameProcess(stdout))
            })
        })
    }
    if (process.platform !== 'win32') {
        return Promise.resolve(null)
    }

    return new Promise<boolean>((resolve) => {
        execFile(
            'tasklist',
            ['/FI', 'IMAGENAME eq League of Legends.exe', '/FO', 'CSV', '/NH'],
            { timeout: 3000, windowsHide: true },
            (error, stdout = '') => {
                if (error) {
                    logger.debug('Unable to query LoL game process:', error.message)
                    resolve(false)
                    return
                }

                resolve(stdout.toLowerCase().includes('league of legends.exe'))
            }
        )
    })
}

/**
 * 查找屏幕源（回退方案）
 * @param {Array} sources - desktopCapturer 返回的源列表
 * @returns {Object|null} 主屏幕源，未找到返回 null
 */
const findScreenSource = (sources: DesktopCapturerSource[]): DesktopCapturerSource | null => {
    // 优先使用主显示器（screen:0:0 通常是主屏幕）
    const screens = sources.filter((source) => source.id.startsWith('screen:'))
    return screens.length > 0 ? screens[0] : null
}

/**
 * 尝试通过 desktopCapturer 获取 LoL 游戏窗口 ID
 * @returns {Promise<string|null>} 游戏窗口 ID，未找到返回 null
 */
export const getLolGameWindowId = async () => {
    try {
        checkScreenRecordingPermission()
        if (process.platform === 'darwin') {
            const native = await getMacGameWindowInfo()
            if (native) return native.success ? `window:${native.windowId}:0` : null
        }
        const sources = await desktopCapturer.getSources({
            types: ['window'],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
        })
        const gameWindow = findGameWindow(sources)
        return gameWindow ? gameWindow.id : null
    } catch (error) {
        logger.error('获取游戏窗口 ID 失败:', error)
        return null
    }
}

export const getLolGameWindowInfo = async () => {
    try {
        checkScreenRecordingPermission()
        if (process.platform === 'darwin') {
            const native = await getMacGameWindowInfo()
            if (native) return {
                found: native.success,
                id: native.success ? `window:${native.windowId}:0` : null,
                name: native.success ? native.windowName : null,
                error: native.error,
            }
        }
        const sources = await desktopCapturer.getSources({
            types: ['window'],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
        })
        const gameWindow = findGameWindow(sources)
        return {
            found: !!gameWindow,
            id: gameWindow?.id || null,
            name: gameWindow?.name || null,
        }
    } catch (error) {
        logger.error('Failed to query LoL game window:', error)
        return {
            found: false,
            id: null,
            name: null,
            error: error instanceof Error ? error.message : String(error),
        }
    }
}

export const getLolGameStatus = async () => {
    const [processRunning, windowInfo] = await Promise.all([
        isLolGameProcessRunning(),
        getLolGameWindowInfo(),
    ])

    return {
        ...windowInfo,
        processRunning,
        isGameOpen: windowInfo.found && (processRunning === null || processRunning),
    }
}

/**
 * 截图当前屏幕（优先截取游戏窗口）
 * 截图直接返回内存Buffer，不进行磁盘I/O
 * @param {Object} options - 截图选项
 * @returns {Promise<Object>} 截图结果
 */
type CaptureScreenshotOptions = {
    preferScreen?: boolean
    timeoutMs?: number
    thumbnailSize?: Size
}

export const captureScreenshot = async (options: CaptureScreenshotOptions = {}) => {
    try {
        const {
            preferScreen = false,
            timeoutMs = DEFAULT_CAPTURE_TIMEOUT_MS,
            thumbnailSize = CAPTURE_THUMBNAIL_SIZE,
        } = options || {}
        checkScreenRecordingPermission()
        const timestamp = Date.now()
        if (process.platform === 'darwin' && !preferScreen) {
            const native = await captureMacGameWindow(thumbnailSize.width, thumbnailSize.height, timeoutMs)
            if (native) {
                if (!native.success || !native.buffer?.length) {
                    return { success: false, error: native.error || 'Mac game capture returned no image' }
                }
                return {
                    success: true, buffer: native.buffer, timestamp,
                    backend: 'screen-capture-kit' as const,
                    hasLolWindow: true, captureMode: 'window' as const,
                    windowName: native.windowName, width: native.width, height: native.height,
                }
            }
        }
        const sourceTypes: Array<'screen' | 'window'> = preferScreen
            ? ['screen']
            : process.platform === 'darwin' ? ['window']
            : ['window', 'screen']

        // 获取所有窗口和屏幕源
        const sourceStart = performance.now()
        const sources = await withTimeout(
            desktopCapturer.getSources({
                types: sourceTypes,
                thumbnailSize,
            }),
            timeoutMs,
            `desktopCapturer.getSources(${sourceTypes.join(',')})`
        )
        const sourceMs = Math.round(performance.now() - sourceStart)

        // 查找游戏窗口
        const gameWindow = preferScreen ? null : findGameWindow(sources)
        if (process.platform === 'darwin' && !preferScreen && !gameWindow) {
            return { success: false, error: 'Mac game window unavailable; desktop fallback disabled' }
        }

        // 确定截图源：优先游戏窗口，否则使用全屏
        let captureSource: DesktopCapturerSource | null = gameWindow
        let captureMode: 'window' | 'screen' = 'window'

        if (!gameWindow) {
            captureSource = findScreenSource(sources)
            captureMode = 'screen'
        }

        if (!captureSource) {
            throw new Error('无法获取截图源')
        }

        // 获取截图
        const screenshot = captureSource.thumbnail

        if (!screenshot || screenshot.isEmpty()) {
            throw new Error('截图为空')
        }

        // 转换为 PNG Buffer（内存中，不保存到文件）
        const encodeStart = performance.now()
        const pngBuffer = screenshot.toPNG()
        const encodeMs = Math.round(performance.now() - encodeStart)
        const hasLolWindow = !!gameWindow
        const size = screenshot.getSize()
        const sourceName = gameWindow?.name || captureSource.name || 'screen'
        const sourceKey = `${captureMode}:${sourceName}:${size.width}x${size.height}`

        if (sourceKey !== lastCaptureSourceKey) {
            lastCaptureSourceKey = sourceKey
            if (preferScreen) {
                logger.info(`Screenshot source changed: screen capture "${sourceName}" (${size.width}x${size.height})`)
            } else if (gameWindow) {
                logger.info(`Screenshot source changed: game window "${gameWindow.name}" (${size.width}x${size.height})`)
            } else {
                logger.warn(`Screenshot source changed: LoL window not found, using ${captureMode} "${sourceName}" (${size.width}x${size.height})`)
            }
        }

        logger.debug(`Screenshot captured: mode=${captureMode}, size=${size.width}x${size.height}, buffer=${(pngBuffer.length / 1024).toFixed(1)}KB`)

        return {
            success: true,
            buffer: pngBuffer,
            backend: 'desktop-capturer' as const,
            sourceMs, encodeMs,
            timestamp,
            hasLolWindow,
            captureMode,
            windowName: gameWindow?.name,
            width: size.width,
            height: size.height
        }
    } catch (error) {
        logger.error('Screenshot capture failed:', error)
        return {
            success: false,
            error: error instanceof Error ? error.message : String(error),
        }
    }
}

// 截图模块已不再需要文件管理功能
// 所有截图直接保存在内存Buffer中进行OCR识别
// 如需调试保存截图，可在调用方自行处理
