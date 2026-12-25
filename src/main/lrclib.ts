import type { ApiResult, LrclibQuery, LrclibRecord } from '@shared/types'

/**
 * LRCLIB (docs checked 2026-11-27, https://lrclib.net/docs.md):
 *  - /api/get matches when duration is within ±2 s; 404 TrackNotFound otherwise.
 *  - /api/search returns up to 20 results.
 *  - Identify via User-Agent; ~45 req/min anonymous. Requests are serialized with a small gap
 *    and 429 honours Retry-After.
 */
const BASE = 'https://lrclib.net/api'
const USER_AGENT = 'LyricFlow/0.1 (personal use)'
const MIN_GAP_MS = 250

let chain: Promise<unknown> = Promise.resolve()
let lastRequestAt = 0

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now()
    if (wait > 0) await sleep(wait)
    try {
      return await task()
    } finally {
      lastRequestAt = Date.now()
    }
  })
  chain = run.catch(() => undefined)
  return run
}

async function getJson<T>(path: string, params: Record<string, string>, attempt = 0): Promise<ApiResult<T>> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}?${new URLSearchParams(params).toString()}`, {
      headers: { 'User-Agent': USER_AGENT, 'Lrclib-Client': USER_AGENT }
    })
  } catch {
    return { ok: false, code: 'offline', message: 'Could not reach LRCLIB. Check your internet connection.' }
  }
  if (res.status === 404) return { ok: false, code: 'not-found', message: 'No lyrics found.' }
  if (res.status === 429 && attempt < 2) {
    const retry = Number(res.headers.get('Retry-After') ?? '2')
    await sleep(retry * 1000 + Math.random() * 500)
    return getJson<T>(path, params, attempt + 1)
  }
  if (res.status === 429) return { ok: false, code: 'rate-limited', message: 'LRCLIB is busy. Try again in a minute.' }
  if (!res.ok) return { ok: false, code: 'http', message: `LRCLIB error ${res.status}.` }
  return { ok: true, data: (await res.json()) as T }
}

export function lrclibGet(q: LrclibQuery): Promise<ApiResult<LrclibRecord>> {
  const params: Record<string, string> = { track_name: q.trackName, artist_name: q.artistName }
  if (q.albumName) params.album_name = q.albumName
  if (q.durationSec && q.durationSec >= 1 && q.durationSec <= 3600) params.duration = String(Math.round(q.durationSec))
  return serial(() => getJson<LrclibRecord>('/get', params))
}

/** GET /api/get/{id} — used when a manually chosen record is no longer in the local cache. */
export function lrclibGetById(id: number): Promise<ApiResult<LrclibRecord>> {
  if (!Number.isInteger(id) || id <= 0) return Promise.resolve({ ok: false, code: 'not-found', message: 'Invalid id.' })
  return serial(() => getJson<LrclibRecord>(`/get/${id}`, {}))
}

export function lrclibSearch(q: { q?: string; trackName?: string; artistName?: string }): Promise<ApiResult<LrclibRecord[]>> {
  const params: Record<string, string> = {}
  if (q.q) params.q = q.q
  if (q.trackName) params.track_name = q.trackName
  if (q.artistName) params.artist_name = q.artistName
  return serial(() => getJson<LrclibRecord[]>('/search', params))
}
