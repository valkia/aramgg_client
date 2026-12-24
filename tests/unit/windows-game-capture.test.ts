import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ fork: vi.fn(), foreground: vi.fn() }))
vi.mock('electron', () => ({ utilityProcess: { fork: mocks.fork } }))
vi.mock('../../src/main/modules/windows-game-window.ts', () => ({ isWindowsGameFrontmost: mocks.foreground }))
vi.mock('../../src/main/modules/logger.ts', () => ({ default: { warn: vi.fn() } }))

function mockWorker() {
  return Object.assign(new EventEmitter(), { postMessage: vi.fn(), kill: vi.fn() })
}

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.foreground.mockReturnValue(true)
})
afterEach(() => vi.useRealTimers())

it('uses one child for serial captures and discards a frame after losing focus', async () => {
  const { captureWindowsGame, stopWindowsGameCapture } = await import('../../src/main/modules/windows-game-capture.ts')
  const child = mockWorker()
  mocks.fork.mockReturnValue(child)
  mocks.foreground.mockReturnValueOnce(false)
  expect(await captureWindowsGame(4, 2)).toBeNull()
  expect(mocks.fork).not.toHaveBeenCalled()
  const frame = { pixels: new Uint8Array(32), readMs: 10 }
  const request = captureWindowsGame(4, 2)
  expect(await captureWindowsGame(4, 2)).toBeNull()
  expect(child.postMessage).toHaveBeenCalledExactlyOnceWith({ width: 4, height: 2 })
  child.emit('message', frame)
  expect(await request).toMatchObject({ buffer: Buffer.alloc(32), width: 4, height: 2, channels: 4, readMs: 10 })
  const late = captureWindowsGame(4, 2)
  mocks.foreground.mockReturnValue(false)
  child.emit('message', frame)
  expect(await late).toBeNull()
  expect(mocks.fork).toHaveBeenCalledOnce()
  stopWindowsGameCapture()
  expect(child.kill).toHaveBeenCalledOnce()
})

it.each(['exit', 'timeout', 'bad-frame', 'error'])('falls back and throttles restarts on %s', async reason => {
  const { captureWindowsGame, stopWindowsGameCapture } = await import('../../src/main/modules/windows-game-capture.ts')
  const child = mockWorker()
  mocks.fork.mockReturnValueOnce(child).mockReturnValueOnce(mockWorker())
  const first = captureWindowsGame(4, 2)
  if (reason === 'timeout') await vi.advanceTimersByTimeAsync(601)
  else if (reason === 'bad-frame') child.emit('message', { pixels: new Uint8Array(12) })
  else child.emit(reason)
  expect(await first).toBeNull()
  expect(child.kill).toHaveBeenCalledOnce()
  expect(await captureWindowsGame(4, 2)).toBeNull()
  expect(mocks.fork).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(30000)
  const second = captureWindowsGame(4, 2)
  child.emit('message', { pixels: new Uint8Array(32) })
  stopWindowsGameCapture()
  expect(await second).toBeNull()
  expect(mocks.fork).toHaveBeenCalledTimes(2)
})
