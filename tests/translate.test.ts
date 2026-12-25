import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/main/secrets', () => ({ getSecret: async () => '' }))
import { translateLines } from '../src/main/translate'

type Reply = { text: string; status?: number }
function mockService(reply: (q: string, pair: string) => Reply): { q: string; pair: string }[] {
  const calls: { q: string; pair: string }[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const p = new URL(url).searchParams
    const call = { q: p.get('q')!, pair: p.get('langpair')! }
    calls.push(call)
    const r = reply(call.q, call.pair)
    return new Response(JSON.stringify({ responseData: { translatedText: r.text }, responseStatus: r.status ?? 200 }))
  })
  return calls
}
afterEach(() => vi.unstubAllGlobals())

describe('translateLines', () => {
  it('shares one request between lines and keeps them aligned', async () => {
    const calls = mockService((q) => ({ text: q.split('\n').map((l) => `T(${l})`).join('\n') }))
    const r = await translateLines(['صباح الخير', 'مساء الخير'], 'en')
    expect(r).toEqual({ ok: true, data: ['T(صباح الخير)', 'T(مساء الخير)'] })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.pair).toBe('ar|en')
  })

  it('never exceeds 500 bytes per request', async () => {
    const calls = mockService((q) => ({ text: q }))
    await translateLines(Array.from({ length: 20 }, (_, i) => `سطر طويل من الكلام رقم ${i} للتجربة`), 'en')
    expect(calls.length).toBeGreaterThan(1)
    for (const c of calls) expect(Buffer.byteLength(c.q, 'utf8')).toBeLessThanOrEqual(500)
  })

  it('goes line by line when the service loses the line breaks', async () => {
    mockService((q) => ({ text: q.includes('\n') ? 'all in one' : `T(${q})` }))
    const r = await translateLines(['good morning', 'good night'], 'ar')
    expect(r).toEqual({ ok: true, data: ['T(good morning)', 'T(good night)'] })
  })

  it('skips Arabic lines when translating to Arabic, and unchanged results', async () => {
    const calls = mockService((q) => ({ text: q }))
    expect(await translateLines(['صباح الخير'], 'ar')).toEqual({ ok: true, data: [''] })
    expect(calls).toHaveLength(0)
    expect(await translateLines(['Hello'], 'en')).toEqual({ ok: true, data: [''] })
  })

  it('prefers the machine translation over sentences typed in by other users', async () => {
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            responseStatus: 200,
            responseData: { translatedText: 'something unrelated' },
            matches: [
              { translation: 'something unrelated', 'created-by': 'someone' },
              { translation: 'Bonjour', 'created-by': 'MT!' }
            ]
          })
        )
    )
    expect(await translateLines(['Good morning'], 'fr')).toEqual({ ok: true, data: ['Bonjour'] })
  })

  it('does not save a refused request as an empty translation', async () => {
    mockService(() => ({ text: 'INVALID LANGUAGE PAIR', status: 403 }))
    expect(await translateLines(['hello'], 'fr')).toMatchObject({ ok: false, code: 'http' })
    mockService(() => ({ text: 'PLEASE SELECT TWO DISTINCT LANGUAGES', status: 403 }))
    expect(await translateLines(['bonjour'], 'fr')).toEqual({ ok: true, data: [''] })
  })

  it('translates Persian songs to Arabic instead of skipping them', async () => {
    const calls = mockService((q) => ({ text: `T(${q})` }))
    expect(await translateLines(['صبح بخیر'], 'ar')).toEqual({ ok: true, data: ['T(صبح بخیر)'] })
    expect(calls[0]!.pair).toBe('Autodetect|ar')
  })

  it('reports the daily limit clearly', async () => {
    mockService(() => ({ text: '', status: 429 }))
    expect(await translateLines(['hello'], 'ar')).toMatchObject({ ok: false, code: 'quota' })
  })
})
