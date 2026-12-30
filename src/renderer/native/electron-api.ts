import type { ElectronAPI } from '../../shared/ipc-contract.ts'

const getElectronAPI = () => window.electronAPI

export const hasElectronAPI = () => !!getElectronAPI()

export const requireElectronAPI = () => {
  const api = getElectronAPI()
  if (!api) {
    throw new Error('Electron API is not available')
  }
  return api
}

export const electronAPI: ElectronAPI = {
  store: {
    get: (...args) => requireElectronAPI().store.get(...args),
    set: (...args) => requireElectronAPI().store.set(...args),
    delete: (...args) => requireElectronAPI().store.delete(...args),
  },
  windows: {
    ready: () => requireElectronAPI().windows.ready(),
    showPopup: (...args) => requireElectronAPI().windows.showPopup(...args),
    showCurrentChampion: (presentation) => requireElectronAPI().windows.showCurrentChampion(presentation),
    getTabGuideStatus: () => requireElectronAPI().windows.getTabGuideStatus(),
    setTabGuideEnabled: (enabled) => requireElectronAPI().windows.setTabGuideEnabled(enabled),
    hidePopup: (...args) => requireElectronAPI().windows.hidePopup(...args),
    setQuickGuideDragging: (active) => requireElectronAPI().windows.setQuickGuideDragging(active),
    hideFloating: (...args) => requireElectronAPI().windows.hideFloating(...args),
    hideAugmentSidePanel: (...args) => requireElectronAPI().windows.hideAugmentSidePanel(...args),
    toggleMain: (...args) => requireElectronAPI().windows.toggleMain(...args),
    confirmQuit: (...args) => requireElectronAPI().windows.confirmQuit(...args),
    restart: (...args) => requireElectronAPI().windows.restart(...args),
  },
  appInfo: {
    getVersionInfo: (...args) => requireElectronAPI().appInfo.getVersionInfo(...args),
    openLogDirectory: (...args) => requireElectronAPI().appInfo.openLogDirectory(...args),
  },
  appUpdate: {
    getState: (...args) => requireElectronAPI().appUpdate.getState(...args),
    check: (...args) => requireElectronAPI().appUpdate.check(...args),
    download: (...args) => requireElectronAPI().appUpdate.download(...args),
    install: (...args) => requireElectronAPI().appUpdate.install(...args),
  },
  analytics: {
    getStatus: (...args) => requireElectronAPI().analytics.getStatus(...args),
    setEnabled: (...args) => requireElectronAPI().analytics.setEnabled(...args),
    track: (...args) => requireElectronAPI().analytics.track(...args),
  },
  locale: {
    get: (...args) => requireElectronAPI().locale.get(...args),
    set: (...args) => requireElectronAPI().locale.set(...args),
  },
  screenshot: {
    capture: (...args) => requireElectronAPI().screenshot.capture(...args),
    analyze: (...args) => requireElectronAPI().screenshot.analyze(...args),
  },
  winrate: {
    get: (...args) => requireElectronAPI().winrate.get(...args),
    loadChampionData: (...args) => requireElectronAPI().winrate.loadChampionData(...args),
  },
  champions: {
    getRankings: () => requireElectronAPI().champions.getRankings(),
    openDetail: (championId) => requireElectronAPI().champions.openDetail(championId),
  },
  autoScreenshot: {
    start: (...args) => requireElectronAPI().autoScreenshot.start(...args),
    stop: (...args) => requireElectronAPI().autoScreenshot.stop(...args),
    setConfig: (...args) => requireElectronAPI().autoScreenshot.setConfig(...args),
    getStats: (...args) => requireElectronAPI().autoScreenshot.getStats(...args),
    getConfig: (...args) => requireElectronAPI().autoScreenshot.getConfig(...args),
  },
  itemSets: {
    getAramStatus: (...args) => requireElectronAPI().itemSets.getAramStatus(...args),
    installAramChampion: (...args) => requireElectronAPI().itemSets.installAramChampion(...args),
  },
  matchHistory: {
    getLocalSummary: (...args) => requireElectronAPI().matchHistory.getLocalSummary(...args),
    queryCurrent: (...args) => requireElectronAPI().matchHistory.queryCurrent(...args),
    yearInReview: (...args) => requireElectronAPI().matchHistory.yearInReview(...args),
    cancelYearInReview: () => requireElectronAPI().matchHistory.cancelYearInReview(),
    openDetail: (...args) => requireElectronAPI().matchHistory.openDetail(...args),
    getDetailSnapshot: () => requireElectronAPI().matchHistory.getDetailSnapshot(),
  },
  feedback: {
    submit: (...args) => requireElectronAPI().feedback.submit(...args),
  },
  lcu: {
    getConnectionState: () => requireElectronAPI().lcu.getConnectionState(),
    getChampionMonitorState: () => requireElectronAPI().lcu.getChampionMonitorState(),
    getChampionId: (...args) => requireElectronAPI().lcu.getChampionId(...args),
    getStatus: (...args) => requireElectronAPI().lcu.getStatus(...args),
    getCurrentSession: (...args) => requireElectronAPI().lcu.getCurrentSession(...args),
    getChampSelectSnapshot: (...args) => requireElectronAPI().lcu.getChampSelectSnapshot(...args),
    getAramBenchRecommendation: (...args) =>
      requireElectronAPI().lcu.getAramBenchRecommendation(...args),
    getPerkList: (...args) => requireElectronAPI().lcu.getPerkList(...args),
    applyPerk: (...args) => requireElectronAPI().lcu.applyPerk(...args),
    getGameflowPhase: (...args) => requireElectronAPI().lcu.getGameflowPhase(...args),
    getManualLeaguePath: (...args) => requireElectronAPI().lcu.getManualLeaguePath(...args),
    selectManualLeaguePath: (...args) => requireElectronAPI().lcu.selectManualLeaguePath(...args),
    validateManualLeaguePath: (...args) =>
      requireElectronAPI().lcu.validateManualLeaguePath(...args),
    setManualLeaguePath: (...args) => requireElectronAPI().lcu.setManualLeaguePath(...args),
    clearManualLeaguePath: (...args) => requireElectronAPI().lcu.clearManualLeaguePath(...args),
  },
  diagnostics: {
    testShowFloating: (...args) => requireElectronAPI().diagnostics.testShowFloating(...args),
    testShowRandomFloating: (...args) =>
      requireElectronAPI().diagnostics.testShowRandomFloating(...args),
    testShowRandomPopup: (...args) =>
      requireElectronAPI().diagnostics.testShowRandomPopup(...args),
    testShowQuickGuide: () => requireElectronAPI().diagnostics.testShowQuickGuide(),
    testShowBenchRecommendation: (...args) =>
      requireElectronAPI().diagnostics.testShowBenchRecommendation(...args),
    logRendererError: (...args) => requireElectronAPI().diagnostics.logRendererError(...args),
    logRendererInfo: (...args) => requireElectronAPI().diagnostics.logRendererInfo(...args),
    testDatabaseLoad: (...args) => requireElectronAPI().diagnostics.testDatabaseLoad(...args),
  },
  shell: {
    openExternal: (...args) => requireElectronAPI().shell.openExternal(...args),
  },
  postGameShare: {
    getLatest: (...args) => requireElectronAPI().postGameShare.getLatest(...args),
    refresh: (...args) => requireElectronAPI().postGameShare.refresh(...args),
    createMock: (...args) => requireElectronAPI().postGameShare.createMock(...args),
    copyImage: (...args) => requireElectronAPI().postGameShare.copyImage(...args),
    saveImage: (...args) => requireElectronAPI().postGameShare.saveImage(...args),
  },
  liveAdvisor: {
    getKeyStatus: () => requireElectronAPI().liveAdvisor.getKeyStatus(),
    setApiKey: (apiKey) => requireElectronAPI().liveAdvisor.setApiKey(apiKey),
    clearApiKey: () => requireElectronAPI().liveAdvisor.clearApiKey(),
    getMatchSnapshot: (options) => requireElectronAPI().liveAdvisor.getMatchSnapshot(options),
    getSession: () => requireElectronAPI().liveAdvisor.getSession(),
    refreshQuota: () => requireElectronAPI().liveAdvisor.refreshQuota(),
    getRecap: () => requireElectronAPI().liveAdvisor.getRecap(),
    getRecapHistory: () => requireElectronAPI().liveAdvisor.getRecapHistory(),
    setRecapLimit: (limit, expected) => requireElectronAPI().liveAdvisor.setRecapLimit(limit, expected),
    clearRecaps: (expected) => requireElectronAPI().liveAdvisor.clearRecaps(expected),
    deleteRecap: (endedAt) => requireElectronAPI().liveAdvisor.deleteRecap(endedAt),
    analyze: (options) => requireElectronAPI().liveAdvisor.analyze(options),
    reportDisplay: (id, status) => requireElectronAPI().liveAdvisor.reportDisplay(id, status),
  },
  events: {
    on: (...args) => requireElectronAPI().events.on(...args),
    once: (...args) => requireElectronAPI().events.once(...args),
  },
}
