import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveAdvisorSessionUpdate } from '../../src/shared/live-advisor-types.ts'

const mocks = vi.hoisted(() => ({
  store: new Map<string, unknown>(),
  handlers: new Map<string, (...args: any[]) => any>(),
  cursor: { x: 0, y: 0 },
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  class Window extends EventEmitter {
    static getAllWindows() { return [] }
    visible = false
    destroyed = false
    url = ''
    options: any
    bounds: Electron.Rectangle
    setAlwaysOnTop = vi.fn()
    setBounds = vi.fn((bounds: Electron.Rectangle) => { this.bounds = bounds })
    getBounds() { return this.bounds }
    getPosition() { return [this.bounds.x, this.bounds.y] }
    setPosition = vi.fn((x: number, y: number) => { this.bounds = { ...this.bounds, x, y } })
    focus = vi.fn()
    isMinimized = vi.fn(() => false)
    restore = vi.fn()
    hide = vi.fn(() => { this.visible = false; this.emit('hide') })
    isVisibleOnAllWorkspaces() { return false }
    setVisibleOnAllWorkspaces = vi.fn()
    setIgnoreMouseEvents = vi.fn()
    isFocusable() { return this.options.focusable }
    setFocusable = vi.fn((focusable: boolean) => { this.options.focusable = focusable })
    isFocused = vi.fn(() => false)
    blur = vi.fn()
    showInactive() { this.show() }
    moveTop = vi.fn()
    webContents = Object.assign(new EventEmitter(), {
      getURL: () => this.url,
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      setBackgroundThrottling: vi.fn(),
      openDevTools: vi.fn(),
    })
    constructor(options: any) { super(); this.options = options; this.bounds = options }
    isDestroyed() { return this.destroyed }
    setClosable(value: boolean) { this.options.closable = value }
    close() {
      if ((process.platform === 'darwin' || process.platform === 'win32') && this.options.closable === false) return
      this.destroyed = true
      this.emit('closed')
    }
    isVisible() { return this.visible }
    show() { this.visible = true; this.emit('show') }
    loadURL(url: string) { this.url = url; return Promise.resolve() }
  }
  return {
    BrowserWindow: Window,
    app: { isPackaged: false, getAppPath: () => '/tmp/isolated-champion-window-test', getPreferredSystemLanguages: () => ['ko-KR'] },
    screen: {
      getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
      getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }),
      getCursorScreenPoint: () => mocks.cursor,
    },
  }
})
vi.mock('../../src/main/modules/logger.ts', () => ({ default: {
  info: vi.fn(), debug: vi.fn(), warn: vi.fn(),
} }))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: {
  get: (key: string) => mocks.store.get(key),
  set: (key: string, value: unknown) => mocks.store.set(key, value),
  delete: (key: string) => mocks.store.delete(key),
} }))
vi.mock('../../src/main/modules/renderer-ready.ts', () => ({ waitForRendererReady: async () => {} }))
vi.mock('../../src/main/security/trusted-ipc.ts', () => ({ trustedIpcMain: {
  handle: (channel: string, handler: (...args: any[]) => any) => mocks.handlers.set(channel, handler),
} }))
vi.mock('../../src/main/data-loader.ts', () => ({
  DEFAULT_DATA_LOCALE: 'zh-CN', SUPPORTED_DATA_LOCALES: ['zh-CN', 'en-US', 'zh-TW', 'ko-KR', 'zh-MY'],
  getDataLocale: () => 'zh-CN', normalizeDataLocale: (locale: string) => locale,
  prepareDataLocale: async (locale: string) => ({ locale }), setDataLocale: vi.fn(),
}))

beforeEach(() => {
  vi.resetModules()
  mocks.store.clear()
  mocks.handlers.clear()
  mocks.cursor = { x: 0, y: 0 }
})

