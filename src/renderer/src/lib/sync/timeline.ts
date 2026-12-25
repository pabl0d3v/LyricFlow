import type { LyricLine, Lyrics } from '../lyrics/types'

/** Gaps at least this long between sung lines count as instrumental breaks. */
export const BREAK_MIN_MS = 5000
/** Lines start entering this long before their timestamp, so motion lands on the beat. */
export const LOOKAHEAD_MS = 200

export interface BreakSpan {
  startMs: number
  endMs: number
  /** Index of the line that follows the break (-1 = end of song). */
  beforeLine: number
}

export interface SyncState {
  /** Line being sung (-1 before the first line). */
  lineIndex: number
  /** Line the layout should centre on (lookahead applied). */
  focusIndex: number
  lineProgress: number
  wordIndex: number
  wordProgress: number
  inBreak: BreakSpan | null
  breakProgress: number
}

/** Last index i with starts[i] <= t, or -1. */
export function upperIndex(starts: ArrayLike<number>, t: number): number {
  let lo = 0
  let hi = starts.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid]! <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Everything precomputed once per lyrics load; `at(t)` is allocation-light and O(log n). */
export class Timeline {
  readonly lines: LyricLine[]
  readonly breaks: BreakSpan[]
  private readonly starts: Float64Array
  private readonly wordStarts: Float64Array[]
  private readonly breakStarts: Float64Array

  constructor(lyrics: Lyrics) {
    this.lines = lyrics.lines
    this.starts = Float64Array.from(this.lines.map((l) => l.startMs))
    this.wordStarts = this.lines.map((l) => Float64Array.from(l.words.map((w) => w.startMs)))
    const breaks: BreakSpan[] = []
    const firstSung = this.lines.findIndex((l) => !l.isBreak)
    if (firstSung >= 0 && this.lines[firstSung]!.startMs >= BREAK_MIN_MS * 0.6)
      breaks.push({ startMs: 0, endMs: this.lines[firstSung]!.startMs, beforeLine: firstSung })
    for (let i = 0; i < this.lines.length; i++) {
      const l = this.lines[i]!
      const next = this.lines[i + 1]
      if (!next) break
      if (l.isBreak) breaks.push({ startMs: l.startMs, endMs: next.startMs, beforeLine: i + 1 })
      else if (next.startMs - l.endMs >= BREAK_MIN_MS && !next.isBreak)
        breaks.push({ startMs: l.endMs, endMs: next.startMs, beforeLine: i + 1 })
    }
    this.breaks = breaks
    this.breakStarts = Float64Array.from(breaks.map((b) => b.startMs))
  }

  at(t: number, out: SyncState = emptyState()): SyncState {
    const li = upperIndex(this.starts, t)
    out.lineIndex = li
    out.focusIndex = Math.max(li, upperIndex(this.starts, t + LOOKAHEAD_MS))
    out.wordIndex = -1
    out.wordProgress = 0
    out.lineProgress = 0
    if (li >= 0) {
      const line = this.lines[li]!
      out.lineProgress = clamp01((t - line.startMs) / Math.max(1, line.endMs - line.startMs))
      const wi = upperIndex(this.wordStarts[li]!, t)
      out.wordIndex = wi
      if (wi >= 0) {
        const w = line.words[wi]!
        out.wordProgress = clamp01((t - w.startMs) / Math.max(1, w.endMs - w.startMs))
      }
    }
    const bi = upperIndex(this.breakStarts, t)
    const br = bi >= 0 ? this.breaks[bi]! : null
    if (br && t < br.endMs) {
      out.inBreak = br
      out.breakProgress = clamp01((t - br.startMs) / Math.max(1, br.endMs - br.startMs))
    } else {
      out.inBreak = null
      out.breakProgress = 0
    }
    return out
  }

  /** Progress (0–1) of a word at time t; used by the fill effect. */
  wordFill(lineIndex: number, wordIndex: number, t: number): number {
    const w = this.lines[lineIndex]?.words[wordIndex]
    if (!w) return 0
    return clamp01((t - w.startMs) / Math.max(1, w.endMs - w.startMs))
  }
}

export function emptyState(): SyncState {
  return { lineIndex: -1, focusIndex: -1, lineProgress: 0, wordIndex: -1, wordProgress: 0, inBreak: null, breakProgress: 0 }
}
