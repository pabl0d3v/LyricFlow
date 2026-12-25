import { useEffect, useRef, useState } from 'react'
import { Background } from './components/Background'
import { BottomBar, STYLES } from './components/BottomBar'
import { LibraryDrawer } from './components/LibraryDrawer'
import { LyricsStage } from './components/LyricsStage'
import { LyricsPicker } from './components/LyricsPicker'
import { ExportModal } from './components/ExportModal'
import { PlayerPanel } from './components/PlayerPanel'
import { SettingsModal } from './components/SettingsModal'
import { Toasts } from './components/Toasts'
import { TopBar } from './components/TopBar'
import { pruneExpired } from './lib/db'
import { startIslandPublisher } from './lib/islandPublisher'
import { currentFps, onFrame } from './lib/frame'
import { loadQueue, nudgeOffset, refreshSpotifyStatus, refreshTheme, seekBy, syncFirstLineToNow, togglePlay } from './player/controller'
import { useSettings } from './store/settings'
import { usePlayer } from './store/player'
import { useUi } from './store/ui'
import { applyTheme, BRAND } from './visuals/theme'
import { refreshTranslation, toggleTranslation } from './lib/translation'

function FpsMeter(): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      onFrame(() => {
        if (ref.current) ref.current.textContent = `${currentFps} fps`
      }),
    []
  )
  return <div className="fps-meter" ref={ref} />
}

const isTyping = (el: Element | null): boolean =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable)

function useShortcuts(setFps: (fn: (v: boolean) => boolean) => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const ui = useUi.getState()
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        ui.focusSearch()
        return
      }
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        setFps((v) => !v)
        return
      }
      if (e.key === 'F11') {
        e.preventDefault()
        void window.lyricflow.toggleFullscreen()
        return
      }
      if (isTyping(document.activeElement) || ui.settingsOpen || ui.pickerOpen || ui.exportOpen || e.ctrlKey || e.altKey || e.metaKey) return
      // Tap-to-sync owns Space / Enter / Backspace / Esc while it is open.
      if (usePlayer.getState().tapSync && [' ', 'Enter', 'Backspace', 'Escape'].includes(e.key)) return
      switch (e.key) {
        case ' ':
          e.preventDefault()
          togglePlay()
          break
        case 'ArrowLeft':
          e.preventDefault()
          seekBy(-5000)
          break
        case 'ArrowRight':
          e.preventDefault()
          seekBy(5000)
          break
        case '[':
          nudgeOffset(-50)
          break
        case ']':
          nudgeOffset(50)
          break
        case 't':
        case 'T':
          toggleTranslation()
          break
        case 'g':
        case 'G':
          syncFirstLineToNow()
          break
        case 'f':
        case 'F':
          void window.lyricflow.toggleFullscreen()
          break
        case 's':
        case 'S': {
          const ready = STYLES.filter((s) => s.ready)
          const i = ready.findIndex((s) => s.id === ui.style)
          ui.setStyle(ready[(i + 1) % ready.length]!.id)
          if (ready.length === 1) ui.toast({ kind: 'info', message: 'More styles (Kinetic, Spotlight, Karaoke) arrive in M5.' }, 2500)
          break
        }
        default:
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setFps])
}

/** In stage mode (fullscreen) the bars fade out after the mouse rests. */
function useIdle(enabled: boolean): boolean {
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    if (!enabled) {
      setIdle(false)
      return
    }
    let timer = window.setTimeout(() => setIdle(true), 2500)
    const wake = (): void => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), 2500)
    }
    window.addEventListener('mousemove', wake)
    window.addEventListener('keydown', wake)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('mousemove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [enabled])
  return idle
}

export function App(): React.JSX.Element {
  const load = useSettings((s) => s.load)
  const loaded = useSettings((s) => s.loaded)
  const settings = useSettings((s) => s.settings)
  const fullscreen = useUi((s) => s.fullscreen)
  const overlayOpen = useUi((s) => s.settingsOpen || s.libraryOpen || s.pickerOpen || s.exportOpen)
  const [fps, setFps] = useState(false)
  useShortcuts(setFps)
  const idle = useIdle(fullscreen && !overlayOpen)

  useEffect(() => {
    applyTheme(BRAND)
    void load()
    void loadQueue()
    const offIsland = startIslandPublisher()
    void refreshSpotifyStatus()
    void pruneExpired()
    const off = window.lyricflow.onFullscreenChange((v) => useUi.getState().setFullscreen(v))
    const offline = (): void => useUi.getState().toast({ kind: 'error', message: "You're offline. Playback and lyrics need the internet." }, 8000)
    window.addEventListener('offline', offline)
    return () => {
      off()
      offIsland()
      window.removeEventListener('offline', offline)
    }
  }, [load])

  // Translate when a song's lyrics arrive or the translation settings change.
  const timeline = usePlayer((s) => s.timeline)
  useEffect(() => {
    if (loaded) void refreshTranslation()
  }, [loaded, timeline, settings.translate, settings.translateTo])

  useEffect(() => {
    if (loaded) refreshTheme()
  }, [loaded, settings.colorMode])

  useEffect(() => {
    if (loaded) useUi.getState().setStyle(STYLES.find((s) => s.id === settings.defaultStyle && s.ready)?.id ?? 'flow')
    // only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  return (
    <>
      <Background />
      <div className={`app${idle ? ' idle' : ''}${settings.reduceMotion ? ' reduce-motion' : ''}`}>
        <TopBar />
        <main className={`stage${settings.showPlayer ? '' : ' player-hidden'}`}>
          <PlayerPanel />
          <LyricsStage />
        </main>
        <BottomBar />
      </div>
      <LibraryDrawer />
      <SettingsModal />
      <LyricsPicker />
      <ExportModal />
      <Toasts />
      {fps && <FpsMeter />}
    </>
  )
}
