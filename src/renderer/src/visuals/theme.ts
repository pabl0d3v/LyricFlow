/**
 * Song themes. In M3 these are generated from the artwork; until then (and as the fallback when
 * extraction fails) a curated set of distinctive palettes is used — never plain white-on-black.
 */
export interface Theme {
  name: string
  /** Four background stops, dark enough for light text. */
  bg: [string, string, string, string]
  active: string
  inactive: string
  accent: string
}

/** The LyricFlow look, taken from the logo: charcoal with green → cyan. */
export const BRAND: Theme = {
  name: 'LyricFlow',
  bg: ['#121817', '#12382d', '#0b5a5e', '#0e1010'],
  active: '#f1fffb',
  inactive: '#b3d6ce',
  accent: '#17d4ae'
}

export const CURATED: Theme[] = [
  { name: 'Ember', bg: ['#2a0f1f', '#5b1a3a', '#c2412d', '#1d0c2e'], active: '#fff3e6', inactive: '#f7c9b0', accent: '#ff8a4c' },
  { name: 'Lagoon', bg: ['#04212b', '#0b4f5c', '#1f8a8a', '#0a1b3a'], active: '#eafffb', inactive: '#a7e3dc', accent: '#4fe0c8' },
  { name: 'Orchid', bg: ['#1b0b2e', '#4a1e6b', '#9b3d8f', '#140a24'], active: '#fdeeff', inactive: '#dcb6f0', accent: '#e27bff' },
  { name: 'Saffron', bg: ['#2b1606', '#7a3b0c', '#c98a14', '#24100a'], active: '#fff8e3', inactive: '#f3d7a0', accent: '#ffc247' },
  { name: 'Nocturne', bg: ['#0a1030', '#1d2f6e', '#3f5bb5', '#120a2a'], active: '#eef2ff', inactive: '#b4c2f5', accent: '#7ea2ff' },
  { name: 'Moss', bg: ['#0d1f14', '#1f4d2e', '#5b8a3a', '#0b1a1f'], active: '#f1ffe8', inactive: '#bfe0a8', accent: '#9be36b' },
  { name: 'Rosewood', bg: ['#260a10', '#6b1d2b', '#b5485d', '#1a0b18'], active: '#fff0f2', inactive: '#f2b8c3', accent: '#ff7a95' },
  { name: 'Glacier', bg: ['#0b1d2b', '#1e4a6b', '#5d9cc2', '#0e1630'], active: '#f0fbff', inactive: '#b5dcf0', accent: '#73d2ff' }
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

export function curatedThemeFor(key: string): Theme {
  return CURATED[hash(key) % CURATED.length]!
}

type ThemeListener = (t: Theme) => void
const listeners = new Set<ThemeListener>()
export let currentTheme: Theme = BRAND

/** The WebGL background subscribes here (it cross-fades in JS; the UI cross-fades in CSS). */
export function onThemeChange(cb: ThemeListener): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Theme colours are registered @property <color>s, so a single assignment cross-fades in CSS. */
export function applyTheme(t: Theme): void {
  currentTheme = t
  for (const l of listeners) l(t)
  const r = document.documentElement.style
  t.bg.forEach((c, i) => r.setProperty(`--bg${i + 1}`, c))
  r.setProperty('--text-active', t.active)
  r.setProperty('--text-inactive', t.inactive)
  r.setProperty('--accent', t.accent)
}
