import { describe, expect, it, vi } from 'vitest'
import { captureWindowsFrame, loadWindowsCaptureApi } from '../../src/main/modules/windows-frame.ts'

function fakeApi() {
  return {
    foreground: vi.fn(() => 1),
    className: vi.fn((_handle, name: Buffer) => name.write('RiotWindowClass', 'utf16le') / 2),
    clientRect: vi.fn((_handle, rect: Buffer) => { rect.writeInt32LE(1920, 8); return rect.writeInt32LE(1080, 12) }),
    clientToScreen: vi.fn((_handle, point: Buffer) => point.writeInt32LE(-1920)),
    getDC: vi.fn(() => 2), releaseDC: vi.fn(), createDC: vi.fn(() => 3), deleteDC: vi.fn(),
    createBitmap: vi.fn(() => 4), deleteObject: vi.fn(), select: vi.fn(() => 5),
    setMode: vi.fn(() => 1), setOrigin: vi.fn(() => 1), stretch: vi.fn(() => 1),
    read: vi.fn((_dc, _bitmap, _start, rows: number, output: Buffer, header: Buffer) => {
      expect(header.readInt32LE(8)).toBe(-rows)
      output.fill(Buffer.from([12, 34, 56, 0]))
      return rows
    }),
  }
}

function grab(api: ReturnType<typeof fakeApi>) {
  return captureWindowsFrame(api as unknown as ReturnType<typeof loadWindowsCaptureApi>, 640, 360)
}

describe('Windows foreground game capture', () => {
  it.runIf(process.platform === 'win32')('resolves all user32 and gdi32 exports without capturing a screen', () => {
    expect(loadWindowsCaptureApi().stretch).toBeTypeOf('function')
  })
  it('uses client bounds on a secondary display, restores the bitmap and converts BGRX to RGBA', () => {
    const api = fakeApi()
    const pixels = grab(api)
    expect(pixels?.length).toBe(640 * 360 * 4)
    expect(pixels?.subarray(0, 4)).toEqual(Buffer.from([56, 34, 12, 255]))
    expect(api.stretch).toHaveBeenCalledWith(3, 0, 0, 640, 360, 2, -1920, 0, 1920, 1080, 0xcc0020)
    expect(api.select.mock.calls).toEqual([[3, 4], [3, 5]])
    expect(api.select.mock.invocationCallOrder[1]).toBeLessThan(api.read.mock.invocationCallOrder[0])
    expect(api.releaseDC).toHaveBeenCalledExactlyOnceWith(null, 2)
  })
  it('never captures a non-game foreground window', () => {
    const api = fakeApi()
    api.className.mockReturnValue(0)
    expect(grab(api)).toBeNull()
    expect(api.getDC).not.toHaveBeenCalled()
  })
  it.each(['copy', 'black', 'focus', 'short'])('drops invalid %s frames and frees GDI resources', reason => {
    const api = fakeApi()
    if (reason === 'copy') api.stretch.mockReturnValue(0)
    if (reason === 'black') api.read.mockReturnValue(360)
    if (reason === 'short') api.read.mockReturnValue(12)
    if (reason === 'focus') api.foreground.mockReturnValueOnce(1).mockReturnValueOnce(7)
    expect(grab(api)).toBeNull()
    expect(api.deleteDC).toHaveBeenCalledExactlyOnceWith(3)
    expect(api.deleteObject).toHaveBeenCalledExactlyOnceWith(4)
    expect(api.releaseDC).toHaveBeenCalledExactlyOnceWith(null, 2)
  })
})
