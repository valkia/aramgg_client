import logger from './logger.ts'
import {
    BrowserWindow,
    screen,
    app,
    type Event,
    type Rectangle,
    type WebPreferences,
    type WebContents,
} from 'electron'
import { createServer } from 'http'
import { createReadStream, existsSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
    isTrustedRendererUrl,
    registerTrustedRendererOrigin,
} from '../security/renderer-origin.ts'
import store from './app-store.ts'
import {
    fitWindowPositionToWorkArea,
    parseWindowPosition,
    type WindowPosition,
} from './window-position.ts'
import { shouldRaiseOverlayWindow } from './overlay-window-state.ts'
import { createWindowLoader } from './lazy-window.ts'
import { waitForRendererReady } from './renderer-ready.ts'
import {
    shouldHideChampionInsightOnGameStart,
    shouldKeepChampionInsightOnTop,
    shouldShowChampionDetails,
    shouldShowAugmentSidePanel,
    shouldShowAugmentTopOverlay,
} from './user-preferences.ts'
import { QUICK_GUIDE_HEADER_HEIGHT, type GameflowPhase } from '../../shared/ipc-contract.ts'
import type { LiveAdvisorSessionUpdate } from '../../shared/live-advisor-types.ts'
import { MAX_MATCH_DETAIL_WINDOWS, type OwnedMatchDetailSnapshot } from '../services/match-history/match-detail-snapshots.ts'
import { getMacCaptureDiagnostics } from './mac-game-capture.ts'
import { isWindowsGameFrontmost } from './windows-game-window.ts'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const OPEN_OVERLAY_DEVTOOLS = process.env.ARAMGG_OPEN_OVERLAY_DEVTOOLS === '1'
const RENDERER_CONTENT_SECURITY_POLICY = [
    "default-src 'self'",
    "script-src 'self' https://www.googletagmanager.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "connect-src 'self' ws://localhost:* ws://127.0.0.1:* https://www.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.googleapis.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
    "frame-ancestors 'none'",
].join('; ')

let mainWindow: BrowserWindow | null = null
let popupWindow: BrowserWindow | null = null
let popupGameflowPhase: GameflowPhase | null = null
let popupOpenedManually = false
type PassiveGuide = 'quick' | 'tab' | 'advisor' | null
let passiveGuide: PassiveGuide = null
let popupRequestedVisible = false
let pendingPopupSession: LiveAdvisorSessionUpdate | null = null
let quickGuidePointerTimer: ReturnType<typeof setInterval> | null = null
let quickGuideIgnoresMouse = true
let quickGuideDrag: WindowPosition | null = null
let floatingWindow: BrowserWindow | null = null
let augmentSidePanelWindow: BrowserWindow | null = null
let mainWindowCloseAllowed = false
let rendererServerPromise: Promise<string> | null = null
const matchDetailWindows = new Map<string, BrowserWindow>()
const matchDetailInflight = new Map<string, Promise<void>>()
const matchDetailOwners = new Map<WebContents, OwnedMatchDetailSnapshot>()

const MAIN_WINDOW_SIZE = { width: 472, height: 752 }
const POPUP_WINDOW_SIZE = { width: 360, height: 640 }
const IN_GAME_WINDOW_SIZE = { width: 336, height: 540 }
const QUICK_GUIDE_WINDOW_SIZE = { width: 304, height: 432 }
const POPUP_WINDOW_POSITION_KEY = 'windows.championInsightPosition'
const QUICK_GUIDE_POSITION_KEY = 'windows.quickGuidePosition'
const FLOATING_WINDOW_SIZE = { width: 760, height: 170 }
const AUGMENT_SIDE_PANEL_WINDOW_SIZE = { width: 360, height: 640 }
const OVERLAY_ALWAYS_ON_TOP_LEVEL = ['win32', 'darwin'].includes(process.platform) ? 'screen-saver' : 'floating'
const overlayOrderRefreshedAt = new WeakMap<BrowserWindow, number>()
const requestedOverlayVisibility = new WeakSet<BrowserWindow>()

function trackOverlayVisibility(window: BrowserWindow): void {
    window.on('hide', () => requestedOverlayVisibility.delete(window))
    window.on('closed', () => requestedOverlayVisibility.delete(window))
}
const MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.ico': 'image/x-icon',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
}

function getMainWindowBounds(): Rectangle {
    const display = screen.getPrimaryDisplay()
    const area = display.workArea || display.bounds
    const width = Math.min(MAIN_WINDOW_SIZE.width, area.width)
    const height = Math.min(MAIN_WINDOW_SIZE.height, area.height)
    const rightAlignedX = area.x + area.width - width - 20

    return {
        width,
        height,
        x: Math.max(area.x + 20, rightAlignedX),
        y: area.y + Math.max(20, Math.round((area.height - height) / 2)),
    }
}

