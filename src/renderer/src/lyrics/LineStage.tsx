import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { onFrame } from '../lib/frame'
import { emptyState, LOOKAHEAD_MS, type Timeline } from '../lib/sync/timeline'
import type { LyricLine } from '../lib/lyrics/types'
import { seekToLyric } from '../player/controller'
import { useSettings } from '../store/settings'
import { usePlayer } from '../store/player'
import { beat } from '../visuals/beat'
import { BREAK_RING_CIRCUMFERENCE } from './flowEngine'
import { BreakDots } from './FlowLyrics'

/**
 * Kinetic, Spotlight and Karaoke share one engine: a small window of lines around the current one
 * (slot -1 = leaving, 0 = current, 1 = next). React re-renders only when the line changes;
 * word fills, entrances and glows are driven per frame through CSS variables and classes.
 */
export type LineVariant = 'kinetic' | 'spotlight' | 'karaoke'

/** Words held at least this long grow and glow in Kinetic. */
const HELD_MS = 650
/** Kinetic words enter slightly before they are sung. */
const ENTER_EARLY_MS = 120

function sungIndex(lines: LyricLine[], i: number, dir: 1 | -1): number {
  let j = i
  while (j >= 0 && j < lines.length && lines[j]!.isBreak) j += dir
  return j >= 0 && j < lines.length ? j : -1
}

interface View {
  cur: number // current (or upcoming during a break) sung line, -1 before anything
  inBreak: boolean
}

