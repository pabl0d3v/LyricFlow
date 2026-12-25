export interface LyricWord {
  text: string
  startMs: number
  endMs: number
}

export interface LyricLine {
  index: number
  startMs: number
  /** Estimated end of singing (≤ next line start). */
  endMs: number
  text: string
  words: LyricWord[]
  /** An empty LRC line: a musical break. */
  isBreak: boolean
  rtl: boolean
  /** True when word times came from enhanced LRC tags (not estimated). */
  wordTimed: boolean
}

export interface Lyrics {
  lines: LyricLine[]
  synced: boolean
  instrumental: boolean
  plainText: string | null
  /** LRCLIB track length in ms (for auto-align), if known. */
  trackDurationMs: number | null
  meta: Record<string, string>
}