function getDisplayForMainWindow() {
    if (mainWindow && !mainWindow.isDestroyed()) {
        const [x, y] = mainWindow.getPosition()
        return screen.getDisplayNearestPoint({ x, y })
    }

    return screen.getPrimaryDisplay()
}

function isInGame(phase = popupGameflowPhase): boolean {
    return phase === 'GameStart' || phase === 'InProgress'
}

// Mouse interaction in the full guide must never redirect game keys to Chromium.
function syncPopupFocus(window: BrowserWindow): void {
    const focusable = !passiveGuide && !isInGame()
    if (window.isFocusable?.() !== focusable) window.setFocusable?.(focusable)
    // On macOS disabling focus alone does not release an already focused panel.
    if (!focusable && window.isFocused()) window.blur()
}

function getPopupBounds(): Rectangle {
    const savedPosition = parseWindowPosition(store.get(passiveGuide ? QUICK_GUIDE_POSITION_KEY : POPUP_WINDOW_POSITION_KEY))
    const display = savedPosition
        ? screen.getDisplayNearestPoint(savedPosition)
        : getDisplayForMainWindow()
    const area = display.workArea || display.bounds
    const size = passiveGuide ? QUICK_GUIDE_WINDOW_SIZE : isInGame() ? IN_GAME_WINDOW_SIZE : POPUP_WINDOW_SIZE
    const width = Math.min(size.width, area.width)
    const height = Math.min(size.height, area.height)
    const rightAlignedX = area.x + area.width - width - 140
    const defaultPosition = {
        x: passiveGuide ? area.x + 20 : Math.max(area.x + 20, rightAlignedX),
        y: area.y + Math.max(20, Math.round((area.height - height) / 2)),
    }
    const position = fitWindowPositionToWorkArea(
        savedPosition || defaultPosition,
        { width, height },
        area,
    )

    return {
        width,
        height,
        ...position,
    }
}

function savePopupWindowPosition(): void {
    if (!popupWindow || popupWindow.isDestroyed() || passiveGuide) {
        return
    }

    const [x, y] = popupWindow.getPosition()
    store.set(POPUP_WINDOW_POSITION_KEY, { x, y })
}

function getFloatingBounds(): Rectangle {
    const display = screen.getPrimaryDisplay()
    const area = display.workArea || display.bounds
    const width = Math.min(FLOATING_WINDOW_SIZE.width, area.width)
    const height = Math.min(FLOATING_WINDOW_SIZE.height, area.height)

    return {
        width,
        height,
        x: area.x + Math.round((area.width - width) / 2),
        y: area.y + Math.round(area.height * 0.02),
    }
}

function getAugmentSidePanelBounds(): Rectangle {
    const display = screen.getPrimaryDisplay()
    const area = display.workArea || display.bounds
    const width = Math.min(AUGMENT_SIDE_PANEL_WINDOW_SIZE.width, area.width)
    const height = Math.min(AUGMENT_SIDE_PANEL_WINDOW_SIZE.height, area.height)

    return {
        width,
        height,
        x: area.x + area.width - width - 16,
        y: area.y + Math.max(16, Math.round((area.height - height) / 2)),
    }
}

export function applyPopupWindowLayout(force = false) {
    if (popupWindow && !popupWindow.isDestroyed()) {
        if (!force && popupWindow.isVisible()) {
            return
        }
        popupWindow.setBounds(getPopupBounds())
    }
}

export function applyFloatingWindowLayout() {
    if (floatingWindow && !floatingWindow.isDestroyed()) {
        if (floatingWindow.isVisible()) {
            return
        }
        floatingWindow.setBounds(getFloatingBounds())
    }
}

export function applyAugmentSidePanelWindowLayout() {
    if (augmentSidePanelWindow && !augmentSidePanelWindow.isDestroyed()) {
        if (augmentSidePanelWindow.isVisible()) {
            return
        }
        augmentSidePanelWindow.setBounds(getAugmentSidePanelBounds())
    }
}

