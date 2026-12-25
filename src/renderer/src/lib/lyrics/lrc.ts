import type { LyricLine, LyricWord, Lyrics } from './types'
import { isRtl } from './text'
import { applyWordTimings } from './wordTiming'

const TAG_RE = /\[([^\]]*)\]/y
const TIME_RE = /^(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?$/
const WORD_TAG_RE = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g

function toMs(min: string, sec: string, frac?: string): number {
  let f = 0
  if (frac) f = frac.length === 1 ? Number(frac) * 100 : frac.length === 2 ? Number(frac) * 10 : Number(frac)
  return Number(min) * 60_000 + Number(sec) * 1000 + f
}

interface RawLine {
  startMs: number
  text: string
  words: LyricWord[] | null
}

/** Parses enhanced word tags: "<00:12.00>Hello <00:12.50>world<00:13.10>" */
function parseWordTags(body: string, lineStartMs: number): { text: string; words: LyricWord[] | null } {
  WORD_TAG_RE.lastIndex = 0
  if (!WORD_TAG_RE.test(body)) return { text: body.trim().replace(/\s+/g, ' '), words: null }
  WORD_TAG_RE.lastIndex = 0
  const marks: { ms: number; index: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = WORD_TAG_RE.exec(body))) {
    marks.push({ ms: toMs(m[1]!, m[2]!, m[3]), index: m.index, end: m.index + m[0].length })
  }
  const words: LyricWord[] = []
  // Text before the first word tag starts at the line timestamp.
  const segments = [{ startMs: lineStartMs, text: body.slice(0, marks[0]!.index) }]
  for (let i = 0; i < marks.length; i++) {
    segments.push({ startMs: marks[i]!.ms, text: body.slice(marks[i]!.end, marks[i + 1]?.index ?? body.length) })
  }
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!
    const tokens = seg.text.split(/\s+/).filter(Boolean)
    if (!tokens.length) continue
    const nextMs = segments[i + 1]?.startMs ?? seg.startMs
    const span = Math.max(0, nextMs - seg.startMs)
    // A segment rarely holds several words; give each token an equal share of it.
    tokens.forEach((tok, j) =>
      words.push({
        text: tok,
        startMs: seg.startMs + (span * j) / tokens.length,
        endMs: seg.startMs + (span * (j + 1)) / tokens.length
      })
    )
  }
  return { text: words.map((w) => w.text).join(' '), words: words.length ? words : null }
}

export function parseLrc(input: string, opts: { songDurationMs?: number | null } = {}): Lyrics {
  const meta: Record<string, string> = {}
  const raw: RawLine[] = []
  for (const sourceLine of input.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = sourceLine.trim()
    if (!line) continue
    TAG_RE.lastIndex = 0
    const times: number[] = []
    let pos = 0
    let tag: RegExpExecArray | null
    while ((tag = TAG_RE.exec(line))) {
      const content = tag[1]!.trim()
      const t = TIME_RE.exec(content)
      if (t) times.push(toMs(t[1]!, t[2]!, t[3]))
      else {
        const colon = content.indexOf(':')
        if (colon > 0) meta[content.slice(0, colon).trim().toLowerCase()] = content.slice(colon + 1).trim()
      }
      pos = TAG_RE.lastIndex
    }
    if (!times.length) continue
    const parsed = parseWordTags(line.slice(pos), times[0]!)
    for (const startMs of times) {
      // With several timestamps the word tags belong to the first; shift them for the repeats.
      const shift = startMs - times[0]!
      const words = parsed.words?.map((w) => ({ ...w, startMs: w.startMs + shift, endMs: w.endMs + shift })) ?? null
      raw.push({ startMs, text: parsed.text, words })
    }
  }

  // [offset:+500] means "show lyrics 500 ms earlier".
  const offset = Number(meta['offset'] ?? 0) || 0
  raw.sort((a, b) => a.startMs - b.startMs)

  const lines: LyricLine[] = []
  for (const r of raw) {
    const isBreak = r.text.length === 0
    const prev = lines[lines.length - 1]
    if (isBreak && (!prev || prev.isBreak)) continue // collapse repeated / leading breaks
    lines.push({
      index: lines.length,
      startMs: Math.max(0, r.startMs - offset),
      endMs: 0,
      text: r.text,
      words: r.words?.map((w) => ({ ...w, startMs: Math.max(0, w.startMs - offset), endMs: Math.max(0, w.endMs - offset) })) ?? [],
      isBreak,
      rtl: isRtl(r.text),
      wordTimed: !!r.words
    })
  }
  while (lines.length && lines[lines.length - 1]!.isBreak) lines.pop()

  applyWordTimings(lines, opts.songDurationMs ?? null)
  return { lines, synced: true, instrumental: false, plainText: null, trackDurationMs: opts.songDurationMs ?? null, meta }
}

/** Plain (unsynced) lyrics → lines without times; used by tap-to-sync and the plain view. */
export function plainToLines(text: string): LyricLine[] {
  return text
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter((t, i, arr) => t || (i > 0 && arr[i - 1]))
    .map((t, index) => ({
      index,
      startMs: 0,
      endMs: 0,
      text: t,
      words: t.split(/\s+/).filter(Boolean).map((w) => ({ text: w, startMs: 0, endMs: 0 })),
      isBreak: !t,
      rtl: isRtl(t),
      wordTimed: false
    }))
}
