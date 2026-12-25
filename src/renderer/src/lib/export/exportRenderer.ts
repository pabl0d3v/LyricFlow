import type { LyricStyle } from '@shared/types'
import type { LyricLine } from '../lyrics/types'
import { emptyState, LOOKAHEAD_MS, type Timeline } from '../sync/timeline'
import type { Theme } from '../../visuals/theme'
import { MeshGradient } from '../../visuals/meshGradient'
import { hexToRgb } from '../../visuals/color'

/**
 * Deterministic frame renderer for MP4 export. Every frame is a pure function of time:
 * the same WebGL background (shader time = clip time), the same Timeline, and canvas
 * versions of the four lyric styles with time-based easing instead of springs.
 */
export interface ExportOptions {
  width: number
  height: number
  fps: number
  /** Clip range in player (video) time. */
  startMs: number
  endMs: number
  /** player time − lyric time (the app's total offset). */
  offsetMs: number
  style: LyricStyle
  theme: Theme
  timeline: Timeline
  artwork: HTMLImageElement | null
  footer: string
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const withAlpha = (hex: string, a: number): string => {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}
const ease = (v: number): number => 1 - Math.pow(1 - clamp01(v), 3)
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k

interface Row {
  words: { j: number; w: number }[]
  width: number
}
interface Layout {
  rows: Row[]
  px: number
  lineH: number
  height: number
  space: number
}

export class ExportRenderer {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private mesh: MeshGradient | null
  private layouts = new Map<string, Layout>()
  private state = emptyState()
  private sung: number[]
  private sungPos = new Map<number, number>()

  /** Pre-blurred artwork: a tiny copy, smoothly upscaled each frame (no per-frame blur filter). */
  private art: HTMLCanvasElement | null = null
  /** Rendered dim/blurred lines for Flow, reused across frames (they only move and fade). */
  private lineCache = new Map<string, { canvas: HTMLCanvasElement; pad: number }>()

  constructor(private readonly o: ExportOptions) {
    this.canvas = document.createElement('canvas')
    this.canvas.width = o.width
    this.canvas.height = o.height
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
    this.mesh = MeshGradient.createOffscreen(o.width / 2, o.height / 2, o.theme)
    this.sung = o.timeline.lines.map((l, i) => (l.isBreak ? -1 : i)).filter((i) => i >= 0)
    this.sung.forEach((li, k) => this.sungPos.set(li, k))
    if (o.artwork) {
      const a = document.createElement('canvas')
      a.width = 48
      a.height = Math.max(1, Math.round((48 * o.artwork.naturalHeight) / o.artwork.naturalWidth))
      a.getContext('2d')!.drawImage(o.artwork, 0, 0, a.width, a.height)
      this.art = a
    }
  }

  /** Draws a non-active Flow line from the cache (rendered once per line and blur level). */
  private drawCachedLine(line: LyricLine, cx: number, top: number, lay: Layout, alpha: number, blur: number, color: string): void {
    const key = `${line.index}|${lay.px}|${Math.round(blur * 2)}`
    let hit = this.lineCache.get(key)
    if (!hit) {
      const pad = Math.ceil(blur * 3 + lay.px * 0.4)
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(this.o.width * 0.84 + pad * 2)
      canvas.height = Math.ceil(lay.height + pad * 2)
      const main = this.ctx
      this.ctx = canvas.getContext('2d')!
      this.drawLine(line, canvas.width / 2, pad, lay, { alpha: 1, fill: () => 0, active: color, dim: color, blur })
      this.ctx = main
      hit = { canvas, pad }
      this.lineCache.set(key, hit)
    }
    const c = this.ctx
    c.save()
    c.globalAlpha = alpha
    c.drawImage(hit.canvas, cx - hit.canvas.width / 2, top - hit.pad)
    c.restore()
  }

  get frameCount(): number {
    return Math.max(1, Math.round(((this.o.endMs - this.o.startMs) / 1000) * this.o.fps))
  }

  private get unit(): number {
    return Math.min(this.o.width, this.o.height) / 1080
  }

  private font(px: number, rtl: boolean): string {
    return rtl ? `700 ${px}px "IBM Plex Sans Arabic"` : `800 ${px}px "Manrope Variable", "IBM Plex Sans Arabic"`
  }