export function applyPopupWindowPreferences(phase: GameflowPhase | null = popupGameflowPhase): void {
    const previousPhase = popupGameflowPhase
    if (phase !== popupGameflowPhase) {
        if (passiveGuide) {
            popupWindow?.hide()
            setPassiveGuide(null)
            popupOpenedManually = false
        }
        if (phase === 'GameStart' || phase === 'InProgress') popupOpenedManually = false
    }
    popupGameflowPhase = phase
    if (previousPhase !== phase) {
        // 仅在对局内保活三个悬浮窗，主窗口最小化不影响局内绘制。
        for (const overlay of [popupWindow, floatingWindow, augmentSidePanelWindow]) {
            if (overlay && !overlay.isDestroyed()) overlay.webContents.setBackgroundThrottling(phase !== 'InProgress')
        }
    }
    if (!popupWindow || popupWindow.isDestroyed()) {
        return
    }

    syncPopupFocus(popupWindow)
    const inGame = isInGame(phase)
    if (isInGame(previousPhase) !== inGame) applyPopupWindowLayout(true)
    // 局内主动打开的攻略需要压在全屏游戏上方，不受“强制置顶”偏好限制。
    setOverlayAlwaysOnTop(popupWindow,
        !!passiveGuide || (popupOpenedManually && inGame) || shouldKeepChampionInsightOnTop(), 'popup')
    if (!popupOpenedManually && (!shouldShowChampionDetails() || (inGame && shouldHideChampionInsightOnGameStart())) &&
        popupWindow.isVisible()) {
        popupWindow.hide()
    }
}

export function getPopupPresentation() {
    return { visible: popupRequestedVisible, explicit: popupOpenedManually, clickThrough: !!passiveGuide,
        dragging: quickGuideDrag !== null, automaticAdvice: passiveGuide === 'advisor' }
}

function cursorOverQuickGuideHeader(cursor: WindowPosition, bounds: Rectangle): boolean {
    return cursor.x >= bounds.x && cursor.x < bounds.x + bounds.width &&
        cursor.y >= bounds.y && cursor.y < bounds.y + QUICK_GUIDE_HEADER_HEIGHT
}

function updateQuickGuidePointer(window: BrowserWindow): void {
    if (window.isDestroyed() || !window.isVisible() || passiveGuide !== 'quick') return
    const cursor = screen.getCursorScreenPoint()
    const bounds = window.getBounds()
    if (quickGuideDrag) {
        const display = screen.getDisplayNearestPoint(cursor)
        const position = fitWindowPositionToWorkArea(
            { x: cursor.x - quickGuideDrag.x, y: cursor.y - quickGuideDrag.y },
            bounds,
            display.workArea || display.bounds,
        )
        if (position.x !== bounds.x || position.y !== bounds.y) window.setPosition(position.x, position.y)
    }
    const ignore = !quickGuideDrag && !cursorOverQuickGuideHeader(cursor, bounds)
    if (ignore !== quickGuideIgnoresMouse) {
        quickGuideIgnoresMouse = ignore
        window.setIgnoreMouseEvents(ignore)
    }
}

export function setQuickGuideDragging(active: boolean): void {
    const window = popupWindow
    if (passiveGuide !== 'quick' || !window || window.isDestroyed() || !window.isVisible()) return
    if (!active && quickGuideDrag) {
        const [x, y] = window.getPosition()
        quickGuideDrag = null
        store.set(QUICK_GUIDE_POSITION_KEY, { x, y })
        updateQuickGuidePointer(window)
    } else if (active && !quickGuideDrag) {
        const cursor = screen.getCursorScreenPoint()
        const bounds = window.getBounds()
        if (cursorOverQuickGuideHeader(cursor, bounds)) {
            quickGuideDrag = { x: cursor.x - bounds.x, y: cursor.y - bounds.y }
        }
    }
}

function stopQuickGuidePointer(): void {
    if (quickGuidePointerTimer) clearInterval(quickGuidePointerTimer)
    quickGuidePointerTimer = null
    quickGuideDrag = null
}

function startQuickGuidePointer(window: BrowserWindow): void {
    if (passiveGuide !== 'quick' || quickGuidePointerTimer || !window.isVisible()) return
    quickGuidePointerTimer = setInterval(() => updateQuickGuidePointer(window), 33)
    quickGuidePointerTimer.unref()
}

function setPassiveGuide(mode: PassiveGuide): void {
    if (mode === passiveGuide) return
    stopQuickGuidePointer()
    passiveGuide = mode
    if (popupWindow && !popupWindow.isDestroyed()) {
        // The draggable quick header already uses screen coordinates. No mouse forwarding is needed.
        quickGuideIgnoresMouse = !!mode
        popupWindow.setIgnoreMouseEvents(quickGuideIgnoresMouse)
        if (mode === 'quick') startQuickGuidePointer(popupWindow)
    }
}

export function setPopupPresentation(explicit: boolean, mode: PassiveGuide = null): void {
    const layoutChanged = !!passiveGuide !== !!mode
    popupOpenedManually = explicit
    setPassiveGuide(mode)
    if (layoutChanged && !mode && !explicit && popupWindow?.isVisible()) popupWindow.hide()
    if (layoutChanged) applyPopupWindowLayout(true)
    applyPopupWindowPreferences()
}

