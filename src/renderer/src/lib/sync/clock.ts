/**
 * Turns coarse, irregular time samples (YouTube getCurrentTime, Spotify progress_ms)
 * into a smooth 60 fps clock.
 *  - Between samples: extrapolate with performance.now() × playback rate.
 *  - On a fresh sample: small errors are slewed in gently (no visible jumps);
 *    errors above HARD_RESYNC_MS (seek, stall) re-anchor immediately.
 */
export const HARD_RESYNC_MS = 150 // drift threshold from the spec (re-sync on drift > 150 ms)
const SLEW = 0.2

export class InterpolatedClock {
  private anchorMediaMs = 0
  private anchorPerfMs = 0
  private playing = false
  private rate = 1
  private lastSample = Number.NaN

  constructor(private readonly nowFn: () => number = () => performance.now()) {}

  now(): number {
    if (!this.playing) return this.anchorMediaMs
    return this.anchorMediaMs + (this.nowFn() - this.anchorPerfMs) * this.rate
  }

  isPlaying(): boolean {
    return this.playing
  }

  /** Re-anchor exactly (seek, play/pause, buffering). */
  set(mediaMs: number, playing = this.playing): void {
    this.anchorMediaMs = Math.max(0, mediaMs)
    this.anchorPerfMs = this.nowFn()
    this.playing = playing
    this.lastSample = mediaMs
  }

  setPlaying(playing: boolean, mediaMs?: number): void {
    this.set(mediaMs ?? this.now(), playing)
  }

  setRate(rate: number): void {
    this.set(this.now())
    this.rate = rate > 0 ? rate : 1
  }

  /** Feed a polled sample. Repeated identical samples are ignored (the source has not updated yet). */
  sample(mediaMs: number): void {
    if (mediaMs === this.lastSample) return
    this.lastSample = mediaMs
    if (!this.playing) {
      this.set(mediaMs, false)
      return
    }
    const predicted = this.now()
    const err = mediaMs - predicted
    if (Math.abs(err) > HARD_RESYNC_MS) this.set(mediaMs, true)
    else {
      this.anchorMediaMs = predicted + err * SLEW
      this.anchorPerfMs = this.nowFn()
    }
  }
}
