import { app } from 'electron'

// Only called from test entry points. Abort before starting a session or opening any windows.
export function configureElectronTestProfile(dataDir: string) {
    if (process.platform === 'darwin' && (
        !app.commandLine.hasSwitch('use-mock-keychain') ||
        app.commandLine.getSwitchValue('user-data-dir') !== dataDir
    )) {
        console.error('Unsafe macOS Electron test launch. Use scripts/run-electron-test.mjs with an isolated profile.')
        process.exit(1)
    }
    app.setPath('userData', dataDir)
}
