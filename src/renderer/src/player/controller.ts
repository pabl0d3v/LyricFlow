import type { SpotifyTrack, YouTubeSearchItem } from '@shared/types'
import { SpotifyAdapter } from './spotifyAdapter'
import { db, getKv, setKv, type TrackRef } from '../lib/db'
import { cleanYouTubeTitle } from '../lib/lyrics/titleCleaner'
import { findLyrics, rememberChoice } from '../lib/lyrics/lyricsService'
import type { LrclibRecord } from '@shared/types'
import { Timeline } from '../lib/sync/timeline'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { applyTheme, BRAND, curatedThemeFor } from '../visuals/theme'
import { artworkCandidates, themeFromArtwork } from '../visuals/artwork'
import { YouTubeAdapter } from './youtubeAdapter'
import type { PlayerAdapter } from './types'

/**
 * Orchestrates adapters, lyrics lookup, offsets, queue and history.
 * UI components call these functions; per-frame code reads lyricTimeMs().
 */
let youtube: YouTubeAdapter | null = null
let spotify: SpotifyAdapter | null = null
let youtubeHost: HTMLElement | null = null
let current: PlayerAdapter | null = null
let loadToken = 0

export function attachYouTubeHost(el: HTMLElement | null): void {
  youtubeHost = el
}

export function getAdapter(): PlayerAdapter | null {
  return current
}

/** Total lyric offset; positive = lyrics later. */
export function totalOffsetMs(): number {
  return usePlayer.getState().trackOffsetMs + useSettings.getState().settings.globalOffsetMs
}

/** The single clock every renderer uses: player time minus offsets. */
export function lyricTimeMs(): number {
  return current ? current.getCurrentTimeMs() - totalOffsetMs() : 0
}

export function ytTrackRef(item: YouTubeSearchItem): TrackRef {
  const cleaned = cleanYouTubeTitle(item.title, item.channelTitle)
  return {
    key: `youtube:${item.videoId}`,
    source: 'youtube',
    trackId: item.videoId,
    title: cleaned.title,
    artist: cleaned.artist,
    rawTitle: item.title,
    channel: item.channelTitle,
    artworkUrl: item.thumbnailUrl,
    artworkHiResUrl: item.thumbnailHiResUrl,
    durationMs: item.durationMs
  }
}

function ensureYouTube(): YouTubeAdapter {
  if (youtube) return youtube
  if (!youtubeHost) throw new Error('Player panel is not mounted yet.')
  youtube = new YouTubeAdapter(youtubeHost)
  youtube.setVolume(useSettings.getState().settings.volume)
  youtube.onStateChange((e) => {
    if (current !== youtube) return
    usePlayer.getState().set({ status: e.status, error: e.error ?? null })
    if (e.status === 'ended') void next()
    if (e.error) {
      const { lastResults, track } = usePlayer.getState()
      const idx = lastResults.findIndex((r) => r.videoId === track?.trackId)
      const hasNext = idx >= 0 && idx < lastResults.length - 1
      useUi.getState().toast(
        {
          kind: 'error',
          message: e.error.message,
          action: hasNext && e.error.code === 'embed-blocked' ? { label: 'Try next result', run: () => void tryNextResult() } : undefined
        },
        12000
      )
    }
  })
  return youtube
}

// ── Spotify ────────────────────────────────────────────────────────────────

export function spTrackRef(t: SpotifyTrack): TrackRef {
  return {
    key: `spotify:${t.id}`,
    source: 'spotify',
    trackId: t.id,
    title: t.title,
    artist: t.artists.split(', ')[0] ?? t.artists,
    rawTitle: t.title,
    channel: t.artists,
    artworkUrl: t.artworkUrl,
    artworkHiResUrl: t.artworkHiResUrl,
    durationMs: t.durationMs,
    album: t.album
  }
}

