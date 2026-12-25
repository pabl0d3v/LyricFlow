import type { LrclibRecord } from '@shared/types'
import { similarity } from './text'

export interface MatchTarget {
  title: string
  artist: string
  durationMs: number | null
  /** Video durations include intros/outros, so duration counts less for YouTube. */
  durationIsLoose: boolean
}

export function durationScore(recordSec: number, targetMs: number | null, loose: boolean): number {
  if (!targetMs || !recordSec) return 0.5
  const diff = Math.abs(recordSec - targetMs / 1000)
  if (diff <= 3) return 1
  const zeroAt = loose ? 60 : 20
  return Math.max(0, 1 - (diff - 3) / (zeroAt - 3))
}

export function scoreRecord(r: LrclibRecord, t: MatchTarget): number {
  const titleSim = similarity(r.trackName, t.title)
  // The artist may be glued into the title on YouTube, so also compare against "artist title".
  const artistSim = Math.max(
    similarity(r.artistName, t.artist),
    t.artist ? 0 : similarity(`${r.artistName} ${r.trackName}`, t.title) * 0.8
  )
  const dur = durationScore(r.duration, t.durationMs, t.durationIsLoose)
  const wTitle = 0.5
  const wArtist = 0.3
  const wDur = t.durationIsLoose ? 0.1 : 0.2
  let score = (titleSim * wTitle + artistSim * wArtist + dur * wDur) / (wTitle + wArtist + wDur)
  if (r.syncedLyrics) score += 0.06
  else if (r.instrumental) score += 0.02
  return Math.min(1, score)
}

export function rankRecords(records: LrclibRecord[], t: MatchTarget): { record: LrclibRecord; score: number }[] {
  return records
    .map((record) => ({ record, score: scoreRecord(record, t) }))
    .sort((a, b) => b.score - a.score)
}

export const ACCEPT_SCORE = 0.55
