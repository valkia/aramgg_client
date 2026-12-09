import type { OperationResult } from '../../shared/ipc-contract.ts'
import { getChampionMonitorState } from './champion-monitor-state.ts'
import { applyPopupWindowLayout, ensurePopupWindow, getPopupPresentation, getPopupWindow, setPopupPresentation } from './window-manager.ts'
import { shouldHideChampionInsightOnGameStart, shouldShowChampionDetails } from './user-preferences.ts'

let requestGeneration = 0
const QUICK_GUIDE_DURATION_MS = 8_000
const QUICK_GUIDE_SAMPLE_CHAMPION_ID = 119
let quickGuideTimer: ReturnType<typeof setTimeout> | null = null

function cancelQuickGuideTimer() {
    if (quickGuideTimer) clearTimeout(quickGuideTimer)
    quickGuideTimer = null
}

function scheduleQuickGuideHide() {
    quickGuideTimer = setTimeout(() => {
        const { clickThrough, dragging } = getPopupPresentation()
        if (dragging) scheduleQuickGuideHide()
        else if (clickThrough) hideCurrentChampionGuide()
    }, QUICK_GUIDE_DURATION_MS)
    quickGuideTimer.unref()
}

export async function showCurrentChampionGuide(
    source: 'manual' | 'quick' | 'tab' | 'preference' | 'quick-preview' = 'manual',
    stillWanted: () => boolean = () => true,
): Promise<OperationResult> {
    const request = ++requestGeneration
    const state = getChampionMonitorState()
    const inGame = state.phase === 'GameStart' || state.phase === 'InProgress'
    const preview = source === 'quick-preview'
    const quick = source === 'quick' || preview
    const passive = source === 'tab' || quick
    const championId = preview ? QUICK_GUIDE_SAMPLE_CHAMPION_ID : state.selectedChampionId
    if (!championId || (!preview && !inGame && (passive || state.phase !== 'ChampSelect'))) {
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
        championId,
        augments: [], benchRecommendation: null, champSelect: false,
        presentation: source === 'tab' ? 'tab-guide' : passive ? 'quick-guide' : inGame ? 'in-game' : 'full',
        dataSource: preview ? 'quick-guide-test' : 'current-champion', timestamp: Date.now(),
    })
    window.showInactive()
    window.moveTop()
    if (quick) scheduleQuickGuideHide()
    return { success: true }
}

export function hideCurrentChampionGuide(): void {
    cancelQuickGuideTimer()
    requestGeneration++
    const window = getPopupWindow()
    if (window && !window.isDestroyed()) window.hide()
    setPopupPresentation(false)
}
