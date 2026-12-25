import { useEffect, useRef, useState } from 'react'
import type { LyricStyle } from '@shared/types'
import { runExport } from '../lib/export/runExport'
import { getAdapter } from '../player/controller'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { STYLES } from './BottomBar'
import { formatTime } from './format'
import { IconClose } from './icons'

function parseTime(s: string): number | null {
  const m = /^\s*(\d+):(\d{1,2})(?:\.(\d+))?\s*$/.exec(s)
  if (!m) return null
  return (Number(m[1]) * 60 + Number(m[2])) * 1000 + (m[3] ? Number(m[3].padEnd(3, '0').slice(0, 3)) : 0)
}

type Phase = { kind: 'form' } | { kind: 'running'; frame: number; total: number } | { kind: 'done'; path: string } | { kind: 'error'; message: string }

/** 9:16 / 16:9 MP4 export of a time range, rendered frame by frame (not a screen recording). */
export function ExportModal(): React.JSX.Element | null {
  const open = useUi((s) => s.exportOpen)
  const setOpen = useUi((s) => s.setExportOpen)
  const uiStyle = useUi((s) => s.style)
  const track = usePlayer((s) => s.track)
  const query = usePlayer((s) => s.query)
  const timeline = usePlayer((s) => s.timeline)
  const [format, setFormat] = useState<'9:16' | '16:9'>('9:16')
  const [fps, setFps] = useState<30 | 60>(30)
  const [style, setStyle] = useState<LyricStyle>('flow')
  const [start, setStart] = useState('0:00')
  const [length, setLength] = useState(30)
  const [audioPath, setAudioPath] = useState<string | null>(null)
  const [audioStart, setAudioStart] = useState('0:00')
  const [phase, setPhase] = useState<Phase>({ kind: 'form' })
  const cancelRef = useRef(false)
  const previewRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const now = Math.floor((getAdapter()?.getCurrentTimeMs() ?? 0) / 1000) * 1000
    setStart(formatTime(now))
    setAudioStart(formatTime(now))
    setStyle(uiStyle)
    setPhase({ kind: 'form' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null
  const durationMs = getAdapter()?.getDurationMs() || track?.durationMs || 0
  const startMs = parseTime(start)
  const endMs = startMs === null ? null : Math.min(durationMs || Infinity, startMs + length * 1000)
  const valid = !!timeline && startMs !== null && endMs !== null && endMs > startMs

  async function go(): Promise<void> {
    if (!valid || startMs === null || endMs === null) return
    const name = `${query?.artist ?? ''} - ${query?.title ?? track?.title ?? 'clip'} (${format.replace(':', 'x')})`
    const outPath = await window.lyricflow.exportPickOutput(name)
    if (!outPath) return
    cancelRef.current = false
    setPhase({ kind: 'running', frame: 0, total: 1 })
    getAdapter()?.pause()
    const res = await runExport(
      {
        format,
        fps,
        style,
        startMs,
        endMs,
        outPath,
        audioPath: audioPath ?? undefined,
        audioStartMs: audioPath ? (parseTime(audioStart) ?? 0) : undefined
      },
      ({ frame, total, canvas }) => {
        setPhase({ kind: 'running', frame, total })
        const host = previewRef.current
        if (host && canvas.parentElement !== host) host.replaceChildren(canvas)
      },
      () => cancelRef.current
    )
    setPhase(res.ok ? { kind: 'done', path: outPath } : { kind: 'error', message: res.message })
  }

  const running = phase.kind === 'running'
  return (
    <div className="scrim" onMouseDown={(e) => !running && e.target === e.currentTarget && setOpen(false)}>
      <div className="export" role="dialog" aria-label="Export lyric video">
        <header>
          <div>
            <h3>Export lyric video</h3>
            <p className="lead">Rendered frame by frame (not a screen recording). Silent unless you add your own audio file.</p>
          </div>
          {!running && (
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
              <IconClose />
            </button>
          )}
        </header>

        {!timeline && <p className="note">Play a song with synced lyrics first.</p>}

        {timeline && phase.kind === 'form' && (
          <div className="export-form">
            <div className="field">
              <div className="label">Format</div>
              <div className="segmented">
                <button className={format === '9:16' ? 'active' : ''} onClick={() => setFormat('9:16')}>
                  9:16 · 1080×1920
                </button>
                <button className={format === '16:9' ? 'active' : ''} onClick={() => setFormat('16:9')}>
                  16:9 · 1920×1080
                </button>
              </div>
            </div>
            <div className="field">
              <div className="label">Range</div>
              <div className="row">
                <label className="inline">
                  Start <input type="text" value={start} onChange={(e) => setStart(e.target.value)} style={{ width: 90 }} />
                </label>
                <div className="segmented">
                  {[15, 30, 60].map((s) => (
                    <button key={s} className={length === s ? 'active' : ''} onClick={() => setLength(s)}>
                      {s}s
                    </button>
                  ))}
                </div>
                <span className="hint">{endMs !== null && startMs !== null ? `${formatTime(startMs)} – ${formatTime(endMs)}` : 'Use m:ss'}</span>
              </div>
            </div>
            <div className="field">
              <div className="label">Style</div>
              <div className="segmented">
                {STYLES.map((s) => (
                  <button key={s.id} className={style === s.id ? 'active' : ''} onClick={() => setStyle(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <div className="label">Frame rate</div>
              <div className="segmented">
                {([30, 60] as const).map((f) => (
                  <button key={f} className={fps === f ? 'active' : ''} onClick={() => setFps(f)}>
                    {f} fps
                  </button>
                ))}
              </div>
            </div>
            <div className="field">
              <div className="label">Audio</div>
              <div className="row">
                {audioPath ? (
                  <>
                    <span className="hint" title={audioPath}>
                      {audioPath.split(/[\\/]/).pop()}
                    </span>
                    <label className="inline">
                      starts at <input type="text" value={audioStart} onChange={(e) => setAudioStart(e.target.value)} style={{ width: 90 }} />
                    </label>
                    <button className="pill-btn" onClick={() => setAudioPath(null)}>
                      Remove
                    </button>
                  </>
                ) : (
                  <>
                    <span className="hint">Silent</span>
                    <button className="pill-btn" onClick={() => void window.lyricflow.exportPickAudio().then(setAudioPath)}>
                      Add my own audio file…
                    </button>
                  </>
                )}
              </div>
              <div className="hint">“Starts at” is the position in your audio file that matches the clip start.</div>
            </div>
            <footer>
              <button className="pill-btn primary" disabled={!valid} onClick={() => void go()}>
                Export MP4
              </button>
            </footer>
          </div>
        )}

        {phase.kind !== 'form' && (
          <div className="export-run">
            <div className={`export-preview f${format.replace(':', 'x')}`} ref={previewRef} />
            <div className="export-status">
              {phase.kind === 'running' && (
                <>
                  <div className="label">
                    Rendering {phase.frame} / {phase.total} frames
                  </div>
                  <div className="bar">
                    <span style={{ transform: `scaleX(${phase.frame / phase.total})` }} />
                  </div>
                  <button className="pill-btn" onClick={() => (cancelRef.current = true)}>
                    Cancel
                  </button>
                </>
              )}
              {phase.kind === 'done' && (
                <>
                  <div className="label">Saved ✓</div>
                  <div className="hint" title={phase.path}>
                    {phase.path.split(/[\\/]/).pop()}
                  </div>
                  <div className="row">
                    <button className="pill-btn primary" onClick={() => void window.lyricflow.showItemInFolder(phase.path)}>
                      Show in folder
                    </button>
                    <button className="pill-btn" onClick={() => setPhase({ kind: 'form' })}>
                      Export another
                    </button>
                  </div>
                </>
              )}
              {phase.kind === 'error' && (
                <>
                  <div className="label">Export failed</div>
                  <div className="hint">{phase.message}</div>
                  <button className="pill-btn" onClick={() => setPhase({ kind: 'form' })}>
                    Back
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
