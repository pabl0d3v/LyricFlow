import type { Source } from '@shared/types'

export interface TrackInfo {
  title: string
  artist: string
  album: string
  durationMs: number
  artworkUrl: string
}

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error'

export interface PlayerError {
  code: 'embed-blocked' | 'not-found' | 'no-referer' | 'playback' | 'invalid'
  message: string
}

export interface PlayerStateEvent {
  status: PlaybackStatus
  error?: PlayerError
}

/** The sync engine and UI only talk to this interface. */
export interface PlayerAdapter {
  readonly source: Source
  play(): void
  pause(): void
  seek(ms: number): void
  setVolume(volume0to100: number): void
  /** Smooth, interpolated playback time. Safe to call every frame. */
  getCurrentTimeMs(): number
  getDurationMs(): number
  getTrackInfo(): TrackInfo | null
  onStateChange(cb: (e: PlayerStateEvent) => void): () => void
  destroy(): void
}
