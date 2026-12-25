import Dexie, { type Table } from 'dexie'
import type { LrclibRecord, Source, YouTubeSearchItem } from '@shared/types'

/**
 * Local storage choice: IndexedDB (via Dexie) in the renderer.
 * Why not better-sqlite3: it is a native module that must be rebuilt for the exact Electron ABI,
 * and we may switch to the castLabs Electron build for Spotify (M4). IndexedDB needs no native
 * build, is async, and easily handles our data size (history, favorites, lyrics cache).
 * Settings and secrets live in the main process instead (JSON + safeStorage).
 */
export interface TrackRef {
  /** `${source}:${trackId}` */
  key: string
  source: Source
  trackId: string
  title: string
  artist: string
  /** Raw title as shown by the source (YouTube video title). */
  rawTitle: string
  channel: string
  artworkUrl: string
  artworkHiResUrl: string
  durationMs: number
  /** Spotify album name (helps the LRCLIB exact match). */
  album?: string
}

export interface HistoryEntry extends TrackRef {
  id?: number
  playedAt: number
}

export interface FavoriteEntry extends TrackRef {
  addedAt: number
}

export interface LyricsCacheEntry {
  key: string
  record: LrclibRecord | null
  savedAt: number
}

export interface SearchCacheEntry {
  key: string
  items: YouTubeSearchItem[]
  savedAt: number
}

export interface TrackOverride {
  key: string
  artist?: string
  title?: string
  offsetMs?: number
  lyricsId?: number
  autoAlign?: 'accepted' | 'dismissed'
}

/** One translated lyric line; key = `${target}|${line}`. */
export interface TranslationEntry {
  key: string
  text: string
}

export interface KvEntry {
  key: string
  value: unknown
}

class LyricFlowDb extends Dexie {
  history!: Table<HistoryEntry, number>
  favorites!: Table<FavoriteEntry, string>
  lyricsCache!: Table<LyricsCacheEntry, string>
  searchCache!: Table<SearchCacheEntry, string>
  overrides!: Table<TrackOverride, string>
  kv!: Table<KvEntry, string>
  translations!: Table<TranslationEntry, string>

  constructor() {
    super('lyricflow')
    this.version(1).stores({
      history: '++id, key, playedAt',
      favorites: 'key, addedAt',
      lyricsCache: 'key, savedAt',
      searchCache: 'key, savedAt',
      overrides: 'key',
      kv: 'key'
    })
    this.version(2).stores({ translations: 'key' })
  }
}

export const db = new LyricFlowDb()

/** YouTube API data may be stored for at most 30 days (developer policies); we keep searches 24 h. */
export const SEARCH_TTL_MS = 24 * 3600 * 1000
/** "No lyrics found" is re-checked after a day (someone may have added them to LRCLIB). */
export const NEGATIVE_LYRICS_TTL_MS = 24 * 3600 * 1000

export async function getKv<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key)
  return row ? (row.value as T) : fallback
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await db.kv.put({ key, value })
}

export async function clearCaches(): Promise<void> {
  await Promise.all([db.lyricsCache.clear(), db.searchCache.clear()])
}

export async function pruneExpired(): Promise<void> {
  await db.searchCache.where('savedAt').below(Date.now() - SEARCH_TTL_MS).delete()
}
