import type { PlayerAdapter, PlayerError, PlayerStateEvent, TrackInfo } from './types'
import { InterpolatedClock } from '../lib/sync/clock'

/**
 * Spotify playback.
 *  Path A (preferred): Web Playback SDK inside the app (castLabs Electron + Widevine). The app is
 *    a Spotify Connect device ("LyricFlow"); we start tracks on it with PUT /me/player/play?device_id.
 *  Path B (fallback): control the user's running Spotify app via the Web API and poll
 *    GET /me/player for progress; the local clock interpolates between polls and re-syncs on
 *    drift > 150 ms (InterpolatedClock.HARD_RESYNC_MS).
 * Docs checked 2026-11-27 (SDK reference, Web API player endpoints).
 */

// Minimal Web Playback SDK typings (https://developer.spotify.com/documentation/web-playback-sdk/reference).
interface SdkState {
  paused: boolean
  position: number
  duration?: number
  timestamp?: number
  track_window: { current_track: { id: string; uri: string; name: string; duration_ms?: number } | null }
}
interface SdkPlayer {
  connect(): Promise<boolean>
  disconnect(): void
  addListener(ev: string, cb: (arg: never) => void): boolean
  getCurrentState(): Promise<SdkState | null>
  pause(): Promise<void>
  resume(): Promise<void>
  seek(ms: number): Promise<void>
  setVolume(v: number): Promise<void>
  activateElement(): Promise<void>
}
declare global {
  interface Window {
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => SdkPlayer }
    onSpotifyWebPlaybackSDKReady?: () => void
  }
}

export type SpotifyPath = 'A' | 'B'

let sdkPromise: Promise<void> | null = null
function loadSdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve()
  sdkPromise ??= new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = () => resolve()
    const s = document.createElement('script')
    s.src = 'https://sdk.scdn.co/spotify-player.js'
    s.async = true
    s.onerror = () => {
      sdkPromise = null
      reject(new Error('Could not load the Spotify player.'))
    }
    document.head.appendChild(s)
  })
  return sdkPromise
}

const POLL_A_MS = 250
const POLL_B_MS = 1000

export class SpotifyAdapter implements PlayerAdapter {
  readonly source = 'spotify' as const
  path: SpotifyPath = 'A'
  /** Why Path A was abandoned (shown in Settings). */
  pathReason = ''
  private sdk: SdkPlayer | null = null
  private deviceId: string | null = null
  private deviceReady: Promise<string | null> | null = null
  private readonly clock = new InterpolatedClock()
  private listeners = new Set<(e: PlayerStateEvent) => void>()
  private pollTimer = 0
  private info: TrackInfo | null = null
  private trackId: string | null = null
  private durationMs = 0
  private volume = 0.8
  private lastStatus: PlayerStateEvent['status'] = 'idle'
  private onPathChange: (p: SpotifyPath, reason: string) => void

  constructor(onPathChange: (p: SpotifyPath, reason: string) => void) {
    this.onPathChange = onPathChange
  }

  /** Connects the in-app device early (at startup / after login) so the first click plays at once. */
  prepare(): void {
    void this.ensureDevice()
  }

  /** Must run inside a user click: browsers only allow audible playback after a gesture. */
  activate(): void {
    void this.sdk?.activateElement().catch(() => undefined)
  }

  private fallbackToB(reason: string): void {
    if (this.path === 'B') return
    this.path = 'B'
    this.pathReason = reason
    console.warn(`[spotify] Path B: ${reason}`)
    this.sdk?.disconnect()
    this.sdk = null
    this.deviceId = null
    this.onPathChange('B', reason)
  }

  /** Connects the SDK device once; resolves to its device id, or null after falling back to Path B. */
  private ensureDevice(): Promise<string | null> {
    if (this.path === 'B') return Promise.resolve(null)
    this.deviceReady ??= (async () => {
      try {
        const widevine = await window.lyricflow.widevineStatus()
        if (widevine.state !== 'ready') throw new Error(`Widevine is not available (${widevine.state}).`)
        await loadSdk()
        const Player = window.Spotify!.Player
        const player = new Player({
          name: 'LyricFlow',
          volume: this.volume,
          getOAuthToken: (cb) => void window.lyricflow.spotifyToken().then(cb)
        })
        this.sdk = player
        const id = await new Promise<string>((resolve, reject) => {
          const fail = (kind: string) => (e: { message: string }) => reject(new Error(`${kind}: ${e.message}`))
          player.addListener('ready', ((e: { device_id: string }) => resolve(e.device_id)) as (a: never) => void)
          player.addListener('initialization_error', fail('initialization_error') as (a: never) => void)
          player.addListener('authentication_error', fail('authentication_error') as (a: never) => void)
          player.addListener('account_error', fail('account_error') as (a: never) => void)
          setTimeout(() => reject(new Error('The Spotify player did not become ready within 15 s.')), 15_000)
          void player.connect().then((ok) => {
            if (!ok) reject(new Error('connect() returned false'))
          })
        })
        player.addListener('player_state_changed', ((s: SdkState | null) => this.onSdkState(s)) as (a: never) => void)
        player.addListener('playback_error', ((e: { message: string }) => {
          // DRM / licence failures show up here: switch to controlling the Spotify app.
          this.fallbackToB(`playback_error: ${e.message}`)
          if (this.trackId) void this.playOnB(this.trackId, this.clock.now())
        }) as (a: never) => void)
        player.addListener('autoplay_failed', (() =>
          this.emit({ status: 'paused', error: { code: 'playback', message: 'Press play to start (autoplay was blocked).' } })) as (
          a: never
        ) => void)
        this.deviceId = id
        return id
      } catch (e) {
        this.fallbackToB((e as Error).message)
        return null
      }
    })()
    return this.deviceReady
  }

