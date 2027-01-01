import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  active: true,
  store: new Map<string, unknown>(),
  write: vi.fn(),
  phase: vi.fn(),
  live: vi.fn(),
  snapshot: vi.fn(),
  syncItemSets: vi.fn(),
  subscribe: vi.fn(),
  createMain: vi.fn(),
  ensurePopup: vi.fn(),
  ensureFloating: vi.fn(),
  ensureSidePanel: vi.fn(),
  notify: vi.fn(),
  applyPopupPreferences: vi.fn(),
  logError: vi.fn(),
  startDiagnostics: vi.fn(),
  diagnosticPhase: vi.fn(),
  stopDiagnostics: vi.fn(),
  allowClose: vi.fn(),
  popup: { show: vi.fn(), isVisible: () => false, isDestroyed: () => false, webContents: { send: vi.fn() } },
}))
vi.mock('../../src/main/modules/tab-champion-guide.ts', () => ({ startTabGuideMonitor: vi.fn(), stopTabGuideMonitor: vi.fn() }))
vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => 'test', on: vi.fn(), quit: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
  globalShortcut: { unregisterAll: vi.fn() },
  Menu: { setApplicationMenu: vi.fn() },
}))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: {
  info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: mocks.logError,
  getCurrentLogFile: () => '/tmp/isolated-monitor-test.log', cleanupOldLogs: vi.fn(),
} }))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: {
  get: (key: string) => mocks.store.get(key), set: mocks.write,
} }))
vi.mock('../../src/main/modules/window-manager.ts', () => ({
  createMainWindow: mocks.createMain,
  ensurePopupWindow: mocks.ensurePopup,
  ensureFloatingWindow: mocks.ensureFloating,
  ensureAugmentSidePanelWindow: mocks.ensureSidePanel,
  getPopupWindow: () => null, getFloatingWindow: () => null, getAugmentSidePanelWindow: () => null,
  toggleMainWindow: vi.fn(), applyPopupWindowLayout: vi.fn(), applyPopupWindowPreferences: mocks.applyPopupPreferences,
  notifyAllWindows: mocks.notify,
  notifyLiveAdvisorSession: vi.fn(),
  allowMainWindowClose: mocks.allowClose,
}))
vi.mock('../../src/main/screenshot.ts', () => ({ getLolGameStatus: async () => ({ isGameOpen: false }) }))
vi.mock('../../src/main/modules/ipc-handlers.ts', () => ({ registerIpcHandlers: vi.fn() }))
vi.mock('../../src/main/auto-screenshot-service.ts', () => ({ default: {
  isRunning: false, setGameflowPhase: vi.fn(), clearAugmentState: vi.fn(),
  setConfig: vi.fn(), start: vi.fn(async () => true),
} }))
vi.mock('../../src/main/services/lcu/lcu-service.ts', () => ({ getLCUServiceInstance: () => ({
  getAuthToken: async () => mocks.active ? { url: 'https://127.0.0.1:2999' } : null,
  getUrl: () => 'https://127.0.0.1:2999', isActive: () => mocks.active,
  getGameflowPhase: mocks.phase, getChampSelectSnapshot: mocks.snapshot,
  syncItemSets: mocks.syncItemSets,
  getLiveClientAllGameData: mocks.live,
  getReadOnlyJsonEndpoint: async () => null,
  subscribeGameflowPhase: mocks.subscribe,
}) }))
vi.mock('../../src/main/services/match-history/background-sync.ts', () => ({
  requestLocalMatchHistoryBackgroundSync: vi.fn(), startLocalMatchHistoryBackgroundSync: vi.fn(), stopLocalMatchHistoryBackgroundSync: vi.fn(),
}))
vi.mock('../../src/main/version-checker.ts', () => ({ checkForClientUpdate: vi.fn(async () => {}) }))
vi.mock('../../src/main/app-update-service.ts', () => ({
  initializeAppUpdateService: vi.fn(), setAppUpdateInstallCleanup: vi.fn(),
  refreshAppUpdateConfig: vi.fn(async () => {}), checkForAppUpdate: vi.fn(async () => {}),
  setAppUpdateGamePhase: vi.fn(),
  isAppUpdateInstallInProgress: () => false, shouldInstallDownloadedAppUpdateOnQuit: () => false,
}))
vi.mock('../../src/main/services/analytics-service.ts', () => ({ initAnalyticsService: vi.fn(async () => {}), markAnalyticsAppCleanExit: vi.fn() }))
vi.mock('../../src/main/services/aram/bench-recommendation.ts', () => ({
  collectAramCandidateChampionIds: (snapshot: { selfChampionId: number }) => [snapshot.selfChampionId],
  getAramBenchRecommendation: () => ({}),
}))
vi.mock('../../src/main/services/post-game-share.ts', () => ({
  resetPostGameShareSnapshot: vi.fn(), capturePostGameShareSnapshot: vi.fn(async () => {}),
  preparePostGameSharePosterData: vi.fn(async () => ({ data: { status: 'unavailable' } })),
}))
vi.mock('../../src/main/modules/app-paths.ts', () => ({ getAppDataDir: () => '/tmp/isolated-monitor-test' }))
vi.mock('../../src/main/modules/diagnostic-logger.ts', () => ({ logDiagnosticSnapshot: vi.fn(async () => {}) }))
vi.mock('../../src/main/services/diagnostics/game-diagnostics.ts', () => ({
  startGameDiagnostics: mocks.startDiagnostics, observeGameDiagnosticPhase: mocks.diagnosticPhase,
  stopGameDiagnostics: mocks.stopDiagnostics,
}))
vi.mock('../../src/main/modules/performance-monitor.ts', () => ({ startPerformanceMonitor: vi.fn(), stopPerformanceMonitor: vi.fn() }))
vi.mock('../../src/main/modules/tray.ts', () => ({ createAppTray: vi.fn() }))
vi.mock('../../src/main/modules/user-preferences.ts', () => ({
  shouldShowChampionDetails: () => true,
  shouldHideChampionInsightOnGameStart: () => true,
  shouldShowAugmentTopOverlay: () => true,
  shouldShowAugmentSidePanel: () => true,
}))

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  mocks.store.clear()
  mocks.active = true
  mocks.store.set('diagnostics.lcuHeartbeat', false)
  mocks.store.set('itemSets.autoApplyAram', false)
  mocks.write.mockImplementation((key, value) => mocks.store.set(key, value))
  mocks.phase.mockResolvedValue('None')
  mocks.live.mockResolvedValue(null)
  mocks.snapshot.mockResolvedValue({ gameflowPhase: 'ChampSelect', selfChampionId: 22, benchChampions: [], status: 'ready' })
  mocks.subscribe.mockResolvedValue({ isConnected: () => false, close: vi.fn() })
  mocks.createMain.mockResolvedValue({})
  mocks.ensurePopup.mockResolvedValue(mocks.popup)
  mocks.ensureFloating.mockResolvedValue({})
  mocks.ensureSidePanel.mockResolvedValue({})
})
afterEach(async () => {
  await vi.dynamicImportSettled()
  vi.clearAllTimers()
  vi.useRealTimers()
})

