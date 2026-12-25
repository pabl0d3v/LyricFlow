import { describe, expect, it } from 'vitest'
import { buildLrc, formatLrcTime } from '@renderer/lib/lyrics/lrcWriter'
import { parseLrc } from '@renderer/lib/lyrics/lrc'

describe('LRC writer', () => {
  it('formats timestamps', () => {
    expect(formatLrcTime(0)).toBe('00:00.00')
    expect(formatLrcTime(61_234)).toBe('01:01.23')
    expect(formatLrcTime(599_995)).toBe('10:00.00')
  })

  it('round-trips through the parser (incl. Arabic)', () => {
    const lrc = buildLrc(
      [
        { text: 'تملي معاك', startMs: 12_340 },
        { text: 'Hello world', startMs: 4_000 }
      ],
      { title: 'T', artist: 'A' }
    )
    const parsed = parseLrc(lrc)
    expect(parsed.meta).toMatchObject({ ar: 'A', ti: 'T' })
    expect(parsed.lines.map((l) => [l.startMs, l.text, l.rtl])).toEqual([
      [4000, 'Hello world', false],
      [12340, 'تملي معاك', true]
    ])
  })
})
