import { describe, expect, it } from 'vitest'
import { parseLrc } from '@renderer/lib/lyrics/lrc'
import { Timeline, upperIndex, LOOKAHEAD_MS } from '@renderer/lib/sync/timeline'
import { estimateWordTimings, wordWeight } from '@renderer/lib/lyrics/wordTiming'

describe('upperIndex', () => {
  it('finds the last start <= t', () => {
    const s = [0, 10, 20, 30]
    expect(upperIndex(s, -1)).toBe(-1)
    expect(upperIndex(s, 0)).toBe(0)
    expect(upperIndex(s, 15)).toBe(1)
    expect(upperIndex(s, 30)).toBe(3)
    expect(upperIndex(s, 999)).toBe(3)
    expect(upperIndex([], 5)).toBe(-1)
  })
})

describe('Timeline', () => {
  const lyrics = parseLrc(
    '[00:08.00]<00:08.00>one <00:08.50>two<00:09.00>\n[00:10.00]three four\n[00:30.00]five\n[00:33.00]'
  )
  const tl = new Timeline(lyrics)

  it('reports an intro break before the first line', () => {
    const s = tl.at(4000)
    expect(s.lineIndex).toBe(-1)
    expect(s.inBreak?.endMs).toBe(8000)
    expect(s.breakProgress).toBeCloseTo(0.5)
  })

  it('finds line and word with progress', () => {
    const s = tl.at(8750)
    expect(s.lineIndex).toBe(0)
    expect(s.wordIndex).toBe(1)
    expect(s.wordProgress).toBeCloseTo(0.5)
  })

  it('applies lookahead to the focus line', () => {
    const s = tl.at(10000 - LOOKAHEAD_MS + 1)
    expect(s.lineIndex).toBe(0)
    expect(s.focusIndex).toBe(1)
  })

  it('detects long gaps as instrumental breaks', () => {
    const s = tl.at(20000)
    expect(s.lineIndex).toBe(1)
    expect(s.inBreak?.beforeLine).toBe(2)
  })
})

describe('word timing estimation', () => {
  it('weights longer words more', () => {
    expect(wordWeight('beautiful')).toBeGreaterThan(wordWeight('a'))
    expect(wordWeight('حبيبي')).toBeGreaterThan(wordWeight('يا'))
  })

  it('caps the sung span when the next line is far away', () => {
    const { endMs, words } = estimateWordTimings('hi there', 0, 30000)
    expect(endMs).toBeLessThan(4000)
    expect(words[1]!.endMs).toBe(endMs)
  })

  it('leaves a short tail before the next line', () => {
    const { endMs } = estimateWordTimings('a much longer line with plenty of words in it', 0, 2000)
    expect(endMs).toBeLessThan(2000)
    expect(endMs).toBeGreaterThan(1700)
  })
})