export function showPopupWindowManually(): void {
    if (!popupWindow || popupWindow.isDestroyed()) return
    setPopupPresentation(true)
    if (popupWindow.isMinimized()) popupWindow.restore()
    applyPopupWindowLayout()
    if (isInGame()) {
        popupWindow.showInactive()
        popupWindow.moveTop()
        return
    }
    popupWindow.show()
    popupWindow.focus()
}

function setOverlayAlwaysOnTop(
    window: BrowserWindow | null,
    alwaysOnTop: boolean = true,
    name: string = 'overlay'
): void {
    if (!window || window.isDestroyed()) {
        return
    }

    try {
        if (process.platform === 'darwin' &&
            window.isVisibleOnAllWorkspaces() !== Boolean(alwaysOnTop)) {
            window.setVisibleOnAllWorkspaces(Boolean(alwaysOnTop), { visibleOnFullScreen: true })
        }
        if (process.platform === 'darwin' &&
            (window === floatingWindow || window === augmentSidePanelWindow || window === popupWindow)) {
            // League's fullscreen window is itself at screen-saver (1000).
            // A same-level panel can be covered again as soon as the game activates.
            window.setAlwaysOnTop(Boolean(alwaysOnTop), OVERLAY_ALWAYS_ON_TOP_LEVEL, alwaysOnTop ? 1 : 0)
        } else {
            window.setAlwaysOnTop(Boolean(alwaysOnTop), OVERLAY_ALWAYS_ON_TOP_LEVEL)
        }
    } catch (error) {
        logger.debug(
            `[window:${name}] failed to apply high always-on-top level:`,
            error instanceof Error ? error.message : String(error)
        )
        window.setAlwaysOnTop(Boolean(alwaysOnTop))
    }
}

export function raiseOverlayWindow(
    window: BrowserWindow | null,
    name: string = 'overlay'
): void {
    if (!window || window.isDestroyed() ||
        (process.platform !== 'darwin' && !shouldRaiseOverlayWindow(window))) {
        return
    }

    setOverlayAlwaysOnTop(window, true, name)
    requestedOverlayVisibility.add(window)

    if (window.isMinimized()) {
        window.restore()
    }

    if (typeof window.showInactive === 'function') {
        window.showInactive()
    } else {
        window.show()
    }

    if (typeof window.moveTop === 'function') {
        window.moveTop()
    }
    if (process.platform === 'darwin') {
        logger.info(`[window:${name}] Mac overlay requested`, getMacCaptureDiagnostics(window))
    }
}

export function refreshVisibleAugmentOverlayOrder(now = Date.now()): void {
    if (process.platform !== 'darwin' && !isWindowsGameFrontmost()) return
    for (const [window, enabled, name] of [
        [floatingWindow, shouldShowAugmentTopOverlay, 'floating'],
        [augmentSidePanelWindow, shouldShowAugmentSidePanel, 'augment-side-panel'],
    ] as const) {
        if (!window || window.isDestroyed() || !requestedOverlayVisibility.has(window)) continue
        const lastRefresh = overlayOrderRefreshedAt.get(window)
        if (lastRefresh !== undefined && now - lastRefresh < 1500) continue
        if (!enabled()) continue
        // 窗口在游戏后方时，isVisible 也可能返回 true。仅恢复显式请求显示的面板。
        setOverlayAlwaysOnTop(window, true, name)
        if (process.platform === 'darwin' || !window.isVisible()) window.showInactive()
        window.moveTop()
        overlayOrderRefreshedAt.set(window, now)
    }
}

/**
 * 获取正确的 preload 脚本路径
 */
function getPreloadPath(isDev: boolean): string {
    // 使用 app.getAppPath() 获取应用根目录
    const appPath = app.getAppPath()

    if (isDev) {
        // 开发模式：从应用根目录查找 dist-electron/preload.cjs
        return path.join(appPath, 'dist-electron', 'preload.cjs')
    } else {
        // 生产模式：preload.cjs 在 dist-electron 目录中
        return path.join(appPath, 'dist-electron', 'preload.cjs')
    }
}

function getRendererIndexPath(): string {
    return path.join(__dirname, '../dist/index.html')
}

function getRendererDistPath(): string {
    return path.dirname(getRendererIndexPath())
}

function resolveRendererAssetPath(requestUrl: string): string | null {
    const url = new URL(requestUrl, 'http://127.0.0.1')
    const requestedPath = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html'
    const rendererDistPath = path.resolve(getRendererDistPath())
    const filePath = path.resolve(rendererDistPath, requestedPath)
    const isInsideRendererDist =
        filePath === rendererDistPath || filePath.startsWith(`${rendererDistPath}${path.sep}`)

    return isInsideRendererDist ? filePath : null
}

function getMimeType(filePath: string): string {
    return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
}

