import { useEffect, useRef, useState } from 'react'
import { db } from '../lib/db'
import {
  acceptAutoAlign,
  attachYouTubeHost,
  correctMatch,
  dismissAutoAlign,
  syncFirstLineToNow,
  toggleFavorite
} from '../player/controller'
import { usePlayer } from '../store/player'
import { useUi } from '../store/ui'
import { USER_LRC_ID } from '../lib/lyrics/lyricsService'
import { IconClose, IconEdit, IconHeart } from './icons'

export function PlayerPanel(): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const track = usePlayer((s) => s.track)
  const query = usePlayer((s) => s.query)
  const record = usePlayer((s) => s.record)
  const autoAlign = usePlayer((s) => s.autoAlign)
  const spotifyPath = usePlayer((s) => s.spotifyPath)
  const setPickerOpen = useUi((s) => s.setPickerOpen)
  const [editing, setEditing] = useState(false)
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [fav, setFav] = useState(false)

  useEffect(() => {
    attachYouTubeHost(hostRef.current)
    return () => attachYouTubeHost(null)
  }, [])

  useEffect(() => {
    setEditing(false)
    if (track) void db.favorites.get(track.key).then((f) => setFav(!!f))
  }, [track])

  function startEdit(): void {
    setArtist(query?.artist ?? '')
    setTitle(query?.title ?? '')
    setEditing(true)
  }

  return (
    <section className="player-panel">
      {track?.source === 'spotify' && (
        <div className="album-frame">
          <img key={track.artworkHiResUrl} src={track.artworkHiResUrl} alt={`${track.album ?? ''} artwork`} />
        </div>
      )}
      {/* Stays mounted (hidden) during Spotify playback; YouTube is paused then. */}
      <div className={`video-frame${track?.source === 'spotify' ? ' parked' : ''}`}>
        {/* The adapter mounts the YouTube iframe here. Nothing may overlay it (YouTube RMF). */}
        <div className="yt-host" ref={hostRef} />
        {!track && (
          <div className="empty">
            Search for a song with <b>Ctrl&nbsp;K</b>, press play,
            <br />
            and the lyrics flow in on the right.
          </div>
        )}
      </div>

      {track && !editing && (
        <div className="track-info">
          <div className="text">
            <h1 dir="auto">{query?.title || track.title}</h1>
            <div className="artist" dir="auto">
              {query?.artist || track.artist || track.channel}
            </div>
            {track.source === 'spotify' && track.album && (
              <div className="lyrics-src" dir="auto">
                {track.album} · Spotify{spotifyPath === 'B' ? ' (via the Spotify app)' : ''}
              </div>
            )}
            {record && (
              <div className="lyrics-src" dir="auto">
                {record.id === USER_LRC_ID ? 'Lyrics: your tap-to-sync' : `Lyrics: LRCLIB · ${record.artistName} — ${record.trackName}`}
                {' · '}
                <button className="link-btn" onClick={() => setPickerOpen(true)}>
                  change
                </button>
                {' · '}
                <button className="link-btn" onClick={() => usePlayer.getState().set({ tapSync: true })}>
                  sync myself
                </button>
              </div>
            )}
          </div>
          <button className="icon-btn" title="Wrong lyrics? Edit artist / title" onClick={startEdit}>
            <IconEdit />
          </button>
          <button
            className={`icon-btn${fav ? ' on' : ''}`}
            title={fav ? 'Remove from favorites' : 'Add to favorites'}
            onClick={() => void toggleFavorite().then(setFav)}
          >
            <IconHeart filled={fav} />
          </button>
        </div>
      )}

      {track && editing && (
        <form
          className="edit-form"
          onSubmit={(e) => {
            e.preventDefault()
            setEditing(false)
            void correctMatch(artist, title)
          }}
        >
          <input type="text" value={artist} onChange={(e) => setArtist(e.target.value)} placeholder="Artist" dir="auto" autoFocus />
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" dir="auto" />
          <div className="row">
            <button type="submit" className="pill-btn primary">
              Find lyrics
            </button>
            <button type="button" className="pill-btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
          <div style={{ fontSize: 12, opacity: 0.7 }}>Saved for this video, so it is right next time.</div>
        </form>
      )}

      {autoAlign && (
        <div className="banner">
          <div className="grow">
            This video is <b>{(autoAlign.offsetMs / 1000).toFixed(1)}s</b> longer than the song, so the lyrics may run
            early. Press <b>G</b> or the button the moment the singing starts.
          </div>
          <button className="pill-btn primary" onClick={syncFirstLineToNow}>
            Singing starts now
          </button>
          <button className="pill-btn" title={`Shift lyrics by the full ${(autoAlign.offsetMs / 1000).toFixed(1)}s`} onClick={() => void acceptAutoAlign()}>
            +{(autoAlign.offsetMs / 1000).toFixed(0)}s
          </button>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => void dismissAutoAlign()}>
            <IconClose />
          </button>
        </div>
      )}
    </section>
  )
}
