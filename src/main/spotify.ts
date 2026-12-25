import { shell } from 'electron'
import { createServer, type Server } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import type { ApiResult, SpotifyDevice, SpotifyPlayback, SpotifyStatus, SpotifyTrack } from '@shared/types'
import { getEnv } from './config'
import { getSecret, setSecret } from './secrets'

/**
 * Spotify Authorization Code + PKCE (docs checked 2026-11-27):
 *  - authorize: https://accounts.spotify.com/authorize, token: https://accounts.spotify.com/api/token
 *  - loopback redirect http://127.0.0.1:8888/callback ("localhost" is not allowed)
 *  - access token 1 h; refresh may return a new refresh_token (otherwise keep the old one);
 *    refresh tokens expire 6 months after login → invalid_grant → log in again.
 * Development Mode 2026: search limit max 10; GET /me no longer returns email/product/country.
 */
const AUTH_URL = 'https://accounts.spotify.com/authorize'
const TOKEN_URL = 'https://accounts.spotify.com/api/token'
const API = 'https://api.spotify.com/v1'

/** Only what we use: SDK playback, reading/controlling playback, and search/profile. */
const SCOPES = [
  'streaming', // Web Playback SDK
  'user-read-email', // listed alongside streaming for the Web Playback SDK account check
  'user-read-private', // search, profile
  'user-read-playback-state', // GET /me/player, /me/player/devices
  'user-modify-playback-state', // play, pause, seek, transfer
  'user-read-currently-playing'
]

const b64url = (buf: Buffer): string => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

let accessToken = ''
let expiresAt = 0
let pendingLogin: { server: Server; reject: (e: Error) => void } | null = null

interface TokenResponse {
  access_token: string
  expires_in: number
  refresh_token?: string
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body)
  })
  const json = (await res.json().catch(() => ({}))) as TokenResponse & { error?: string; error_description?: string }
  if (!res.ok) throw new Error(json.error === 'invalid_grant' ? 'login-required' : json.error_description || json.error || `token ${res.status}`)
  return json
}

async function saveTokens(t: TokenResponse): Promise<void> {
  accessToken = t.access_token
  expiresAt = Date.now() + t.expires_in * 1000
  if (t.refresh_token) await setSecret('spotifyRefreshToken', t.refresh_token)
}

/** Opens the Spotify login page in the default browser and waits for the loopback callback. */
export async function login(): Promise<SpotifyStatus> {
  const { spotifyClientId, spotifyRedirectUri } = getEnv()
  if (!spotifyClientId) throw new Error('No Spotify app is set up. Put your own SPOTIFY_CLIENT_ID in the .env file first.')
  const redirect = new URL(spotifyRedirectUri)
  const verifier = b64url(randomBytes(64))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))

  // A previous attempt may still be listening (e.g. Spotify showed an error page and never
  // redirected back): close it and wait until port 8888 is free again.
  if (pendingLogin) {
    const old = pendingLogin
    pendingLogin = null
    await new Promise<void>((r) => {
      old.server.close(() => r())
      old.server.closeAllConnections?.()
    })
    old.reject(new Error('replaced by a new login attempt'))
  }
  const code = await new Promise<string>((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', spotifyRedirectUri)
      if (url.pathname !== redirect.pathname) {
        res.writeHead(404).end()
        return
      }
      const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(
        `<!doctype html><meta charset="utf-8"><title>LyricFlow</title><body style="font-family:system-ui;background:#120d1c;color:#f3e9ff;display:grid;place-items:center;height:100vh;margin:0"><div style="text-align:center"><h2>${
          ok ? 'Logged in to Spotify ✓' : 'Spotify login failed'
        }</h2><p>You can close this tab and go back to LyricFlow.</p></div>`
      )
      server.close()
      pendingLogin = null
      if (ok) resolve(url.searchParams.get('code')!)
      else reject(new Error(url.searchParams.get('error') ?? 'Login was cancelled or the state did not match.'))
    })
    const timer = setTimeout(() => {
      server.close()
      reject(new Error('Login timed out after 5 minutes.'))
    }, 5 * 60_000)
    server.on('close', () => clearTimeout(timer))
    server.once('error', (e) => reject(new Error(`Could not listen on ${redirect.host}: ${(e as Error).message}`)))
    server.listen(Number(redirect.port || 80), redirect.hostname, () => {
      pendingLogin = { server, reject }
      const auth = new URL(AUTH_URL)
      auth.search = new URLSearchParams({
        response_type: 'code',
        client_id: spotifyClientId,
        redirect_uri: spotifyRedirectUri,
        code_challenge_method: 'S256',
        code_challenge: challenge,
        scope: SCOPES.join(' '),
        state
      }).toString()
      void shell.openExternal(auth.toString())
    })
  })

  await saveTokens(
    await tokenRequest({
      grant_type: 'authorization_code',
      code,
      redirect_uri: spotifyRedirectUri,
      client_id: spotifyClientId,
      code_verifier: verifier
    })
  )
  return status()
}