  private layout(line: LyricLine, px: number, maxW: number): Layout {
    const key = `${line.index}|${px}|${maxW}`
    const hit = this.layouts.get(key)
    if (hit) return hit
    const c = this.ctx
    c.font = this.font(px, line.rtl)
    const space = c.measureText(' ').width * (line.rtl ? 1.45 : 1)
    const rows: Row[] = []
    let row: Row = { words: [], width: 0 }
    line.words.forEach((w, j) => {
      const width = c.measureText(w.text).width
      const next = row.words.length ? row.width + space + width : width
      if (row.words.length && next > maxW) {
        rows.push(row)
        row = { words: [], width: 0 }
      }
      row.width = row.words.length ? row.width + space + width : width
      row.words.push({ j, w: width })
    })
    if (row.words.length) rows.push(row)
    // Shrink lines that would need more than 3 rows.
    if (rows.length > 3 && px > 24) return this.layout(line, Math.round(px * 0.85), maxW)
    const lineH = px * (line.rtl ? 1.58 : 1.16)
    const l: Layout = { rows, px, lineH, height: rows.length * lineH, space }
    this.layouts.set(key, l)
    return l
  }

  /**
   * Draws a wrapped, centred line with per-word fill p(j) and optional per-word transform.
   * RTL lines are laid out right-to-left; the fill sweeps right-to-left too.
   */
  private drawLine(
    line: LyricLine,
    cx: number,
    top: number,
    lay: Layout,
    opts: {
      alpha: number
      fill: (j: number) => number
      active: string
      dim: string
      hard?: boolean
      blur?: number
      word?: (j: number) => { dy: number; s: number; a: number; glow: number }
    }
  ): void {
    const c = this.ctx
    c.save()
    c.font = this.font(lay.px, line.rtl)
    c.textBaseline = 'alphabetic'
    // RTL words are drawn as RTL text (right-aligned at their right edge) so punctuation like ، lands correctly.
    c.textAlign = line.rtl ? 'right' : 'left'
    c.direction = line.rtl ? 'rtl' : 'ltr'
    c.globalAlpha = opts.alpha
    c.filter = opts.blur ? `blur(${opts.blur.toFixed(1)}px)` : 'none'
    lay.rows.forEach((row, r) => {
      const y = top + r * lay.lineH + lay.px * (line.rtl ? 1.02 : 0.92)
      let x = line.rtl ? cx + row.width / 2 : cx - row.width / 2
      for (const { j, w } of row.words) {
        if (line.rtl) x -= w
        const text = line.words[j]!.text
        const p = opts.fill(j)
        if (p <= 0) c.fillStyle = opts.dim
        else if (p >= 1) c.fillStyle = opts.active
        else {
          const g = c.createLinearGradient(line.rtl ? x + w : x, 0, line.rtl ? x : x + w, 0)
          const a = opts.hard ? p : clamp01(p * 1.25 - 0.25)
          const b = opts.hard ? p : clamp01(p * 1.25)
          g.addColorStop(0, opts.active)
          g.addColorStop(a, opts.active)
          g.addColorStop(Math.max(a, b), opts.dim)
          g.addColorStop(1, opts.dim)
          c.fillStyle = g
        }
        const tf = opts.word?.(j)
        if (tf) {
          c.save()
          c.globalAlpha = opts.alpha * tf.a
          c.translate(x + w / 2, y + tf.dy)
          c.scale(tf.s, tf.s)
          if (tf.glow > 0) {
            c.shadowColor = this.o.theme.accent
            c.shadowBlur = tf.glow
          }
          c.fillText(text, line.rtl ? w / 2 : -w / 2, 0)
          c.restore()
        } else c.fillText(text, line.rtl ? x + w : x, y)
        x = line.rtl ? x - lay.space : x + w + lay.space
      }
    })
    c.restore()
  }

  private wordP(line: LyricLine, j: number, t: number): number {
    const w = line.words[j]
    if (!w) return 0
    return clamp01((t - w.startMs) / Math.max(1, w.endMs - w.startMs))
  }

  private drawBreak(cx: number, cy: number, progress: number, remainingMs: number, t: number): void {
    const c = this.ctx
    const u = this.unit
    const r = 15 * u
    const breathe = 0.97 + 0.15 * Math.sin((t / 2400) * Math.PI * 2)
    c.save()
    for (let i = 0; i < 3; i++) {
      const fill = clamp01(progress * 3 - i)
      c.globalAlpha = 0.25 + 0.75 * fill
      c.fillStyle = this.o.theme.active
      c.beginPath()
      c.arc(cx - 90 * u + i * 50 * u, cy, r * breathe, 0, Math.PI * 2)
      c.fill()
    }
    const rx = cx + 75 * u
    c.globalAlpha = 1
    c.lineWidth = 5 * u
    c.strokeStyle = 'rgba(255,255,255,0.18)'
    c.beginPath()
    c.arc(rx, cy, 26 * u, 0, Math.PI * 2)
    c.stroke()
    c.strokeStyle = this.o.theme.accent
    c.lineCap = 'round'
    c.beginPath()
    c.arc(rx, cy, 26 * u, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress)
    c.stroke()
    c.fillStyle = this.o.theme.inactive
    c.font = `700 ${Math.round(30 * u)}px "Manrope Variable"`
    c.textBaseline = 'middle'
    c.fillText(String(Math.ceil(remainingMs / 1000)), rx + 44 * u, cy + 1)
    c.restore()
  }

