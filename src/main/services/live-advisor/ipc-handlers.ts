import type { LiveAdvisorAnalyzeOptions } from '../../../shared/live-advisor-types.ts'
import { trustedIpcMain as ipcMain } from '../../security/trusted-ipc.ts'
import {
  analyzeLiveMatch,
  clearLiveAdvisorApiKey,
  collectLiveAdvisorSnapshot,
  getLiveAdvisorKeyStatus,
  setLiveAdvisorApiKey,
} from './service.ts'

export function registerLiveAdvisorIpcHandlers(): void {
  ipcMain.handle('live-advisor-get-key-status', () => getLiveAdvisorKeyStatus())

  ipcMain.handle('live-advisor-set-api-key', (_event, apiKey: unknown) => setLiveAdvisorApiKey(apiKey))

  ipcMain.handle('live-advisor-clear-api-key', () => clearLiveAdvisorApiKey())

  ipcMain.handle(
    'live-advisor-get-match-snapshot',
    (_event, options?: { fallbackChampionId?: number | null }) =>
      collectLiveAdvisorSnapshot({ fallbackChampionId: options?.fallbackChampionId ?? null }),
  )

  ipcMain.handle('live-advisor-analyze', (_event, options?: LiveAdvisorAnalyzeOptions) =>
    analyzeLiveMatch(options ?? {}),
  )
}
