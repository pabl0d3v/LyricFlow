import { useEffect, useRef, useState } from 'react'
import { onFrame } from '../lib/frame'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { MeshGradient } from '../visuals/meshGradient'
import { currentTheme, onThemeChange } from '../visuals/theme'
import { beat } from '../visuals/beat'

const SPEED = { subtle: 0.6, normal: 1, wild: 1.7 } as const
const BEAT_GAIN = { subtle: 0.5, normal: 1, wild: 1.5 } as const

/** Two image slots so a new artwork cross-fades over the old one. */
function ArtworkLayer({ url }: { url: string | null }): React.JSX.Element {
  const [slots, setSlots] = useState<[string | null, string | null]>([null, null])
  const [front, setFront] = useState(0)
  useEffect(() => {
    if (!url) return
    setSlots((s) => {
      const next: [string | null, string | null] = [...s]
      next[1 - front] = url
      return next
    })
    setFront((f) => 1 - f)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])
  return (
    <>
      {slots.map((src, i) =>
        src ? <img key={i} className={`art-layer${i === front ? ' on' : ''}`} src={src} alt="" aria-hidden /> : null
      )}
    </>
  )
}

export function Background(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [webgl, setWebgl] = useState(true)
  const reduceMotion = useSettings((s) => s.settings.reduceMotion)
  const intensity = useSettings((s) => s.settings.intensity)
  const artworkLayer = useSettings((s) => s.settings.artworkLayer)
  const artwork = usePlayer((s) => s.artworkBlobUrl)
  const beatReactive = useSettings((s) => s.settings.beatReactive)
  const loaded = useSettings((s) => s.loaded)
  const optsRef = useRef({ reduceMotion, speed: SPEED[intensity], intensity })
  optsRef.current = { reduceMotion, speed: SPEED[intensity], intensity }

  // Start/stop system-audio analysis with the Settings toggle.
  useEffect(() => {
    if (!loaded) return
    if (beatReactive) void beat.start()
    else beat.stop()
  }, [beatReactive, loaded])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const mesh = MeshGradient.create(canvas, currentTheme)
    if (!mesh) {
      setWebgl(false) // CSS gradient fallback
      return
    }
    const offTheme = onThemeChange((t) => mesh.setTheme(t))
    const ro = new ResizeObserver(() => mesh.resize())
    ro.observe(canvas)
    let still = 0
    let pending = 0
    const offFrame = onFrame((_t, dt) => {
      const { reduceMotion: rm, speed } = optsRef.current
      beat.update(dt)
      // Beat drives the shader's pulse/warp and the active line's glow and scale.
      const b = rm ? 0 : Math.min(1, beat.pulse * 0.75 + beat.level * 0.45) * BEAT_GAIN[optsRef.current.intensity]
      mesh.beat = b
      beat.visual = b // the active lyric line reads this itself (a root variable would restyle the whole page)
      mesh.speed = rm ? 0 : speed * (1 + beat.level * 0.6)
      // Reduce motion: keep drawing only while a colour cross-fade is running (~1.3 s).
      if (rm && still > 90) return
      still = rm ? still + 1 : 0
      // The background is slow and soft: 30 fps looks the same and halves its GPU cost.
      pending += dt
      if (pending < 30) return
      mesh.render(pending)
      pending = 0
    })
    const wakeOnTheme = onThemeChange(() => (still = 0))
    return () => {
      offTheme()
      wakeOnTheme()
      offFrame()
      ro.disconnect()
      mesh.destroy()
    }
  }, [])

  return (
    <div className={`bg${webgl ? ' webgl' : ''}`} aria-hidden>
      <canvas ref={canvasRef} className="mesh" />
      {!webgl && (
        <>
          <div className="blob b1" />
          <div className="blob b2" />
          <div className="blob b3" />
        </>
      )}
      {artworkLayer && <ArtworkLayer url={artwork} />}
      <div className="shade" />
    </div>
  )
}