function ensureSpotify(): SpotifyAdapter {
  if (spotify) return spotify
  spotify = new SpotifyAdapter((path, reason) => {
    usePlayer.getState().set({ spotifyPath: path, spotifyPathReason: reason })
    if (path === 'B')
      useUi.getState().toast(
        { kind: 'info', message: 'In-app Spotify playback is unavailable, so LyricFlow now controls your Spotify app instead.' },
        9000
      )
  })
  usePlayer.getState().set({ spotifyPath: 'A' })
  spotify.setVolume(useSettings.getState().settings.volume)
  spotify.onStateChange((e) => {
    if (current !== spotify) return
    usePlayer.getState().set({ status: e.status, error: e.error ?? null })
    if (e.status === 'ended') void next()
    if (e.error) useUi.getState().toast({ kind: 'error', message: e.error.message }, 12000)
  })
  return spotify
}

/** Call synchronously from the click that starts a Spotify track (autoplay needs a user gesture). */
export function activateSpotifyAudio(): void {
  spotify?.activate()
}

export async function refreshSpotifyStatus(): Promise<void> {
  // Status only: the Spotify player connects when a Spotify track is actually played.
  try {
    usePlayer.getState().set({ spotify: await window.lyricflow.spotifyStatus() })
  } catch {
    // Spotify unreachable or odd response: stay "not logged in"; YouTube is unaffected.
  }
}

export async function spotifyLogin(): Promise<void> {
  const r = await window.lyricflow.spotifyLogin()
  if (r.ok) {
    usePlayer.getState().set({ spotify: r.data })
    ensureSpotify().prepare()
    useUi.getState().toast({ kind: 'info', message: `Logged in to Spotify${r.data.displayName ? ` as ${r.data.displayName}` : ''}.` }, 4000)
  } else if (!r.message.startsWith('replaced by')) {
    useUi.getState().toast({ kind: 'error', message: `Spotify login failed: ${r.message}` }, 10000)
  }
}

export async function spotifyLogout(): Promise<void> {
  usePlayer.getState().set({ spotify: await window.lyricflow.spotifyLogout() })
}

export async function playSpotifyResult(t: SpotifyTrack): Promise<void> {
  await playTrack(spTrackRef(t))
}

export async function tryNextResult(): Promise<void> {
  const { lastResults, track } = usePlayer.getState()
  const idx = lastResults.findIndex((r) => r.videoId === track?.trackId)
  const nextItem = lastResults[idx + 1]
  if (nextItem) await playTrack(ytTrackRef(nextItem))
}

export async function playYouTubeResult(item: YouTubeSearchItem, results: YouTubeSearchItem[]): Promise<void> {
  usePlayer.getState().set({ lastResults: results })
  await playTrack(ytTrackRef(item))
}

export async function playTrack(track: TrackRef): Promise<void> {
  const token = ++loadToken
  const override = await db.overrides.get(track.key)
  const query = { artist: override?.artist ?? track.artist, title: override?.title ?? track.title }
  usePlayer.getState().set({
    track,
    query,
    status: 'loading',
    error: null,
    lyricsStatus: 'loading',
    lyrics: null,
    timeline: null,
    record: null,
    autoAlign: null,
    tapSync: false,
    trackOffsetMs: override?.offsetMs ?? 0
  })
  void loadArtworkTheme(token, track)

  // Only one source plays at a time.
  if (current && current.source !== track.source) current.pause()

  if (track.source === 'spotify') {
    const sp = ensureSpotify()
    current = sp
    void sp
      .load(
        { id: track.trackId, uri: `spotify:track:${track.trackId}` },
        { title: query.title, artist: query.artist, album: track.album ?? '', durationMs: track.durationMs, artworkUrl: track.artworkHiResUrl }
      )
      .catch((err: Error) => {
        usePlayer.getState().set({ status: 'error', error: { code: 'playback', message: err.message } })
        useUi.getState().toast({ kind: 'error', message: err.message })
      })
  }

  if (track.source === 'youtube') {
    const yt = ensureYouTube()
    current = yt
    void yt.load(track.trackId, {
      title: query.title,
      artist: query.artist,
      album: '',
      durationMs: track.durationMs,
      artworkUrl: track.artworkHiResUrl
    }).catch((err: Error) => {
      usePlayer.getState().set({ status: 'error', error: { code: 'playback', message: err.message } })
      useUi.getState().toast({ kind: 'error', message: err.message })
    })
  }

  void db.history.add({ ...track, playedAt: Date.now() })
  await loadLyrics(token, false)
}

