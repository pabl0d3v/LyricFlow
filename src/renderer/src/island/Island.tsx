import { useEffect, useRef, useState } from 'react'
import type { IslandCommand, IslandState } from '@shared/types'
import { IconClose, IconNext, IconPause, IconPlay, IconPrev, IconTranslate } from '../components/icons'

type Line = NonNullable<IslandState['line']>
const wallNow = (): number => performance.timeOrigin + performance.now()
const EXIT_MS = 420
const DRAG_START_PX = 4

/**
 * The lyrics island: a floating pill with the current lyric line.
 *  - The main window sends word timings + a clock anchor; the fill is animated here at 60 fps.
 *  - Drag it anywhere (position is remembered). Click = play/pause · double-click = open LyricFlow.
 *  - Hover: ⏮ ⏯ ⏭, translate, ✕, and a seekable progress bar.
 */
export function Island(): React.JSX.Element {
  const [s, setS] = useState<IslandState | null>(null)
  const [cur, setCur] = useState<Line | null>(null)
  const [leaving, setLeaving] = useState<Line | null>(null)
  const [dragging, setDragging] = useState(false)
  const stateRef = useRef<IslandState | null>(null)
  const lineRef = useRef<Line | null>(null)
  const curRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const dotsRef = useRef<HTMLDivElement>(null)
  const clickTimer = useRef(0)
  const leaveTimer = useRef(0)
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)

  useEffect(
    () =>
      window.lyricflow.onIslandState((next) => {
        stateRef.current = next
        setS(next)
        const prev = lineRef.current
        // Same line of the same song: only the clock anchor changed.
        if (prev?.key === next.line?.key && prev?.words[0]?.text === next.line?.words[0]?.text) return
        lineRef.current = next.line
        setCur(next.line)
        if (prev) {
          setLeaving(prev)
          window.clearTimeout(leaveTimer.current)
          leaveTimer.current = window.setTimeout(() => setLeaving(null), EXIT_MS)
        }
      }),
    []
  )

  // Paint word fills, progress and break dots; loops only while playing, so a paused island is idle.
  useEffect(() => {
    let raf = 0
    const paint = (): void => {
      const st = stateRef.current
      if (st) {
        const playerMs = st.playing ? st.anchor.playerMs + (wallNow() - st.anchor.wall) : st.anchor.playerMs
        const t = playerMs - st.anchor.offsetMs
        const spans = curRef.current?.querySelectorAll<HTMLElement>('.iw')
        if (spans && st.line && cur?.key === st.line.key)
          st.line.words.forEach((w, j) => {
            const span = spans[j]
            if (!span) return
            const p = Math.max(0, Math.min(1, (t - w.startMs) / Math.max(1, w.endMs - w.startMs))).toFixed(3)
            if (span.dataset.p === p) return
            span.dataset.p = p
            span.style.setProperty('--p', p)
          })
        if (barRef.current && st.durationMs > 0)
          barRef.current.style.transform = `scaleX(${Math.max(0, Math.min(1, playerMs / st.durationMs)).toFixed(4)})`
        if (dotsRef.current && st.brk) {
          const bp = Math.max(0, Math.min(1, (t - st.brk.startMs) / Math.max(1, st.brk.endMs - st.brk.startMs)))
          dotsRef.current.style.setProperty('--bp', bp.toFixed(3))
        }
      }
      if (st?.playing) raf = requestAnimationFrame(paint)
    }
    raf = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(raf)
  }, [s?.playing, s?.anchor.playerMs, cur])

  const endPress = (): void => {
    if (press.current?.moved) window.lyricflow.islandDrag('end')
    press.current = null
    setDragging(false)
  }
  const send = (c: IslandCommand): void => window.lyricflow.islandCommand(c)
  const button = (c: IslandCommand, label: string, icon: React.JSX.Element, cls = ''): React.JSX.Element => (
    <button
      className={cls}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        send(c)
      }}
    >
      {icon}
    </button>
  )

  const renderLine = (l: Line, cls: 'enter' | 'leave'): React.JSX.Element => (
    <div
      key={`${cls}-${l.key}-${l.words[0]?.text ?? ''}`}
      ref={cls === 'enter' ? curRef : undefined}
      className={`island-text ${cls}${l.rtl ? ' rtl' : ''}${l.words.reduce((n, w) => n + w.text.length + 1, 0) > 58 ? ' long' : ''}`}
      dir={l.rtl ? 'rtl' : 'ltr'}
    >
      <div className="island-words">
        {l.words.map((w, j) => (
          <span key={j}>
            <span className="iw" style={cls === 'leave' ? ({ '--p': 1 } as React.CSSProperties) : undefined}>
              {w.text}
            </span>{' '}
          </span>
        ))}
      </div>
    </div>
  )

  const theme = s?.theme
  const style = theme
    ? ({ '--i-active': theme.active, '--i-inactive': theme.inactive, '--i-accent': theme.accent, '--i-bg': theme.bg } as React.CSSProperties)
    : undefined

  return (
    <div
      className={`island${s?.playing ? ' playing' : ''}${dragging ? ' dragging' : ''}`}
      style={style}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        press.current = { x: e.screenX, y: e.screenY, moved: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const p = press.current
        if (!p) return
        if (!(e.buttons & 1)) return endPress() // the release was missed (e.g. over another window)
        if (!p.moved) {
          if (Math.hypot(e.screenX - p.x, e.screenY - p.y) < DRAG_START_PX) return
          p.moved = true
          setDragging(true)
          window.lyricflow.islandDrag('start')
        }
        window.lyricflow.islandDrag('move')
      }}
      onPointerUp={() => {
        suppressClick.current = !!press.current?.moved
        if (press.current?.moved) window.lyricflow.islandDrag('end')
        press.current = null
        setDragging(false)
      }}
      onPointerCancel={endPress}
      onLostPointerCapture={endPress}

      onClick={() => {
        if (suppressClick.current) {
          suppressClick.current = false
          return
        }
        window.clearTimeout(clickTimer.current)
        clickTimer.current = window.setTimeout(() => send('toggle'), 220)
      }}
      onDoubleClick={() => {
        window.clearTimeout(clickTimer.current)
        send('focus')
      }}
    >
      <div className="island-art">{s?.artworkUrl && <img src={s.artworkUrl} alt="" draggable={false} />}</div>

      <div className="island-main">
        <div className="island-line">
          {leaving && renderLine(leaving, 'leave')}
          {cur ? (
            renderLine(cur, 'enter')
          ) : s?.brk ? (
            <div className="island-dots" ref={dotsRef}>
              <span className="d d1" />
              <span className="d d2" />
              <span className="d d3" />
            </div>
          ) : (
            <div className="island-text enter dim">{s?.title || '♪'}</div>
          )}
        </div>
        {s?.translate && (
          <div className="island-tr" dir="auto" key={s.translation}>
            {s.translation || (s.translating && cur ? '…' : '')}
          </div>
        )}
      </div>

      <div className="island-state" aria-label={s?.playing ? 'Playing' : 'Paused'}>
        {s?.playing ? (
          <span className="bars">
            <i />
            <i />
            <i />
          </span>
        ) : (
          <IconPause />
        )}
      </div>

      <div className="island-controls">
        {button('prev', 'Previous', <IconPrev />)}
        {button('toggle', s?.playing ? 'Pause' : 'Play', s?.playing ? <IconPause /> : <IconPlay />, 'pp')}
        {button('next', 'Next', <IconNext />)}
        {button('translate', s?.translate ? 'Hide translation' : 'Translate', <IconTranslate />, s?.translate ? 'on' : '')}
        {button('close', 'Close the island', <IconClose />, 'x')}
      </div>

      <div
        className="island-progress"
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          const r = e.currentTarget.getBoundingClientRect()
          send(`seek:${Number(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)).toFixed(4))}`)
        }}
      >
        <div className="fill" ref={barRef} />
      </div>
    </div>
  )
}
