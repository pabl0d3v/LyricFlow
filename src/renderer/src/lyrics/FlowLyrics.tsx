import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Timeline } from '../lib/sync/timeline'
import { onFrame } from '../lib/frame'
import { seekToLyric } from '../player/controller'
import { useSettings } from '../store/settings'
import { usePlayer } from '../store/player'
import { buildItems } from './items'
import { BREAK_RING_CIRCUMFERENCE, FlowEngine } from './flowEngine'

export function BreakDots(): React.JSX.Element {
  return (
    <div className="break-dots" aria-label="Instrumental">
      <svg className="ring" viewBox="0 0 36 36" aria-hidden>
        <circle className="ring-bg" cx="18" cy="18" r="15" />
        <circle
          className="ring-fg"
          cx="18"
          cy="18"
          r="15"
          strokeDasharray={BREAK_RING_CIRCUMFERENCE}
          strokeDashoffset={BREAK_RING_CIRCUMFERENCE}
        />
      </svg>
      <span className="dot d1" />
      <span className="dot d2" />
      <span className="dot d3" />
      <span className="count" />
    </div>
  )
}

export function FlowLyrics({ timeline }: { timeline: Timeline }): React.JSX.Element {
  const settings = useSettings((s) => s.settings)
  const translations = usePlayer((s) => s.translations)
  const translating = usePlayer((s) => s.translating)
  const stageRef = useRef<HTMLDivElement>(null)
  const itemRefs = useRef<HTMLDivElement[]>([])
  const engineRef = useRef<FlowEngine | null>(null)
  const data = useMemo(() => buildItems(timeline), [timeline])

  const opts = useMemo(
    () => ({ intensity: settings.intensity, reduceMotion: settings.reduceMotion, anchor: 0.38 }),
    [settings.intensity, settings.reduceMotion]
  )
  const optsRef = useRef(opts)
  optsRef.current = opts

  useLayoutEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const engine = new FlowEngine(stage, itemRefs.current.slice(0, data.items.length), data, timeline, optsRef.current)
    engineRef.current = engine
    const off = onFrame((t, dt) => engine.frame(t, dt))
    const ro = new ResizeObserver(() => engine.measure())
    ro.observe(stage)
    void document.fonts.ready.then(() => engine.measure())
    return () => {
      off()
      ro.disconnect()
      engine.destroy()
      engineRef.current = null
    }
  }, [data, timeline])

  useEffect(() => engineRef.current?.configure(opts), [opts])
  // Font, size and spacing change the layout.
  useLayoutEffect(() => engineRef.current?.measure(), [settings.fontScale, settings.lineSpacing, settings.font, translations, translating])

  return (
    <div
      ref={stageRef}
      className={`flow intensity-${settings.intensity}${settings.reduceMotion ? ' reduced' : ''}`}
      style={
        {
          '--font-scale': settings.fontScale,
          '--line-spacing': settings.lineSpacing,
          '--blur-step': `${settings.reduceMotion ? 0 : settings.blurAmount * 1.4}px`
        } as React.CSSProperties
      }
      onWheel={(e) => engineRef.current?.onWheel(e.deltaY)}
    >
      <div className={`flow-list font-${settings.font}`}>
        {data.items.map((item, i) =>
          item.kind === 'line' ? (
            <div
              key={i}
              ref={(el) => {
                if (el) itemRefs.current[i] = el
              }}
              className={`fl-item${item.line.rtl ? ' rtl' : ''}`}
              dir={item.line.rtl ? 'rtl' : 'ltr'}
              onClick={() => seekToLyric(item.line.startMs)}
            >
              <div className="fl-text">
                {item.line.words.map((w, j) => (
                  <span key={j}>
                    <span className="w">{w.text}</span>{' '}
                  </span>
                ))}
                {/* Keeps its place while loading, so lines don't jump as translations arrive. */}
                {(translations?.[item.line.index] || translating) && (
                  <div className="lyric-tr" dir="auto">
                    {translations?.[item.line.index] || '\u00a0'}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              key={i}
              ref={(el) => {
                if (el) itemRefs.current[i] = el
              }}
              className="fl-item fl-break"
              onClick={() => seekToLyric(item.br.startMs)}
            >
              <BreakDots />
            </div>
          )
        )}
      </div>
    </div>
  )
}
