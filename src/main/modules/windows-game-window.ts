import { createRequire } from 'node:module'
import logger from './logger.ts'

type GameWindow = {
  isFrontmost(): boolean
  tabDown(): boolean
}
let gameWindow: GameWindow | null | undefined

// 只在游戏为前台且玩家已开启速查时读取 Tab 当前状态，不注册全局快捷键。
function getGameWindow(): GameWindow | null {
  if (process.platform !== 'win32') return null
  if (gameWindow !== undefined) return gameWindow
  try {
    const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
    const user = koffi.load('user32.dll')
    const foreground = user.func('void * __stdcall GetForegroundWindow()')
    const getClass = user.func('int __stdcall GetClassNameW(void *window, void *name, int capacity)')
    const keyState = user.func('short __stdcall GetAsyncKeyState(int key)')
    const buffer = Buffer.alloc(256)
    gameWindow = {
      isFrontmost() {
        const handle = foreground()
        if (!handle) return false
        const length = getClass(handle, buffer, buffer.length / 2)
        return length > 0 && buffer.toString('utf16le', 0, length * 2) === 'RiotWindowClass'
      },
      tabDown: () => Boolean(keyState(0x09) & 0x8000),
    }
  } catch {
    logger.warn('[champion-guide] Windows 游戏窗口检测不可用')
    gameWindow = null
  }
  return gameWindow
}

export function isWindowsGameFrontmost(): boolean {
  return getGameWindow()?.isFrontmost() === true
}

export function getWindowsTabState(enabled: boolean, target = getGameWindow()) {
  if (!target) return null
  const gameFrontmost = enabled && target.isFrontmost()
  return { authorized: true, listening: enabled, gameFrontmost, held: gameFrontmost && target.tabDown() }
}
