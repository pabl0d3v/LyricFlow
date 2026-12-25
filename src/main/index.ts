import { app, BrowserWindow, session, shell } from 'electron'
import { join } from 'node:path'
import { registerIpc } from './ipc'
import { startStaticServer } from './staticServer'
import { initWidevine } from './widevine'
import { installLoopbackHandler } from './audioCapture'
import { createIsland, getIsland } from './island'

const isDev = !app.isPackaged && !!process.env['ELECTRON_RENDERER_URL']

// The self-test instance gets its own profile: two instances cannot share one IndexedDB/cache.
if (process.env['LYRICFLOW_SELFTEST']) app.setPath('userData', `${app.getPath('userData')}-selftest`)
// Opening LyricFlow again brings the running window to the front: a second copy would fight over
// the same port and database.
else if (!isDev && !app.requestSingleInstanceLock()) app.exit(0)
let mainWindow: BrowserWindow | null = null
app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.show()
  mainWindow.focus()
})
let rendererOrigin = ''

/**
 * YouTube Required Minimum Functionality (checked 2026-11-27): apps using the embedded player
 * "must provide identification through the HTTP Referer request header", formatted as HTTPS with
 * the reverse-DNS app ID as the domain. A local http://127.0.0.1 referer is rejected ("video unavailable").
 */
const APP_REFERER = 'https://app.lyricflow.desktop/'

function installYouTubeIdentity(): void {
  // Drop the "Electron/x.y" and app tokens from the user agent: keep a plain Chrome UA.
  session.defaultSession.setUserAgent(
    session.defaultSession.getUserAgent().replace(/\s(Electron|lyricflow|LyricFlow)\/\S+/g, '')
  )
  const filter = { urls: ['https://www.youtube.com/*', 'https://www.youtube-nocookie.com/*'] }
  session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, cb) => {
    const headers = details.requestHeaders
    // Only requests made by our own page (the embed frame itself, the API script); YouTube's
    // own sub-requests keep their youtube.com referer.
    const fromApp = !details.referrer || (rendererOrigin && details.referrer.startsWith(rendererOrigin))
    if (fromApp) {
      delete headers['referer']
      headers['Referer'] = APP_REFERER
    }
    cb({ requestHeaders: headers })
  })
}

async function createWindow(): Promise<void> {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    show: false,
    backgroundColor: '#101313',
    title: 'LyricFlow',
    icon: join(__dirname, '../../build/icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#00000000', symbolColor: '#eafff8cc', height: 48 },
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  })

  mainWindow = win
  win.on('closed', () => (mainWindow = null))

  win.once('ready-to-show', () => {
    if (process.env['LYRICFLOW_SELFTEST']) {
      // Test window: muted and not focused, so it does not interrupt the user's own window.
      // Beat-reactivity tests need real output (loopback only hears what reaches the speakers).
      if (!process.env['LYRICFLOW_SELFTEST_UNMUTE']) win.webContents.setAudioMuted(true)
      win.setTitle('LyricFlow — automated test (please ignore)')
      win.showInactive()
    } else win.show()
  })
  win.on('enter-full-screen', () => win.webContents.send('window:fullscreen', true))
  win.on('leave-full-screen', () => win.webContents.send('window:fullscreen', false))

  // External links open in the default browser; the app window never navigates away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(rendererOrigin)) e.preventDefault()
  })

  let url: string
  if (isDev) {
    url = process.env['ELECTRON_RENDERER_URL'] as string
  } else {
    url = (await startStaticServer(join(__dirname, '../renderer'))).url
  }
  rendererOrigin = new URL(url).origin
  const selfTest = !!process.env['LYRICFLOW_SELFTEST']
  if (isDev || selfTest) {
    win.webContents.on('console-message', (e) => {
      if (e.level === 'warning' || e.level === 'error') console.log(`[renderer:${e.level}] ${e.message} (${e.sourceId}:${e.lineNumber})`)
      else if (e.message.startsWith('[lf]')) console.log(e.message)
    })
  }
  // The self-test runs in a separately built instance (port 47822), so the user's window can stay open.
  await win.loadURL(selfTest ? `${url}/?selftest=1` : url)
  if (!selfTest || process.env['LYRICFLOW_SELFTEST_ISLAND']) createIsland(win, url, join(__dirname, '../preload/index.js'))
  if (selfTest)
    void runSelfTest(win).catch((e: Error) => {
      console.log(`[selftest] FAILED ${e.message}`)
      app.quit()
    })
}

