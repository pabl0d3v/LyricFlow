// Types shared by the main process, preload and renderer.

export type Source = 'youtube' | 'spotify'
export type LyricStyle = 'flow' | 'kinetic' | 'spotlight' | 'karaoke'
export type Intensity = 'subtle' | 'normal' | 'wild'
export type FontChoice = 'manrope' | 'plex-arabic'
import type { TranslateTarget } from './languages'
export type { TranslateTarget }

export interface Settings {
  defaultSource: Source
  defaultStyle: LyricStyle
  beatReactive: boolean
  font: FontChoice
  fontScale: number // 0.8 – 1.5
  lineSpacing: number // 0.8 – 1.6
  blurAmount: number // 0 – 1
  intensity: Intensity
  reduceMotion: boolean
  /** Blurred, slowly zooming artwork over the animated background. */
  artworkLayer: boolean
  /** Lyrics island at the top of the screen while LyricFlow is in the background. */
  islandEnabled: boolean
  /** Song colours from the artwork, or the green–cyan LyricFlow look for everything. */
  colorMode: 'song' | 'brand'
  /** Show a translation under the lyrics (app and island). */
  translate: boolean
  /** auto = Arabic songs → English, everything else → Arabic. */
  translateTo: 'auto' | TranslateTarget
  globalOffsetMs: number
  showPlayer: boolean
  volume: number // 0 – 100
}

export const DEFAULT_SETTINGS: Settings = {
  defaultSource: 'youtube',
  defaultStyle: 'flow',
  beatReactive: true,
  font: 'manrope',
  fontScale: 1,
  lineSpacing: 1,
  blurAmount: 0.6,
  intensity: 'normal',
  reduceMotion: false,
  artworkLayer: true,
  islandEnabled: true,
  colorMode: 'song',
  translate: false,
  translateTo: 'auto',
  globalOffsetMs: 0,
  showPlayer: true,
  volume: 80
}

export type KeySource = 'settings' | 'env' | 'none'

export interface AppConfig {
  spotifyClientId: string
  spotifyRedirectUri: string
  youtubeKeySource: KeySource
  googleTranslateKey: boolean
  envFilePath: string | null
  secureStorageAvailable: boolean
  appVersion: string
}

export interface YouTubeSearchItem {
  videoId: string
  title: string
  channelTitle: string
  durationMs: number
  thumbnailUrl: string
  /** Highest-resolution thumbnail we know of (used for colours in M3). */
  thumbnailHiResUrl: string
  embeddable: boolean
}

/**
 * What the lyrics island shows. Sent on changes and ~4×/s as a clock anchor; the island
 * interpolates time itself and animates the fill at 60 fps.
 */
export interface IslandState {
  hasTrack: boolean
  playing: boolean
  /** Player time at `wall` (epoch ms, high resolution); lyric time = player time − offsetMs. */
  anchor: { playerMs: number; offsetMs: number; wall: number }
  durationMs: number
  /** Current line (word times in lyric ms), or null before the first line / between songs. */
  line: { key: number; rtl: boolean; words: { text: string; startMs: number; endMs: number }[] } | null
  /** Instrumental break in progress (lyric ms), or null. */
  brk: { startMs: number; endMs: number } | null
  theme: { active: string; inactive: string; accent: string; bg: string }
  artworkUrl: string
  title: string
  /** Translation is switched on / still loading / text for the current line ('' = none). */
  translate: boolean
  translating: boolean
  translation: string
}

/** Island → main window commands. */
export type IslandCommand = 'toggle' | 'focus' | 'prev' | 'next' | 'translate' | 'close' | `seek:${number}`

export type ApiErrorCode = 'no-key' | 'quota' | 'offline' | 'bad-key' | 'http' | 'not-found' | 'rate-limited'

export type ApiResult<T> = { ok: true; data: T } | { ok: false; code: ApiErrorCode; message: string }

export interface SpotifyTrack {
  id: string
  uri: string
  title: string
  artists: string
  album: string
  durationMs: number
  artworkUrl: string // ~300 px
  artworkHiResUrl: string // ~640 px
}

export interface SpotifyStatus {
  loggedIn: boolean
  displayName: string | null
}

/** GET /v1/me/player, reduced to what the sync engine needs. */
export interface SpotifyPlayback {
  deviceId: string | null
  deviceName: string | null
  isPlaying: boolean
  progressMs: number
  trackId: string | null
  durationMs: number
}

export interface SpotifyDevice {
  id: string
  name: string
  type: string
  isActive: boolean
}

export interface LrclibRecord {
  id: number
  trackName: string
  artistName: string
  albumName: string | null
  duration: number // seconds
  instrumental: boolean
  plainLyrics: string | null
  syncedLyrics: string | null
}

export interface LrclibQuery {
  trackName: string
  artistName: string
  albumName?: string
  durationSec?: number
}