  private onSdkState(s: SdkState | null): void {
    if (!s) return
    const cur = s.track_window.current_track
    if (cur?.duration_ms) this.durationMs = cur.duration_ms
    else if (s.duration) this.durationMs = s.duration
    // A single-track play stops at the end: paused at 0 right after being near the end → ended.
    const wasNearEnd = this.durationMs > 0 && this.clock.now() > this.durationMs - 2500
    if (s.paused && s.position === 0 && wasNearEnd) {
      this.clock.set(this.durationMs, false)
      this.emitStatus('ended')
      return
    }
    this.clock.set(s.position, !s.paused)
    this.emitStatus(s.paused ? 'paused' : 'playing')
  }

  async load(track: { id: string; uri: string }, info: TrackInfo, startMs = 0): Promise<void> {
    this.info = info
    this.trackId = track.id
    this.durationMs = info.durationMs
    this.clock.set(startMs, false)
    this.emit({ status: 'loading' })
    const deviceId = await this.ensureDevice()
    if (deviceId) {
      const r = await window.lyricflow.spotifyPlay({ deviceId, uri: track.uri, positionMs: startMs })
      if (!r.ok) {
        // e.g. 403/404 for the SDK device: try the Spotify app instead.
        this.fallbackToB(r.message)
        await this.playOnB(track.id, startMs)
        return
      }
      this.startPolling()
      return
    }
    await this.playOnB(track.id, startMs)
  }

  private async playOnB(trackId: string, startMs: number): Promise<void> {
    const devices = await window.lyricflow.spotifyDevices()
    if (!devices.ok) return this.fail({ code: 'playback', message: devices.message })
    const target = devices.data.find((d) => d.isActive) ?? devices.data.find((d) => d.type === 'Computer') ?? devices.data[0]
    if (!target)
      return this.fail({
        code: 'playback',
        message: 'In-app Spotify playback is unavailable and no Spotify app is open. Open Spotify on this PC, then try again.'
      })
    const r = await window.lyricflow.spotifyPlay({ deviceId: target.id, uri: `spotify:track:${trackId}`, positionMs: startMs })
    if (!r.ok) return this.fail({ code: 'playback', message: r.message })
    this.deviceId = target.id
    this.startPolling()
  }

  private fail(error: PlayerError): void {
    this.clock.set(0, false)
    this.emit({ status: 'error', error })
  }

  private startPolling(): void {
    window.clearInterval(this.pollTimer)
    if (this.path === 'A') {
      this.pollTimer = window.setInterval(() => {
        void this.sdk?.getCurrentState().then((s) => {
          if (!s) return
          let pos = s.position
          // If the SDK reports when that position was measured, project it to now.
          if (!s.paused && s.timestamp) pos += Math.max(0, Date.now() - s.timestamp)
          if (!s.paused) this.clock.sample(pos)
        })
      }, POLL_A_MS)
    } else {
      this.pollTimer = window.setInterval(() => void this.pollB(), POLL_B_MS)
    }
  }

  private async pollB(): Promise<void> {
    const sent = performance.now()
    const r = await window.lyricflow.spotifyPlayback()
    if (!r.ok || !r.data) return
    const rtt = performance.now() - sent
    const p = r.data
    if (p.durationMs) this.durationMs = p.durationMs
    if (p.trackId && this.trackId && p.trackId !== this.trackId) {
      this.emitStatus('ended') // the Spotify app moved on (next track / user action)
      return
    }
    const pos = p.progressMs + (p.isPlaying ? rtt / 2 : 0)
    if (p.isPlaying !== this.clock.isPlaying()) this.clock.set(pos, p.isPlaying)
    else this.clock.sample(pos)
    this.emitStatus(p.isPlaying ? 'playing' : 'paused')
  }

  private emitStatus(status: PlayerStateEvent['status']): void {
    if (status === this.lastStatus) return
    this.lastStatus = status
    this.emit({ status })
  }

  private emit(e: PlayerStateEvent): void {
    this.lastStatus = e.status
    for (const l of this.listeners) l(e)
  }

  play(): void {
    if (this.path === 'A' && this.sdk) void this.sdk.resume()
    else {
      this.clock.setPlaying(true)
      void window.lyricflow.spotifyPlay({ deviceId: this.deviceId ?? undefined })
    }
  }

  pause(): void {
    if (this.path === 'A' && this.sdk) void this.sdk.pause()
    else {
      this.clock.setPlaying(false)
      void window.lyricflow.spotifyPause(this.deviceId ?? undefined)
    }
  }

  seek(ms: number): void {
    const target = Math.max(0, Math.min(ms, this.durationMs || ms))
    this.clock.set(target, this.clock.isPlaying())
    if (this.path === 'A' && this.sdk) void this.sdk.seek(target)
    else void window.lyricflow.spotifySeek(target, this.deviceId ?? undefined)
  }

  setVolume(v: number): void {
    this.volume = v / 100
    // Path B: the Spotify app keeps its own volume.
    if (this.path === 'A') void this.sdk?.setVolume(this.volume)
  }

  getCurrentTimeMs(): number {
    return this.clock.now()
  }

  getDurationMs(): number {
    return this.durationMs
  }

  getTrackInfo(): TrackInfo | null {
    return this.info ? { ...this.info, durationMs: this.durationMs || this.info.durationMs } : null
  }

  onStateChange(cb: (e: PlayerStateEvent) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  destroy(): void {
    window.clearInterval(this.pollTimer)
    this.sdk?.disconnect()
    this.listeners.clear()
  }
}