/**
 * Dev-only end-to-end check: plays a video directly (no API key needed), then saves screenshots.
 * LYRICFLOW_SELFTEST = JSON of a YouTubeSearchItem, LYRICFLOW_SELFTEST_OUT = output folder.
 */
async function runSelfTest(win: BrowserWindow): Promise<void> {
  const { writeFileSync } = await import('node:fs')
  const out = process.env['LYRICFLOW_SELFTEST_OUT'] ?? process.cwd()
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const js = (code: string): Promise<unknown> => win.webContents.executeJavaScript(code)
  await wait(2500)
  await js(`window.__lfDev.set({ translate: false, islandEnabled: true, translateTo: 'auto', ...${process.env['LYRICFLOW_SELFTEST_SET'] ?? '{}'} })`)
  // LYRICFLOW_SELFTEST: "q:<query>|q:<query>" (real searches) or a JSON YouTubeSearchItem.
  const spec = process.env['LYRICFLOW_SELFTEST'] ?? ''
  // Also accepts a JSON array of items, played one after another (no search quota used).
  const items: unknown[] = spec.startsWith('[') ? (JSON.parse(spec) as unknown[]) : [JSON.parse(spec.startsWith('{') ? spec : 'null')]
  const runs = spec.startsWith('q:') ? spec.split('|').map((s) => s.slice(2)) : items.map(() => null)
  for (const [r, query] of runs.entries()) {
    if (query) console.log(`[selftest] search "${query}" → ${JSON.stringify(await js(`window.__lfDev.search(${JSON.stringify(query)})`))}`)
    else await js(`window.__lfDev.play(${JSON.stringify(items[r])})`)
    // Skip results whose owner blocks embedding (up to 4 tries).
    for (let tries = 0; tries < 4; tries++) {
      await wait(5000)
      const st = (await js('window.__lfDev.state()')) as { status: string }
      if (st.status !== 'error') break
      console.log('[selftest] embed blocked → next result')
      await js('window.__lfDev.next()')
    }
    let elapsed = 0
    const seek = process.env['LYRICFLOW_SELFTEST_SEEK']
    if (seek) await js(`window.__lfDev.seek(${Number(seek)})`)
    if (process.env['LYRICFLOW_SELFTEST_FREEZE']) {
      await freezeTest(win, wait)
      continue
    }
    for (const [i, at] of (process.env['LYRICFLOW_SELFTEST_QUICK'] ? [] : [3000, 14000]).entries()) {
      await wait(at - elapsed)
      elapsed = at
      console.log(`[selftest] run${r} +${at}ms ${JSON.stringify(await js('window.__lfDev.state()'))}`)
      writeFileSync(join(out, `selftest-${r}-${i}.png`), (await win.webContents.capturePage()).toPNG())
      const isl = getIsland()
      if (isl) {
        console.log(`[selftest] island visible=${isl.isVisible()} bounds=${JSON.stringify(isl.getBounds())}`)
        if (isl.isVisible()) writeFileSync(join(out, `selftest-${r}-${i}-island.png`), (await isl.webContents.capturePage()).toPNG())
      }
    }
    // Island: every control is clicked where it really is on the page.
    const isl = getIsland()
    if (isl && r === 0) {
      const shot = async (n: string): Promise<void> =>
        writeFileSync(join(out, `island-${n}.png`), (await isl.webContents.capturePage()).toPNG())
      const click = async (label: string): Promise<void> => {
        const p = (await isl.webContents.executeJavaScript(
          `(() => { const r = [...document.querySelectorAll('.island-controls button')].find(b => b.getAttribute('aria-label').includes(${JSON.stringify(label)})).getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()`
        )) as { x: number; y: number }
        isl.webContents.sendInputEvent({ type: 'mouseMove', ...p })
        await wait(400)
        isl.webContents.sendInputEvent({ type: 'mouseDown', ...p, button: 'left', clickCount: 1 })
        isl.webContents.sendInputEvent({ type: 'mouseUp', ...p, button: 'left', clickCount: 1 })
        await wait(900)
      }
      const log = async (label: string): Promise<void> => {
        const st = (await js('window.__lfDev.state()')) as Record<string, unknown>
        console.log(`[selftest] island ${label}: visible=${isl.isVisible()} h=${isl.getBounds().height} status=${st.status} translated=${st.translated} enabled=${st.islandEnabled}`)
      }
      await log('start')
      await click('Pause')
      await log('after pause')
      await click('Play')
      await log('after play')
      await click('Translate')
      await wait(5000)
      await log('after translate')
      await shot('hover')
      isl.webContents.sendInputEvent({ type: 'mouseMove', x: 5, y: 1 })
      isl.webContents.sendInputEvent({ type: 'mouseLeave', x: -5, y: -5 })
      await wait(600)
      await shot('translated')
      writeFileSync(join(out, 'main-translated.png'), (await win.webContents.capturePage()).toPNG())
      win.show()
      win.focus()
      await wait(1000)
      await log(`with LyricFlow in front (focused=${win.isFocused()})`)
      // A drag must not count as a click (no pause) and must save the position.
      isl.webContents.sendInputEvent({ type: 'mouseDown', x: 200, y: 40, globalX: 200, globalY: 40, button: 'left', clickCount: 1 })
      isl.webContents.sendInputEvent({ type: 'mouseMove', x: 230, y: 40, globalX: 230, globalY: 40, button: 'left', modifiers: ['leftbuttondown'] })
      isl.webContents.sendInputEvent({ type: 'mouseUp', x: 230, y: 40, globalX: 230, globalY: 40, button: 'left', clickCount: 1 })
      await wait(800)
      await log('after drag')
      await click('Close')
      await log('after close')
      await js('window.__lfDev.set({ islandEnabled: true })')
      await wait(900)
      await log('switched back on')
    }
    // Optional M6 check: lyrics picker, then tap-to-sync (4 taps), fine-tune, save.
    if (process.env['LYRICFLOW_SELFTEST_M6'] && r === 0) {
      const shot = async (name: string): Promise<void> =>
        writeFileSync(join(out, `selftest-m6-${name}.png`), (await win.webContents.capturePage()).toPNG())
      await js(`window.__lfDev.picker(true)`)
      await wait(5000)
      await shot('picker')
      await js(`window.__lfDev.picker(false); window.__lfDev.tapSync(true)`)
      await wait(800)
      for (let k = 0; k < 4; k++) {
        await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))`)
        await wait(1200)
      }
      await shot('tap')
      await js(`[...document.querySelectorAll('.tapsync .pill-btn')].find(b => b.textContent.includes('Fine-tune'))?.click()`)
      await wait(800)
      await shot('tune')
      await js(`[...document.querySelectorAll('.tapsync .pill-btn')].find(b => b.textContent.includes('Save'))?.click()`)
      await wait(2500)
      console.log(`[selftest] m6 after save ${JSON.stringify(await js('window.__lfDev.state()'))}`)
      await shot('saved')
    }
    // Optional M8 check: export short 9:16 and 16:9 clips (LYRICFLOW_SELFTEST_EXPORT=style1,style2).
    for (const [n, style] of (process.env['LYRICFLOW_SELFTEST_EXPORT'] ?? '').split(',').filter(Boolean).entries()) {
      const format = n % 2 === 0 ? '9:16' : '16:9'
      const outPath = join(out, `export-${r}-${style}-${format.replace(':', 'x')}.mp4`)
      const res = await js(
        `window.__lfDev.export(${JSON.stringify({
          format,
          fps: 30,
          style,
          startMs: 28000,
          endMs: 34000,
          outPath,
          audioPath: process.env['LYRICFLOW_SELFTEST_AUDIO'] || undefined,
          audioStartMs: process.env['LYRICFLOW_SELFTEST_AUDIO'] ? 2000 : undefined
        })})`
      )
      console.log(`[selftest] export ${style} ${format} → ${JSON.stringify(res)}`)
    }
    // Optional: screenshot each lyric style (LYRICFLOW_SELFTEST_STYLES=kinetic,spotlight,karaoke).
    for (const style of (process.env['LYRICFLOW_SELFTEST_STYLES'] ?? '').split(',').filter(Boolean)) {
      await js(`window.__lfDev.style(${JSON.stringify(style)})`)
      // Same passage for every style, sampled a few times; words must never overlap once they have settled.
      if (seek) await js(`window.__lfDev.seek(${Number(seek)})`)
      for (let k = 0; k < 5; k++) {
        await wait(k ? 1100 : 2600)
        const overlaps = await js(`window.__lfDev.overlaps()`)
        console.log(`[selftest] run${r} style=${style} #${k} overlaps=${JSON.stringify(overlaps)} translated=${((await js('window.__lfDev.state()')) as { translated: number }).translated}`)
        writeFileSync(join(out, `selftest-${r}-${style}-${k}.png`), (await win.webContents.capturePage()).toPNG())
      }
    }
  }
  if (process.env['LYRICFLOW_SELFTEST_QUICK']) {
    await js(`document.querySelector('.tr-menu .icon-btn').click()`)
    await wait(400)
    writeFileSync(join(out, 'menu.png'), (await win.webContents.capturePage()).toPNG())
    // Pick a language the way a person does, and wait for the first lines.
    await js(`[...document.querySelectorAll('.tr-list button')].find((b) => b.textContent.startsWith('French')).click()`)
    await wait(6000)
    console.log(`[selftest] picked French: ${JSON.stringify(await js(`({ to: document.querySelector('.tr-menu .icon-btn').className, lines: [...document.querySelectorAll('.lyric-tr')].filter((e) => e.textContent.trim()).length, sample: document.querySelector('.fl-item.active .lyric-tr, .slot0 .lyric-tr')?.textContent })`))}`)
    writeFileSync(join(out, 'french.png'), (await win.webContents.capturePage()).toPNG())
  }
  console.log('[selftest] done')
  app.quit()
}