/** Colours from the artwork; a curated palette if the artwork fails or is greyscale. */
async function loadArtworkTheme(token: number, track: TrackRef): Promise<void> {
  const res = await themeFromArtwork(
    artworkCandidates(track.source, track.trackId, track.artworkHiResUrl, track.artworkUrl),
    'Artwork'
  ).catch(() => null)
  if (token !== loadToken) return
  const brand = useSettings.getState().settings.colorMode === 'brand'
  const theme = brand ? BRAND : (res?.theme ?? curatedThemeFor(track.key))
  applyTheme(theme)
  usePlayer.getState().set({ artworkBlobUrl: res?.url ?? null, themeName: theme.name })
}

/** Re-applies the colours after the "Colours" setting changes. */
export function refreshTheme(): void {
  const { track } = usePlayer.getState()
  if (track) void loadArtworkTheme(loadToken, track)
  else applyTheme(BRAND)
}

async function loadLyrics(token: number, force: boolean): Promise<void> {
  const { track, query } = usePlayer.getState()
  if (!track || !query) return
  usePlayer.getState().set({ lyricsStatus: 'loading', lyricsMessage: '' })
  // Extra title variants (e.g. the Arabic half of a bilingual YouTube title); not used after a manual fix.
  const override = await db.overrides.get(track.key)
  const alternates =
    track.source === 'youtube' && !override?.title ? cleanYouTubeTitle(track.rawTitle, track.channel).alternates : []
  const res = await findLyrics(track, query, { force, alternates, lyricsId: override?.lyricsId })
  if (token !== loadToken) return // a newer track started meanwhile
  if (res.kind === 'none' || res.kind === 'error') {
    usePlayer.getState().set({ lyricsStatus: res.kind, lyricsMessage: res.message, lyrics: null, timeline: null, record: null })
    return
  }
  usePlayer.getState().set({
    lyricsStatus: res.kind,
    lyrics: res.lyrics,
    record: res.record,
    timeline: res.kind === 'synced' ? new Timeline(res.lyrics) : null
  })
  await suggestAutoAlign()
}

/** Music videos often run longer than the audio release; offer to shift by the difference. */
async function suggestAutoAlign(): Promise<void> {
  const { track, record, trackOffsetMs } = usePlayer.getState()
  if (!track || track.source !== 'youtube' || !record?.duration || trackOffsetMs !== 0) return
  const override = await db.overrides.get(track.key)
  if (override?.autoAlign) return
  const trackMs = record.duration * 1000
  const diff = track.durationMs - trackMs
  if (diff > 2500 && diff < 180_000)
    usePlayer.getState().set({ autoAlign: { offsetMs: Math.round(diff / 50) * 50, videoMs: track.durationMs, trackMs } })
}

async function patchOverride(patch: Partial<Omit<import('../lib/db').TrackOverride, 'key'>>): Promise<void> {
  const track = usePlayer.getState().track
  if (!track) return
  const existing = (await db.overrides.get(track.key)) ?? { key: track.key }
  await db.overrides.put({ ...existing, ...patch })
}

export async function acceptAutoAlign(): Promise<void> {
  const s = usePlayer.getState().autoAlign
  if (!s) return
  usePlayer.getState().set({ trackOffsetMs: s.offsetMs, autoAlign: null })
  await patchOverride({ autoAlign: 'accepted', offsetMs: s.offsetMs })
}

/**
 * "Singing starts now" (key G): aligns the first sung line to this moment.
 * Works for any intro length, unlike the duration-difference guess.
 */
export function syncFirstLineToNow(): void {
  const { timeline } = usePlayer.getState()
  const first = timeline?.lines.find((l) => !l.isBreak)
  if (!current || !first) return
  const offset = Math.round((current.getCurrentTimeMs() - useSettings.getState().settings.globalOffsetMs - first.startMs) / 10) * 10
  nudgeOffset(offset - usePlayer.getState().trackOffsetMs)
  void patchOverride({ autoAlign: 'accepted' })
  useUi.getState().toast({ kind: 'info', message: 'Lyrics aligned to the first sung line. Fine-tune with [ and ].' }, 3500)
}

export async function dismissAutoAlign(): Promise<void> {
  usePlayer.getState().set({ autoAlign: null })
  await patchOverride({ autoAlign: 'dismissed' })
}