function startRendererServer(): Promise<string> {
    if (rendererServerPromise) {
        return rendererServerPromise
    }

    rendererServerPromise = new Promise<string>((resolve, reject) => {
        const server = createServer((request, response) => {
            const filePath = resolveRendererAssetPath(request.url || '/index.html')
            if (!filePath || !existsSync(filePath)) {
                response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
                response.end('Not found')
                return
            }

            const stream = createReadStream(filePath)
            stream.once('open', () => {
                response.writeHead(200, {
                    'content-type': getMimeType(filePath),
                    'cache-control': 'no-store',
                    'content-security-policy': RENDERER_CONTENT_SECURITY_POLICY,
                })
                stream.pipe(response)
            })
            stream.once('error', () => {
                if (!response.headersSent) {
                    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
                    response.end('Not found')
                    return
                }

                response.destroy()
            })
        })

        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
            const address = server.address()
            if (!address || typeof address === 'string') {
                server.close()
                reject(new Error('Renderer server did not return a TCP address'))
                return
            }

            app.once('will-quit', () => {
                server.close()
            })
            resolve(`http://127.0.0.1:${address.port}`)
        })
    }).catch((error) => {
        rendererServerPromise = null
        throw error
    })

    return rendererServerPromise
}

async function getRendererBaseUrl(isDev: boolean, devServerUrl: string): Promise<string> {
    if (isDev) {
        return devServerUrl
    }

    return startRendererServer()
}

async function loadRendererUrl(
    window: BrowserWindow,
    route: string,
    isDev: boolean,
    devServerUrl: string
): Promise<void> {
    const baseUrl = await getRendererBaseUrl(isDev, devServerUrl)
    registerTrustedRendererOrigin(baseUrl)
    attachRendererNavigationGuards(window)
    await window.loadURL(`${baseUrl}/#${route}`)
}

function attachRendererNavigationGuards(window: BrowserWindow): void {
    const rejectUntrustedNavigation = (event: Event, targetUrl: string) => {
        if (isTrustedRendererUrl(targetUrl)) {
            return
        }

        event.preventDefault()
        logger.warn('[window] blocked untrusted renderer navigation', {
            currentUrl: window.webContents.getURL(),
            targetUrl,
        })
    }

    window.webContents.on('will-navigate', rejectUntrustedNavigation)
    window.webContents.on('will-redirect', rejectUntrustedNavigation)
    window.webContents.setWindowOpenHandler(({ url }) => {
        logger.warn('[window] blocked renderer window.open', {
            currentUrl: window.webContents.getURL(),
            targetUrl: url,
        })
        return { action: 'deny' }
    })
}

function getRendererLogUrl(isDev: boolean, devServerUrl: string): string {
    if (isDev) {
        return devServerUrl
    }

    return 'http://127.0.0.1:<dynamic>'
}

function getRendererLogPath(isDev: boolean): string | undefined {
    if (isDev) {
        return undefined
    }

    return getRendererIndexPath()
}

function getRendererLogPathExists(isDev: boolean): boolean | undefined {
    if (isDev) {
        return undefined
    }

    return existsSync(getRendererIndexPath())
}

function getRendererLogInfo(isDev: boolean, devServerUrl: string) {
    return {
        rendererBaseUrl: getRendererLogUrl(isDev, devServerUrl),
        rendererIndexPath: getRendererLogPath(isDev),
        rendererIndexExists: getRendererLogPathExists(isDev),
    }
}

function attachWindowDiagnostics(name: string, window: BrowserWindow): void {
    const { webContents } = window

    webContents.on('did-finish-load', () => {
        logger.info(`[window:${name}] renderer loaded`, {
            url: webContents.getURL(),
        })
    })

    webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
        logger.error(`[window:${name}] renderer load failed`, {
            errorCode,
            errorDescription,
            validatedURL,
            isMainFrame,
            currentUrl: webContents.getURL(),
        })
    })

    webContents.on('preload-error', (_event, preloadPath, error) => {
        logger.error(`[window:${name}] preload failed`, {
            preloadPath,
            message: error?.message,
            stack: error?.stack,
        })
    })

    webContents.on('render-process-gone', (_event, details) => {
        logger.error(`[window:${name}] renderer process gone`, {
            reason: details.reason,
            exitCode: details.exitCode,
            url: webContents.getURL(),
        })
    })

    webContents.on('console-message', (_event, level, message, line, sourceId) => {
        if (level < 2) {
            return
        }

        logger.warn(`[window:${name}] renderer console`, {
            level,
            message,
            line,
            sourceId,
            url: webContents.getURL(),
        })
    })
}

