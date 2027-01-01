import store from './app-store.ts'
import { getChampionMonitorState } from './champion-monitor-state.ts'
import { showCurrentChampionGuide, hideCurrentChampionGuide } from './champion-guide.ts'
import { getPopupPresentation } from './window-manager.ts'
import { getMacTabState, requestMacTabAccess } from './mac-game-capture.ts'
import { getWindowsTabState } from './windows-game-window.ts'
import logger from './logger.ts'
import type { TabGuideStatus } from '../../shared/ipc-contract.ts'

const ENABLED_KEY = 'championInsight.tabGuide'
let enabledPreference: boolean | undefined
let timer: ReturnType<typeof setTimeout> | null = null
let held = false
let generation = 0
let ownedByTab = false
let stopped = false
const supportedPlatform = process.platform === 'darwin' || process.platform === 'win32'
const readTabState = process.platform === 'win32' ? getWindowsTabState : getMacTabState

// This module owns the setting. Reading electron-store parses the whole config synchronously.
function isEnabled(): boolean {
    return enabledPreference ??= store.get(ENABLED_KEY) === true
}

export function getTabGuideStatus(): TabGuideStatus {
    const enabled = isEnabled()
    const native = readTabState(enabled && getChampionMonitorState().phase === 'InProgress')
    return { supported: supportedPlatform && !!native, enabled, authorized: native?.authorized === true }
}

export function setTabGuideEnabled(enabled: boolean): TabGuideStatus {
    store.set(ENABLED_KEY, enabled)
    enabledPreference = enabled
    if (enabled && process.platform === 'darwin') requestMacTabAccess()
    if (!enabled) { held = false; resetTabGuide() }
    return getTabGuideStatus()
}

function resetTabGuide() {
    generation++
    if (ownedByTab && getPopupPresentation().clickThrough) hideCurrentChampionGuide()
    ownedByTab = false
}

export async function tickTabGuide(): Promise<void> {
    const state = getChampionMonitorState()
    const enabled = isEnabled() && state.phase === 'InProgress'
    const native = readTabState(enabled)
    const pressed = enabled && native?.listening && native.gameFrontmost && native.held
    if (!pressed) {
        held = false
        resetTabGuide()
        return
    }
    if (held || state.selectedChampionId === null) return
    const popup = getPopupPresentation()
    if (popup.visible && !popup.clickThrough) return
    held = true
    const current = ++generation
    const result = await showCurrentChampionGuide('tab', () => current === generation)
    if (current !== generation) return
    ownedByTab = result.success
}

export function startTabGuideMonitor(): void {
    if (!supportedPlatform || timer) return
    stopped = false
    const tick = () => {
        void tickTabGuide().catch(error => { logger.debug('[champion-guide] Tab monitor unavailable:', String(error)); resetTabGuide() })
        if (!stopped) {
            const active = getChampionMonitorState().phase === 'InProgress' && isEnabled()
            timer = setTimeout(tick, active ? 50 : 1000)
            timer.unref()
        }
    }
    timer = setTimeout(tick, 0)
    timer.unref()
}

/** 退出时停止轮询并关闭原生 Tab 监听。 */
export function stopTabGuideMonitor(): void {
    if (!supportedPlatform) return
    stopped = true
    if (timer) clearTimeout(timer)
    timer = null
    held = false
    resetTabGuide()
    readTabState(false)
}