let offsetSaveTimer = 0
export function nudgeOffset(deltaMs: number | null): void {
  const value = deltaMs === null ? 0 : usePlayer.getState().trackOffsetMs + deltaMs
  usePlayer.getState().set({ trackOffsetMs: value, autoAlign: null })
  window.clearTimeout(offsetSaveTimer)
  offsetSaveTimer = window.setTimeout(() => void patchOverride({ offsetMs: value }), 400)
}

export async function correctMatch(artist: string, title: string): Promise<void> {
  const track = usePlayer.getState().track
  if (!track) return
  await patchOverride({ artist: artist.trim(), title: title.trim() })
  usePlayer.getState().set({ query: { artist: artist.trim(), title: title.trim() } })
  await loadLyrics(loadToken, true)
}

/** The lyrics picker: use this LRCLIB record for the current track, now and next time. */
export async function chooseLyrics(record: LrclibRecord): Promise<void> {
  const track = usePlayer.getState().track
  if (!track) return
  await rememberChoice(track, record)
  await patchOverride({ lyricsId: record.id })
  await loadLyrics(loadToken, false)
}

/** Tap-to-sync finished: save the .lrc next to the app data and show it immediately. */
export async function saveTapSync(lrc: string): Promise<void> {
  const track = usePlayer.getState().track
  if (!track) return
  const path = await window.lyricflow.lrcSave(track.key, lrc)
  // Stamps were taken in player time, so the saved file needs no extra offset.
  usePlayer.getState().set({ tapSync: false, trackOffsetMs: 0, autoAlign: null })
  await patchOverride({ offsetMs: 0, autoAlign: 'dismissed' })
  useUi.getState().toast({ kind: 'info', message: `Saved your synced lyrics (${path.split(/[\\/]/).pop()}).` }, 4000)
  await loadLyrics(loadToken, false)
}

export function retryLyrics(): void {
  void loadLyrics(loadToken, true)
}

// ── transport ──────────────────────────────────────────────────────────────

export function togglePlay(): void {
  const { status } = usePlayer.getState()
  if (!current) return
  if (status === 'playing' || status === 'buffering') current.pause()
  else current.play()
}

export function seekTo(ms: number): void {
  current?.seek(ms)
}

export function seekBy(deltaMs: number): void {
  if (current) current.seek(current.getCurrentTimeMs() + deltaMs)
}

/** Click on a lyric line: seek so that the line starts now (offset-aware). */
export function seekToLyric(lyricMs: number): void {
  current?.seek(lyricMs + totalOffsetMs())
  if (usePlayer.getState().status === 'paused') current?.play()
}

export function setVolume(v: number): void {
  useSettings.getState().update({ volume: v })
  current?.setVolume(v)
}

// ── queue / history / favorites ───────────────────────────────────────────

export async function loadQueue(): Promise<void> {
  usePlayer.getState().set({ queue: await getKv<TrackRef[]>('queue', []) })
}

function saveQueue(queue: TrackRef[]): void {
  usePlayer.getState().set({ queue })
  void setKv('queue', queue)
}

export function enqueue(track: TrackRef): void {
  saveQueue([...usePlayer.getState().queue, track])
  useUi.getState().toast({ kind: 'info', message: `Added to queue: ${track.title}` }, 2500)
}

export function removeFromQueue(index: number): void {
  saveQueue(usePlayer.getState().queue.filter((_, i) => i !== index))
}

export async function next(): Promise<void> {
  const [head, ...rest] = usePlayer.getState().queue
  if (head) {
    saveQueue(rest)
    await playTrack(head)
  }
}

export async function prev(): Promise<void> {
  if (current && current.getCurrentTimeMs() > 3000) {
    current.seek(0)
    return
  }
  const currentKey = usePlayer.getState().track?.key
  const recent = await db.history.orderBy('playedAt').reverse().limit(20).toArray()
  const previous = recent.find((h) => h.key !== currentKey)
  if (previous) await playTrack(previous)
}

export async function toggleFavorite(): Promise<boolean> {
  const track = usePlayer.getState().track
  if (!track) return false
  if (await db.favorites.get(track.key)) {
    await db.favorites.delete(track.key)
    return false
  }
  await db.favorites.put({ ...track, addedAt: Date.now() })
  return true
}