async function loadRendererRoute(
    window: BrowserWindow,
    name: string,
    isDev: boolean,
    devServerUrl: string,
    route: string,
    preloadPath: string | undefined
): Promise<void> {
    logger.info(`[window:${name}] loading renderer route`, {
        route,
        isDev,
        preloadPath,
        preloadExists: preloadPath ? existsSync(preloadPath) : false,
        ...getRendererLogInfo(isDev, devServerUrl),
    })

    if (name === 'main') {
        await loadRendererUrl(window, route, isDev, devServerUrl)
    } else {
        await Promise.all([
            waitForRendererReady(window.webContents),
            loadRendererUrl(window, route, isDev, devServerUrl),
        ])
    }
}

const getWebPreferences = (
    isDev: boolean,
    overrides: Partial<WebPreferences> = {}
): WebPreferences => ({
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    webSecurity: true,
    contextIsolation: true,
    sandbox: true,
    preload: getPreloadPath(isDev),
    ...overrides,
})

/**
 * 创建主窗口
 */
export const createMainWindow = async (
    isDev: boolean,
    devServerUrl: string
): Promise<BrowserWindow> => {
    const webPreferences = getWebPreferences(isDev)
    const bounds = getMainWindowBounds()

    mainWindow = new BrowserWindow({
        ...bounds,
        frame: false,
        webPreferences,
        title: 'ARAMGG助手',
    })
    const window = mainWindow
    attachWindowDiagnostics('main', window)

    window.on('close', (event) => {
        if (!mainWindowCloseAllowed) {
            event.preventDefault()
            logger.info('Main window close requested; asking renderer for confirmation')
            if (!window.isVisible()) {
                window.show()
            }
            if (window.isMinimized()) {
                window.restore()
            }
            window.focus()
            window.webContents.send('quit-confirm-requested')
            return
        }

        logger.info('Main window closing...')
        closeMatchDetailWindows()
        // 关闭主窗口时，同时关闭 popup 窗口和浮动窗口
        if (popupWindow && !popupWindow.isDestroyed()) {
            logger.info('Closing popup window...')
            popupWindow.close()
        }
        if (floatingWindow && !floatingWindow.isDestroyed()) {
            logger.info('Closing floating window...')
            floatingWindow.close()
        }
        if (augmentSidePanelWindow && !augmentSidePanelWindow.isDestroyed()) {
            logger.info('Closing augment side panel window...')
            augmentSidePanelWindow.close()
        }
    })

    window.on('closed', () => {
        logger.info('Main window closed')
        if (mainWindow === window) {
            mainWindow = null
        }
    })

    // 加载应用
    await loadRendererRoute(window, 'main', isDev, devServerUrl, '/display', webPreferences.preload)

    if (isDev) {
        window.webContents.openDevTools()
    }

    return window
}

/**
 * 创建弹出窗口
 */
export const createPopupWindow = async (
    isDev: boolean,
    devServerUrl: string
): Promise<BrowserWindow> => {
    const webPreferences = getWebPreferences(isDev)
    const bounds = getPopupBounds()

    popupWindow = new BrowserWindow({
        ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
        show: false,
        frame: false,
        transparent: true,
        backgroundColor: '#00000000',
        hasShadow: false,
        skipTaskbar: true,
        closable: false,
        focusable: !isInGame() && !passiveGuide,
        resizable: false,
        fullscreenable: false,
        alwaysOnTop: shouldKeepChampionInsightOnTop(),
        ...bounds,
        webPreferences,
    })
    applyPopupWindowPreferences()
    popupWindow.on('show', () => {
        popupRequestedVisible = true
        applyPopupWindowPreferences()
        if (popupRequestedVisible && pendingPopupSession) {
            sendWindowEvent(popupWindow, 'live-advisor-session-changed', pendingPopupSession)
            pendingPopupSession = null
        }
        if (popupWindow) startQuickGuidePointer(popupWindow)
    })
    popupWindow.on('hide', () => {
        // macOS may deliver an earlier hide after a new explicit show.
        if (!popupWindow?.isVisible()) {
            popupOpenedManually = false
            popupRequestedVisible = false
            setPassiveGuide(null)
            if (popupWindow && !popupWindow.isDestroyed()) syncPopupFocus(popupWindow)
        }
    })
    attachWindowDiagnostics('popup', popupWindow)

    if (process.platform === 'linux') {
        popupWindow.on('move', savePopupWindowPosition)
    } else {
        popupWindow.on('moved', savePopupWindowPosition)
    }

    popupWindow.on('closed', () => {
        logger.info('Popup window closed')
        popupOpenedManually = false
        passiveGuide = null
        popupRequestedVisible = false
        pendingPopupSession = null
        stopQuickGuidePointer()
        popupWindow = null
    })

    await loadRendererRoute(popupWindow, 'popup', isDev, devServerUrl, '/augment-overlay', webPreferences.preload)

    if (isDev && OPEN_OVERLAY_DEVTOOLS) {
        popupWindow.webContents.openDevTools({ mode: 'detach' })
    }

    logger.info('Popup window loaded', popupWindow.webContents.getURL())

    return popupWindow
}

