/**
 * Fetches artwork for colour extraction. Done in the main process so the renderer gets
 * same-origin pixels (no CORS-tainted canvas). Only known artwork hosts are allowed.
 */
const ALLOWED_HOSTS = [/(^|\.)ytimg\.com$/, /(^|\.)scdn\.co$/, /(^|\.)spotifycdn\.com$/]
const MAX_BYTES = 8 * 1024 * 1024

export async function fetchImage(url: string): Promise<{ mime: string; data: Uint8Array } | null> {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.some((re) => re.test(u.hostname))) return null
  try {
    const res = await fetch(u)
    if (!res.ok) return null
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > MAX_BYTES) return null
    return { mime: res.headers.get('content-type') ?? 'image/jpeg', data: buf }
  } catch {
    return null
  }
}
