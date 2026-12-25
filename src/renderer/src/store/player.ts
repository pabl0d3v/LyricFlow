import { create } from 'zustand'
import type { LrclibRecord, SpotifyStatus, YouTubeSearchItem } from '@shared/types'
import type { TrackRef } from '../lib/db'
import type { Lyrics } from '../lib/lyrics/types'
import type { PlaybackStatus, PlayerError } from '../player/types'
import type { Timeline } from '../lib/sync/timeline'

export type LyricsStatus = 'idle' | 'loading' | 'synced' | 'plain' | 'instrumental' | 'none' | 'error'

export interface AutoAlignSuggestion {
  offsetMs: number
  videoMs: number
  trackMs: number
}

interface PlayerState {
  track: TrackRef | null
  /** artist/title used for lyrics lookup (after cleaning or manual correction) */
  query: { artist: string; title: string } | null
  status: PlaybackStatus
  error: PlayerError | null
  lyricsStatus: LyricsStatus
  lyricsMessage: string
  lyrics: Lyrics | null
  timeline: Timeline | null
  record: LrclibRecord | null
  /** Per-track offset (saved per video ID). Positive = lyrics later. */
  trackOffsetMs: number
  autoAlign: AutoAlignSuggestion | null
  /** Last YouTube results, used for "try next result". */
  lastResults: YouTubeSearchItem[]
  queue: TrackRef[]
  /** Same-origin blob URL of the current artwork (background layer). */
  artworkBlobUrl: string | null
  /** Name of the active theme ("Artwork" or a curated palette name), for diagnostics. */
  themeName: string
  spotify: SpotifyStatus
  /** 'A' = in-app Web Playback SDK, 'B' = controlling the Spotify desktop app. */
  spotifyPath: 'A' | 'B' | null
  spotifyPathReason: string
  /** Tap-to-sync mode is showing instead of the lyrics style. */
  tapSync: boolean
  /** One entry per lyric line ('' = none yet), or null when translation is off. */
  translations: string[] | null
  translating: boolean
  set(patch: Partial<PlayerState>): void
}

export const usePlayer = create<PlayerState>((set) => ({
  track: null,
  query: null,
  status: 'idle',
  error: null,
  lyricsStatus: 'idle',
  lyricsMessage: '',
  lyrics: null,
  timeline: null,
  record: null,
  trackOffsetMs: 0,
  autoAlign: null,
  lastResults: [],
  queue: [],
  artworkBlobUrl: null,
  themeName: '',
  spotify: { loggedIn: false, displayName: null },
  spotifyPath: null,
  spotifyPathReason: '',
  tapSync: false,
  translations: null,
  translating: false,
  set: (patch) => set(patch)
}))
