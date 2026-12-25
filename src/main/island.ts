import { BrowserWindow, ipcMain, screen, type Rectangle } from 'electron'
import { JsonFile } from './jsonFile'

/**
 * "Lyrics island": a small always-on-top pill with the current lyric line. It stays visible while a
 * song is loaded, whether or not LyricFlow is open in front, until it is closed with its own ✕
 * (or the island button in LyricFlow). It can be dragged anywhere; the position is remembered.
 * It never takes keyboard focus.
 */
const WIDTH = 680
const HEIGHT = 80
const HEIGHT_TRANSLATED = 104

let island: BrowserWindow | null = null
let mainWin: BrowserWindow | null = null
let enabled = true
let hasTrack = false
let height = HEIGHT
let drag: { cursor: { x: number; y: number }; bounds: Rectangle } | null = null

let store: JsonFile<{ x?: number; y?: number }> | null = null
const saved = (): JsonFile<{ x?: number; y?: number }> => (store ??= new JsonFile('island.json', {}))

/** Keeps the whole pill on whichever screen it is (mostly) on. */
function clamp(x: number, y: number): Rectangle {
  const wa = screen.getDisplayMatching({ x: Math.round(x), y: Math.round(y), width: WIDTH, height }).workArea
  return {
    x: Math.round(Math.max(wa.x, Math.min(x, wa.x + wa.width - WIDTH))),
    y: Math.round(Math.max(wa.y, Math.min(y, wa.y + wa.height - height))),
    width: WIDTH,
    height
  }
}

function place(win: BrowserWindow): void {
  const wa = screen.getPrimaryDisplay().workArea
  const { x, y } = saved().get()
  if (!process.env['LYRICFLOW_SELFTEST'] && typeof x === 'number' && typeof y === 'number') win.setBounds(clamp(x, y))
  // The self-test copy goes bottom-left so it never covers (and steals clicks from) the real one.
  else if (process.env['LYRICFLOW_SELFTEST']) win.setBounds(clamp(wa.x + 8, wa.y + wa.height))
  else win.setBounds(clamp(wa.x + (wa.width - WIDTH) / 2, wa.y + 6))
}

function update(): void {
  if (!island || island.isDestroyed()) return
  const want = enabled && hasTrack
  if (want && !island.isVisible()) {
    place(island)
    island.showInactive()
    island.setAlwaysOnTop(true, 'screen-saver')
  } else if (!want && island.isVisible()) island.hide()
}

export function createIsland(main: BrowserWindow, rendererUrl: string, preload: string): void {
  mainWin = main
  const win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    alwaysOnTop: true,
    title: 'LyricFlow island',
    webPreferences: { preload, contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
  })
  island = win
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true)
  const url = `${rendererUrl}${rendererUrl.includes('?') ? '&' : '?'}island=1`
  void win.loadURL(url)
  // If the island's page ever crashes, bring it back instead of leaving a dead pill.
  win.webContents.on('render-process-gone', () => {
    if (!win.isDestroyed()) void win.loadURL(url)
  })

  const replace = (): void => {
    if (!win.isDestroyed()) place(win)
  }
  screen.on('display-metrics-changed', replace)
  screen.on('display-removed', replace)
  main.on('closed', () => {
    screen.removeListener('display-metrics-changed', replace)
    screen.removeListener('display-removed', replace)
    if (!win.isDestroyed()) win.destroy()
    island = null
  })
}

export function getIsland(): BrowserWindow | null {
  return island && !island.isDestroyed() ? island : null
}

export function setIslandEnabled(v: boolean): void {
  enabled = v
  update()
}

function setTranslated(v: boolean): void {
  const h = v ? HEIGHT_TRANSLATED : HEIGHT
  if (h === height) return
  height = h
  const win = getIsland()
  if (!win) return
  const b = win.getBounds()
  win.setBounds(clamp(b.x, b.y))
}

export function registerIslandIpc(): void {
  // Main window → island: line, word timings and a clock anchor.
  ipcMain.on('island:state', (_e, state: { hasTrack?: boolean; translate?: boolean }) => {
    hasTrack = !!state?.hasTrack
    setTranslated(!!state?.translate)
    update()
    const win = getIsland()
    if (win?.isVisible()) win.webContents.send('island:state', state)
  })

  // Dragging follows the real cursor (a CSS drag region would swallow hover and clicks on Windows).
  ipcMain.on('island:drag', (e, phase: string) => {
    const win = getIsland()
    if (!win || e.sender !== win.webContents) return
    if (phase === 'start') drag = { cursor: screen.getCursorScreenPoint(), bounds: win.getBounds() }
    else if (phase === 'move' && drag) {
      const c = screen.getCursorScreenPoint()
      win.setBounds(clamp(drag.bounds.x + c.x - drag.cursor.x, drag.bounds.y + c.y - drag.cursor.y))
    } else if (phase === 'end' && drag) {
      drag = null
      const b = win.getBounds()
      saved().set({ x: b.x, y: b.y })
      if (process.env['LYRICFLOW_SELFTEST']) console.log(`[selftest] island drag saved ${b.x},${b.y}`)
    }
  })

  // Island → main window: playback, translate, close; 'focus' brings LyricFlow to the front.
  ipcMain.on('island:command', (_e, cmd: string) => {
    if (!mainWin || mainWin.isDestroyed()) return
    const c = String(cmd)
    if (process.env['ELECTRON_RENDERER_URL'] || process.env['LYRICFLOW_SELFTEST']) console.log(`[island] command ${c}`)
    if (c === 'focus') {
      if (mainWin.isMinimized()) mainWin.restore()
      mainWin.show()
      mainWin.focus()
      return
    }
    if (c === 'close') setIslandEnabled(false) // hide at once; the main window saves the setting
    if (['toggle', 'prev', 'next', 'translate', 'close'].includes(c) || /^seek:(0(\.\d+)?|1(\.0+)?)$/.test(c))
      mainWin.webContents.send('island:command', c)
  })
}
