import { createRequire } from 'node:module'

// All DC operations, including ReleaseDC, run synchronously on the capture
// process's thread. A stalled display driver must not block Electron's UI.
export function loadWindowsCaptureApi() {
    const koffi = createRequire(import.meta.url)('koffi') as typeof import('koffi')
    const user = koffi.load('user32.dll')
    const gdi = koffi.load('gdi32.dll')
    return {
        foreground: user.func('uintptr_t __stdcall GetForegroundWindow()'),
        className: user.func('int __stdcall GetClassNameW(uintptr_t, void *, int)'),
        clientRect: user.func('int __stdcall GetClientRect(uintptr_t, void *)'),
        clientToScreen: user.func('int __stdcall ClientToScreen(uintptr_t, void *)'),
        getDC: user.func('void * __stdcall GetDC(void *)'),
        releaseDC: user.func('int __stdcall ReleaseDC(void *, void *)'),
        createDC: gdi.func('void * __stdcall CreateCompatibleDC(void *)'),
        deleteDC: gdi.func('int __stdcall DeleteDC(void *)'),
        createBitmap: gdi.func('void * __stdcall CreateCompatibleBitmap(void *, int, int)'),
        deleteObject: gdi.func('int __stdcall DeleteObject(void *)'),
        select: gdi.func('void * __stdcall SelectObject(void *, void *)'),
        setMode: gdi.func('int __stdcall SetStretchBltMode(void *, int)'),
        setOrigin: gdi.func('int __stdcall SetBrushOrgEx(void *, int, int, void *)'),
        stretch: gdi.func('int __stdcall StretchBlt(void *, int, int, int, int, void *, int, int, int, int, uint32_t)'),
        read: gdi.func('int __stdcall GetDIBits(void *, void *, unsigned int, unsigned int, void *, void *, unsigned int)'),
    }
}

type CaptureApi = ReturnType<typeof loadWindowsCaptureApi>

export function captureWindowsFrame(api: CaptureApi, width: number, height: number): Buffer | null {
    if (!Number.isInteger(width) || !Number.isInteger(height) ||
        width < 1 || height < 1 || width > 1920 || height > 1080) return null
    const win = api.foreground()
    const name = Buffer.alloc(256)
    const length = win && api.className(win, name, name.length / 2)
    if (!length || name.toString('utf16le', 0, length * 2) !== 'RiotWindowClass') return null
    const rect = Buffer.alloc(16)
    const origin = Buffer.alloc(8)
    if (!api.clientRect(win, rect) || !api.clientToScreen(win, origin)) return null
    const w = rect.readInt32LE(8), h = rect.readInt32LE(12)
    if (w < 320 || h < 180) return null

    const screen = api.getDC(null)
    if (!screen) return null
    let dc, bitmap, previous
    try {
        dc = api.createDC(screen)
        if (!dc) return null
        bitmap = api.createBitmap(screen, width, height)
        if (!bitmap) return null
        previous = api.select(dc, bitmap)
        if (!previous || !api.setMode(dc, 4 /* HALFTONE */) || !api.setOrigin(dc, 0, 0, null)) return null
        if (!api.stretch(dc, 0, 0, width, height, screen, origin.readInt32LE(0), origin.readInt32LE(4),
            w, h, 0x00cc0020 /* SRCCOPY */)) return null
        // GetDIBits requires a deselected bitmap. A negative height gives top-down rows.
        if (!api.select(dc, previous)) return null
        previous = null
        const header = Buffer.alloc(44)
        header.writeUInt32LE(40)
        header.writeInt32LE(width, 4)
        header.writeInt32LE(-height, 8)
        header.writeUInt16LE(1, 12)
        header.writeUInt16LE(32, 14)
        const pixels = Buffer.alloc(width * height * 4)
        if (api.read(screen, bitmap, 0, height, pixels, header, 0) !== height || api.foreground() !== win) return null
        let lit = 0
        for (let i = 0; i < pixels.length; i += 4) {
            const blue = pixels[i]
            pixels[i] = pixels[i + 2]
            pixels[i + 2] = blue
            pixels[i + 3] = 255
            if ((pixels[i] | pixels[i + 1] | blue) >= 32) lit++
        }
        // Exclusive fullscreen can report a successful copy of a black surface.
        return lit >= width * height / 1000 ? pixels : null
    } finally {
        if (previous) api.select(dc, previous)
        if (dc) api.deleteDC(dc)
        if (bitmap) api.deleteObject(bitmap)
        api.releaseDC(null, screen)
    }
}