async function start() {
  const { init } = await import('../../src/main/modules/app-config.ts')
  await init()
  await vi.advanceTimersByTimeAsync(2000)
  expect(mocks.logError).not.toHaveBeenCalled()
}

describe('main-process monitoring ownership', () => {
  const matchSample = { status: 200, data: {
    activePlayer: { riotId: 'Local#TEST' }, gameData: { gameMode: 'KIWI', gameTime: 75 },
    allPlayers: [{ riotId: 'Other#TEST', championId: 62 }, { riotId: 'Local#TEST', championId: 67 }],
  } }
  it('先开游戏再启动助手，大厅不可用仍识别本人，重连后不重复开始对局', async () => {
    mocks.active = false
    mocks.phase.mockResolvedValue(null)
    mocks.live.mockResolvedValue(matchSample)
    const { init } = await import('../../src/main/modules/app-config.ts')
    const { getLcuConnectionState } = await import('../../src/main/modules/lcu-connection-state.ts')
    const { getChampionMonitorState } = await import('../../src/main/modules/champion-monitor-state.ts')
    await init()
    await vi.advanceTimersByTimeAsync(2200)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'liveOnly', phase: 'InProgress' })
    expect(getChampionMonitorState()).toMatchObject({ phase: 'InProgress', selectedChampionId: 67 })
    expect(mocks.snapshot).not.toHaveBeenCalled()
    mocks.active = true
    mocks.phase.mockResolvedValue('InProgress')
    await vi.advanceTimersByTimeAsync(1000)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'InProgress' })
    expect(mocks.diagnosticPhase).toHaveBeenCalledWith('InProgress', 'live-client')
    expect(mocks.applyPopupPreferences.mock.calls.filter(([phase]) => phase === 'InProgress')).toHaveLength(1)
  })
  it('只读对局短暂丢帧不闪退，持续失联清除英雄，不拾取上一局', async () => {
    mocks.live.mockResolvedValue(matchSample)
    await start()
    const { getChampionMonitorState } = await import('../../src/main/modules/champion-monitor-state.ts')
    mocks.live.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(5500)
    expect(getChampionMonitorState().selectedChampionId).toBe(67)
    await vi.advanceTimersByTimeAsync(5000)
    expect(getChampionMonitorState()).toMatchObject({ phase: 'None', selectedChampionId: null })
  })
  it('初始请求异常仍会轮询，迟到的局内响应不覆盖新的大厅阶段', async () => {
    mocks.phase.mockRejectedValueOnce(new Error('transient'))
    await start()
    let resolve!: (value: unknown) => void
    mocks.live.mockReturnValueOnce(new Promise(done => { resolve = done }))
    await vi.advanceTimersByTimeAsync(5000)
    await mocks.subscribe.mock.calls[0][0]('Lobby')
    resolve(matchSample)
    await vi.advanceTimersByTimeAsync(0)
    const { getChampionMonitorState } = await import('../../src/main/modules/champion-monitor-state.ts')
    expect(getChampionMonitorState()).toMatchObject({ phase: 'Lobby', selectedChampionId: null })
  })
  it('无法对应本机玩家时保持大厅状态', async () => {
    mocks.live.mockResolvedValue({ ...matchSample, data: { ...matchSample.data, activePlayer: { riotId: 'unknown' } } })
    await start()
    const { getChampionMonitorState } = await import('../../src/main/modules/champion-monitor-state.ts')
    expect(getChampionMonitorState()).toMatchObject({ phase: 'None', selectedChampionId: null })
  })
  it('keeps unified capture disabled during release smoke initialization', async () => {
    const { init } = await import('../../src/main/modules/app-config.ts')
    await init({ startBackgroundServices: false })
    await vi.advanceTimersByTimeAsync(6000)
    expect(mocks.startDiagnostics).not.toHaveBeenCalled()
    expect(mocks.diagnosticPhase).not.toHaveBeenCalled()
    expect(mocks.phase).not.toHaveBeenCalled()
  })

  it('starts one unified capture and forwards validated gameflow observations', async () => {
    await start()
    expect(mocks.startDiagnostics).toHaveBeenCalledExactlyOnceWith({ version: 'test', packaged: false })
    const changed = mocks.subscribe.mock.calls[0][0]
    await changed('ChampSelect')
    await changed('InProgress')
    const count = mocks.diagnosticPhase.mock.calls.length
    await changed('UnknownPhase')
    expect(mocks.diagnosticPhase).toHaveBeenCalledTimes(count)
    expect(mocks.diagnosticPhase).toHaveBeenCalledWith('ChampSelect', expect.any(String))
    expect(mocks.diagnosticPhase).toHaveBeenLastCalledWith('InProgress', expect.any(String))
  })

  it('waits for unified capture to flush before exiting the app', async () => {
    await start()
    let flushed!: () => void
    mocks.stopDiagnostics.mockReturnValueOnce(new Promise<void>((resolve) => { flushed = resolve }))
    const { app } = await import('electron')
    const beforeQuit = vi.mocked(app.on).mock.calls.find(([name]) => name === 'before-quit')![1]
    const event = { preventDefault: vi.fn() }
    beforeQuit(event)
    await vi.advanceTimersByTimeAsync(0)
    expect(event.preventDefault).toHaveBeenCalledOnce()
    expect(mocks.stopDiagnostics).toHaveBeenCalledExactlyOnceWith('before-quit')
    expect(app.quit).not.toHaveBeenCalled()
    flushed()
    await vi.advanceTimersByTimeAsync(0)
    expect(app.quit).toHaveBeenCalledOnce()
  })

  it('reports unavailable state if monitoring cannot initialize', async () => {
    mocks.phase.mockRejectedValueOnce(new Error('isolated monitor failure'))
    const { init } = await import('../../src/main/modules/app-config.ts')
    await init()
    await vi.advanceTimersByTimeAsync(2000)
    const { getLcuConnectionState } = await import('../../src/main/modules/lcu-connection-state.ts')
    expect(getLcuConnectionState()).toMatchObject({ connection: 'unavailable', phase: null })
  })

  it('publishes actual idle, selection and game phases and clears them when the connection drops', async () => {
    await start()
    const { getLcuConnectionState } = await import('../../src/main/modules/lcu-connection-state.ts')
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'None' })
    const [changed, options] = mocks.subscribe.mock.calls[0]
    await changed('ChampSelect')
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'ChampSelect' })
    await changed('InProgress')
    const revision = getLcuConnectionState().revision
    await changed('InProgress')
    expect(getLcuConnectionState().revision).toBe(revision)
    options.onClose('socket-closed')
    expect(getLcuConnectionState()).toMatchObject({ connection: 'checking', phase: null })
    mocks.active = false
    mocks.phase.mockResolvedValue(null)
    await vi.advanceTimersByTimeAsync(1000)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'disconnected', phase: null })
    options.onOpen()
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: null })
    expect(mocks.notify).toHaveBeenCalledWith('lcu-connection-changed', expect.objectContaining({ connection: 'disconnected', phase: null }))
  })

  it('does not treat failed or malformed phase responses as connected game stages', async () => {
    await start()
    const { getLcuConnectionState } = await import('../../src/main/modules/lcu-connection-state.ts')
    const changed = mocks.subscribe.mock.calls[0][0]
    await changed('InProgress')
    for (const invalid of [null, { errorCode: 'RPC_ERROR' }, 'UnknownPhase', 123]) {
      await changed(invalid)
      expect(getLcuConnectionState()).toMatchObject({ connection: 'unavailable', phase: null })
    }
    expect(mocks.applyPopupPreferences.mock.calls.map(([phase]) => phase)).toEqual(['None', 'InProgress'])
    await changed('Lobby')
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'Lobby' })
    mocks.phase.mockRejectedValueOnce(new Error('isolated polling failure'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'unavailable', phase: null })
  })

  it('discards a slow fallback response after a newer websocket phase or close', async () => {
    await start()
    const { getLcuConnectionState } = await import('../../src/main/modules/lcu-connection-state.ts')
    const [changed, options] = mocks.subscribe.mock.calls[0]
    let finish!: (phase: string) => void
    mocks.phase.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve }))
    await vi.advanceTimersByTimeAsync(1000)
    await changed('ReadyCheck')
    finish('Lobby')
    await vi.advanceTimersByTimeAsync(0)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'ReadyCheck' })
    mocks.phase.mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve }))
    await vi.advanceTimersByTimeAsync(1000)
    options.onClose('client-closed')
    finish('InProgress')
    await vi.advanceTimersByTimeAsync(0)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'checking', phase: null })
    let fail!: (error: Error) => void
    mocks.phase.mockReturnValueOnce(new Promise<string>((_resolve, reject) => { fail = reject }))
    await vi.advanceTimersByTimeAsync(1000)
    await changed('ReadyCheck')
    fail(new Error('obsolete poll failure'))
    await vi.advanceTimersByTimeAsync(0)
    expect(getLcuConnectionState()).toMatchObject({ connection: 'connected', phase: 'ReadyCheck' })
  })

  it('applies champion window preferences on game loading and in-progress transitions', async () => {
    await start()
    const phaseChanged = mocks.subscribe.mock.calls[0][0]
    await phaseChanged('GameStart')
    expect(mocks.applyPopupPreferences).toHaveBeenLastCalledWith('GameStart')
    await phaseChanged('InProgress')
    expect(mocks.applyPopupPreferences).toHaveBeenLastCalledWith('InProgress')
    expect(mocks.popup.show).not.toHaveBeenCalled()
  })

  it('prepares all four windows at startup without showing champion details', async () => {
    await start()
    expect(mocks.createMain).toHaveBeenCalledOnce()
    for (const prepare of [mocks.ensurePopup, mocks.ensureFloating, mocks.ensureSidePanel]) {
      expect(prepare).toHaveBeenCalledOnce()
    }
    expect(mocks.popup.show).not.toHaveBeenCalled()
    expect(mocks.popup.webContents.send).not.toHaveBeenCalled()
  })

  it('waits for every auxiliary renderer before starting game monitoring', async () => {
    let ready!: (value: unknown) => void
    mocks.ensureFloating.mockReturnValueOnce(new Promise(done => { ready = done }))
    const { init } = await import('../../src/main/modules/app-config.ts')
    const starting = init()
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(6000)
    expect(mocks.ensurePopup).toHaveBeenCalledOnce()
    expect(mocks.ensureFloating).toHaveBeenCalledOnce()
    expect(mocks.ensureSidePanel).toHaveBeenCalledOnce()
    expect(mocks.phase).not.toHaveBeenCalled()
    ready({})
    await starting
    await vi.advanceTimersByTimeAsync(2000)
    expect(mocks.phase).toHaveBeenCalledOnce()
    expect(mocks.logError).not.toHaveBeenCalled()
  })

  it('writes a stable champion once across a minute of main-process monitoring', async () => {
    mocks.phase.mockResolvedValue('ChampSelect')
    await start()
    await vi.advanceTimersByTimeAsync(60000)
    expect(mocks.snapshot.mock.calls.length).toBeGreaterThan(1)
    expect(mocks.write.mock.calls.filter(([key]) => key === 'lastSelectedChampionId')).toEqual([['lastSelectedChampionId', 22]])
    expect(mocks.ensurePopup).toHaveBeenCalledTimes(2)
    expect(mocks.popup.webContents.send).toHaveBeenCalledOnce()
    expect(mocks.logError).not.toHaveBeenCalled()
  })

  it('选人时切换语言，重用当前英雄但不沿用旧语言的预加载名称，关闭自动配置后不写入', async () => {
    const loader = await import('../../src/main/data-loader.ts')
    vi.spyOn(loader, 'loadChampionName').mockImplementation(async (_, locale) => ({
      nameCN: locale === 'ko-KR' ? '애쉬' : '艾希', nameEN: 'Ashe',
    }))
    vi.spyOn(loader, 'loadChampionBuild').mockResolvedValue({ builds: [{
      tags: { mode: 'ARAM Mayhem' }, coreItems: [{ itemIds: [3031], pickRate: 0.7 }],
    }] })
    mocks.store.set('itemSets.autoApplyAram', true)
    mocks.syncItemSets.mockResolvedValue({ success: true, method: 'put' })
    mocks.phase.mockResolvedValue('ChampSelect')
    await start()
    await vi.dynamicImportSettled()
    expect(mocks.syncItemSets.mock.calls[0][0][0].title).toBe('ARAMGG 艾希')

    loader.setDataLocale('ko-KR')
    await vi.advanceTimersByTimeAsync(3000)
    await vi.dynamicImportSettled()
    expect(mocks.syncItemSets.mock.calls[1][0][0]).toMatchObject({
      uid: 'aramgg-aram-current', title: 'ARAMGG 애쉬', blocks: [{ type: '핵심 아이템 ① · 선택률 70.0%' }],
    })
    mocks.store.set('itemSets.autoApplyAram', false)
    loader.setDataLocale('zh-TW')
    await vi.advanceTimersByTimeAsync(3000)
    await vi.dynamicImportSettled()
    expect(mocks.syncItemSets).toHaveBeenCalledTimes(2)
    expect(mocks.popup.webContents.send).toHaveBeenCalledOnce()
  })

  it('does not overlap slow gameflow polling requests', async () => {
    await start()
    let resolve!: (value: string) => void
    mocks.phase.mockReturnValueOnce(new Promise<string>(done => { resolve = done }))
    await vi.advanceTimersByTimeAsync(6000)
    expect(mocks.phase).toHaveBeenCalledTimes(2)
    resolve('None')
    await vi.advanceTimersByTimeAsync(1000)
    expect(mocks.phase).toHaveBeenCalledTimes(3)
  })

  it('does not show an obsolete champion after the game changes while the popup loads', async () => {
    await start()
    let ready!: (value: unknown) => void
    mocks.ensurePopup.mockReturnValueOnce(new Promise(done => { ready = done }))
    const phaseChanged = mocks.subscribe.mock.calls[0][0]
    const selecting = phaseChanged('ChampSelect')
    await vi.advanceTimersByTimeAsync(0)
    await phaseChanged('EndOfGame')
    ready(mocks.popup)
    await selecting
    expect(mocks.popup.show).not.toHaveBeenCalled()
    expect(mocks.popup.webContents.send).not.toHaveBeenCalled()
    const { getChampionMonitorState } = await import('../../src/main/modules/champion-monitor-state.ts')
    expect(getChampionMonitorState()).toMatchObject({ phase: 'EndOfGame', selectedChampionId: null, lastChampionId: 22 })
  })
})