  /** Focus line (sung index) and when it became the focus. */
  private focusAt(t: number): { k: number; since: number; inBreak: boolean } {
    const s = this.o.timeline.at(t, this.state)
    const lines = this.o.timeline.lines
    if (s.inBreak && t + LOOKAHEAD_MS < s.inBreak.endMs) {
      const k = this.sungPos.get(s.inBreak.beforeLine) ?? 0
      return { k, since: s.inBreak.startMs, inBreak: true }
    }
    let li = s.focusIndex
    while (li >= 0 && lines[li]?.isBreak) li++
    const k = li >= 0 ? (this.sungPos.get(li) ?? 0) : 0
    const line = lines[this.sung[k] ?? 0]
    return { k, since: (line?.startMs ?? 0) - LOOKAHEAD_MS, inBreak: false }
  }

  renderFrame(i: number): void {
    const { width: W, height: H, theme } = this.o
    const c = this.ctx
    const playerT = this.o.startMs + (i * 1000) / this.o.fps
    const t = playerT - this.o.offsetMs
    const u = this.unit

    // Background: same shader as the app, deterministic shader time.
    if (this.mesh) {
      this.mesh.renderAtTime(10 + playerT / 1000)
      c.drawImage(this.mesh.canvasEl, 0, 0, W, H)
    } else {
      c.fillStyle = theme.bg[3]
      c.fillRect(0, 0, W, H)
    }
    if (this.art) {
      const img = this.art
      const zoom = 1.25 + 0.08 * Math.sin(playerT / 20000)
      const s = Math.max(W / img.width, H / img.height) * zoom
      c.save()
      c.globalAlpha = 0.45
      c.globalCompositeOperation = 'soft-light'
      c.imageSmoothingEnabled = true
      c.imageSmoothingQuality = 'high'
      c.drawImage(img, (W - img.width * s) / 2, (H - img.height * s) / 2, img.width * s, img.height * s)
      c.restore()
    }

    const lines = this.o.timeline.lines
    const f = this.focusAt(t)
    const maxW = W * 0.84
    const basePx = Math.round((W < H ? 76 : 84) * u)
    const active = theme.active
    const dim = withAlpha(theme.inactive, 0.45)
    const cx = W / 2
    const style = this.o.style

    if (style === 'flow') {
      // Vertical list, active line at 40% height, eased scroll between focus lines.
      const gap = 34 * u
      const ys: number[] = []
      let y = 0
      const lays = this.sung.map((li) => this.layout(lines[li]!, basePx, maxW))
      lays.forEach((l) => {
        ys.push(y)
        y += l.height + gap
      })
      const offFor = (k: number): number => (ys[k] ?? 0) + (lays[k]?.height ?? 0) / 2 - H * 0.4
      const e = ease((t - f.since) / 700)
      const off = lerp(offFor(Math.max(0, f.k - 1)), offFor(f.k), f.k === 0 ? 1 : e)
      this.sung.forEach((li, k) => {
        const top = (ys[k] ?? 0) - off
        const l = lays[k]!
        if (top > H || top + l.height < 0) return
        const d = Math.abs(k - f.k)
        const isActive = d === 0 && !f.inBreak
        if (isActive)
          this.drawLine(lines[li]!, cx, top, l, { alpha: 1, fill: (j) => this.wordP(lines[li]!, j, t), active, dim })
        else this.drawCachedLine(lines[li]!, cx, top, l, Math.max(0.14, 0.55 - 0.09 * d), Math.min(d, 4) * 1.4 * u, theme.inactive)
      })
      if (f.inBreak) {
        const s = this.o.timeline.at(t)
        // Just above the upcoming line, wherever the scroll currently puts it.
        if (s.inBreak) this.drawBreak(cx, (ys[f.k] ?? 0) - off - 70 * u, s.breakProgress, s.inBreak.endMs - t, t)
      }
    } else {
      const s = this.o.timeline.at(t)
      const curLi = this.sung[f.k]
      const prevLi = f.k > 0 ? this.sung[f.k - 1] : undefined
      const nextLi = this.sung[f.k + 1]
      const e = ease((t - f.since) / 550)
      const centerY = H * (style === 'karaoke' ? 0.4 : 0.45)
      const px = style === 'karaoke' ? Math.round(basePx * 0.9) : style === 'kinetic' ? Math.round(basePx * 1.15) : Math.round(basePx * 1.1)

      if (f.inBreak && s.inBreak) this.drawBreak(cx, centerY, s.breakProgress, s.inBreak.endMs - t, t)

      // Outgoing line (crossfade / exit)
      if (prevLi !== undefined && e < 1 && !f.inBreak) {
        const l = this.layout(lines[prevLi]!, px, maxW)
        this.drawLine(lines[prevLi]!, cx, centerY - l.height / 2 - 60 * u * e, l, {
          alpha: 1 - e,
          fill: () => 1,
          active: style === 'karaoke' ? theme.accent : active,
          dim,
          blur: 10 * u * e
        })
      }
      if (curLi !== undefined) {
        const line = lines[curLi]!
        const l = this.layout(line, px, maxW)
        const top = f.inBreak ? centerY + 120 * u : centerY - l.height / 2 + (1 - e) * 40 * u
        if (f.inBreak) {
          // Upcoming line previews faintly below the break indicator.
          const small = this.layout(line, Math.round(px * 0.55), maxW)
          this.drawLine(line, cx, top, small, { alpha: 0.3, fill: () => 0, active, dim: theme.inactive })
        } else if (style === 'kinetic') {
          this.drawLine(line, cx, top, l, {
            alpha: 1,
            fill: () => 1,
            active,
            dim,
            word: (j) => {
              const w = line.words[j]!
              const enter = ease((t - (w.startMs - 120)) / 380)
              const p = this.wordP(line, j, t)
              const held = w.endMs - w.startMs >= 650 && p > 0 ? p : 0
              return { a: enter, s: 0.6 + 0.4 * enter + 0.16 * held, dy: (1 - enter) * px * 0.5, glow: held * 34 * u }
            }
          })
        } else {
          const hard = style === 'karaoke'
          this.drawLine(line, cx, top, l, {
            alpha: e,
            fill: (j) => this.wordP(line, j, t),
            active: hard ? theme.accent : active,
            dim: hard ? withAlpha(active, 0.78) : dim,
            hard,
            word: (j) => {
              const p = this.wordP(line, j, t)
              const now = p > 0 && p < 1
              if (!now) return { a: 1, s: 1, dy: 0, glow: 0 }
              return hard
                ? { a: 1, s: 1, dy: -0.12 * px * Math.sin(Math.PI * Math.min(1, p * 2.5)), glow: 0 }
                : { a: 1, s: 1 + 0.1 * Math.sin(Math.PI * p), dy: 0, glow: 18 * u * Math.sin(Math.PI * p) }
            }
          })
        }
        // Next line preview (Spotlight / Karaoke)
        if (!f.inBreak && nextLi !== undefined && style !== 'kinetic') {
          const nl = lines[nextLi]!
          const npx = style === 'karaoke' ? px : Math.round(px * 0.5)
          const lay = this.layout(nl, npx, maxW)
          this.drawLine(nl, cx, centerY + l.height / 2 + (style === 'karaoke' ? 50 : 80) * u, lay, {
            alpha: (style === 'karaoke' ? 0.55 : 0.3) * e,
            fill: () => 0,
            active,
            dim: theme.inactive,
            blur: style === 'spotlight' ? 1.5 * u : 0
          })
        }
      }
    }

    // Footer: a soft dark band so lyrics never collide with the title line, then title and artist.
    const band = c.createLinearGradient(0, H * 0.84, 0, H)
    band.addColorStop(0, withAlpha(theme.bg[3], 0))
    band.addColorStop(1, withAlpha(theme.bg[3], 0.92))
    c.fillStyle = band
    c.fillRect(0, H * 0.84, W, H * 0.16)
    c.save()
    c.globalAlpha = 0.75
    c.fillStyle = theme.inactive
    c.font = `700 ${Math.round(30 * u)}px "Manrope Variable", "IBM Plex Sans Arabic"`
    c.textAlign = 'center'
    c.fillText(this.o.footer, cx, H - 90 * u)
    c.restore()
  }

  pixels(): Uint8Array {
    const d = this.ctx.getImageData(0, 0, this.o.width, this.o.height).data
    return new Uint8Array(d.buffer, d.byteOffset, d.byteLength)
  }

  destroy(): void {
    this.mesh?.destroy()
  }
}

/** Makes sure the canvas has the bundled fonts before the first frame. */
export async function loadExportFonts(): Promise<void> {
  await Promise.all([
    document.fonts.load('800 64px "Manrope Variable"'),
    document.fonts.load('700 64px "IBM Plex Sans Arabic"'),
    document.fonts.load('700 64px "IBM Plex Sans Arabic"', 'تملي')
  ]).catch(() => undefined)
}
