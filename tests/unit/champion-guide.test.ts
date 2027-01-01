import { beforeEach, describe, expect, it, vi } from 'vitest'
const m = vi.hoisted(() => ({
  state: { phase: 'InProgress', selectedChampionId: 112 as number | null, lastChampionId: 145, revision: 1 },
  hideInGame: true, showDetails: true, frontmost: true, auto: true, visible: false,
  send: vi.fn(), show: vi.fn(), hide: vi.fn(), presentation: vi.fn(),
  ready: null as Promise<void> | null,
}))
vi.mock('../../src/main/modules/champion-monitor-state.ts', () => ({ getChampionMonitorState: () => ({ ...m.state }) }))
vi.mock('../../src/main/modules/mac-game-capture.ts', () => ({ getMacTabState: () => ({ gameFrontmost: m.frontmost }) }))
vi.mock('../../src/main/modules/windows-game-window.ts', () => ({ isWindowsGameFrontmost: () => m.frontmost }))
vi.mock('../../src/main/modules/app-store.ts', () => ({ default: { get: () => m.auto } }))
vi.mock('../../src/main/modules/user-preferences.ts', () => ({
  shouldHideChampionInsightOnGameStart: () => m.hideInGame, shouldShowChampionDetails: () => m.showDetails,
}))
vi.mock('../../src/main/modules/window-manager.ts', () => {
  const win = { isDestroyed: () => false, showInactive: m.show, moveTop: vi.fn(), hide: m.hide, webContents: { send: m.send } }
  return { ensurePopupWindow: async () => { if (m.ready) await m.ready; return win }, getPopupWindow: () => win,
    getPopupPresentation: () => ({ visible: m.visible, clickThrough: Boolean(m.presentation.mock.lastCall?.[1]),
      automaticAdvice: m.presentation.mock.lastCall?.[1] === 'advisor' }),
    applyPopupWindowLayout: vi.fn(), setPopupPresentation: m.presentation }
})
import { showCurrentChampionGuide, hideCurrentChampionGuide } from '../../src/main/modules/champion-guide.ts'
beforeEach(() => { vi.clearAllMocks(); m.state = { phase: 'InProgress', selectedChampionId: 112, lastChampionId: 145, revision: 1 }; m.hideInGame = true; m.showDetails = true; m.ready = null })
describe('current champion guide', () => {
  it('命运之武器刷新仍显示的自动浮窗并重新计时八秒，不覆盖手动窗口或绕过偏好', async () => {
    vi.useFakeTimers()
    try {
      const pick = () => showCurrentChampionGuide('advisor-destiny', () => true, 112)
      m.visible = true
      expect((await pick()).success).toBe(false)
      m.visible = false
      await showCurrentChampionGuide('advisor', () => true, 112)
      m.visible = true
      await vi.advanceTimersByTimeAsync(5000)
      m.auto = false
      expect((await pick()).success).toBe(false)
      m.auto = true
      expect((await pick()).success).toBe(true)
      expect(m.show).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(7999)
      expect(m.hide).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(m.hide).toHaveBeenCalledOnce()
    } finally { m.visible = false; m.auto = true; vi.useRealTimers() }
  })
  it('自动建议仅在本人英雄、游戏前台且没有其他攻略时短暂显示，全窗点击穿透', async () => {
    vi.useFakeTimers()
    try {
      const show = () => showCurrentChampionGuide('advisor', () => true, 112)
      m.auto = false
      expect((await show()).success).toBe(false)
      m.auto = true
      m.frontmost = false
      expect((await show()).success).toBe(false)
      m.frontmost = true
      m.visible = true
      expect((await show()).success).toBe(false)
      m.visible = false
      expect((await showCurrentChampionGuide('advisor', () => true, 145)).success).toBe(false)
      expect((await showCurrentChampionGuide('advisor', () => false, 112)).success).toBe(false)
      expect((await show()).success).toBe(true)
      expect(m.show).toHaveBeenCalledOnce()
      expect(m.presentation).toHaveBeenCalledWith(true, 'advisor')
      expect(m.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({ dataSource: 'live-advice', presentation: 'quick-guide' }))
      await vi.advanceTimersByTimeAsync(8000)
      expect(m.hide).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
  it('explicitly opens the current hero even when automatic display is disabled', async () => {
    m.showDetails = false
    expect((await showCurrentChampionGuide()).success).toBe(true)
    expect(m.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({ championId: 112, presentation: 'in-game', benchRecommendation: null }))
    expect(m.presentation).toHaveBeenCalledWith(true, null)
    expect(m.show).toHaveBeenCalledOnce()
  })
  it('requests the click-through presentation when opened by Tab', async () => {
    expect((await showCurrentChampionGuide('tab')).success).toBe(true)
    expect(m.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({ presentation: 'tab-guide' }))
    expect(m.presentation).toHaveBeenCalledWith(true, 'tab')
  })
  it('shows the compact quick guide without taking input and hides it after eight seconds', async () => {
    vi.useFakeTimers()
    try {
      expect((await showCurrentChampionGuide('quick')).success).toBe(true)
      expect(m.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({ presentation: 'quick-guide' }))
      expect(m.presentation).toHaveBeenCalledWith(true, 'quick')
      await vi.advanceTimersByTimeAsync(8000)
      expect(m.hide).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
  it('uses the same quick window and timeout for a developer preview without a live match', async () => {
    vi.useFakeTimers()
    try {
      m.state.phase = 'None'
      m.state.selectedChampionId = null
      m.showDetails = false
      expect(await showCurrentChampionGuide('quick')).toMatchObject({ success: false })
      expect(await showCurrentChampionGuide('quick-preview')).toMatchObject({ success: true })
      expect(m.send).toHaveBeenCalledWith('for-popup', expect.objectContaining({
        championId: 119, presentation: 'quick-guide', dataSource: 'quick-guide-test',
      }))
      expect(m.presentation).toHaveBeenCalledWith(true, 'quick')
      await vi.advanceTimersByTimeAsync(7999)
      expect(m.hide).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(m.hide).toHaveBeenCalledOnce()
    } finally { vi.useRealTimers() }
  })
  it('does not fall back to the last match hero', async () => {
    m.state.selectedChampionId = null
    expect((await showCurrentChampionGuide()).success).toBe(false)
    expect(m.show).not.toHaveBeenCalled()
  })
  it('reopens on preference change only when automatic in-game display is allowed', async () => {
    expect((await showCurrentChampionGuide('preference')).success).toBe(false)
    m.hideInGame = false
    expect((await showCurrentChampionGuide('preference')).success).toBe(true)
    expect(m.presentation).toHaveBeenCalledWith(false, null)
  })
  it('does not flash a pending guide after hiding or leaving the match', async () => {
    let resolve!: () => void
    m.ready = new Promise<void>(done => { resolve = done })
    const opening = showCurrentChampionGuide('tab')
    hideCurrentChampionGuide()
    resolve()
    expect((await opening).success).toBe(false)
    expect(m.show).not.toHaveBeenCalled()
    m.ready = null
    m.state.phase = 'EndOfGame'
    expect((await showCurrentChampionGuide()).success).toBe(false)
  })
})
