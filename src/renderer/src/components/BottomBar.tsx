import { useEffect, useRef, useState } from 'react'
import type { LyricStyle } from '@shared/types'
import { onFrame } from '../lib/frame'
import { getAdapter, next, nudgeOffset, prev, seekTo, setVolume, togglePlay } from '../player/controller'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { TranslateMenu } from './TranslateMenu'
import { formatOffset, formatTime } from './format'
import {
  IconExport,
  IconFullscreen,
  IconIsland,
  IconLibrary,
  IconMinus,
  IconMute,
  IconNext,
  IconPanel,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrev,
  IconSettings,

  IconVolume
} from './icons'

export const STYLES: { id: LyricStyle; label: string; ready: boolean }[] = [
  { id: 'flow', label: 'Flow', ready: true },
  { id: 'kinetic', label: 'Kinetic', ready: true },
  { id: 'spotlight', label: 'Spotlight', ready: true },
  { id: 'karaoke', label: 'Karaoke', ready: true }
]

function ProgressBar(): React.JSX.Element {
  const fillRef = useRef<HTMLDivElement>(null)
  const curRef = useRef<HTMLSpanElement>(null)
  const durRef = useRef<HTMLSpanElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<{ x: number; ms: number } | null>(null)
  const dragging = useRef(false)

  useEffect(
    () =>
      onFrame((_t, _dt, playerMs) => {
        const d = getAdapter()?.getDurationMs() ?? 0
        if (fillRef.current && !dragging.current)
          fillRef.current.style.transform = `scaleX(${d ? Math.min(1, playerMs / d) : 0})`
        const cur = formatTime(playerMs)
        if (curRef.current && curRef.current.textContent !== cur) curRef.current.textContent = cur
        const dur = formatTime(d)
        if (durRef.current && durRef.current.textContent !== dur) durRef.current.textContent = dur
      }),
    []
  )

  const msAt = (clientX: number): { x: number; ms: number } => {
    const r = trackRef.current!.getBoundingClientRect()
    const x = Math.max(0, Math.min(r.width, clientX - r.left))
    return { x, ms: (x / r.width) * (getAdapter()?.getDurationMs() ?? 0) }
  }

  return (
    <div className="progress">
      <span className="time" ref={curRef}>
        0:00
      </span>
      <div
        className="track"
        ref={trackRef}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          const { x } = msAt(e.clientX)
          if (fillRef.current) fillRef.current.style.transform = `scaleX(${x / e.currentTarget.clientWidth})`
        }}
        onPointerMove={(e) => {
          const h = msAt(e.clientX)
          setHover(h)
          if (dragging.current && fillRef.current)
            fillRef.current.style.transform = `scaleX(${h.x / e.currentTarget.clientWidth})`
        }}
        onPointerUp={(e) => {
          if (!dragging.current) return
          dragging.current = false
          seekTo(msAt(e.clientX).ms)
        }}
        onPointerLeave={() => setHover(null)}
      >
        <div className="rail" />
        <div className="fill" ref={fillRef} />
        {hover && (
          <div className="hover-time" style={{ left: hover.x }}>
            {formatTime(hover.ms)}
          </div>
        )}
      </div>
      <span className="time" ref={durRef}>
        0:00
      </span>
    </div>
  )
}

export function BottomBar(): React.JSX.Element {
  const status = usePlayer((s) => s.status)
  const offset = usePlayer((s) => s.trackOffsetMs)

  const settings = useSettings((s) => s.settings)
  const update = useSettings((s) => s.update)
  const style = useUi((s) => s.style)
  const setStyle = useUi((s) => s.setStyle)
  const openSettings = useUi((s) => s.openSettings)
  const toggleLibrary = useUi((s) => s.toggleLibrary)
  const playing = status === 'playing' || status === 'buffering'
  const [lastVolume, setLastVolume] = useState(80)

  return (
    <footer className="bottombar">
      <ProgressBar />
      <div className="controls">
        <div className="left">
          <div className="volume">
            <button
              className="icon-btn"
              aria-label="Mute"
              onClick={() => {
                if (settings.volume > 0) {
                  setLastVolume(settings.volume)
                  setVolume(0)
                } else setVolume(lastVolume || 80)
              }}
            >
              {settings.volume > 0 ? <IconVolume /> : <IconMute />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              value={settings.volume}
              style={{ '--fill': `${settings.volume}%` } as React.CSSProperties}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
            />
          </div>
          <div className="offset" title="Lyrics offset for this video ([ and ])">
            <button className="icon-btn" onClick={() => nudgeOffset(-50)} aria-label="Lyrics earlier">
              <IconMinus />
            </button>
            <span className="value" onClick={() => nudgeOffset(null)} title="Click to reset">
              {formatOffset(offset)}
            </span>
            <button className="icon-btn" onClick={() => nudgeOffset(50)} aria-label="Lyrics later">
              <IconPlus />
            </button>
          </div>
        </div>

        <div className="center">
          <button className="icon-btn" onClick={() => void prev()} aria-label="Previous">
            <IconPrev />
          </button>
          <button className="play-btn" onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <IconPause /> : <IconPlay />}
          </button>
          <button className="icon-btn" onClick={() => void next()} aria-label="Next">
            <IconNext />
          </button>
        </div>

        <div className="right">
          <div className="segmented" aria-label="Lyrics style">
            {STYLES.map((s) => (
              <button
                key={s.id}
                className={style === s.id ? 'active' : ''}
                disabled={!s.ready}
                title={s.ready ? s.label : `${s.label} arrives in M5`}
                onClick={() => setStyle(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <button
            className={`icon-btn${settings.showPlayer ? '' : ' on'}`}
            title="Hide / show the player (lyrics full-window)"
            onClick={() => update({ showPlayer: !settings.showPlayer })}
          >
            <IconPanel />
          </button>
          <TranslateMenu />
          <button
            className={`icon-btn${settings.islandEnabled ? ' on' : ''}`}
            title={settings.islandEnabled ? 'Hide the lyrics island' : 'Show the lyrics island'}
            onClick={() => update({ islandEnabled: !settings.islandEnabled })}
          >
            <IconIsland />
          </button>
          <button className="icon-btn" title="Export lyric video (MP4)" onClick={() => useUi.getState().setExportOpen(true)}>
            <IconExport />
          </button>
          <button className="icon-btn" title="Queue, history, favorites" onClick={() => toggleLibrary()}>
            <IconLibrary />
          </button>
          <button className="icon-btn" title="Stage mode (F11)" onClick={() => void window.lyricflow.toggleFullscreen()}>
            <IconFullscreen />
          </button>
          <button className="icon-btn" title="Settings" onClick={() => openSettings()}>
            <IconSettings />
          </button>
        </div>
      </div>
    </footer>
  )
}
