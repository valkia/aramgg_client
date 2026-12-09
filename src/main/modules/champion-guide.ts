import type { OperationResult } from '../../shared/ipc-contract.ts'
import { getChampionMonitorState } from './champion-monitor-state.ts'
import { applyPopupWindowLayout, ensurePopupWindow, getPopupPresentation, getPopupWindow, setPopupPresentation } from './window-manager.ts'
import { shouldHideChampionInsightOnGameStart, shouldShowChampionDetails } from './user-preferences.ts'

let requestGeneration = 0
const QUICK_GUIDE_DURATION_MS = 8_000
let quickGuideTimer: ReturnType<typeof setTimeout> | null = null

function cancelQuickGuideTimer() {
    if (quickGuideTimer) clearTimeout(quickGuideTimer)
    quickGuideTimer = null
}

export async function showCurrentChampionGuide(
    source: 'manual' | 'quick' | 'tab' | 'preference' = 'manual',
    stillWanted: () => boolean = () => true,
): Promise<OperationResult> {
    const request = ++requestGeneration
    const state = getChampionMonitorState()
    const inGame = state.phase === 'GameStart' || state.phase === 'InProgress'
    const passive = source === 'tab' || source === 'quick'
    if ((!inGame && (passive || state.phase !== 'ChampSelect')) || !state.selectedChampionId) {
        return { success: false, error: 'no-current-champion' }
    }
    const allowed = () => source !== 'preference' || (shouldShowChampionDetails() &&
        !(inGame && shouldHideChampionInsightOnGameStart()))
    if (!allowed()) return { success: false, error: 'hidden-by-preference' }
    const window = await ensurePopupWindow()
    const latest = getChampionMonitorState()
    if (request !== requestGeneration || !stillWanted() || !allowed() || window.isDestroyed() || latest.revision !== state.revision) {
        return { success: false, error: 'state-changed' }
    }
    cancelQuickGuideTimer()
    setPopupPresentation(source !== 'preference', passive)
    applyPopupWindowLayout()
    window.webContents.send('for-popup', {
        championId: state.selectedChampionId,
        augments: [], benchRecommendation: null, champSelect: false,
        presentation: source === 'tab' ? 'tab-guide' : passive ? 'quick-guide' : inGame ? 'in-game' : 'full',
        dataSource: 'current-champion', timestamp: Date.now(),
    })
    window.showInactive()
    window.moveTop()
    if (source === 'quick') {
        quickGuideTimer = setTimeout(() => {
            if (getPopupPresentation().clickThrough) hideCurrentChampionGuide()
        }, QUICK_GUIDE_DURATION_MS)
        quickGuideTimer.unref()
    }
    return { success: true }
}

export function hideCurrentChampionGuide(): void {
    cancelQuickGuideTimer()
    requestGeneration++
    const window = getPopupWindow()
    if (window && !window.isDestroyed()) window.hide()
    setPopupPresentation(false)
}