/** Does the island keep moving while LyricFlow is in front, covered, minimised or hidden? */
async function freezeTest(win: BrowserWindow, wait: (ms: number) => Promise<void>): Promise<void> {
  const isl = getIsland()
  if (!isl) return
  await wait(1500)
  const count = `new Promise((res) => {
    let frames = 0, painted = 0, last = '', longest = 0, prev = performance.now(); const lines = new Set(); let on = true
    // Longest silence from LyricFlow, and how late a new line arrives after its first word starts.
    let gap = 0, lastMsg = performance.now(), key = null, late = []
    const off = window.lyricflow.onIslandState((st) => {
      const n = performance.now(); gap = Math.max(gap, n - lastMsg); lastMsg = n
      if (st.line && key !== null && st.line.key !== key) late.push(Math.round(st.anchor.playerMs - st.anchor.offsetMs - st.line.words[0].startMs))
      key = st.line ? st.line.key : -1
    })
    const f = () => { const n = performance.now(); longest = Math.max(longest, n - prev); prev = n; frames++; if (on) requestAnimationFrame(f) }
    requestAnimationFrame(f)
    const id = setInterval(() => {
      const bar = document.querySelector('.island-progress .fill')?.style.transform ?? ''
      if (bar !== last) { painted++; last = bar }
      const l = document.querySelector('.island-text.enter')?.textContent; if (l) lines.add(l)
    }, 100)
    setTimeout(() => { on = false; clearInterval(id); if (typeof off === 'function') off(); res({ frames, painted, lines: lines.size, longestMs: Math.round(longest), longestSilenceMs: Math.round(gap), lineLateMs: late }) }, 9000)
  })`
  const measure = async (label: string): Promise<void> => {
    await wait(700)
    const mainFrames = win.webContents.executeJavaScript(
      `new Promise((res) => { let n = 0, on = true; const f = () => { n++; if (on) requestAnimationFrame(f) }; requestAnimationFrame(f); setTimeout(() => { on = false; res(n) }, 7000) })`
    )
    const r = await isl.webContents.executeJavaScript(count)
    console.log(`[selftest] freeze ${label}: island=${JSON.stringify(r)} mainFrames=${await mainFrames}`)
  }
  await measure('in front')
  const cover = new BrowserWindow({ ...win.getBounds(), show: false, frame: false, backgroundColor: '#202020', alwaysOnTop: true, title: 'LyricFlow test' })
  cover.showInactive()
  await measure('covered')
  cover.destroy()
  win.minimize()
  await measure('minimised')
  win.restore()
  win.hide()
  await measure('hidden')
  win.showInactive()
}

app.setAppUserModelId('app.lyricflow.desktop')

app.whenReady().then(async () => {
  registerIpc()
  installYouTubeIdentity()
  installLoopbackHandler(() => rendererOrigin)
  await initWidevine()
  await createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
