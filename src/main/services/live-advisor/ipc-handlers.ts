import type { LiveAdvisorAnalyzeOptions } from '../../../shared/live-advisor-types.ts'
import { getMainWindow, notifyAllWindows } from '../../modules/window-manager.ts'
import { trustedIpcMain as ipcMain } from '../../security/trusted-ipc.ts'
import {
  clearLiveAdvisorApiKey,
  collectLiveAdvisorSnapshot,
  getLiveAdvisorKeyStatus,
  setLiveAdvisorApiKey,
} from './service.ts'
import { analyzeLiveAdvisorManually, deleteLiveAdvisorRecap, getLiveAdvisorRecap, getLiveAdvisorSession } from './session.ts'

export function registerLiveAdvisorIpcHandlers(): void {
  ipcMain.handle('live-advisor-get-key-status', () => getLiveAdvisorKeyStatus())
  ipcMain.handle('live-advisor-get-session', () => getLiveAdvisorSession())
  ipcMain.handle('live-advisor-get-recap', () => getLiveAdvisorRecap())
  ipcMain.handle('live-advisor-delete-recap', (event, endedAt: unknown) =>
    event.sender === getMainWindow()?.webContents ? deleteLiveAdvisorRecap(endedAt) : { success: false })

  ipcMain.handle('live-advisor-set-api-key', (_event, apiKey: unknown) => {
    const result = setLiveAdvisorApiKey(apiKey)
    if (result.success && result.data) notifyAllWindows('live-advisor-key-status-changed', result.data)
    return result
  })

  ipcMain.handle('live-advisor-clear-api-key', () => {
    const result = clearLiveAdvisorApiKey()
    if (result.success && result.data) notifyAllWindows('live-advisor-key-status-changed', result.data)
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