export async function logout(): Promise<SpotifyStatus> {
  accessToken = ''
  expiresAt = 0
  await setSecret('spotifyRefreshToken', '')
  return { loggedIn: false, displayName: null }
}

/** Valid access token, refreshing automatically. Throws 'login-required' when there is none. */
export async function getAccessToken(): Promise<string> {
  if (accessToken && Date.now() < expiresAt - 60_000) return accessToken
  const refresh = await getSecret('spotifyRefreshToken')
  if (!refresh) throw new Error('login-required')
  try {
    await saveTokens(await tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, client_id: getEnv().spotifyClientId }))
  } catch (e) {
    if ((e as Error).message === 'login-required') await logout()
    throw e
  }
  return accessToken
}

async function api<T>(method: string, path: string, opts: { query?: Record<string, string>; body?: unknown } = {}, retry = 0): Promise<ApiResult<T | null>> {
  let token: string
  try {
    token = await getAccessToken()
  } catch (e) {
    const msg = (e as Error).message
    return msg === 'login-required'
      ? { ok: false, code: 'no-key', message: 'Log in to Spotify first (Settings → API & accounts).' }
      : { ok: false, code: 'offline', message: `Could not refresh the Spotify login: ${msg}` }
  }
  const url = new URL(API + path)
  if (opts.query) url.search = new URLSearchParams(opts.query).toString()
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    })
  } catch {
    return { ok: false, code: 'offline', message: 'Could not reach Spotify. Check your internet connection.' }
  }
  if (res.status === 401 && retry === 0) {
    expiresAt = 0
    return api<T>(method, path, opts, 1)
  }
  if (res.status === 429 && retry < 2) {
    await new Promise((r) => setTimeout(r, Number(res.headers.get('Retry-After') ?? '1') * 1000))
    return api<T>(method, path, opts, retry + 1)
  }
  if (res.status === 204 || res.status === 202) return { ok: true, data: null }
  const text = await res.text()
  let json: unknown
  try {
    json = text ? (JSON.parse(text) as unknown) : null
  } catch {
    // e.g. an HTML bot-check page instead of JSON
    return { ok: false, code: 'http', message: `Spotify returned an unexpected response (${res.status}).` }
  }
  if (!res.ok) {
    const err = (json as { error?: { message?: string; reason?: string } } | null)?.error
    if (res.status === 429) return { ok: false, code: 'quota', message: 'Spotify rate limit reached. Try again in a minute.' }
    if (res.status === 403)
      return {
        ok: false,
        code: 'bad-key',
        message: `Spotify refused (${err?.reason ?? err?.message ?? 403}). The account must be Premium and listed in your app's User Management.`
      }
    if (res.status === 404 && err?.reason === 'NO_ACTIVE_DEVICE')
      return { ok: false, code: 'not-found', message: 'No active Spotify device. Open the Spotify app and play anything once.' }
    return { ok: false, code: 'http', message: `Spotify error ${res.status}${err?.message ? `: ${err.message}` : ''}` }
  }
  return { ok: true, data: json as T }
}

