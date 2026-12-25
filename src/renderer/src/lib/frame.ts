import { lyricTimeMs, getAdapter } from '../player/controller'

/** One shared requestAnimationFrame loop for everything that animates with the song. */
type FrameFn = (lyricMs: number, dtMs: number, playerMs: number) => void

const subs = new Set<FrameFn>()
let raf = 0
let last = 0

// Rolling FPS measurement (shown with Ctrl+Shift+P).
let frames = 0
let fpsWindowStart = 0
export let currentFps = 0

// The last ~10 s of frame times: averages hide stutter, so slow frames are tracked too.
const times = new Float32Array(600)
let timeIndex = 0
let timeCount = 0

export function frameStats(): { p50: number; p95: number; p99: number; slowPct: number } {
  const a = Array.from(times.subarray(0, timeCount)).sort((x, y) => x - y)
  const at = (q: number): number => Math.round((a[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0) * 10) / 10
  const slow = a.filter((v) => v > 25).length
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), slowPct: a.length ? Math.round((slow / a.length) * 1000) / 10 : 0 }
}

function tick(now: number): void {
  const raw = last ? now - last : 16.7
  const dt = Math.min(100, raw)
  last = now
  times[timeIndex] = raw
  timeIndex = (timeIndex + 1) % times.length
  timeCount = Math.min(times.length, timeCount + 1)
  frames++
  if (now - fpsWindowStart >= 500) {
    currentFps = Math.round((frames * 1000) / (now - fpsWindowStart))
    frames = 0
    fpsWindowStart = now
  }
  const playerMs = getAdapter()?.getCurrentTimeMs() ?? 0
  const t = lyricTimeMs()
  for (const fn of subs) fn(t, dt, playerMs)
  raf = requestAnimationFrame(tick)
}

export function onFrame(fn: FrameFn): () => void {
  subs.add(fn)
  if (!raf) {
    last = 0
    fpsWindowStart = performance.now()
    raf = requestAnimationFrame(tick)
  }
  return () => {
    subs.delete(fn)
    if (!subs.size) {
      cancelAnimationFrame(raf)
      raf = 0
    }
  }
}
