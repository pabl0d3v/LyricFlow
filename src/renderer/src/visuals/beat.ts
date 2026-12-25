/**
 * Beat reactivity from Windows system-audio loopback (granted by the main process via
 * getDisplayMedia; never the microphone). Analysis only: nothing is recorded, stored or played back.
 *  - level: smoothed bass energy (0–1)
 *  - pulse: 1 on an onset (bass energy jumping above its running average), decaying quickly
 * If loopback is unavailable the values stay 0 and visuals use their time-based motion.
 */
export type BeatStatus = 'off' | 'starting' | 'listening' | 'unavailable'

const BASS_HZ = 150
const ONSET_RATIO = 1.38
const ONSET_MIN = 0.12
const REFRACTORY_MS = 170
const PULSE_HALF_LIFE_MS = 110

class BeatDetector {
  level = 0
  pulse = 0
  /** Combined 0–1 value the lyric styles use for scale and glow (0 when off or reduced motion). */
  visual = 0
  status: BeatStatus = 'off'
  reason = ''
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private stream: MediaStream | null = null
  private bins: Uint8Array<ArrayBuffer> | null = null
  private avg = 0
  private lastOnset = 0
  private listeners = new Set<(s: BeatStatus) => void>()
  private gestureRetry: (() => void) | null = null

  onStatus(cb: (s: BeatStatus) => void): () => void {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }

  private setStatus(s: BeatStatus, reason = ''): void {
    this.status = s
    this.reason = reason
    for (const l of this.listeners) l(s)
  }

  async start(): Promise<void> {
    if (this.status === 'listening' || this.status === 'starting') return
    this.setStatus('starting')
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
      stream.getVideoTracks().forEach((t) => t.stop()) // only the audio is used
      if (!stream.getAudioTracks().length) throw new Error('No system audio track.')
      this.stream = stream
      this.ctx = new AudioContext()
      const src = this.ctx.createMediaStreamSource(stream)
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 2048
      this.analyser.smoothingTimeConstant = 0.55
      src.connect(this.analyser) // not connected to the speakers: no echo
      this.bins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
      this.setStatus('listening')
    } catch (e) {
      const err = e as DOMException
      // Some Chromium builds require a user gesture for getDisplayMedia: retry on the next click.
      if (err?.name === 'InvalidStateError' || err?.name === 'NotAllowedError') this.retryOnGesture()
      this.setStatus('unavailable', err?.message || String(e))
    }
  }

  private retryOnGesture(): void {
    if (this.gestureRetry) return
    this.gestureRetry = () => {
      window.removeEventListener('pointerdown', this.gestureRetry!)
      this.gestureRetry = null
      if (this.status === 'unavailable') void this.start()
    }
    window.addEventListener('pointerdown', this.gestureRetry, { once: true })
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.ctx?.close()
    this.stream = null
    this.ctx = null
    this.analyser = null
    this.level = 0
    this.pulse = 0
    this.setStatus('off')
  }

  /** Call once per frame. */
  update(dtMs: number): void {
    const a = this.analyser
    if (!a || !this.bins || !this.ctx) {
      this.pulse *= 0.8
      this.level *= 0.9
      return
    }
    a.getByteFrequencyData(this.bins)
    const binHz = this.ctx.sampleRate / a.fftSize
    const last = Math.max(1, Math.round(BASS_HZ / binHz))
    let sum = 0
    for (let i = 1; i <= last; i++) sum += this.bins[i]!
    const energy = sum / last / 255
    // Running average over ~1 s for onset detection.
    const k = Math.min(1, dtMs / 1000)
    this.avg += (energy - this.avg) * k
    this.level += (energy - this.level) * Math.min(1, dtMs / 90)
    const now = performance.now()
    if (energy > ONSET_MIN && energy > this.avg * ONSET_RATIO && now - this.lastOnset > REFRACTORY_MS) {
      this.lastOnset = now
      this.pulse = 1
    } else {
      this.pulse *= Math.pow(0.5, dtMs / PULSE_HALF_LIFE_MS)
    }
  }
}

export const beat = new BeatDetector()
