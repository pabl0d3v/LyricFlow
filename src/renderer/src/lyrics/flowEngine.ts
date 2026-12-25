import type { Intensity } from '@shared/types'
import { emptyState, LOOKAHEAD_MS, type Timeline } from '../lib/sync/timeline'
import { Spring, dampingFor } from '../visuals/spring'
import { beat } from '../visuals/beat'
import type { StageItems } from './items'

export interface FlowOptions {
  intensity: Intensity
  reduceMotion: boolean
  /** Active line sits this far down the stage (0–1). */
  anchor: number
}

const PROFILE: Record<Intensity, { stiffness: number; zeta: number; staggerMs: number }> = {
  subtle: { stiffness: 120, zeta: 1, staggerMs: 22 },
  normal: { stiffness: 150, zeta: 0.84, staggerMs: 38 },
  wild: { stiffness: 190, zeta: 0.66, staggerMs: 55 }
}

/** Lines further than this from the focus are off-screen: hidden and not animated. */
const FAR = 9

const RING_C = 2 * Math.PI * 15

/**
 * Drives the Flow style imperatively (no React re-render per frame):
 *  - one spring per item → staggered, physical scrolling
 *  - distance from the focus line → CSS variable --d (opacity, blur and scale transition in CSS)
 *  - word fill → CSS variable --p per word of the active line only
 */
export class FlowEngine {
  private springs: Spring[] = []
  private tops: number[] = []
  private heights: number[] = []
  private words: HTMLElement[][] = []
  private stageH = 0
  private focus = -2
  private activeItem = -1
  private nowWord = -1
  private userScroll = 0
  private userScrollTimer = 0
  private state = emptyState()
  private lastP: Float32Array[] = []
  private started = false
  private browsing = false
  private lastBeat = 0
  private opts: FlowOptions

  constructor(
    private readonly stage: HTMLElement,
    private readonly itemEls: HTMLElement[],
    private readonly data: StageItems,
    private readonly tl: Timeline,
    opts: FlowOptions
  ) {
    this.opts = opts
    this.words = itemEls.map((el) => Array.from(el.querySelectorAll<HTMLElement>('.w')))
    this.lastP = this.words.map((w) => new Float32Array(w.length).fill(-1))
    this.springs = itemEls.map(() => new Spring(0))
    this.configure(opts)
    this.measure()
  }

  configure(opts: FlowOptions): void {
    this.opts = opts
    const p = PROFILE[opts.intensity]
    for (const s of this.springs) {
      s.stiffness = opts.reduceMotion ? 260 : p.stiffness
      s.damping = dampingFor(s.stiffness, opts.reduceMotion ? 1.1 : p.zeta)
    }
    this.retarget(true)
  }

  measure(): void {
    this.stageH = this.stage.clientHeight
    this.tops = this.itemEls.map((el) => el.offsetTop)
    this.heights = this.itemEls.map((el) => el.offsetHeight)
    this.retarget(true)
  }

  private baseFor(item: number): number {
    const i = Math.max(0, Math.min(item, this.itemEls.length - 1))
    const top = this.tops[i] ?? 0
    const h = this.heights[i] ?? 0
    return -(top + h / 2 - this.stageH * this.opts.anchor) + this.userScroll
  }

  private retarget(immediate = false): void {
    if (!this.itemEls.length) return
    const focus = Math.max(0, this.focus)
    const base = this.baseFor(focus)
    const prevBase = this.springs[focus]?.target ?? base
    const now = performance.now()
    const stagger = this.opts.reduceMotion ? 0 : PROFILE[this.opts.intensity].staggerMs
    // Long jumps (seek): start just outside the destination instead of scrolling through the song.
    const jump = Math.abs(base - prevBase) > this.stageH * 1.4
    this.springs.forEach((s, i) => {
      if (!this.browsing && Math.abs(i - focus) > FAR) {
        // Off-screen: move it straight there, no animation work.
        if (s.value !== base || s.target !== base) {
          s.snap(base)
          this.itemEls[i]!.style.transform = `translate3d(0, ${base.toFixed(2)}px, 0)`
        }
        return
      }
      if (jump) {
        s.snap(base + Math.sign(prevBase - base) * this.stageH * 0.25)
      }
      const d = i - focus
      const delay = immediate || d < -1 ? 0 : Math.min(d + 1, 9) * stagger
      s.setTarget(base, delay, now)
    })
  }

  private setFocus(item: number): void {
    if (item === this.focus) return
    this.focus = item
    const f = Math.max(0, item)
    this.itemEls.forEach((el, i) => {
      const d = Math.min(Math.abs(i - f), 6)
      if (el.dataset.d !== String(d)) {
        el.dataset.d = String(d)
        el.style.setProperty('--d', String(d))
      }
      el.classList.toggle('far', !this.browsing && Math.abs(i - f) > FAR)
      el.classList.toggle('past', i < f)
    })
    this.retarget()
  }

