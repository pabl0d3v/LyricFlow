import type { PlayerAdapter, PlayerError, PlayerStateEvent, TrackInfo } from './types'
import { InterpolatedClock } from '../lib/sync/clock'

// Minimal typings for the YouTube IFrame Player API (https://developers.google.com/youtube/iframe_api_reference).
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  setVolume(v: number): void
  getCurrentTime(): number
  getDuration(): number
  getPlaybackRate(): number
  getPlayerState(): number
  loadVideoById(id: string, startSeconds?: number): void
  destroy(): void
}
interface YTNamespace {
  Player: new (
    el: HTMLElement,
    opts: {
      videoId: string
      width?: string | number
      height?: string | number
      playerVars?: Record<string, string | number>
      events?: {
        onReady?: (e: { target: YTPlayer }) => void
        onStateChange?: (e: { data: number }) => void
        onError?: (e: { data: number }) => void
        onPlaybackRateChange?: (e: { data: number }) => void
      }
    }
  ) => YTPlayer
}
declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 } as const

let apiPromise: Promise<YTNamespace> | null = null
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  apiPromise ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT as YTNamespace)
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    s.async = true
    s.onerror = () => {
      apiPromise = null
      reject(new Error('Could not load the YouTube player. Check your internet connection.'))
    }
    document.head.appendChild(s)
  })
  return apiPromise
}

function mapError(code: number): PlayerError {
  switch (code) {
    case 101:
    case 150:
      return { code: 'embed-blocked', message: 'The owner of this video does not allow playback in other apps.' }
    case 100:
      return { code: 'not-found', message: 'This video was removed or is private.' }
    case 153:
      return { code: 'no-referer', message: 'YouTube refused the embed (missing client identification). Restart the app.' }
    case 2:
      return { code: 'invalid', message: 'Invalid video.' }
    default:
      return { code: 'playback', message: `YouTube could not play this video (error ${code}).` }
  }
}

const POLL_MS = 100

export class YouTubeAdapter implements PlayerAdapter {
  readonly source = 'youtube' as const
  private player: YTPlayer | null = null
  private ready: Promise<YTPlayer> | null = null
  private readonly clock = new InterpolatedClock()
  private listeners = new Set<(e: PlayerStateEvent) => void>()
  private pollTimer = 0
  private info: TrackInfo | null = null
  private durationMs = 0
  private volume = 80
  private destroyed = false
  private failed = false

  constructor(private readonly host: HTMLElement) {}

  /** Loads and autoplays a video. Reuses the iframe between tracks. */
  async load(videoId: string, info: TrackInfo, startMs = 0): Promise<void> {
    this.info = info
    this.failed = false
    this.durationMs = info.durationMs
    this.clock.set(startMs, false)
    this.emit({ status: 'loading' })
    if (this.player) {
      this.player.loadVideoById(videoId, startMs / 1000)
      return
    }
    const YT = await loadApi()
    if (this.destroyed) return
    const mount = document.createElement('div')
    this.host.replaceChildren(mount)
    this.ready = new Promise<YTPlayer>((resolve) => {
      new YT.Player(mount, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          enablejsapi: 1,
          origin: window.location.origin,
          autoplay: 1,
          playsinline: 1,
          rel: 0,
          iv_load_policy: 3,
          start: Math.floor(startMs / 1000)
        },
        events: {
          onReady: (e) => {
            this.player = e.target
            e.target.setVolume(this.volume)
            e.target.playVideo()
            resolve(e.target)
          },
          onStateChange: (e) => this.handleState(e.data),
          onError: (e) => {
            // Freeze the clock at 0: a failed video must not keep "playing" lyrics.
            this.failed = true
            this.clock.set(0, false)
            if (import.meta.env.DEV) console.warn(`[youtube] onError code ${e.data}`)
            this.emit({ status: 'error', error: mapError(e.data) })
          },
          onPlaybackRateChange: (e) => this.clock.setRate(e.data)
        }
      })
    })
    await this.ready
    this.startPolling()
  }

  private handleState(state: number): void {
    if (this.failed) return
    const p = this.player
    const t = p ? p.getCurrentTime() * 1000 : this.clock.now()
    const d = p?.getDuration() ?? 0
    if (d > 0) this.durationMs = d * 1000
    switch (state) {
      case YT_STATE.PLAYING:
        this.clock.set(t, true)
        this.emit({ status: 'playing' })
        break
      case YT_STATE.PAUSED:
        this.clock.set(t, false)
        this.emit({ status: 'paused' })
        break
      case YT_STATE.BUFFERING:
        this.clock.set(t, false)
        this.emit({ status: 'buffering' })
        break
      case YT_STATE.ENDED:
        this.clock.set(this.durationMs, false)
        this.emit({ status: 'ended' })
        break
      default:
        break
    }
  }

  private startPolling(): void {
    window.clearInterval(this.pollTimer)
    this.pollTimer = window.setInterval(() => {
      const p = this.player
      if (!p || this.failed) return
      if (p.getPlayerState() === YT_STATE.PLAYING) this.clock.sample(p.getCurrentTime() * 1000)
      const d = p.getDuration()
      if (d > 0) this.durationMs = d * 1000
    }, POLL_MS)
  }

  private emit(e: PlayerStateEvent): void {
    for (const l of this.listeners) l(e)
  }

  play(): void {
    this.player?.playVideo()
  }

  pause(): void {
    this.player?.pauseVideo()
  }

  seek(ms: number): void {
    const target = Math.max(0, Math.min(ms, this.durationMs || ms))
    this.clock.set(target, this.clock.isPlaying())
    this.player?.seekTo(target / 1000, true)
  }

  setVolume(v: number): void {
    this.volume = v
    this.player?.setVolume(v)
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
    this.destroyed = true
    window.clearInterval(this.pollTimer)
    this.player?.destroy()
    this.player = null
    this.listeners.clear()
    this.host.replaceChildren()
  }
}
