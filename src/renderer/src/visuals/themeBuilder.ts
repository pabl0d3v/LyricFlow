import { contrastRatio, hexToRgb, oklchHex, rgbToOklch, type OKLCH, type RGB } from './color'
import type { Theme } from './theme'

/** The six node-vibrant swatches, as hex + population (null when absent). */
export interface PaletteInput {
  vibrant?: Sw
  darkVibrant?: Sw
  lightVibrant?: Sw
  muted?: Sw
  darkMuted?: Sw
  lightMuted?: Sw
}
interface Sw {
  hex: string
  population: number
}

/** WCAG AA for normal text. Lyrics are large, but we hold the active line to the stricter bar. */
export const MIN_ACTIVE_CONTRAST = 4.5

const lch = (sw: Sw | undefined): OKLCH | null => (sw ? rgbToOklch(hexToRgb(sw.hex)) : null)
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/**
 * Builds a dark, readable theme from artwork swatches.
 * Returns null for (near-)greyscale artwork so the caller uses a curated palette instead
 * (the spec forbids falling back to plain white-on-black).
 */
export function buildTheme(p: PaletteInput, name = 'Artwork'): Theme | null {
  const all = [p.vibrant, p.darkVibrant, p.lightVibrant, p.muted, p.darkMuted, p.lightMuted].filter((s): s is Sw => !!s)
  if (!all.length) return null
  const dominant = lch([...all].sort((a, b) => b.population - a.population)[0])!
  const vib = lch(p.vibrant) ?? lch(p.darkVibrant) ?? lch(p.lightVibrant) ?? dominant
  const dv = lch(p.darkVibrant) ?? vib
  const dm = lch(p.darkMuted) ?? lch(p.muted) ?? dominant
  const light = lch(p.lightVibrant) ?? lch(p.lightMuted) ?? vib
  const lightMuted = lch(p.lightMuted) ?? light

  const maxChroma = Math.max(...all.map((s) => rgbToOklch(hexToRgb(s.hex)).c))
  if (maxChroma < 0.035) return null

  let bg3 = { l: 0.46, c: clamp(vib.c, 0.06, 0.17), h: vib.h }
  const bg1 = { l: 0.22, c: clamp(dm.c, 0.03, 0.09), h: dm.h }
  const bg2 = { l: 0.3, c: clamp(dv.c, 0.05, 0.14), h: dv.h }
  const bg4 = { l: 0.14, c: clamp(dominant.c, 0.02, 0.05), h: dominant.h }
  const active = { l: 0.96, c: clamp(light.c * 0.35, 0.01, 0.04), h: light.h }
  const inactive = { l: 0.85, c: clamp(lightMuted.c * 0.6, 0.02, 0.07), h: lightMuted.h }
  const accent = { l: 0.78, c: clamp(vib.c * 1.1, 0.1, 0.2), h: vib.h }

  // Enforce contrast of the active line against the brightest background stop.
  const activeRgb: RGB = hexToRgb(oklchHex(active))
  for (let i = 0; i < 20 && contrastRatio(activeRgb, hexToRgb(oklchHex(bg3))) < MIN_ACTIVE_CONTRAST; i++) {
    bg3 = { ...bg3, l: bg3.l - 0.02 }
  }

  return {
    name,
    bg: [oklchHex(bg1), oklchHex(bg2), oklchHex(bg3), oklchHex(bg4)],
    active: oklchHex(active),
    inactive: oklchHex(inactive),
    accent: oklchHex(accent)
  }
}