  private setActive(item: number): void {
    if (item === this.activeItem) return
    const prev = this.itemEls[this.activeItem]
    if (prev) {
      prev.classList.remove('active')
      prev.style.removeProperty('--beat')
      // A finished line keeps its words fully lit while it fades out.
      this.words[this.activeItem]?.forEach((w) => {
        w.style.setProperty('--p', '1')
        w.classList.remove('now')
      })
      this.lastP[this.activeItem]?.fill(-1)
    }
    this.activeItem = item
    this.nowWord = -1
    const next = this.itemEls[item]
    if (next) {
      next.classList.add('active')
      this.words[item]?.forEach((w) => w.style.setProperty('--p', '0'))
    }
  }

  /** While the user scrolls by hand every line is shown and moves; afterwards far lines rest again. */
  private setBrowsing(v: boolean): void {
    if (v === this.browsing) return
    this.browsing = v
    const f = Math.max(0, this.focus)
    this.itemEls.forEach((el, i) => el.classList.toggle('far', !v && Math.abs(i - f) > FAR))
  }

  onWheel(deltaY: number): void {
    this.setBrowsing(true)
    this.userScroll -= deltaY
    this.springs.forEach((s) => s.setTarget(s.target - deltaY))
    window.clearTimeout(this.userScrollTimer)
    this.userScrollTimer = window.setTimeout(() => {
      this.userScroll = 0
      this.setBrowsing(false)
      this.retarget()
    }, 2500)
  }

  frame(t: number, dt: number): void {
    const s = this.tl.at(t, this.state)
    const { lineToItem, breakToItem } = this.data

    let focusItem: number
    let activeItem = -1
    if (s.inBreak && t + LOOKAHEAD_MS < s.inBreak.endMs) {
      focusItem = breakToItem.get(s.inBreak) ?? 0
      activeItem = focusItem
    } else {
      focusItem = s.focusIndex >= 0 ? (lineToItem[s.focusIndex] ?? 0) : 0
      const line = s.lineIndex >= 0 ? this.tl.lines[s.lineIndex] : undefined
      if (line && !line.isBreak) activeItem = lineToItem[s.lineIndex] ?? -1
    }
    this.setFocus(focusItem)
    if (!this.started) {
      // First frame: appear in place instead of sweeping in from the top.
      this.started = true
      const base = this.baseFor(Math.max(0, focusItem))
      this.springs.forEach((sp) => sp.snap(base))
      this.itemEls.forEach((el) => (el.style.transform = `translate3d(0, ${base.toFixed(2)}px, 0)`))
    }
    this.setActive(activeItem)

    const item = this.data.items[activeItem]
    if (item?.kind === 'line') this.updateWords(activeItem, t)
    else if (item?.kind === 'break') this.updateBreak(activeItem, s.breakProgress, s.inBreak!.endMs - t)

    // The beat is set on the active line only, so nothing else is restyled.
    if (Math.abs(beat.visual - this.lastBeat) > 0.02) {
      this.lastBeat = beat.visual
      this.itemEls[activeItem]?.style.setProperty('--beat', beat.visual.toFixed(2))
    }

    const now = performance.now()
    for (let i = 0; i < this.springs.length; i++) {
      const sp = this.springs[i]!
      const prev = sp.value
      sp.step(dt, now)
      if (Math.abs(prev - sp.value) > 0.01) {
        this.itemEls[i]!.style.transform = `translate3d(0, ${sp.value.toFixed(2)}px, 0)`
      }
    }
  }

  private updateWords(item: number, t: number): void {
    const item0 = this.data.items[item]
    if (item0?.kind !== 'line') return
    const words = item0.line.words
    const els = this.words[item]!
    const last = this.lastP[item]!
    let now = -1
    for (let j = 0; j < els.length; j++) {
      const w = words[j]
      if (!w) continue
      const p = Math.max(0, Math.min(1, (t - w.startMs) / Math.max(1, w.endMs - w.startMs)))
      if (p > 0 && p < 1) now = j
      if (Math.abs(p - last[j]!) > 0.002) {
        last[j] = p
        els[j]!.style.setProperty('--p', p.toFixed(3))
      }
    }
    if (now !== this.nowWord) {
      if (this.nowWord >= 0) els[this.nowWord]?.classList.remove('now')
      if (now >= 0) els[now]?.classList.add('now')
      this.nowWord = now
    }
  }

  private updateBreak(item: number, progress: number, remainingMs: number): void {
    const el = this.itemEls[item]
    if (!el) return
    el.style.setProperty('--bp', progress.toFixed(3))
    const ring = el.querySelector<SVGCircleElement>('.ring-fg')
    if (ring) ring.style.strokeDashoffset = String(RING_C * (1 - progress))
    const count = el.querySelector<HTMLElement>('.count')
    if (count) {
      const sec = String(Math.ceil(remainingMs / 1000))
      if (count.textContent !== sec) count.textContent = sec
    }
  }

  destroy(): void {
    window.clearTimeout(this.userScrollTimer)
  }
}

export const BREAK_RING_CIRCUMFERENCE = RING_C