/**
 * 创建游戏右侧海克斯推荐列表窗口
 */
export const createAugmentSidePanelWindow = async (
    isDev: boolean,
    devServerUrl: string
): Promise<BrowserWindow> => {
    const webPreferences = getWebPreferences(isDev)
    const bounds = getAugmentSidePanelBounds()

    augmentSidePanelWindow = new BrowserWindow({
        show: false,
        ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
        frame: false,
        transparent: true,
        skipTaskbar: true,
        resizable: isDev || false,
        fullscreenable: false,
        alwaysOnTop: true,
        focusable: false,
        ...bounds,
        webPreferences,
    })
    setOverlayAlwaysOnTop(augmentSidePanelWindow, true, 'augment-side-panel')
    attachWindowDiagnostics('augment-side-panel', augmentSidePanelWindow)
    trackOverlayVisibility(augmentSidePanelWindow)

    augmentSidePanelWindow.on('closed', () => {
        logger.info('Augment side panel window closed')
        augmentSidePanelWindow = null
    })

    await loadRendererRoute(
        augmentSidePanelWindow,
        'augment-side-panel',
        isDev,
        devServerUrl,
        '/augment-side-panel',
        webPreferences.preload
    )

    if (isDev && OPEN_OVERLAY_DEVTOOLS) {
        augmentSidePanelWindow.webContents.openDevTools({ mode: 'detach' })
    }

    logger.info('海克斯右侧推荐列表窗口已创建', {
        ...bounds,
        url: augmentSidePanelWindow.webContents.getURL(),
    })

    return augmentSidePanelWindow
}

/**
 * 创建透明浮动窗口（用于游戏内显示海克斯推荐）
 * 【重要】窗口位置在屏幕顶部(2%)，确保不与OCR识别区域(从25%开始)重叠
 */
export const createFloatingWindow = async (
    isDev: boolean,
    devServerUrl: string
): Promise<BrowserWindow> => {
    const webPreferences = getWebPreferences(isDev)
    const bounds = getFloatingBounds()

    floatingWindow = new BrowserWindow({
        show: false,
        ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
        frame: false,           // 无边框
        transparent: true,      // 透明背景
        skipTaskbar: true,      // 不在任务栏显示
        resizable: false,
        fullscreenable: false,
        alwaysOnTop: true,      // 始终置顶
        focusable: false,       // 不获取焦点，避免干扰游戏
        ...bounds,
        webPreferences,
    })
    setOverlayAlwaysOnTop(floatingWindow, true, 'floating')
    attachWindowDiagnostics('floating', floatingWindow)
    trackOverlayVisibility(floatingWindow)

    // 设置窗口忽略鼠标事件（透传点击）
    if (process.platform === 'darwin') floatingWindow.setIgnoreMouseEvents(true, { forward: true })

    floatingWindow.on('closed', () => {
        logger.info('Floating window closed')
        floatingWindow = null
    })

    await loadRendererRoute(floatingWindow, 'floating', isDev, devServerUrl, '/floating-overlay', webPreferences.preload)

    // 开发模式下打开开发者工具
    if (isDev && OPEN_OVERLAY_DEVTOOLS) {
        floatingWindow.webContents.openDevTools({ mode: 'detach' })
    }

    logger.info('透明浮动窗口已创建', {
        ...bounds,
        url: floatingWindow.webContents.getURL(),
    })

    return floatingWindow
}

/**
 * 获取主窗口实例
 */
export const getMainWindow = () => mainWindow

/**
 * 获取弹出窗口实例
 */
export const getPopupWindow = () => popupWindow

/**
 * 获取浮动窗口实例
 */
export const getFloatingWindow = () => floatingWindow

export const getAugmentSidePanelWindow = () => augmentSidePanelWindow

export function getMatchDetailWindowBounds(area: Rectangle): Rectangle {
    const width = Math.max(1, Math.min(1200, area.width))
    const height = Math.max(1, Math.min(840, area.height))
    return { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2) }
}

export function getOwnedMatchDetailSnapshot(contents: WebContents): OwnedMatchDetailSnapshot | undefined {
    return matchDetailOwners.get(contents)
}

export function closeMatchDetailWindows(): void {
    for (const window of matchDetailWindows.values()) if (!window.isDestroyed()) window.destroy()
    matchDetailWindows.clear()
    matchDetailOwners.clear()
    matchDetailInflight.clear()
}