async function setup() {
  const manager = await import('../../src/main/modules/window-manager.ts')
  const popup = await manager.createPopupWindow(true, 'http://localhost:5173')
  const { registerPreferencesIpcHandlers } = await import('../../src/main/ipc/preferences-handlers.ts')
  registerPreferencesIpcHandlers()
  return { manager, popup }
}

// macOS raises overlays one relative level above League's own screen-saver level.
const macLevel = (onTop: boolean) => process.platform === 'darwin' ? [onTop ? 1 : 0] : []

describe('champion window preferences', () => {
  it('隐藏时只保留最新一帧，显示时补发，结束对局时清掉尚未显示的建议', async () => {
    const { manager, popup } = await setup()
    const update = (revision: number, reset = false) => {
      const snapshot = reset ? null : {
        source: 'live-client', capturedAt: revision, locale: 'zh-CN', request: { myChampion: 119 },
        summary: { myChampionId: 119, myChampionName: null, allyCount: 4, enemyCount: 5, myItemCount: 2,
          enemyItemCount: 5, myAugmentCount: 0, candidateAugmentCount: 0, gold: 500, gameTimeSeconds: 60, killsDiff: 0 },
      } satisfies LiveAdvisorSessionUpdate['snapshot']
      manager.notifyLiveAdvisorSession({ revision, snapshot, trigger: null, analyzing: false, quotaResetAt: null, result: null }, false)
    }
    update(1)
    update(2)
    expect(popup.webContents.send).not.toHaveBeenCalled()
    popup.showInactive()
    expect(popup.webContents.send).toHaveBeenCalledExactlyOnceWith('live-advisor-session-changed', expect.objectContaining({ revision: 2 }))
    update(3)
    expect(popup.webContents.send).toHaveBeenLastCalledWith('live-advisor-session-changed', expect.objectContaining({ revision: 3 }))
    popup.hide()
    update(4)
    update(5, true)
    popup.showInactive()
    expect(popup.webContents.send).toHaveBeenCalledTimes(3)
    expect(popup.webContents.send).toHaveBeenLastCalledWith('live-advisor-session-changed', expect.objectContaining({ revision: 5, snapshot: null }))
  })
  it.each([undefined, 'zh-CN', 'zh-TW', 'en-US', 'ko-KR'])('韩语系统仅在首次启动时自动选择韩语，保留已有偏好 %s', async stored => {
    if (stored) mocks.store.set('app.locale', stored)
    await setup()
    await mocks.handlers.get('locale-get')!()
    expect(mocks.store.get('app.locale')).toBe(stored ?? 'ko-KR')
  })

  it.each(['tab', 'advisor'] as const)('%s 整窗透传，光标经过标题也不拦截输入或轮询指针', async mode => {
    vi.useFakeTimers()
    const { manager, popup } = await setup()
    try {
      manager.applyPopupWindowPreferences('InProgress')
      const timersBefore = vi.getTimerCount()
      manager.setPopupPresentation(true, mode)
      popup.showInactive()
      const { x, y } = popup.getBounds()
      mocks.cursor = { x: x + 20, y: y + 18 }
      await vi.advanceTimersByTimeAsync(100)
      manager.setQuickGuideDragging(true)
      expect(vi.getTimerCount()).toBe(timersBefore)
      expect(manager.getPopupPresentation().dragging).toBe(false)
      expect(popup.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
      expect(popup.setFocusable).toHaveBeenLastCalledWith(false)
    } finally { popup.hide(); vi.useRealTimers() }
  })
  it('手动打开局内详情仅恢复鼠标操作，局外才恢复键盘焦点', async () => {
    const { manager, popup } = await setup()
    expect((popup as any).options).toMatchObject({ transparent: true, resizable: false })
    manager.applyPopupWindowPreferences('InProgress')
    manager.setPopupPresentation(true, 'quick')
    popup.showInactive()
    expect(popup.setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ width: 304, height: 432 }))
    expect(popup.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    expect(popup.setFocusable).toHaveBeenLastCalledWith(false)

    manager.showPopupWindowManually()
    expect(popup.setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ width: 336, height: 540 }))
    expect(popup.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    expect(popup.isFocusable()).toBe(false)
    expect(popup.focus).not.toHaveBeenCalled()
    popup.hide()
    expect(popup.isFocusable()).toBe(false)
    manager.applyPopupWindowPreferences('EndOfGame')
    manager.showPopupWindowManually()
    expect(popup.isFocusable()).toBe(true)
    expect(popup.focus).toHaveBeenCalledOnce()
  })

  it('已聚焦的选人攻略在进入游戏时主动失焦，保留用户的常驻显示设置', async () => {
    mocks.store.set('championInsight.hideOnGameStart', false)
    const { manager, popup } = await setup()
    popup.show()
    vi.mocked(popup.isFocused).mockReturnValueOnce(true)
    manager.applyPopupWindowPreferences('GameStart')
    expect(popup.isVisible()).toBe(true)
    expect(popup.blur).toHaveBeenCalledOnce()
    expect(popup.isFocusable()).toBe(false)
    manager.applyPopupWindowPreferences('InProgress')
    expect(popup.isFocusable()).toBe(false)
  })

  it('only gives the quick header mouse input and retains its dragged position', async () => {
    vi.useFakeTimers()
    const { manager, popup } = await setup()
    try {
      manager.setPopupPresentation(true, 'quick')
      popup.showInactive()
      const { x, y } = popup.getBounds()
      mocks.cursor = { x: x + 20, y: y + 18 }
      await vi.advanceTimersByTimeAsync(33)
      expect(popup.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
      expect(popup.setFocusable).toHaveBeenLastCalledWith(false)
      mocks.cursor = { x: x + 20, y: y + 80 }
      await vi.advanceTimersByTimeAsync(33)
      expect(popup.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)

      mocks.cursor = { x: x + 20, y: y + 18 }
      manager.setQuickGuideDragging(true)
      mocks.cursor = { x: x + 140, y: y + 58 }
      await vi.advanceTimersByTimeAsync(33)
      expect(popup.setPosition).toHaveBeenLastCalledWith(x + 120, y + 40)
      manager.setQuickGuideDragging(false)
      expect(mocks.store.get('windows.quickGuidePosition')).toEqual({ x: x + 120, y: y + 40 })
      popup.hide()
      manager.setPopupPresentation(true, 'quick')
      expect(popup.getBounds()).toMatchObject({ x: x + 120, y: y + 40 })
    } finally {
      popup.hide()
      vi.useRealTimers()
    }
  })

  it('allows the hidden detail window to close when quitting', async () => {
    const { manager, popup } = await setup()
    expect(popup.isVisible()).toBe(false)
    manager.allowMainWindowClose()
    popup.close()
    expect(popup.isDestroyed()).toBe(true)
    expect(manager.getPopupWindow()).toBe(null)
  })

  it('allows an explicit manual view with auto display off, then clears it on hide, closed and later game phases', async () => {
    mocks.store.set('championInsight.showDetails', false)
    const { manager, popup } = await setup()
    popup.show()
    expect(popup.isVisible()).toBe(false)
    manager.showPopupWindowManually()
    expect(popup.isVisible()).toBe(true)
    ;(popup as any).emit('hide') // A delayed native hide must not clear the newer visible manual view.
    manager.applyPopupWindowPreferences()
    expect(popup.isVisible()).toBe(true)
    expect(popup.focus).toHaveBeenCalledOnce()
    ;(popup as any).isMinimized.mockReturnValueOnce(true)
    manager.showPopupWindowManually()
    expect(popup.restore).toHaveBeenCalledOnce()
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(false, expect.any(String), ...macLevel(false))
    manager.applyPopupWindowPreferences('GameStart')
    expect(popup.isVisible()).toBe(false)
    manager.showPopupWindowManually()
    expect(popup.isVisible()).toBe(true)
    manager.applyPopupWindowPreferences('InProgress')
    expect(popup.isVisible()).toBe(false)
    manager.showPopupWindowManually()
    popup.hide(); popup.show()
    expect(popup.isVisible()).toBe(false)
    manager.showPopupWindowManually()
    ;(popup as any).emit('closed')
    const next = await manager.createPopupWindow(true, 'http://localhost:5173')
    next.show()
    expect(next.isVisible()).toBe(false)
  })

  it('creates an unpinned window by default and applies saved pinning on each show', async () => {
    const { popup } = await setup()
    expect((popup as any).options.alwaysOnTop).toBe(false)
    popup.show()
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(false, expect.any(String), ...macLevel(false))
    mocks.store.set('championInsight.alwaysOnTop', true)
    popup.hide()
    popup.show()
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(true, expect.any(String), ...macLevel(true))
  })

  it.each(['GameStart', 'InProgress'] as const)('hides on %s by default without destroying the window', async phase => {
    const { manager, popup } = await setup()
    popup.show()
    manager.applyPopupWindowPreferences(phase)
    expect(popup.isVisible()).toBe(false)
    expect(popup.isDestroyed()).toBe(false)
    popup.show()
    expect(popup.isVisible()).toBe(false)
    manager.applyPopupWindowPreferences('EndOfGame')
    popup.show()
    expect(popup.isVisible()).toBe(true)
    manager.applyPopupWindowPreferences('ChampSelect')
    popup.show()
    expect(popup.isVisible()).toBe(true)
  })

  it.each([false, true])('keeps game visibility separate from pinning (%s)', async pinned => {
    mocks.store.set('championInsight.hideOnGameStart', false)
    mocks.store.set('championInsight.alwaysOnTop', pinned)
    const { manager, popup } = await setup()
    expect((popup as any).options.alwaysOnTop).toBe(pinned)
    popup.show()
    for (const phase of ['GameStart', 'InProgress'] as const) {
      manager.applyPopupWindowPreferences(phase)
      expect(popup.isVisible()).toBe(true)
      expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(pinned, expect.any(String), ...macLevel(pinned))
    }
  })

  it('restores the current game hero immediately when close-in-game is turned off', async () => {
    const { manager, popup } = await setup()
    const state = await import('../../src/main/modules/champion-monitor-state.ts')
    state.setChampionMonitorPhase('InProgress')
    state.setChampionMonitorChampion(112)
    manager.applyPopupWindowPreferences('InProgress')
    expect(popup.isVisible()).toBe(false)
    await mocks.handlers.get('store-set')!({}, 'championInsight.hideOnGameStart', false)
    expect(popup.isVisible()).toBe(true)
    expect(popup.webContents.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({ championId: 112 }))
  })

  it('applies setting changes immediately through IPC and restores defaults on deletion', async () => {
    mocks.store.set('championInsight.hideOnGameStart', false)
    const { manager, popup } = await setup()
    popup.show()
    manager.applyPopupWindowPreferences('InProgress')
    const set = mocks.handlers.get('store-set')!
    await set({}, 'championInsight.alwaysOnTop', true)
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(true, expect.any(String), ...macLevel(true))
    expect(popup.isVisible()).toBe(true)
    await set({}, 'championInsight.alwaysOnTop', false)
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(false, expect.any(String), ...macLevel(false))
    await set({}, 'championInsight.alwaysOnTop', true)
    mocks.handlers.get('store-delete')!({}, 'championInsight.alwaysOnTop')
    expect(popup.setAlwaysOnTop).toHaveBeenLastCalledWith(false, expect.any(String), ...macLevel(false))
    await set({}, 'championInsight.alwaysOnTop', true)
    await set({}, 'championInsight.hideOnGameStart', true)
    expect(popup.isVisible()).toBe(false)
    await set({}, 'championInsight.hideOnGameStart', false)
    expect(popup.isVisible()).toBe(false)
    await expect(set({}, 'championInsight.unrecognized', true)).rejects.toThrow('Unsupported renderer store key')
  })
})
