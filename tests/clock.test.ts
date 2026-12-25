import { describe, expect, it } from 'vitest'
import { InterpolatedClock, HARD_RESYNC_MS } from '@renderer/lib/sync/clock'

function fakeNow(): { now: () => number; advance: (ms: number) => void } {
  let t = 1000
  return { now: () => t, advance: (ms) => (t += ms) }
}

describe('InterpolatedClock', () => {
  it('extrapolates between samples while playing', () => {
    const f = fakeNow()
    const c = new InterpolatedClock(f.now)
    c.set(10_000, true)
    f.advance(16)
    expect(c.now()).toBe(10_016)
    f.advance(500)
    expect(c.now()).toBe(10_516)
  })

  it('does not move while paused', () => {
    const f = fakeNow()
    const c = new InterpolatedClock(f.now)
    c.set(5_000, false)
    f.advance(1000)
    expect(c.now()).toBe(5_000)
  })

  it('slews small errors in gently (no visible jump)', () => {
    const f = fakeNow()
    const c = new InterpolatedClock(f.now)
    c.set(0, true)
    f.advance(1000)
    c.sample(1_060) // 60 ms ahead of prediction
    const after = c.now()
    expect(after).toBeGreaterThan(1_000)
    expect(after).toBeLessThan(1_060)
  })

  it(`re-anchors on drift > ${HARD_RESYNC_MS} ms (seek / stall)`, () => {
    const f = fakeNow()
    const c = new InterpolatedClock(f.now)
    c.set(0, true)
    f.advance(1000)
    c.sample(30_000)
    expect(c.now()).toBe(30_000)
  })

  it('ignores repeated identical samples (source not updated yet)', () => {
    const f = fakeNow()
    const c = new InterpolatedClock(f.now)
    c.set(0, true)
    f.advance(100)
    c.sample(80)
    const a = c.now()
    f.advance(100)
    c.sample(80) // stale: would pull the clock back
    expect(c.now()).toBeCloseTo(a + 100, 5)
  })
})
