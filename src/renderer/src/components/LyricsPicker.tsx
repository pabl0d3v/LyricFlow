import { useEffect, useState } from 'react'
import type { LrclibRecord } from '@shared/types'
import { rankRecords } from '../lib/lyrics/matcher'
import { chooseLyrics } from '../player/controller'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { formatTime } from './format'
import { IconClose, IconSearch } from './icons'

/** Choose another LRCLIB result for this track; the choice is remembered per video. */
export function LyricsPicker(): React.JSX.Element | null {
  const open = useUi((s) => s.pickerOpen)
  const setOpen = useUi((s) => s.setPickerOpen)
  const track = usePlayer((s) => s.track)
  const query = usePlayer((s) => s.query)
  const current = usePlayer((s) => s.record)
  const [q, setQ] = useState('')
  const [state, setState] = useState<{ loading: boolean; items: LrclibRecord[]; error: string }>({ loading: false, items: [], error: '' })

  async function search(text: string): Promise<void> {
    if (!text.trim()) return
    setState({ loading: true, items: [], error: '' })
    const r = await window.lyricflow.lrclibSearch({ q: text.trim() })
    if (!r.ok) {
      setState({ loading: false, items: [], error: r.code === 'not-found' ? 'No results.' : r.message })
      return
    }
    const ranked = track
      ? rankRecords(r.data, { title: query?.title ?? '', artist: query?.artist ?? '', durationMs: track.durationMs, durationIsLoose: track.source === 'youtube' }).map((x) => x.record)
      : r.data
    setState({ loading: false, items: ranked, error: ranked.length ? '' : 'No results.' })
  }

  useEffect(() => {
    if (!open || !query) return
    const initial = `${query.artist} ${query.title}`.trim()
    setQ(initial)
    void search(initial)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, setOpen])

  if (!open || !track) return null
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="picker" role="dialog" aria-label="Choose lyrics">
        <header>
          <div>
            <h3>Choose lyrics</h3>
            <p className="lead">Pick the right version for this video. Your choice is remembered.</p>
          </div>
          <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
            <IconClose />
          </button>
        </header>
        <form
          className="picker-search"
          onSubmit={(e) => {
            e.preventDefault()
            void search(q)
          }}
        >
          <input type="text" value={q} onChange={(e) => setQ(e.target.value)} dir="auto" placeholder="Artist and title" autoFocus />
          <button className="icon-btn" type="submit" aria-label="Search">
            <IconSearch />
          </button>
        </form>
        <div className="picker-list">
          {state.loading && <div className="note">Searching LRCLIB…</div>}
          {state.error && <div className="note">{state.error}</div>}
          {state.items.map((r) => {
            const diff = Math.round(r.duration - track.durationMs / 1000)
            const preview = (r.syncedLyrics ?? r.plainLyrics ?? '')
              .split('\n')
              .map((l) => l.replace(/\[[^\]]*\]/g, '').trim())
              .filter(Boolean)
              .slice(0, 2)
              .join(' / ')
            return (
              <button key={r.id} className={`picker-item${current?.id === r.id ? ' current' : ''}`} onClick={() => void chooseLyrics(r).then(() => setOpen(false))}>
                <div className="pi-main">
                  <div className="pi-title" dir="auto">
                    {r.artistName} — {r.trackName}
                  </div>
                  <div className="pi-sub" dir="auto">
                    {r.albumName ? `${r.albumName} · ` : ''}
                    {r.duration
                      ? `${formatTime(r.duration * 1000)} (${diff === 0 ? 'same length' : `${diff > 0 ? '+' : ''}${diff}s vs video`})`
                      : 'length unknown'}
                  </div>
                  {preview && (
                    <div className="pi-preview" dir="auto">
                      {preview}
                    </div>
                  )}
                </div>
                <span className={`badge ${r.syncedLyrics ? 'synced' : r.instrumental ? 'instr' : 'plain'}`}>
                  {r.syncedLyrics ? 'Synced' : r.instrumental ? 'Instrumental' : 'Plain'}
                </span>
              </button>
            )
          })}
        </div>
        <footer>
          <span className="lead">Nothing right? Use the plain lyrics and sync them yourself.</span>
          <button
            className="pill-btn"
            onClick={() => {
              setOpen(false)
              usePlayer.getState().set({ tapSync: true })
            }}
            disabled={!usePlayer.getState().lyrics?.lines.length}
          >
            Tap-to-sync
          </button>
        </footer>
      </div>
    </div>
  )
}