export function LineStage({ timeline, variant }: { timeline: Timeline; variant: LineVariant }): React.JSX.Element {
  const settings = useSettings((s) => s.settings)
  const translations = usePlayer((s) => s.translations)
  const lines = timeline.lines
  const firstSung = sungIndex(lines, 0, 1)
  const [view, setView] = useState<View>({ cur: firstSung, inBreak: true })
  const viewRef = useRef(view)
  viewRef.current = view
  const stageRef = useRef<HTMLDivElement>(null)
  const lineEls = useRef(new Map<number, HTMLDivElement>())
  const breakRef = useRef<HTMLDivElement>(null)

  // Per-frame driver.
  useEffect(() => {
    const st = emptyState()
    const lastP = new WeakMap<HTMLElement, number>()
    let wordsOf: HTMLElement | undefined
    let words: HTMLElement[] = []
    let lastBeat = 0
    return onFrame((t) => {
      const s = timeline.at(t, st)
      const breakNow = !!s.inBreak && t + LOOKAHEAD_MS < s.inBreak.endMs
      let cur: number
      if (breakNow) cur = s.inBreak!.beforeLine >= 0 ? sungIndex(lines, s.inBreak!.beforeLine, 1) : -1
      else cur = s.focusIndex >= 0 ? sungIndex(lines, s.focusIndex, 1) : firstSung
      const v = viewRef.current
      if (cur !== v.cur || breakNow !== v.inBreak) setView({ cur, inBreak: breakNow })

      // Word fill / entrance / glow on the current line (not during a break).
      const el = !breakNow && cur >= 0 ? lineEls.current.get(cur) : undefined
      const line = cur >= 0 ? lines[cur] : undefined
      if (el && line) {
        if (el !== wordsOf) {
          wordsOf = el
          words = [...el.querySelectorAll<HTMLElement>('.w')]
        }
        if (Math.abs(beat.visual - lastBeat) > 0.02) {
          lastBeat = beat.visual
          el.style.setProperty('--beat', lastBeat.toFixed(2))
        }
        line.words.forEach((w, j) => {
          const span = words[j]
          if (!span) return
          const p = Math.max(0, Math.min(1, (t - w.startMs) / Math.max(1, w.endMs - w.startMs)))
          if (Math.abs((lastP.get(span) ?? -1) - p) > 0.002) {
            lastP.set(span, p)
            span.style.setProperty('--p', p.toFixed(3))
          }
          span.classList.toggle('in', t >= w.startMs - ENTER_EARLY_MS)
          span.classList.toggle('now', p > 0 && p < 1)
        })
      }

      // Instrumental break: dots fill in thirds + countdown ring.
      const br = breakRef.current
      if (br && breakNow && s.inBreak) {
        br.style.setProperty('--bp', s.breakProgress.toFixed(3))
        const ring = br.querySelector<SVGCircleElement>('.ring-fg')
        if (ring) ring.style.strokeDashoffset = String(BREAK_RING_CIRCUMFERENCE * (1 - s.breakProgress))
        const count = br.querySelector<HTMLElement>('.count')
        const sec = String(Math.ceil((s.inBreak.endMs - t) / 1000))
        if (count && count.textContent !== sec) count.textContent = sec
      }
    })
  }, [timeline, lines, firstSung])

  const [stageSize, setStageSize] = useState('')
  // Stage height drives slot positions (in px, so they don't depend on the window size).
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      el.style.setProperty('--h', `${el.clientHeight}px`)
      setStageSize(`${el.clientWidth}x${el.clientHeight}`)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Auto-scale long lines so the current line always fits (one layout read per line change).
  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const H = stage.clientHeight
    const maxH = H * (variant === 'karaoke' ? 0.3 : variant === 'kinetic' ? 0.62 : 0.42)
    const nextIdx = view.cur >= 0 ? sungIndex(lines, view.cur + 1, 1) : -1
    const cur = lineEls.current.get(view.cur)
    const next = nextIdx >= 0 ? lineEls.current.get(nextIdx) : undefined
    for (const el of [cur, next]) {
      if (!el) continue
      el.style.setProperty('--fit', '1')
      const h = el.offsetHeight
      if (h > maxH) el.style.setProperty('--fit', Math.max(0.45, Math.sqrt(maxH / h) * 0.98).toFixed(3))
    }
    if (!cur) return
    // The translation hangs below the current line: lift the pair so it stays centred together, and
    // put the next line under both, however tall they are.
    const tr = view.inBreak ? 0 : (cur.querySelector<HTMLElement>('.lyric-tr')?.offsetHeight ?? 0)
    cur.style.setProperty('--tr', `${tr}px`)
    if (next && variant !== 'kinetic') {
      const karaoke = variant === 'karaoke'
      const bottom = -H * (karaoke ? 0.1 : 0.06) + cur.offsetHeight / 2 + tr / 2
      const half = (next.offsetHeight / 2) * (karaoke ? 1 : 0.48)
      const y = Math.max(H * (karaoke ? 0.14 : 0.27), bottom + H * 0.05 + half)
      next.style.setProperty('--y', `${Math.round(y)}px`)
    }
  }, [view, variant, lines, settings.fontScale, settings.font, translations, stageSize])

  const prev = view.cur >= 0 ? sungIndex(lines, view.cur - 1, -1) : -1
  const next = view.cur >= 0 ? sungIndex(lines, view.cur + 1, 1) : -1
  const slots: [number, number][] = []
  if (prev >= 0) slots.push([prev, -1])
  if (view.cur >= 0) slots.push([view.cur, view.inBreak ? 1 : 0])
  if (next >= 0 && !view.inBreak) slots.push([next, 1])

  return (
    <div
      ref={stageRef}
      className={`ls ls-${variant} intensity-${settings.intensity}${settings.reduceMotion ? ' reduced' : ''} font-${settings.font}`}
      style={{ '--font-scale': settings.fontScale } as React.CSSProperties}
    >
      <div ref={breakRef} className={`ls-break fl-break${view.inBreak ? ' active' : ''}`}>
        <BreakDots />
      </div>
      {slots.map(([idx, slot]) => {
        const line = lines[idx]!
        return (
          <div
            key={idx}
            ref={(el) => {
              if (el) lineEls.current.set(idx, el)
              else lineEls.current.delete(idx)
            }}
            className={`ls-line slot${slot === -1 ? 'm1' : slot}${line.rtl ? ' rtl' : ''}`}
            dir={line.rtl ? 'rtl' : 'ltr'}
            onClick={() => seekToLyric(line.startMs)}
          >
            {line.words.map((w, j) => {
              const dur = w.endMs - w.startMs
              const letters = w.text.replace(/[^\p{L}\p{N}]/gu, '').length
              return (
                <span key={j}>
                  <span
                    className="w"
                    data-m={(idx * 7 + j * 3) % 4}
                    data-held={dur >= HELD_MS ? '' : undefined}
                    data-size={letters <= 2 ? 's' : dur >= HELD_MS * 1.6 || letters >= 9 ? 'l' : undefined}
                    style={{ '--i': j } as React.CSSProperties}
                  >
                    {w.text}
                  </span>{' '}
                </span>
              )
            })}
            {/* Only the line being sung is translated here; the leaving line fades its own out. */}
            {slot !== 1 && translations?.[idx] && (
              <div className="lyric-tr" dir="auto">
                {translations[idx]}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
