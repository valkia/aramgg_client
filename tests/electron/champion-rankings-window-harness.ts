import { app, BrowserWindow, ipcMain, session } from 'electron'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { configureElectronTestProfile } from '../../src/main/diagnostics/electron-test-profile.ts'
import { getAramBenchRecommendation } from '../../src/main/services/aram/bench-recommendation.ts'

const root = process.env.ARAMGG_RANKINGS_SMOKE_ROOT!
const output = process.env.ARAMGG_RANKINGS_SMOKE_OUTPUT!
const dataDir = process.env.ARAMGG_RANKINGS_SMOKE_DATA!
assert(path.isAbsolute(root) && path.isAbsolute(output) && path.isAbsolute(dataDir))
app.setAppPath(root)
configureElectronTestProfile(dataDir)
app.setPath('sessionData', path.join(dataDir, 'session'))
const attemptedUrls: string[] = []
const offline = () => { throw new Error('Ranking window smoke: external network disabled') }
http.request = offline; http.get = offline; https.request = offline; https.get = offline
globalThis.fetch = async (url) => { attemptedUrls.push(String(url)); throw new Error('Ranking window smoke: external network disabled') }
syncBuiltinESMExports()
const ready = new Set<number>()
const failures: string[] = []
const checks: string[] = []
ipcMain.on('renderer-ready', (event) => { if (event.senderFrame === event.sender.mainFrame) ready.add(event.sender.id) })
app.on('browser-window-created', (_event, window) => {
  window.webContents.on('preload-error', (_event, _preload, error) => failures.push(error.message))
  window.webContents.on('render-process-gone', (_event, details) => failures.push(`Renderer gone: ${details.reason}`))
})
async function run() {
  await app.whenReady()
  const server = http.createServer(async (request, response) => {
    if (request.url?.startsWith('/owner/')) {
      response.writeHead(200, { 'content-type': 'text/html' }); response.end('<!doctype html><title>Isolated owner</title><p>Isolated owner</p>'); return
    }
    const pathname = new URL(request.url || '/', 'http://localhost').pathname
    const file = path.resolve(root, 'dist', pathname.replace(/^\//, '') || 'index.html')
    if (!file.startsWith(path.join(root, 'dist') + path.sep)) { response.writeHead(404); response.end(); return }
    try {
      const contents = await fs.readFile(file)
      response.writeHead(200, { 'content-type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' } as Record<string, string>)[path.extname(file)] || 'application/octet-stream' })
      response.end(contents)
    } catch { response.writeHead(404); response.end() }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`
  process.env.VITE_DEV_SERVER_URL = origin
  const iconCdn = 'https://cdn.dtodo.cn/hextech/augment-icons/'
  const iconRequests: string[] = []
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (details.url.startsWith(iconCdn)) iconRequests.push(details.url.slice(iconCdn.length))
    callback({ cancel: /^https?:/.test(details.url) && !details.url.startsWith(`${origin}/`) })
  })
  try {
    const version = '99.0.0'
    const champion = { id: 103, name: 'Smoke Ahri', alias: 'Ahri', title: 'Smoke Fox', stats: { tier: 1, winRate: 0.55, pickRate: 0.1, games: null, date: '2026-10-28', source: 'fixture', region: 'test' } }
    const write = async (file: string, data: unknown) => { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, JSON.stringify(data)) }
    const directory = path.join(dataDir, 'data', 'versions', version)
    await write(path.join(dataDir, 'data', 'current.json'), { locale: 'zh-CN', dataVersion: version })
    await write(path.join(directory, 'manifest.json'), { locale: 'zh-CN', dataVersion: version, files: ['champions.json', 'items.json', 'augments.json', 'champion-shards/index.json', 'champions/103.json'].map((p) => ({ path: p })) })
    await write(path.join(directory, 'champions.json'), { locale: 'zh-CN', dataVersion: version, data: [champion] })
    const augments = Array.from({ length: 234 }, (_, i) => ({
      id: 101 + i, name: `Card ${101 + i}`, rarity: 1,
      iconUrl: i === 0 ? iconCdn + 'slimetime_large.png' : i === 1 ? iconCdn + 'new_card_large.png' : null,
    }))
    await write(path.join(directory, 'items.json'), { items: [
      ...Array.from({ length: 600 }, (_, i) => ({ id: 40000 + i, name: `Item ${40000 + i}`, priceTotal: 1200 })),
      { id: 3004, name: 'Item 3004' }, { id: 6697, name: 'Item 6697' },
      { id: 3111, name: 'Item 3111', priceTotal: 1250, price: 550, from: [1001, 1033], categories: ['Boots'] },
      { id: 1001, name: 'Boots', priceTotal: 300, categories: ['Boots'] }, { id: 1033, name: 'Cloak', priceTotal: 400 },
    ] })
    await write(path.join(directory, 'augments.json'), { augments })
    await write(path.join(directory, 'champion-shards/index.json'), { shards: [] })
    await write(path.join(directory, 'champions/103.json'), {
      champion, augments: augments.map(card => ({ ...card, stats: { games: 300, winRate: 0.53 } })),
      augmentTrios: [{ augmentIds: [101, 102, 103], stats: { games: 154, winRate: 0.64 } }],
      builds: [{
        coreItems: [{ itemIds: [3004, 3111, 6697], stats: { games: 200, winRate: 0.53 } }],
        skillOrders: [{ skillOrder: [1, 2, 3, 1, 1, 4, 1, 2, 1, 2, 4, 2, 2, 3, 3, 4, 3, 3] }],
      }],
    })
    const { configureAppPaths } = await import('../../src/main/modules/app-paths.ts')
    assert.equal(configureAppPaths(), dataDir)
    const { default: store } = await import('../../src/main/modules/app-store.ts')
    store.set('championInsight.showDetails', false)
    store.set('championInsight.hideOnGameStart', true)
    store.set('championInsight.alwaysOnTop', false)
    const manager = await import('../../src/main/modules/window-manager.ts')
    const { trustedIpcMain } = await import('../../src/main/security/trusted-ipc.ts')
    const { markRendererReady } = await import('../../src/main/modules/renderer-ready.ts')
    const { registerChampionRankingsIpcHandlers } = await import('../../src/main/ipc/champion-rankings-handlers.ts')
    const { getChampionDetailData } = await import('../../src/main/data-loader.ts')
    trustedIpcMain.on('renderer-ready', (event) => markRendererReady(event.sender))
    trustedIpcMain.handle('locale-get', () => ({ locale: 'zh-CN', supportedLocales: [] }))
    let preferenceReads = 0
    trustedIpcMain.handle('store-get', () => { preferenceReads++; return false })
    const snapshot = {
      source: 'live-client', capturedAt: 100, summary: { myChampionId: 103, gameTimeSeconds: 120, enemyCount: 5, myItemCount: 2, candidateAugmentCount: 4, gold: 850 },
      request: { myItems: [3042, 1001], myAugments: [101, 102], candidateAugments: [103, 104, 105, 106] },
    }
    const liveState = { revision: 1, snapshot, trigger: null, analyzing: false, result: null }
    let sessionReads = 0
    trustedIpcMain.handle('live-advisor-get-session', () => { sessionReads++; return liveState })
    trustedIpcMain.handle('live-advisor-get-key-status', () => ({ success: false }))
    trustedIpcMain.handle('live-advisor-get-match-snapshot', () => ({ success: true, data: snapshot }))
    trustedIpcMain.handle('lcu-get-aram-bench-recommendation', () => getAramBenchRecommendation(null))
    trustedIpcMain.handle('load-champion-data', async (_event, id) => {
      const detail = await getChampionDetailData(id)
      return { success: true, locale: detail.locale, dataVersion: detail.dataVersion, data: { stats: detail.stats, augments: detail.augmentBase, augmentStats: detail.augments, augmentTrios: detail.augmentTrios, builds: detail.builds, items: detail.items, championName: detail.championName } }
    })
    registerChampionRankingsIpcHandlers()
    const main = await manager.createMainWindow(true, `${origin}/owner`)
    main.webContents.closeDevTools()
    const rankings = await main.webContents.executeJavaScript('window.electronAPI.champions.getRankings()')
    assert.equal(rankings.success, true); assert.equal(rankings.data.champions[0].numGames, null)
    for (const id of [0, -1, 1.5, '103', 999]) {
      assert.equal((await main.webContents.executeJavaScript(`window.electronAPI.champions.openDetail(${JSON.stringify(id)})`)).success, false)
    }
    assert.equal(manager.getPopupWindow(), null)
    const open = () => main.webContents.executeJavaScript('window.electronAPI.champions.openDetail(103)')
    assert.equal((await open()).success, true)
    const popup = manager.getPopupWindow()!
    assert(popup && popup.isVisible(), 'Manual opening remains visible with automatic champion display disabled')
    assert(ready.has(popup.webContents.id), 'Real Vue readiness must precede payload delivery')
    await popup.webContents.executeJavaScript(`new Promise((resolve, reject) => { const started = Date.now(); const check = () => { if (document.querySelector('.champion-name')?.textContent?.includes('Smoke Ahri') && document.querySelector('.stat-strip strong')?.textContent?.includes('55')) return resolve(true); if (Date.now() - started > 5000) return reject(new Error('Hero content did not render')); setTimeout(check, 20) }; check() })`)
    const text = await popup.webContents.executeJavaScript('document.body.textContent')
    assert(text.includes('Smoke Ahri'))
    assert.equal(popup.isAlwaysOnTop(), false)
    const prefs = popup.webContents.getLastWebPreferences()
    assert(prefs.contextIsolation && prefs.sandbox && prefs.webSecurity && !prefs.nodeIntegration)
    await popup.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const start = Date.now()
      function check() {
        const icons = [...document.querySelectorAll('img.augment-icon')]
        if (icons.length === 2 && icons.every(img => img.src.startsWith('data:image/svg+xml') && img.naturalWidth > 0)) return resolve(true)
        if (Date.now() - start > 5000) return reject(new Error('Missing offline icon fallback'))
        setTimeout(check, 30)
      }
      check()
    })`)
    assert.deepEqual([...iconRequests].sort(), ['new_card_large.png', 'new_card_small.png', 'slimetime_large.png', 'slimetime_small.png'])
    checks.push('Full-size icons requested first, failed requests retried once at small size, local fallback decoded offline')
    await fs.writeFile(path.join(output, 'champion-detail.png'), (await popup.webContents.capturePage()).toPNG())
    const waitForText = (selector: string, expected: string) => popup.webContents.executeJavaScript(`
      new Promise((resolve, reject) => {
        const start = Date.now()
        function check() {
          const text = document.querySelector(${JSON.stringify(selector)})?.textContent || ''
          if (text.includes(${JSON.stringify(expected)})) return resolve(text)
          if (Date.now() - start > 5000) return reject(new Error('Unexpected popup content: ' + text))
          setTimeout(check, 30)
        }
        check()
      })
    `)
    const team = [103, 22, 63, 81, 99]
    const benchRecommendation = getAramBenchRecommendation({
      gameflowPhase: 'ChampSelect', selfChampionId: 103, localPlayerCellId: 0,
      myTeam: team.map((championId, cellId) => ({ championId, cellId })), benchChampions: [{ championId: 89 }],
    }, Object.fromEntries([...team, 89].map(id => [id, { name: `Hero ${id}`, winRate: 0.51, roles: [id === 89 ? 'tank' : 'mage'] }])))
    popup.webContents.send('for-popup', { championId: 103, champSelect: true, benchRecommendation })
    await waitForText('.candidate-list', '补坦克')
    assert.equal(await popup.webContents.executeJavaScript('document.querySelectorAll(".candidate-row").length'), 6)
    await fs.writeFile(path.join(output, 'team-fit.png'), (await popup.webContents.capturePage()).toPNG())
    popup.webContents.send('for-popup', { championId: 103, presentation: 'in-game' })
    const guide = await waitForText('[data-testid="in-game-guide"]', 'Item 3111')
    assert(guide.includes('还需购买的核心装备') && !guide.includes('Item 3004') && guide.includes('Item 6697'))
    assert(guide.includes('合成需 950g'), 'Local boots contribute 300g to the recipe')
    await popup.webContents.executeJavaScript('document.querySelectorAll(".in-game-tabs .tab-btn")[1].click()')
    await waitForText('.in-game-tabs + *', '64.0% · 154 场')
    checks.push('All six read-only choices and team fit, upgraded item excluded, matching local trio shown without an API key')
    manager.setPopupPresentation(true, 'quick')
    popup.webContents.send('for-popup', { championId: 103, presentation: 'quick-guide' })
    const quick = '[data-testid="quick-live-advice"]'
    await waitForText(quick, 'Card 106')
    await waitForText('[data-testid="in-game-guide"]', '合成需 950g')
    const beforeReads = preferenceReads
    await popup.webContents.executeJavaScript(`window.mutations = 0
      window.benchObserver = new MutationObserver(records => { window.mutations += records.length })
      window.benchObserver.observe(document.body, { subtree: true, childList: true, characterData: true })`)
    for (let i = 0; i < 10; i++) {
      popup.webContents.send('for-popup', { championId: 103, presentation: 'quick-guide' })
      await popup.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    }
    const mutations = await popup.webContents.executeJavaScript('window.benchObserver.disconnect(); window.mutations')
    assert.equal(preferenceReads, beforeReads)
    assert.equal(sessionReads, 1)
    assert.equal(mutations, 0)
    checks.push('Ten repeated quick views preserve the rendered guide, reuse one live session and skip item-set preferences')
    popup.webContents.send('live-advisor-session-changed', {
      ...liveState, revision: 2, result: { success: true, snapshot, trigger: 'augments', data: {
        meta: { dataVersion: version },
        matchSummary: { enemyProfile: { threats: ['high_heal'] } },
        augmentRecommendation: { candidates: [104, 105, 103].map(id => ({ found: true, id, name: `Scored ${id}`, totalScore: 74 })) },
        itemRecommendation: { nextItems: [{ id: 3033, name: 'Reminder', priority: 'urgent_counter', reasons: ['Anti-heal'], priceTotal: 3000,
          componentTip: { id: 3123, name: 'Component', priceTotal: 800 } }] },
      } },
    })
    await waitForText(quick, 'Scored 104')
    await popup.webContents.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
    const layout = await popup.webContents.executeJavaScript(`(() => {
      const rows = [...document.querySelectorAll('[data-testid="quick-live-advice"] ol li')]
      const guide = document.querySelector('[data-testid="in-game-guide"]')
      return { width: innerWidth, height: innerHeight, choices: rows.map(row => row.textContent),
        bottom: Math.max(...[...rows, ...guide.querySelectorAll('section, section *')].map(el => el.getBoundingClientRect().bottom)) }
    })()`)
    await fs.writeFile(path.join(output, 'four-choices.png'), (await popup.webContents.capturePage()).toPNG())
    assert.equal(layout.choices.length, 4)
    assert.equal(layout.choices[3], 'Card 106')
    assert(layout.width === 304 && layout.height === 432 && layout.bottom <= layout.height, JSON.stringify(layout))
    checks.push('304x432 quick guide fits four choices, item, component, recipe cost and skill priority; no fake score on the fourth card')
    const late = {
      ...snapshot, summary: { ...snapshot.summary, gameTimeSeconds: 750 },
      request: { ...snapshot.request, myItems: [3036, 3042], candidateAugments: [] },
    }
    popup.webContents.send('live-advisor-session-changed', {
      ...liveState, revision: 3, snapshot: late, result: { success: true, snapshot: late, trigger: 'death', data: {
        meta: { dataVersion: '16.24.4' }, matchSummary: { enemyProfile: { threats: [] } },
        itemRecommendation: { nextItems: [
          { id: 3033, name: 'Blocked penetration', priority: 'counter', reasons: [] },
          { id: 3084, name: 'Heartsteel', priority: 'core', reasons: ['Health'] },
        ] },
      } },
    })
    const lateText = await waitForText(quick, '剩余时间可能不足')
    assert(lateText.includes('Heartsteel') && !lateText.includes('Blocked penetration'))
    checks.push('Quick advice skips incompatible armor penetration and warns before starting Heartsteel late')
    manager.setPopupPresentation(true)
    const visibilityTrace: string[] = []
    for (const name of ['show', 'hide', 'minimize', 'restore'] as const) {
      popup.on(name, () => visibilityTrace.push(JSON.stringify({ name, time: Date.now(),
        visible: popup.isVisible(), minimized: popup.isMinimized(), presentation: manager.getPopupPresentation() })))
    }
    const minimized = new Promise<void>((resolve) => popup.once('minimize', () => resolve()))
    popup.minimize()
    await minimized
    const restored = new Promise<void>((resolve) => popup.once('restore', () => resolve()))
    assert.equal((await open()).success, true)
    await restored
    await waitForText('.champion-name', 'Smoke Ahri')
    // On macOS the native restore event can precede the window's visible state.
    const restoreStart = Date.now()
    while (!popup.isVisible() || !manager.getPopupPresentation().visible) {
      if (Date.now() - restoreStart > 5000) throw new Error('Restored window never became visible: ' + visibilityTrace.join(', '))
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert.equal(popup.isMinimized(), false)
    assert.equal(manager.getPopupWindow(), popup)
    assert.equal(BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().endsWith('#/augment-overlay')).length, 1)
    checks.push('Real preload + trusted index/manual-open IPC + local hero detail + Vue readiness; automatic display disabled; same popup reused')
    const waitForVisibilityEvent = (event: 'show' | 'hide', stage: string) => new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error(`Native ${event} event did not arrive after ${stage}, visible=${popup.isVisible()}, state=${JSON.stringify(manager.getPopupPresentation())}`)), 5000)
      popup.once(event, () => { clearTimeout(timeout); resolve() })
    })
    let hidden = waitForVisibilityEvent('hide', 'game start')
    manager.applyPopupWindowPreferences('GameStart')
    await hidden
    assert.equal(popup.isVisible(), false, 'A later game start still obeys the independent hide-on-game-start preference')
    const shown = waitForVisibilityEvent('show', 'in-game reopen')
    assert.equal((await open()).success, true)
    await shown
    assert(popup.isVisible(), 'An explicit click during the current game phase may reopen the popup')
    assert(!popup.isFocusable() && !popup.isFocused(), 'Reopening details must not take keyboard focus during game loading')
    hidden = waitForVisibilityEvent('hide', 'manual hide')
    popup.hide()
    await hidden
    hidden = waitForVisibilityEvent('hide', 'automatic show')
    popup.show()
    await hidden
    assert.equal(popup.isVisible(), false, 'Hide clears the manual override; automatic show remains disabled')
    manager.applyPopupWindowPreferences('InProgress')
    manager.showPopupWindowManually()
    assert(!popup.isFocusable() && !popup.isFocused(), 'Manual in-game details cannot take keyboard focus')
    manager.setPopupPresentation(true, 'tab')
    popup.webContents.send('for-popup', { championId: 103, presentation: 'tab-guide' })
    await waitForText(quick, '实时决策')
    assert.equal(await popup.webContents.executeJavaScript('document.querySelectorAll("button").length'), 0)
    assert(!popup.isFocusable() && !popup.isFocused(), 'Holding Tab must leave the game in control')
    manager.applyPopupWindowPreferences('EndOfGame')
    assert(popup.isFocusable(), 'Restore normal focus handling outside the game')
    checks.push('Game loading, manual in-game details and passive Tab guide stay unfocusable, post-game details regain focusability')
    checks.push('Manual override cleared on hide; later game phase retains hide preference; explicit in-game reopen allowed; always-on-top preserved')
    const foreign = new BrowserWindow({ show: false, webPreferences: { ...prefs, preload: path.join(root, 'dist-electron/preload.cjs') } })
    await foreign.loadURL(`${origin}/owner/#/display`)
    assert.equal((await foreign.webContents.executeJavaScript('window.electronAPI.champions.openDetail(103)')).success, false)
    await foreign.loadURL('data:text/html,<p>Untrusted origin</p>')
    assert.equal(await foreign.webContents.executeJavaScript('window.electronAPI.champions.getRankings().then(() => false, () => true)'), true)
    foreign.destroy()
    assert.equal(await popup.webContents.executeJavaScript(`window.open('https://invalid.example') === null`), true)
    checks.push('Invalid/unknown IDs and non-main-window opening denied; untrusted-origin index denied; secure popup preferences and window.open denial')
    assert.ok(attemptedUrls.every((url) => /\/config(?:\?|$)/.test(url)), 'Only background config checks may attempt network')
    manager.allowMainWindowClose(); main.close()
  } catch (error) { failures.push(error instanceof Error ? error.stack || error.message : String(error)) }
  finally {
    server.close()
    await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ passed: !failures.length, electronVersion: process.versions.electron, packaged: app.isPackaged, platform: process.platform, arch: process.arch, checks, failures }, null, 2))
    app.exit(failures.length ? 1 : 0)
  }
}
void run().catch(async (error) => { await fs.writeFile(path.join(output, 'report.json'), JSON.stringify({ passed: false, failures: [String(error)] }, null, 2)); app.exit(1) })
