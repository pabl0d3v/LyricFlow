import { useEffect, useMemo, useRef, useState } from 'react'
import { onFrame } from '../lib/frame'
import { buildLrc } from '../lib/lyrics/lrcWriter'
import { isRtl } from '../lib/lyrics/text'
import { getAdapter, saveTapSync, seekTo } from '../player/controller'
import { usePlayer } from '../store/player'
import { formatTime } from '../components/format'
import { IconMinus, IconPlay, IconPlus } from '../components/icons'

/**
 * Tap-to-sync: press Space/Enter at the start of each line while the song plays
 * (Backspace undoes the last stamp), then fine-tune each line by ±50 ms and save as .lrc.
 * Stamps use player time, so the saved file needs no offset.
 */
export function TapSync(): React.JSX.Element {
  const lyrics = usePlayer((s) => s.lyrics)
  const track = usePlayer((s) => s.track)
  const query = usePlayer((s) => s.query)
  const texts = useMemo(() => (lyrics?.lines ?? []).filter((l) => !l.isBreak && l.text.trim()).map((l) => l.text), [lyrics])
  const [stamps, setStamps] = useState<number[]>([])
  const [phase, setPhase] = useState<'tap' | 'tune'>('tap')
  const [playingRow, setPlayingRow] = useState(-1)
  const listRef = useRef<HTMLDivElement>(null)
  const stampsRef = useRef(stamps)
  stampsRef.current = stamps

  // Keyboard: capture phase so the global Space = play/pause shortcut does not fire.
  useEffect(() => {
    if (phase !== 'tap') return
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (e.repeat) return
        const t = Math.round(getAdapter()?.getCurrentTimeMs() ?? 0)
        const prev = stampsRef.current
        if (prev.length >= texts.length) return
        const next = [...prev, Math.max(t, (prev[prev.length - 1] ?? -1) + 1)]
        setStamps(next)
        if (next.length === texts.length) setPhase('tune')
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setStamps((s) => s.slice(0, -1))
      } else if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        usePlayer.getState().set({ tapSync: false })
      }
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [phase, texts.length])

  // Keep the next line to tap in view.
  useEffect(() => {
    const row = listRef.current?.querySelector<HTMLElement>(`[data-row="${phase === 'tap' ? stamps.length : playingRow}"]`)
    row?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [stamps.length, phase, playingRow])

  // Fine-tune: highlight the row that is playing now.
  useEffect(() => {
    if (phase !== 'tune') return
    return onFrame((_t, _dt, playerMs) => {
      let row = -1
      for (let i = 0; i < stampsRef.current.length; i++) if (stampsRef.current[i]! <= playerMs) row = i
      setPlayingRow((r) => (r === row ? r : row))
    })
  }, [phase])

  const nudge = (i: number, d: number): void => setStamps((s) => s.map((v, j) => (j === i ? Math.max(0, v + d) : v)))

  async function save(): Promise<void> {
    const lrc = buildLrc(
      texts.slice(0, stamps.length).map((text, i) => ({ text, startMs: stamps[i]! })),
      { title: query?.title, artist: query?.artist, lengthMs: getAdapter()?.getDurationMs() || track?.durationMs }
    )
    await saveTapSync(lrc)
  }

  return (
    <div className="tapsync">
      <header>
        {phase === 'tap' ? (
          <>
            <div>
              <h3>Tap-to-sync</h3>
              <p className="lead">
                Press <kbd>Space</kbd> or <kbd>Enter</kbd> when each highlighted line <b>starts</b>. <kbd>Backspace</kbd> undoes.{' '}
                <kbd>Esc</kbd> cancels.
              </p>
            </div>
            <div className="ts-actions">
              <span className="ts-count">
                {stamps.length} / {texts.length}
              </span>
              <button className="pill-btn" disabled={!stamps.length} onClick={() => setPhase('tune')}>
                Fine-tune
              </button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h3>Fine-tune</h3>
              <p className="lead">Nudge lines by ±50 ms. ▶ replays from just before a line.</p>
            </div>
            <div className="ts-actions">
              <button className="pill-btn" onClick={() => setPhase('tap')}>
                Back to tapping
              </button>
              <button className="pill-btn primary" disabled={!stamps.length} onClick={() => void save()}>
                Save
              </button>
            </div>
          </>
        )}
      </header>
      <div className="ts-list" ref={listRef}>
        {texts.map((text, i) => {
          const stamped = i < stamps.length
          const target = phase === 'tap' && i === stamps.length
          const rtl = isRtl(text)
          return (
            <div
              key={i}
              data-row={i}
              className={`ts-row${stamped ? ' stamped' : ''}${target ? ' target' : ''}${phase === 'tune' && i === playingRow ? ' playing' : ''}`}
            >
              <span className="ts-time">{stamped ? formatTime(stamps[i]!) + '.' + String(Math.floor((stamps[i]! % 1000) / 10)).padStart(2, '0') : ''}</span>
              <span className={`ts-text${rtl ? ' rtl' : ''}`} dir={rtl ? 'rtl' : 'ltr'}>
                {text}
              </span>
              {phase === 'tune' && stamped && (
                <span className="ts-tune">
                  <button className="icon-btn" aria-label="50 ms earlier" onClick={() => nudge(i, -50)}>
                    <IconMinus />
                  </button>
                  <button className="icon-btn" aria-label="50 ms later" onClick={() => nudge(i, 50)}>
                    <IconPlus />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Play from here"
                    onClick={() => {
                      seekTo(Math.max(0, stamps[i]! - 1500))
                      getAdapter()?.play()
                    }}
                  >
                    <IconPlay />
                  </button>
                </span>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
