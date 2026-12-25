import type { LyricStyle } from '@shared/types'
import { totalOffsetMs } from '../../player/controller'
import { usePlayer } from '../../store/player'
import { currentTheme } from '../../visuals/theme'
import { ExportRenderer, loadExportFonts } from './exportRenderer'

export interface ExportRequest {
  format: '9:16' | '16:9'
  fps: 30 | 60
  style: LyricStyle
  startMs: number
  endMs: number
  outPath: string
  audioPath?: string
  audioStartMs?: number
}

export interface ExportProgress {
  frame: number
  total: number
  canvas: HTMLCanvasElement
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

/** Renders every frame, streams it to ffmpeg, and resolves when the MP4 is written. */
export async function runExport(
  req: ExportRequest,
  onProgress: (p: ExportProgress) => void,
  cancelled: () => boolean
): Promise<{ ok: boolean; message: string }> {
  const { timeline, track, query, artworkBlobUrl } = usePlayer.getState()
  if (!timeline || !track) return { ok: false, message: 'Play a song with synced lyrics first.' }
  await loadExportFonts()
  const [width, height] = req.format === '9:16' ? [1080, 1920] : [1920, 1080]
  const renderer = new ExportRenderer({
    width,
    height,
    fps: req.fps,
    startMs: req.startMs,
    endMs: req.endMs,
    offsetMs: totalOffsetMs(),
    style: req.style,
    theme: currentTheme,
    timeline,
    artwork: artworkBlobUrl ? await loadImage(artworkBlobUrl) : null,
    footer: [query?.title ?? track.title, query?.artist ?? track.artist].filter(Boolean).join(' — ')
  })
  const started = await window.lyricflow.exportStart({
    width,
    height,
    fps: req.fps,
    outPath: req.outPath,
    audioPath: req.audioPath,
    audioStartMs: req.audioStartMs
  })
  if (!started.ok) {
    renderer.destroy()
    return { ok: false, message: started.message }
  }
  const total = renderer.frameCount
  try {
    for (let i = 0; i < total; i++) {
      if (cancelled()) {
        await window.lyricflow.exportCancel(started.id)
        return { ok: false, message: 'Export cancelled.' }
      }
      renderer.renderFrame(i)
      const accepted = await window.lyricflow.exportFrame(started.id, renderer.pixels())
      if (!accepted) break // ffmpeg stopped; finishExport reports why
      if (i % 3 === 0 || i === total - 1) onProgress({ frame: i + 1, total, canvas: renderer.canvas })
    }
    return await window.lyricflow.exportFinish(started.id)
  } finally {
    renderer.destroy()
  }
}
