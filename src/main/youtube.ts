import type { ApiResult, YouTubeSearchItem } from '@shared/types'
import { getYoutubeKey } from './secrets'
import { JsonFile } from './jsonFile'

/**
 * YouTube Data API v3 (docs checked 2026-11-27):
 *  - search.list: own bucket of 100 calls/day; videos.list: 1 unit of the 10,000/day pool.
 *  - Quotas reset at midnight Pacific Time.
 *  - Policy: API data may be cached for at most 30 days (renderer cache TTL is 24 h).
 */
const API = 'https://www.googleapis.com/youtube/v3'

interface Usage {
  day: string
  searchCalls: number
}
let usageFile: JsonFile<Usage> | null = null
const usage = (): JsonFile<Usage> => (usageFile ??= new JsonFile<Usage>('youtube-usage.json', { day: '', searchCalls: 0 }))

function pacificDay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date())
}

export function getSearchUsage(): { day: string; searchCalls: number; dailyLimit: number } {
  const u = usage().get()
  const day = pacificDay()
  return { day, searchCalls: u.day === day ? u.searchCalls : 0, dailyLimit: 100 }
}

function countSearchCall(): void {
  const { day, searchCalls } = getSearchUsage()
  usage().set({ day, searchCalls: searchCalls + 1 })
}

/** ISO 8601 duration (PT#H#M#S) → ms */
export function parseIsoDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(iso)
  if (!m) return 0
  const [, d, h, min, s] = m
  return ((Number(d ?? 0) * 24 + Number(h ?? 0)) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0)) * 1000
}

interface Thumb {
  url: string
  width?: number
}
type Thumbs = Partial<Record<'default' | 'medium' | 'high' | 'standard' | 'maxres', Thumb>>

const bestThumb = (t: Thumbs | undefined): string =>
  t?.maxres?.url ?? t?.standard?.url ?? t?.high?.url ?? t?.medium?.url ?? t?.default?.url ?? ''

async function call<T>(path: string, params: Record<string, string>): Promise<ApiResult<T>> {
  const { key } = await getYoutubeKey()
  if (!key) return { ok: false, code: 'no-key', message: 'No YouTube API key yet. Add it in Settings or in .env.' }
  const qs = new URLSearchParams({ ...params, key })
  let res: Response
  try {
    res = await fetch(`${API}/${path}?${qs.toString()}`)
  } catch {
    return { ok: false, code: 'offline', message: 'Could not reach YouTube. Check your internet connection.' }
  }
  if (res.ok) return { ok: true, data: (await res.json()) as T }
  let reason = ''
  try {
    const body = (await res.json()) as { error?: { errors?: { reason?: string }[]; message?: string } }
    reason = body.error?.errors?.[0]?.reason ?? ''
  } catch {
    /* ignore */
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || reason === 'rateLimitExceeded')
    return {
      ok: false,
      code: 'quota',
      message: 'YouTube search quota is used up for today. It resets at midnight Pacific Time.'
    }
  if (reason === 'keyInvalid' || res.status === 400 || res.status === 403)
    return { ok: false, code: 'bad-key', message: `YouTube rejected the API key (${reason || res.status}). Check it in Settings.` }
  return { ok: false, code: 'http', message: `YouTube error ${res.status}${reason ? ` (${reason})` : ''}.` }
}

interface SearchResponse {
  items?: { id?: { videoId?: string } }[]
}
interface VideosResponse {
  items?: {
    id: string
    snippet?: { title?: string; channelTitle?: string; thumbnails?: Thumbs }
    contentDetails?: { duration?: string }
    status?: { embeddable?: boolean }
  }[]
}

export async function searchYouTube(q: string): Promise<ApiResult<YouTubeSearchItem[]>> {
  const search = await call<SearchResponse>('search', {
    part: 'snippet',
    q,
    type: 'video',
    videoEmbeddable: 'true',
    maxResults: '15',
    safeSearch: 'none'
  })
  if (search.ok || search.code === 'quota') countSearchCall()
  if (!search.ok) return search
  const ids = (search.data.items ?? []).map((i) => i.id?.videoId).filter((v): v is string => !!v)
  if (!ids.length) return { ok: true, data: [] }
  const details = await getVideos(ids)
  if (!details.ok) return details
  const byId = new Map(details.data.map((v) => [v.videoId, v]))
  return { ok: true, data: ids.map((id) => byId.get(id)).filter((v): v is YouTubeSearchItem => !!v) }
}

export async function getVideos(ids: string[]): Promise<ApiResult<YouTubeSearchItem[]>> {
  const res = await call<VideosResponse>('videos', { part: 'snippet,contentDetails,status', id: ids.join(',') })
  if (!res.ok) return res
  return {
    ok: true,
    data: (res.data.items ?? []).map((v) => ({
      videoId: v.id,
      title: v.snippet?.title ?? '',
      channelTitle: v.snippet?.channelTitle ?? '',
      durationMs: parseIsoDuration(v.contentDetails?.duration ?? ''),
      thumbnailUrl: v.snippet?.thumbnails?.medium?.url ?? bestThumb(v.snippet?.thumbnails),
      thumbnailHiResUrl: bestThumb(v.snippet?.thumbnails),
      embeddable: v.status?.embeddable !== false
    }))
  }
}
