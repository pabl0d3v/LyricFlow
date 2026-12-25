import type { LyricLine, LyricWord } from './types'

const ARABIC = /[؀-ۿ]/
const VOWEL_GROUPS = /[aeiouyàâäéèêëïîôöùûüœæ]+/gi

/** Rough sung-length weight of a word: syllables for Latin, letter count for Arabic/other scripts. */
export function wordWeight(word: string): number {
  const letters = word.replace(/[^\p{L}\p{N}]/gu, '')
  let w: number
  if (!letters) w = 0.3
  else if (ARABIC.test(letters)) w = Math.max(1, letters.length / 2)
  else if (/[a-z]/i.test(letters)) {
    let syl = letters.match(VOWEL_GROUPS)?.length ?? 1
    if (/[^aeiouy]e$/i.test(letters) && syl > 1) syl -= 1 // silent trailing e
    w = Math.max(1, syl)
  } else w = Math.max(1, letters.length / 2)
  if (/[,.;:!?،؛؟…]$/.test(word)) w += 0.4 // a natural pause after punctuation
  return w + 0.25
}

const MS_PER_WEIGHT_CAP = 700
const MIN_LINE_MS = 900

/**
 * Splits [line.startMs, nextStartMs) across the words by weight.
 * Leaves a short tail before the next line, and caps very long gaps
 * (a line followed by an instrumental) at a plausible singing length.
 */
export function estimateWordTimings(text: string, startMs: number, nextStartMs: number): { words: LyricWord[]; endMs: number } {
  const tokens = text.split(/\s+/).filter(Boolean)
  const gap = Math.max(0, nextStartMs - startMs)
  const tail = Math.min(250, gap * 0.1)
  const weights = tokens.map(wordWeight)
  const total = weights.reduce((a, b) => a + b, 0) || 1
  const cap = Math.max(MIN_LINE_MS, total * MS_PER_WEIGHT_CAP)
  const endMs = startMs + Math.max(Math.min(gap - tail, cap), Math.min(gap, 200))
  const span = endMs - startMs
  let t = startMs
  const words = tokens.map((tok, i) => {
    const d = (span * (weights[i] ?? 1)) / total
    const w = { text: tok, startMs: Math.round(t), endMs: Math.round(t + d) }
    t += d
    return w
  })
  return { words, endMs: Math.round(endMs) }
}

/** Fills words/endMs for every line that has no word-level timing. */
export function applyWordTimings(lines: LyricLine[], songEndMs: number | null): void {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const next = lines[i + 1]
    const nextStart = next ? next.startMs : (songEndMs ?? line.startMs + 6000)
    if (line.isBreak) {
      line.words = []
      line.endMs = nextStart
      continue
    }
    if (line.wordTimed && line.words.length) {
      const last = line.words[line.words.length - 1]!
      if (last.endMs <= last.startMs) last.endMs = Math.min(nextStart, last.startMs + 600)
      line.endMs = Math.max(last.endMs, line.startMs)
      continue
    }
    const est = estimateWordTimings(line.text, line.startMs, nextStart)
    line.words = est.words
    line.endMs = est.endMs
  }
}