export function openMatchDetailWindow(snapshot: OwnedMatchDetailSnapshot): Promise<void> {
    const key = `${snapshot.accountKey}:${snapshot.data.locale}:${snapshot.data.match.gameId}`
    const pending = matchDetailInflight.get(key)
    if (pending) return pending
    const existing = matchDetailWindows.get(key)
    if (existing && !existing.isDestroyed()) {
        if (existing.isMinimized()) existing.restore()
        existing.show()
        existing.focus()
        return Promise.resolve()
    }
    if (matchDetailWindows.size >= MAX_MATCH_DETAIL_WINDOWS) return Promise.reject(new Error('Close a match detail window before opening another'))
    const task = createMatchDetailWindow(key, snapshot).finally(() => {
        if (matchDetailInflight.get(key) === task) matchDetailInflight.delete(key)
    })
    matchDetailInflight.set(key, task)
    return task
}

async function createMatchDetailWindow(key: string, snapshot: OwnedMatchDetailSnapshot): Promise<void> {
    const [isDev, devServerUrl] = getRendererRuntime()
    const webPreferences = getWebPreferences(isDev)
    const display = getDisplayForMainWindow()
    const bounds = getMatchDetailWindowBounds(display.workArea || display.bounds)
    const window = new BrowserWindow({
        ...bounds, minWidth: Math.min(360, bounds.width), minHeight: Math.min(400, bounds.height),
        show: false, frame: true, resizable: true, fullscreenable: false,
        backgroundColor: '#0a1015', title: 'ARAMGG', webPreferences,
    })
    const contents = window.webContents
    matchDetailWindows.set(key, window)
    matchDetailOwners.set(contents, structuredClone(snapshot))
    attachWindowDiagnostics('match-detail', window)
    window.once('closed', () => {
        if (matchDetailWindows.get(key) === window) matchDetailWindows.delete(key)
        matchDetailOwners.delete(contents)
    })
    try {
        await loadRendererRoute(window, 'match-detail', isDev, devServerUrl, '/match-detail', webPreferences.preload)
        if (window.isDestroyed() || !matchDetailOwners.has(contents)) throw new Error('Match detail window was closed')
        window.show()
        window.focus()
    } catch (error) {
        if (!window.isDestroyed()) window.destroy()
        throw error
    }
}

function getRendererRuntime(): [boolean, string] {
    const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged
    return [isDev, isDev ? process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173' : '']
}

export const ensurePopupWindow = createWindowLoader(
    getPopupWindow,
    () => createPopupWindow(...getRendererRuntime()),
)
export const ensureFloatingWindow = createWindowLoader(
    getFloatingWindow,
    () => createFloatingWindow(...getRendererRuntime()),
)
export const ensureAugmentSidePanelWindow = createWindowLoader(
    getAugmentSidePanelWindow,
    () => createAugmentSidePanelWindow(...getRendererRuntime()),
)

export function ensureAugmentOverlayWindows(): Promise<[BrowserWindow | null, BrowserWindow | null]> {
    return Promise.all([
        shouldShowAugmentTopOverlay() ? ensureFloatingWindow() : null,
        shouldShowAugmentSidePanel() ? ensureAugmentSidePanelWindow() : null,
    ])
}

function sendWindowEvent(window: BrowserWindow | null, channel: string, data: unknown): void {
    if (!window || window.isDestroyed()) return
    try {
        window.webContents.send(channel, data)
    } catch (error) {
        logger.warn('[window-manager] failed to notify renderer window:', {
            channel,
            error: error instanceof Error ? error.message : String(error),
        })
    }
}

export function notifyLiveAdvisorSession(state: LiveAdvisorSessionUpdate, quotaChanged: boolean): void {
    const channel = 'live-advisor-session-changed'
    if (quotaChanged) sendWindowEvent(mainWindow, channel, state)
    // A hidden guide needs just the latest inventory on reopen. Always deliver match resets.
    if (popupWindow && !popupRequestedVisible && state.snapshot) {
        pendingPopupSession = state
        return
    }
    pendingPopupSession = null
    sendWindowEvent(popupWindow, channel, state)
}

export function notifyAllWindows(channel: string, data: unknown): void {
    for (const window of BrowserWindow.getAllWindows()) sendWindowEvent(window, channel, data)
}

export const allowMainWindowClose = () => {
    mainWindowCloseAllowed = true
    // Allow the hidden detail window to close during confirmed shutdown.
    if ((process.platform === 'darwin' || process.platform === 'win32') && popupWindow && !popupWindow.isDestroyed()) {
        popupWindow.setClosable(true)
    }
}

/**
 * 切换主窗口可见性
 */
export const showMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
        return
    }

    if (mainWindow.isMinimized()) {
        mainWindow.restore()
    }

    mainWindow.show()
    mainWindow.focus()
}

export const hideMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
        return
    }

    mainWindow.hide()
}

export const toggleMainWindow = () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
        return
    }

    if (mainWindow.isVisible() && !mainWindow.isMinimized()) {
        hideMainWindow()
        return
    }

    showMainWindow()
}
