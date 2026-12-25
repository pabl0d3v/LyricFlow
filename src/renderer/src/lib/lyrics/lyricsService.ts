import type { LrclibRecord } from '@shared/types'
import { db, NEGATIVE_LYRICS_TTL_MS, type TrackRef } from '../db'
import { parseLrc, plainToLines } from './lrc'
import { ACCEPT_SCORE, rankRecords, type MatchTarget } from './matcher'
import { normalizeForMatch } from './text'
import type { Lyrics } from './types'

export type LyricsResult =
  | { kind: 'synced' | 'plain' | 'instrumental'; lyrics: Lyrics; record: LrclibRecord }
  | { kind: 'none'; message: string }
  | { kind: 'error'; message: string }

const queryKey = (artist: string, title: string, durationMs: number): string =>
  `q:${normalizeForMatch(artist)}|${normalizeForMatch(title)}|${Math.round(durationMs / 5000)}`

export function recordToLyrics(record: LrclibRecord): LyricsResult {
  const durationMs = record.duration ? record.duration * 1000 : null
  if (record.instrumental)
    return {
      kind: 'instrumental',
      record,
      lyrics: { lines: [], synced: false, instrumental: true, plainText: null, trackDurationMs: durationMs, meta: {} }
    }
  if (record.syncedLyrics) {
    const lyrics = parseLrc(record.syncedLyrics, { songDurationMs: durationMs })
    if (lyrics.lines.length) return { kind: 'synced', record, lyrics: { ...lyrics, plainText: record.plainLyrics } }
  }
  if (record.plainLyrics)
    return {
      kind: 'plain',
      record,
      lyrics: {
        lines: plainToLines(record.plainLyrics),
        synced: false,
        instrumental: false,
        plainText: record.plainLyrics,
        trackDurationMs: durationMs,
        meta: {}
      }
    }
  return { kind: 'none', message: 'LRCLIB has this song but no lyrics text.' }
}

/** id 0 marks lyrics that came from the user's own tap-to-sync .lrc file. */
export const USER_LRC_ID = 0

function userRecord(lrc: string, q: { artist: string; title: string }, durationMs: number): LrclibRecord {
  return {
    id: USER_LRC_ID,
    trackName: q.title,
    artistName: q.artist,
    albumName: null,
    duration: Math.round(durationMs / 1000),
    instrumental: false,
    plainLyrics: null,
    syncedLyrics: lrc
  }
}

/** Remembers a manually chosen LRCLIB record for this track. */
export async function rememberChoice(track: TrackRef, record: LrclibRecord): Promise<void> {
  await writeCache([`lyrics:${track.key}`], record)
}

async function readCache(key: string): Promise<LrclibRecord | null | undefined> {
  const hit = await db.lyricsCache.get(key)
  if (!hit) return undefined
  if (!hit.record && Date.now() - hit.savedAt > NEGATIVE_LYRICS_TTL_MS) return undefined
  return hit.record
}

async function writeCache(keys: string[], record: LrclibRecord | null): Promise<void> {
  const savedAt = Date.now()
  await db.lyricsCache.bulkPut(keys.map((key) => ({ key, record, savedAt })))
}

/**
 * Lookup order: cache (by track, then by normalized artist+title+duration)
 * → /api/get (exact, ±2 s) → /api/search ranked by title/artist similarity + duration.
 */
export async function findLyrics(
  track: TrackRef,
  query: { artist: string; title: string },
  opts: { force?: boolean; alternates?: { artist: string; title: string }[]; lyricsId?: number } = {}
): Promise<LyricsResult> {
  const trackKey = `lyrics:${track.key}`
  const qKey = queryKey(query.artist, query.title, track.durationMs)

  // 1. Your own tap-to-sync result always wins.
  const own = await window.lyricflow.lrcLoad(track.key)
  if (own) return recordToLyrics(userRecord(own, query, track.durationMs))

  // 2. A lyrics result you picked by hand (re-fetched if the cache was cleared).
  if (opts.lyricsId) {
    const cached = await readCache(trackKey)
    if (cached?.id === opts.lyricsId) return recordToLyrics(cached)
    const r = await window.lyricflow.lrclibGetById(opts.lyricsId)
    if (r.ok) {
      await writeCache([trackKey], r.data)
      return recordToLyrics(r.data)
    }
  }

  if (!opts.force) {
    // Positive hits by track; "not found" only by query, so better title cleaning or a manual fix retries.
    const byTrack = await readCache(trackKey)
    if (byTrack) return recordToLyrics(byTrack)
    const byQuery = await readCache(qKey)
    if (byQuery) return recordToLyrics(byQuery)
    if (byQuery === null) return { kind: 'none', message: 'No lyrics found for this song.' }
  }

  const toTarget = (q: { artist: string; title: string }): MatchTarget => ({
    title: q.title,
    artist: q.artist,
    durationMs: track.durationMs || null,
    durationIsLoose: track.source === 'youtube'
  })
  const targets = [query, ...(opts.alternates ?? [])].map(toTarget)
  // A record is as good as its best match against any of the title variants.
  const rank = (records: LrclibRecord[]): { record: LrclibRecord; score: number }[] =>
    records
      .map((record) => ({ record, score: Math.max(...targets.map((t) => rankRecords([record], t)[0]!.score)) }))
      .sort((a, b) => b.score - a.score)

  const candidates = new Map<number, LrclibRecord>()
  let lastError: string | null = null

  if (query.artist && query.title) {
    const exact = await window.lyricflow.lrclibGet({
      trackName: query.title,
      artistName: query.artist,
      albumName: track.source === 'spotify' ? track.album : undefined,
      durationSec: track.source === 'spotify' && track.durationMs ? track.durationMs / 1000 : undefined
    })
    if (exact.ok && (exact.data.syncedLyrics || exact.data.instrumental)) {
      await writeCache([trackKey, qKey], exact.data)
      return recordToLyrics(exact.data)
    }
    if (exact.ok) candidates.set(exact.data.id, exact.data)
    else if (exact.code !== 'not-found') lastError = exact.message
  }

  const searches: { q?: string; trackName?: string; artistName?: string }[] = []
  if (query.title && query.artist) searches.push({ trackName: query.title, artistName: query.artist })
  searches.push({ q: `${query.artist} ${query.title}`.trim() })
  for (const alt of opts.alternates ?? []) searches.push({ q: `${alt.artist} ${alt.title}` })
  if (query.artist) searches.push({ trackName: query.title })

  for (const s of searches) {
    const res = await window.lyricflow.lrclibSearch(s)
    if (!res.ok) {
      if (res.code !== 'not-found') lastError = res.message
      if (res.code === 'offline' || res.code === 'rate-limited') break
      continue
    }
    for (const r of res.data) candidates.set(r.id, r)
    const best = rank([...candidates.values()])[0]
    if (best && best.score >= ACCEPT_SCORE + 0.15 && best.record.syncedLyrics) break // confident: stop early
  }

  const best = rank([...candidates.values()])[0]
  if (best && best.score >= ACCEPT_SCORE) {
    await writeCache([trackKey, qKey], best.record)
    return recordToLyrics(best.record)
  }
  if (lastError && candidates.size === 0) return { kind: 'error', message: lastError }
  await writeCache([qKey], null)
  return { kind: 'none', message: 'No lyrics found for this song.' }
}
