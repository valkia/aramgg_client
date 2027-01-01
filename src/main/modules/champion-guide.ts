import type { OperationResult } from '../../shared/ipc-contract.ts'
import { getChampionMonitorState } from './champion-monitor-state.ts'
import { applyPopupWindowLayout, ensurePopupWindow, getPopupPresentation, getPopupWindow, setPopupPresentation } from './window-manager.ts'
import { shouldHideChampionInsightOnGameStart, shouldShowChampionDetails } from './user-preferences.ts'
import { getMacTabState } from './mac-game-capture.ts'
import { isWindowsGameFrontmost } from './windows-game-window.ts'
import store from './app-store.ts'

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
    source: 'manual' | 'quick' | 'tab' | 'preference' | 'quick-preview' | 'advisor' | 'advisor-destiny' = 'manual',
    stillWanted: () => boolean = () => true,
    advisedChampionId?: number,
): Promise<OperationResult> {
    const state = getChampionMonitorState()
    const inGame = state.phase === 'GameStart' || state.phase === 'InProgress'
    const preview = source === 'quick-preview'
    const automatic = source === 'advisor' || source === 'advisor-destiny'
    const quick = source === 'quick' || preview || automatic
    const passive = source === 'tab' || quick
    const championId = preview ? QUICK_GUIDE_SAMPLE_CHAMPION_ID : state.selectedChampionId ?? advisedChampionId
    if (preview && (inGame || state.phase === 'ChampSelect')) return { success: false, error: 'match-active' }
    if (!championId || (!preview && !inGame && (passive || state.phase !== 'ChampSelect'))) {
        return { success: false, error: 'no-current-champion' }
    }
    const allowed = () => {
        if (automatic) {
            const popup = getPopupPresentation()
            // 快速选中时，刷新尚未消失的自动建议并重新计时，手动打开的攻略始终优先。
            const refresh = source === 'advisor-destiny' && popup.automaticAdvice
            if (state.phase !== 'InProgress' || advisedChampionId !== championId ||
                !shouldShowChampionDetails() || store.get('liveAdvisor.showQuickAdvice') === false ||
                (popup.visible && !refresh)) return false
            return process.platform === 'darwin'
                ? getMacTabState(store.get('championInsight.tabGuide') === true)?.gameFrontmost === true
                : isWindowsGameFrontmost()
        }
        return source !== 'preference' || (shouldShowChampionDetails() &&
            !(inGame && shouldHideChampionInsightOnGameStart()))
    }
    if (!allowed()) return { success: false, error: 'hidden-by-preference' }
    // 自动建议只能让位给用户主动打开的窗口。
    const request = automatic ? requestGeneration : ++requestGeneration
    const window = await ensurePopupWindow()
    const latest = getChampionMonitorState()
    if (request !== requestGeneration || !stillWanted() || !allowed() || window.isDestroyed() || latest.revision !== state.revision) {
        return { success: false, error: 'state-changed' }
    }
    cancelQuickGuideTimer()
    setPopupPresentation(source !== 'preference', automatic ? 'advisor' : source === 'tab' ? 'tab' : quick ? 'quick' : null)
    applyPopupWindowLayout()
    window.webContents.send('for-popup', {
        championId,
        augments: [], benchRecommendation: null, champSelect: false,
        presentation: source === 'tab' ? 'tab-guide' : passive ? 'quick-guide' : inGame ? 'in-game' : 'full',
        dataSource: preview ? 'quick-guide-test' : automatic ? 'live-advice' : 'current-champion', timestamp: Date.now(),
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
