import { describe, expect, it } from 'vitest'
import { buildTheme, MIN_ACTIVE_CONTRAST } from '@renderer/visuals/themeBuilder'
import { contrastRatio, hexToRgb, oklchToRgb, rgbToOklch } from '@renderer/visuals/color'

const sw = (hex: string, population = 100): { hex: string; population: number } => ({ hex, population })

describe('colour maths', () => {
  it('round-trips sRGB through OKLCH', () => {
    for (const hex of ['#ff8a4c', '#1d2f6e', '#9be36b', '#000000', '#ffffff']) {
      const back = oklchToRgb(rgbToOklch(hexToRgb(hex)))
      hexToRgb(hex).forEach((v, i) => expect(Math.abs(v - back[i]!)).toBeLessThanOrEqual(1))
    }
  })
  it('computes WCAG contrast', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 0)
  })
})

describe('buildTheme', () => {
  const palettes = {
    red: { vibrant: sw('#e0302a', 300), darkVibrant: sw('#6b1010'), lightVibrant: sw('#f5a0a0'), muted: sw('#a05050'), darkMuted: sw('#402020'), lightMuted: sw('#d0b0b0') },
    neonYellow: { vibrant: sw('#f5f020', 500), lightVibrant: sw('#ffff90'), muted: sw('#b0b060') },
    blue: { vibrant: sw('#2060ff'), darkMuted: sw('#101830', 900), lightMuted: sw('#c0c8e0') }
  }

  for (const [name, p] of Object.entries(palettes)) {
    it(`${name}: active text meets WCAG AA on every background stop`, () => {
      const t = buildTheme(p)!
      expect(t).not.toBeNull()
      for (const bg of t.bg) expect(contrastRatio(hexToRgb(t.active), hexToRgb(bg))).toBeGreaterThanOrEqual(MIN_ACTIVE_CONTRAST)
    })
  }

  it('is not plain white-on-black: backgrounds keep the artwork hue', () => {
    const t = buildTheme(palettes.red)!
    const h = rgbToOklch(hexToRgb(t.bg[2])).h
    expect(h < 60 || h > 330).toBe(true)
    expect(rgbToOklch(hexToRgb(t.bg[2])).c).toBeGreaterThan(0.05)
  })

  it('returns null for greyscale artwork (caller uses a curated palette)', () => {
    expect(buildTheme({ vibrant: sw('#808080'), darkMuted: sw('#202020'), lightMuted: sw('#e0e0e0') })).toBeNull()
  })
})
