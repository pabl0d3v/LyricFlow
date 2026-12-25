import { useEffect, useState } from 'react'
import { db, type FavoriteEntry, type HistoryEntry, type TrackRef } from '../lib/db'
import { playTrack, removeFromQueue } from '../player/controller'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { IconClose } from './icons'

type Tab = 'queue' | 'history' | 'favorites'

function Row({ t, onPlay, onRemove }: { t: TrackRef; onPlay: () => void; onRemove?: () => void }): React.JSX.Element {
  return (
    <div className="item" onClick={onPlay} role="button">
      <img src={t.artworkUrl} alt="" loading="lazy" />
      <div style={{ minWidth: 0 }}>
        <div className="t" dir="auto">
          {t.title}
        </div>
        <div className="a" dir="auto">
          {t.artist || t.channel}
        </div>
      </div>
      {onRemove ? (
        <button
          className="icon-btn"
          aria-label="Remove"
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <IconClose />
        </button>
      ) : (
        <span />
      )}
    </div>
  )
}

export function LibraryDrawer(): React.JSX.Element | null {
  const open = useUi((s) => s.libraryOpen)
  const toggle = useUi((s) => s.toggleLibrary)
  const queue = usePlayer((s) => s.queue)
  const track = usePlayer((s) => s.track)
  const [tab, setTab] = useState<Tab>('queue')
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [favorites, setFavorites] = useState<FavoriteEntry[]>([])

  useEffect(() => {
    if (!open) return
    void db.history
      .orderBy('playedAt')
      .reverse()
      .limit(300)
      .toArray()
      .then((rows) => {
        // One row per track, most recent first.
        const seen = new Set<string>()
        setHistory(rows.filter((r) => !seen.has(r.key) && seen.add(r.key)).slice(0, 100))
      })
    void db.favorites.orderBy('addedAt').reverse().toArray().then(setFavorites)
  }, [open, tab, track])

  if (!open) return null
  const list: TrackRef[] = tab === 'queue' ? queue : tab === 'history' ? history : favorites

  return (
    <aside className="drawer">
      <header>
        <div className="segmented">
          {(['queue', 'history', 'favorites'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
              {t[0]!.toUpperCase() + t.slice(1)}
              {t === 'queue' && queue.length ? ` (${queue.length})` : ''}
            </button>
          ))}
        </div>
        <button className="icon-btn" onClick={() => toggle(false)} aria-label="Close">
          <IconClose />
        </button>
      </header>
      <div className="list">
        {list.length === 0 && (
          <div className="empty-note">
            {tab === 'queue'
              ? 'Queue is empty. Use the + button on a search result.'
              : tab === 'history'
                ? 'Songs you play show up here.'
                : 'Tap the heart next to a song to keep it here.'}
          </div>
        )}
        {list.map((t, i) => (
          <Row
            key={`${t.key}-${i}`}
            t={t}
            onPlay={() => {
              if (tab === 'queue') removeFromQueue(i)
              void playTrack(t)
            }}
            onRemove={tab === 'queue' ? () => removeFromQueue(i) : undefined}
          />
        ))}
      </div>
    </aside>
  )
}
