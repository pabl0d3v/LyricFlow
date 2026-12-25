import type { ApiResult, TranslateTarget } from '@shared/types'
import { getSecret } from './secrets'

/**
 * Lyrics translation (docs checked 2026-12-25).
 *  - Default: MyMemory, no key. GET /get?q=&langpair=src|tgt, q ≤ 500 bytes, 5000 characters/day anonymous.
 *    Line breaks survive, so several lines share one request.
 *  - Optional: Google Cloud Translation Basic v2 with the user's own key (500,000 characters/month free,
 *    up to 128 strings per request).
 * Only the lyric text is sent. The renderer caches every translated line permanently.
 */
const MM = 'https://api.mymemory.translated.net/get'
const GOOGLE = 'https://translation.googleapis.com/language/translate/v2'
const MAX_BYTES = 480
const QUOTA_MESSAGE =
  "Today's free translation limit is used up (about 3 new songs a day). Translated songs stay saved; add a Google key in Settings for more."

const isArabicScript = (s: string): boolean => /[\u0600-\u06FF]/.test(s)
/** Arabic script, but without the extra letters of Persian, Urdu and Kurdish. */
const isArabic = (s: string): boolean => isArabicScript(s) && !/[\u067E\u0686\u0698\u06A9\u06AF\u06CC\u0679\u0688\u0691\u06BA\u06BE\u06D2]/.test(s)
const bytes = (s: string): number => Buffer.byteLength(s, 'utf8')

function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .trim()
}

type MmResult = { ok: true; text: string } | { ok: false; code: 'quota' | 'offline' | 'http'; message: string }

async function myMemory(q: string, source: string, target: string): Promise<MmResult> {
  let res: Response
  try {
    res = await fetch(`${MM}?${new URLSearchParams({ q, langpair: `${source}|${target}` }).toString()}`, {
      signal: AbortSignal.timeout(12_000)
    })
  } catch {
    return { ok: false, code: 'offline', message: 'Could not reach the translation service. Check your internet connection.' }
  }
  const json = (await res.json().catch(() => null)) as {
    responseData?: { translatedText?: string | null }
    responseDetails?: string
    matches?: { translation?: string; 'created-by'?: string }[] | string
    responseStatus?: number | string
    quotaFinished?: boolean | null
  } | null
  if (res.status === 429 || Number(json?.responseStatus) === 429 || json?.quotaFinished)
    return { ok: false, code: 'quota', message: QUOTA_MESSAGE }
  if (!res.ok || !json) return { ok: false, code: 'http', message: `Translation error ${res.status}.` }
  if (Number(json.responseStatus) !== 200) {
    // "PLEASE SELECT TWO DISTINCT LANGUAGES": the line is already in the target language.
    if (/DISTINCT/i.test(json.responseDetails ?? json.responseData?.translatedText ?? '')) return { ok: true, text: '' }
    return { ok: false, code: 'http', message: 'The translation service could not translate this song. Try again in a moment.' }
  }
  // The top answer can be an unrelated sentence typed in by another user; the machine translation
  // ("MT!") is always a translation of this very text, so it goes first.
  const mt = Array.isArray(json.matches) ? json.matches.find((m) => m['created-by'] === 'MT!')?.translation : undefined
  return { ok: true, text: mt || (json.responseData?.translatedText ?? '') }
}

async function google(lines: string[], target: string, key: string): Promise<ApiResult<string[]>> {
  try {
    const res = await fetch(`${GOOGLE}?key=${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ q: lines, target, format: 'text' }),
      signal: AbortSignal.timeout(12_000)
    })
    if (!res.ok)
      return res.status === 429
        ? { ok: false, code: 'quota', message: 'Your Google translation quota is used up for now.' }
        : { ok: false, code: 'bad-key', message: `Google Translate refused the request (${res.status}). Check the key in Settings.` }
    const json = (await res.json()) as { data?: { translations?: { translatedText?: string }[] } }
    return { ok: true, data: lines.map((_, i) => decode(json.data?.translations?.[i]?.translatedText ?? '')) }
  } catch {
    return { ok: false, code: 'offline', message: 'Could not reach Google Translate. Check your internet connection.' }
  }
}

/** Translates up to 128 lines; '' means "nothing to show" (already in the target language). */
export async function translateLines(lines: string[], target: TranslateTarget): Promise<ApiResult<string[]>> {
  const out = lines.map(() => '')
  const todo = lines.map((text, i) => ({ text: text.trim(), i })).filter((l) => l.text && !(target === 'ar' && isArabic(l.text)))
  if (!todo.length) return { ok: true, data: out }

  const key = await getSecret('googleTranslateKey')
  if (key) {
    const r = await google(todo.map((l) => l.text), target, key)
    if (!r.ok) return r
    todo.forEach((l, k) => (out[l.i] = r.data[k] ?? ''))
    return { ok: true, data: out }
  }

  // Group neighbouring lines of the same script into ≤ 480-byte requests.
  const groups: { source: string; items: typeof todo }[] = []
  for (const l of todo) {
    const source = isArabic(l.text) ? 'ar' : 'Autodetect'
    const g = groups[groups.length - 1]
    if (g && g.source === source && bytes([...g.items, l].map((x) => x.text).join('\n')) <= MAX_BYTES) g.items.push(l)
    else groups.push({ source, items: [l] })
  }
  for (const g of groups) {
    const r = await myMemory(g.items.map((l) => l.text).join('\n'), g.source, target)
    if (!r.ok) return r
    let parts = r.text.split('\n').map(decode)
    if (parts.length !== g.items.length) {
      // Line breaks were lost: translate this group line by line so nothing is misaligned.
      parts = []
      for (const l of g.items) {
        const one = await myMemory(l.text, g.source, target)
        if (!one.ok) return one
        parts.push(decode(one.text.replace(/\n/g, ' ')))
      }
    }
    g.items.forEach((l, k) => {
      const t = parts[k] ?? ''
      out[l.i] = t.toLowerCase() === l.text.toLowerCase() ? '' : t
    })
  }
  return { ok: true, data: out }
}
