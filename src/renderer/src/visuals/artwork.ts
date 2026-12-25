import { Vibrant } from 'node-vibrant/browser'
import type { Theme } from './theme'
import { buildTheme, type PaletteInput } from './themeBuilder'

export interface ArtworkResult {
  /** Tiny blurred copy of the artwork (data URL) for the background layer. */
  url: string
  theme: Theme | null
}

/**
 * A tiny, already blurred copy. Stretched over the window it looks like a heavy blur, without the
 * browser having to blur a full-screen layer again on every frame.
 */
function blurredCopy(src: HTMLCanvasElement): string {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = Math.max(1, Math.round((64 * src.height) / src.width))
  const ctx = c.getContext('2d')!
  ctx.filter = 'blur(4px) saturate(1.35)'
  // Overdraw so the blur does not fade to transparent at the edges.
  ctx.drawImage(src, -6, -6, c.width + 12, c.height + 12)
  return c.toDataURL('image/png')
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('image decode failed'))
    img.src = src
  })
}

/**
 * Crops letterbox bars: YouTube 4:3 thumbnails (hqdefault/sddefault) carry a 16:9 frame with black
 * bars top and bottom, which would otherwise dominate the palette.
 */
function cropToContent(img: HTMLImageElement): HTMLCanvasElement {
  const sx = 0
  let sy = 0
  const sw = img.naturalWidth
  let sh = img.naturalHeight
  if (Math.abs(sw / sh - 4 / 3) < 0.02) {
    sh = Math.round((sw * 9) / 16)
    sy = Math.round((img.naturalHeight - sh) / 2)
  }
  const scale = Math.min(1, 160 / sw)
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(sw * scale))
  c.height = Math.max(1, Math.round(sh * scale))
  c.getContext('2d')!.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height)
  return c
}

/** Fetches artwork (first URL that works), extracts a palette and builds a theme. */
export async function themeFromArtwork(urls: string[], name: string): Promise<ArtworkResult | null> {
  for (const url of urls.filter(Boolean)) {
    const img = await window.lyricflow.fetchImage(url)
    if (!img) continue
    try {
      const blobUrl = URL.createObjectURL(new Blob([img.data as BlobPart], { type: img.mime }))
      const el = await loadImage(blobUrl)
      // YouTube serves a 120×90 grey placeholder when maxres does not exist: try the next URL.
      if (el.naturalWidth <= 120) {
        URL.revokeObjectURL(blobUrl)
        continue
      }
      const canvas = cropToContent(el)
      const palette = await Vibrant.from(canvas.toDataURL('image/png')).getPalette()
      const pick = (k: keyof typeof palette): PaletteInput['vibrant'] => {
        const s = palette[k]
        return s ? { hex: s.hex, population: s.population } : undefined
      }
      const theme = buildTheme(
        {
          vibrant: pick('Vibrant'),
          darkVibrant: pick('DarkVibrant'),
          lightVibrant: pick('LightVibrant'),
          muted: pick('Muted'),
          darkMuted: pick('DarkMuted'),
          lightMuted: pick('LightMuted')
        },
        name
      )
      URL.revokeObjectURL(blobUrl)
      return { url: blurredCopy(canvas), theme }
    } catch {
      // try the next URL
    }
  }
  return null
}

/** Highest-resolution first: maxres → sd → hq for YouTube; the given URLs otherwise. */
export function artworkCandidates(source: 'youtube' | 'spotify', trackId: string, hiRes: string, lowRes: string): string[] {
  if (source === 'youtube')
    return [
      `https://i.ytimg.com/vi/${trackId}/maxresdefault.jpg`,
      hiRes,
      `https://i.ytimg.com/vi/${trackId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${trackId}/hqdefault.jpg`,
      lowRes
    ]
  return [hiRes, lowRes]
}
