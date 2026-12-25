import { useEffect, useRef, useState } from 'react'
import type { Source, SpotifyTrack, YouTubeSearchItem } from '@shared/types'
import { db, SEARCH_TTL_MS } from '../lib/db'
import {
  activateSpotifyAudio,
  enqueue,
  playSpotifyResult,
  playYouTubeResult,
  spotifyLogin,
  spTrackRef,
  ytTrackRef
} from '../player/controller'
import { usePlayer } from '../store/player'
import logoUrl from '../assets/logo.png'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { formatTime } from './format'
import { IconQueueAdd, IconSearch } from './icons'

type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'results'; items: YouTubeSearchItem[]; cached: boolean }
  | { kind: 'spotify'; items: SpotifyTrack[] }
  | { kind: 'spotify-login' }
  | { kind: 'error'; message: string; code?: string }

export function TopBar(): React.JSX.Element {
  const defaultSource = useSettings((s) => s.settings.defaultSource)
  const loaded = useSettings((s) => s.loaded)
  const focusTick = useUi((s) => s.searchFocusTick)
  const openSettings = useUi((s) => s.openSettings)
  const [source, setSource] = useState<Source>('youtube')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<SearchState>({ kind: 'idle' })
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const lastQuery = useRef('')

  useEffect(() => {
    if (loaded) setSource(defaultSource)
  }, [loaded, defaultSource])

  useEffect(() => {
    if (focusTick) {
      inputRef.current?.focus()
      inputRef.current?.select()
      setOpen(true)
    }
  }, [focusTick])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [])

  async function runSearch(): Promise<void> {
    const query = q.trim()
    if (!query) return
    lastQuery.current = query
    setOpen(true)
    setSelected(0)
    if (source === 'spotify') {
      if (!usePlayer.getState().spotify.loggedIn) {
        setState({ kind: 'spotify-login' })
        return
      }
      setState({ kind: 'loading' })
      const r = await window.lyricflow.spotifySearch(query)
      setState(r.ok ? { kind: 'spotify', items: r.data } : { kind: 'error', message: r.message, code: r.code })
      return
    }
    const key = `yt:${query.toLowerCase()}`
    const cached = await db.searchCache.get(key)
    if (cached && Date.now() - cached.savedAt < SEARCH_TTL_MS) {
      setState({ kind: 'results', items: cached.items, cached: true })
      return
    }
    if (!navigator.onLine) {
      setState({ kind: 'error', message: "You're offline. Connect to the internet to search." })
      return
    }
    setState({ kind: 'loading' })
    const res = await window.lyricflow.youtubeSearch(query)
    if (!res.ok) {
      setState({ kind: 'error', message: res.message, code: res.code })
      return
    }
    await db.searchCache.put({ key, items: res.data, savedAt: Date.now() })
    setState({ kind: 'results', items: res.data, cached: false })
  }

  function choose(item: YouTubeSearchItem, items: YouTubeSearchItem[]): void {
    setOpen(false)
    inputRef.current?.blur()
    void playYouTubeResult(item, items)
  }

  function chooseSpotify(t: SpotifyTrack): void {
    activateSpotifyAudio() // synchronously inside the click/keypress
    setOpen(false)
    inputRef.current?.blur()
    void playSpotifyResult(t)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Escape') {
      setOpen(false)
      inputRef.current?.blur()
      return
    }
    if ((state.kind === 'results' || state.kind === 'spotify') && open && state.items.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setSelected((s) => Math.min(state.items.length - 1, s + 1))
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setSelected((s) => Math.max(0, s - 1))
        return
      }
      if (e.key === 'Enter' && q.trim() === lastQuery.current) {
        e.preventDefault()
        if (state.kind === 'results') choose(state.items[selected]!, state.items)
        else chooseSpotify(state.items[selected]!)
        return
      }
    }
    if (e.key === 'Enter') void runSearch()
  }

  return (
    <header className="topbar">
      <div className="brand">
        <img className="logo" src={logoUrl} alt="" />
        LyricFlow
      </div>
      <div className="search" ref={wrapRef}>
        <div className="segmented" role="tablist" aria-label="Source">
          <button className={source === 'youtube' ? 'active' : ''} onClick={() => setSource('youtube')}>
            YouTube
          </button>
          <button className={source === 'spotify' ? 'active' : ''} onClick={() => setSource('spotify')}>
            Spotify
          </button>
        </div>
        <input
          ref={inputRef}
          type="search"
          placeholder={source === 'youtube' ? 'Search YouTube — e.g. Amr Diab Tamally Maak' : 'Search Spotify'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => state.kind !== 'idle' && setOpen(true)}
          spellCheck={false}
        />
        <span className="kbd">Ctrl K</span>
        <button className="icon-btn" onClick={() => void runSearch()} aria-label="Search">
          <IconSearch />
        </button>

        {open && state.kind !== 'idle' && (
          <div className="results">
            {state.kind === 'loading' && <div className="note">Searching…</div>}
            {state.kind === 'error' && (
              <div className="note">
                {state.message}
                {(state.code === 'no-key' || state.code === 'bad-key') && (
                  <div>
                    <button className="pill-btn primary" onClick={() => openSettings('api')}>
                      Open Settings
                    </button>
                  </div>
                )}
              </div>
            )}
            {state.kind === 'results' && state.items.length === 0 && <div className="note">No embeddable videos found.</div>}
            {state.kind === 'spotify-login' && (
              <div className="note">
                Log in to Spotify to search and play your music.
                <div>
                  <button className="pill-btn primary" onClick={() => void spotifyLogin().then(() => void runSearch())}>
                    Log in with Spotify
                  </button>
                </div>
              </div>
            )}
            {state.kind === 'spotify' && state.items.length === 0 && <div className="note">No tracks found.</div>}
            {state.kind === 'spotify' &&
              state.items.map((t, i) => (
                <div
                  key={t.id}
                  className={`result square${i === selected ? ' selected' : ''}`}
                  onClick={() => chooseSpotify(t)}
                  onMouseEnter={() => setSelected(i)}
                  role="button"
                >
                  <div className="thumb">
                    <img src={t.artworkUrl} alt="" loading="lazy" />
                  </div>
                  <div className="meta">
                    <div className="title" dir="auto">
                      {t.title}
                    </div>
                    <div className="sub" dir="auto">
                      {t.artists} · {t.album} · {formatTime(t.durationMs)}
                    </div>
                  </div>
                  <button
                    className="icon-btn"
                    title="Add to queue"
                    onClick={(e) => {
                      e.stopPropagation()
                      enqueue(spTrackRef(t))
                    }}
                  >
                    <IconQueueAdd />
                  </button>
                </div>
              ))}
            {state.kind === 'results' &&
              state.items.map((item, i) => (
                <div
                  key={item.videoId}
                  className={`result${i === selected ? ' selected' : ''}`}
                  onClick={() => choose(item, state.items)}
                  onMouseEnter={() => setSelected(i)}
                  role="button"
                >
                  <div className="thumb">
                    <img src={item.thumbnailUrl} alt="" loading="lazy" />
                    <span className="dur">{formatTime(item.durationMs)}</span>
                  </div>
                  <div className="meta">
                    <div className="title" dir="auto">
                      {item.title}
                    </div>
                    <div className="sub" dir="auto">
                      {item.channelTitle}
                    </div>
                  </div>
                  <button
                    className="icon-btn"
                    title="Add to queue"
                    onClick={(e) => {
                      e.stopPropagation()
                      enqueue(ytTrackRef(item))
                    }}
                  >
                    <IconQueueAdd />
                  </button>
                </div>
              ))}
          </div>
        )}
      </div>
    </header>
  )
}