export async function status(): Promise<SpotifyStatus> {
  if (!(await getSecret('spotifyRefreshToken'))) return { loggedIn: false, displayName: null }
  const me = await api<{ display_name?: string; id: string }>('GET', '/me')
  if (!me.ok) return { loggedIn: me.code !== 'no-key', displayName: null }
  return { loggedIn: true, displayName: me.data?.display_name ?? me.data?.id ?? null }
}

interface ApiTrack {
  id: string
  uri: string
  name: string
  duration_ms: number
  artists: { name: string }[]
  album: { name: string; images: { url: string; width: number | null }[] }
}

const toTrack = (t: ApiTrack): SpotifyTrack => {
  const imgs = [...(t.album.images ?? [])].sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  return {
    id: t.id,
    uri: t.uri,
    title: t.name,
    artists: t.artists.map((a) => a.name).join(', '),
    album: t.album.name,
    durationMs: t.duration_ms,
    artworkHiResUrl: imgs[0]?.url ?? '',
    artworkUrl: imgs.find((i) => (i.width ?? 0) <= 320)?.url ?? imgs[0]?.url ?? ''
  }
}

/** GET /v1/search (Development Mode: limit max 10). Two pages → up to 20 results. */
export async function search(q: string): Promise<ApiResult<SpotifyTrack[]>> {
  const out: SpotifyTrack[] = []
  for (const offset of ['0', '10']) {
    const r = await api<{ tracks: { items: ApiTrack[] } }>('GET', '/search', { query: { q, type: 'track', limit: '10', offset } })
    if (!r.ok) return out.length ? { ok: true, data: out } : r
    out.push(...(r.data?.tracks.items ?? []).filter(Boolean).map(toTrack))
    if ((r.data?.tracks.items.length ?? 0) < 10) break
  }
  return { ok: true, data: out }
}

export async function play(opts: { deviceId?: string; uri?: string; positionMs?: number }): Promise<ApiResult<null>> {
  const r = await api<null>('PUT', '/me/player/play', {
    query: opts.deviceId ? { device_id: opts.deviceId } : undefined,
    body: opts.uri ? { uris: [opts.uri], position_ms: Math.max(0, Math.round(opts.positionMs ?? 0)) } : undefined
  })
  return r.ok ? { ok: true, data: null } : r
}

export async function pause(deviceId?: string): Promise<ApiResult<null>> {
  const r = await api<null>('PUT', '/me/player/pause', { query: deviceId ? { device_id: deviceId } : undefined })
  return r.ok ? { ok: true, data: null } : r
}

export async function seek(positionMs: number, deviceId?: string): Promise<ApiResult<null>> {
  const query: Record<string, string> = { position_ms: String(Math.max(0, Math.round(positionMs))) }
  if (deviceId) query.device_id = deviceId
  const r = await api<null>('PUT', '/me/player/seek', { query })
  return r.ok ? { ok: true, data: null } : r
}

export async function devices(): Promise<ApiResult<SpotifyDevice[]>> {
  const r = await api<{ devices: { id: string; name: string; type: string; is_active: boolean }[] }>('GET', '/me/player/devices')
  if (!r.ok) return r
  return { ok: true, data: (r.data?.devices ?? []).map((d) => ({ id: d.id, name: d.name, type: d.type, isActive: d.is_active })) }
}

export async function playback(): Promise<ApiResult<SpotifyPlayback | null>> {
  const r = await api<{
    device?: { id: string; name: string }
    is_playing: boolean
    progress_ms: number | null
    item?: { id: string; duration_ms: number } | null
  }>('GET', '/me/player')
  if (!r.ok) return r
  if (!r.data) return { ok: true, data: null }
  return {
    ok: true,
    data: {
      deviceId: r.data.device?.id ?? null,
      deviceName: r.data.device?.name ?? null,
      isPlaying: r.data.is_playing,
      progressMs: r.data.progress_ms ?? 0,
      trackId: r.data.item?.id ?? null,
      durationMs: r.data.item?.duration_ms ?? 0
    }
  }
}
