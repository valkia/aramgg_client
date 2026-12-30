import { BrowserWindow } from 'electron'
import type { LiveAdvisorAnalyzeOptions } from '../../../shared/live-advisor-types.ts'
import { getMainWindow, notifyAllWindows } from '../../modules/window-manager.ts'
import { trustedIpcMain as ipcMain } from '../../security/trusted-ipc.ts'
import {
  clearLiveAdvisorApiKey,
  collectLiveAdvisorSnapshot,
  getLiveAdvisorKeyStatus,
  reportAdvisorDisplay,
  setLiveAdvisorApiKey,
} from './service.ts'
import {
  analyzeLiveAdvisorManually, deleteLiveAdvisorRecap, getLiveAdvisorRecap, getLiveAdvisorSession,
  clearLiveAdvisorRecaps, getLiveAdvisorRecapHistory, setLiveAdvisorRecapLimit,
  onLiveAdvisorKeyChanged, refreshLiveAdvisorQuota,
} from './session.ts'

export function registerLiveAdvisorIpcHandlers(): void {
  ipcMain.handle('live-advisor-display', (event, id: unknown, status: unknown) => {
    if (status === 'visible') {
      const owner = BrowserWindow.fromWebContents(event.sender)
      if (!owner?.isVisible() || owner.isMinimized()) return
    }
    reportAdvisorDisplay(id, status)
  })
  ipcMain.handle('live-advisor-get-key-status', () => getLiveAdvisorKeyStatus())
  ipcMain.handle('live-advisor-get-session', () => getLiveAdvisorSession())
  ipcMain.handle('live-advisor-refresh-quota', () => refreshLiveAdvisorQuota())
  ipcMain.handle('live-advisor-get-recap', () => getLiveAdvisorRecap())
  ipcMain.handle('live-advisor-get-recap-history', (event) => {
    if (event.sender !== getMainWindow()?.webContents) throw new Error('Main window required')
    return getLiveAdvisorRecapHistory()
  })
  ipcMain.handle('live-advisor-set-recap-limit', (event, limit: unknown, expected: unknown) =>
    event.sender === getMainWindow()?.webContents ? setLiveAdvisorRecapLimit(limit, expected) : { success: false })
  ipcMain.handle('live-advisor-clear-recaps', (event, expected: unknown) =>
    event.sender === getMainWindow()?.webContents ? clearLiveAdvisorRecaps(expected) : { success: false })
  ipcMain.handle('live-advisor-delete-recap', (event, endedAt: unknown) =>
    event.sender === getMainWindow()?.webContents ? deleteLiveAdvisorRecap(endedAt) : { success: false })

  ipcMain.handle('live-advisor-set-api-key', (_event, apiKey: unknown) => {
    const result = setLiveAdvisorApiKey(apiKey)
    if (result.success && result.data) {
      onLiveAdvisorKeyChanged(result.data.configured)
      notifyAllWindows('live-advisor-key-status-changed', result.data)
    }
    return result
  })

  ipcMain.handle('live-advisor-clear-api-key', () => {
    const result = clearLiveAdvisorApiKey()
    if (result.success && result.data) {
      onLiveAdvisorKeyChanged()
      notifyAllWindows('live-advisor-key-status-changed', result.data)
    }
    return result
  })

  ipcMain.handle(
    'live-advisor-get-match-snapshot',
    (_event, options?: { fallbackChampionId?: number | null }) =>
      collectLiveAdvisorSnapshot({ fallbackChampionId: options?.fallbackChampionId ?? null }),
  )

  ipcMain.handle('live-advisor-analyze', (_event, options?: LiveAdvisorAnalyzeOptions) =>
    analyzeLiveAdvisorManually(options ?? {}),
  )
}
