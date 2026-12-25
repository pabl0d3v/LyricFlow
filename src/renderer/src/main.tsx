import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import '@fontsource/ibm-plex-sans-arabic/400.css'
import '@fontsource/ibm-plex-sans-arabic/600.css'
import '@fontsource/ibm-plex-sans-arabic/700.css'
import './styles/base.css'
import './styles/layout.css'
import './styles/lyrics.css'
import './styles/styles.css'
import './styles/island.css'
import { Island } from './island/Island'
import { App } from './App'
import { currentFps, frameStats } from './lib/frame'
import { getAdapter, lyricTimeMs, playYouTubeResult, seekTo, tryNextResult } from './player/controller'
import { usePlayer } from './store/player'
import type { LyricStyle, Settings, YouTubeSearchItem } from '@shared/types'
import { useSettings } from './store/settings'
import { useUi } from './store/ui'
import { beat } from './visuals/beat'
import { runExport, type ExportRequest } from './lib/export/runExport'

if (import.meta.env.DEV) {
  // Dev log of what matters for sync diagnostics (forwarded to the terminal by the main process).
  usePlayer.subscribe((s, prev) => {
    if (s.status !== prev.status || s.lyricsStatus !== prev.lyricsStatus || s.spotifyPath !== prev.spotifyPath || s.track !== prev.track)
      console.info(
        `[lf] ${s.track?.source ?? '-'} "${s.track?.artist ?? ''} — ${s.track?.title ?? ''}" status=${s.status} lyrics=${s.lyricsStatus}` +
          `${s.record ? ` (LRCLIB ${s.record.id}, ${s.lyrics?.lines.length ?? 0} lines)` : ''} spotifyPath=${s.spotifyPath ?? '-'}` +
          `${s.spotifyPathReason ? ` reason="${s.spotifyPathReason}"` : ''}${s.error ? ` error="${s.error.message}"` : ''} t=${Math.round(getAdapter()?.getCurrentTimeMs() ?? 0)}ms`
      )
  })
}

if (import.meta.env.DEV || new URLSearchParams(location.search).has('selftest')) {
  // Dev-only hooks used by the self-test (see src/main/index.ts).
  ;(window as unknown as Record<string, unknown>).__lfDev = {
    play: (item: YouTubeSearchItem) => playYouTubeResult(item, [item]),
    search: async (q: string) => {
      const r = await window.lyricflow.youtubeSearch(q)
      if (!r.ok) return r
      if (r.data[0]) await playYouTubeResult(r.data[0], r.data)
      return { ok: true, results: r.data.slice(0, 5).map((v) => `${v.title} (${Math.round(v.durationMs / 1000)}s)`) }
    },
    next: () => tryNextResult(),
    seek: (ms: number) => seekTo(ms),
    style: (s: LyricStyle) => useUi.getState().setStyle(s),
    picker: (v: boolean) => useUi.getState().setPickerOpen(v),
    /** Export without the save dialog (self-test). */
    export: async (req: ExportRequest) => {
      const t0 = performance.now()
      const r = await runExport(req, () => undefined, () => false)
      return { ...r, seconds: Math.round((performance.now() - t0) / 100) / 10 }
    },
    /** Visible words of the current line that sit on top of each other or are left tilted/shifted (self-test). */
    overlaps: () => {
      const seen = (el: Element | null): number => (el && el !== document.body ? +getComputedStyle(el).opacity * seen(el.parentElement) : 1)
      const words = [...document.querySelectorAll<HTMLElement>('.ls-line .w, .fl-item:not(.far) .w, .lyric-tr')].filter((w) => w.textContent?.trim() && seen(w) > 0.25)
      const boxes = words.map((w) => {
        const range = document.createRange()
        range.selectNodeContents(w)
        return range.getBoundingClientRect()
      })
      let overlapping = 0
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => {
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
          if (x > 1 && y > Math.min(a.height, b.height) * 0.5) overlapping++
        })
      )
      return { words: words.length, overlapping, tilted: words.filter((w) => !['none', '0deg'].includes(getComputedStyle(w).rotate)).length }
    },
    set: (patch: Partial<Settings>) => useSettings.getState().update(patch),
    tapSync: (v: boolean) => usePlayer.getState().set({ tapSync: v }),
    state: () => {
      const p = usePlayer.getState()
      const s = p.timeline?.at(lyricTimeMs())
      return {
        track: p.track && `${p.track.artist} — ${p.track.title} [${p.track.trackId}]`,
        activeLine: s && s.lineIndex >= 0 ? p.timeline!.lines[s.lineIndex]!.text : null,
        inBreak: !!s?.inBreak,
        status: p.status,
        error: p.error,
        lyricsStatus: p.lyricsStatus,
        lyricsMessage: p.lyricsMessage,
        record: p.record && { id: p.record.id, artist: p.record.artistName, track: p.record.trackName, duration: p.record.duration },
        lines: p.lyrics?.lines.length ?? 0,
        playerMs: Math.round(getAdapter()?.getCurrentTimeMs() ?? 0),
        lyricMs: Math.round(lyricTimeMs()),
        autoAlign: p.autoAlign,
        theme: p.themeName,
        translated: p.translations?.filter(Boolean).length ?? null,
        islandEnabled: useSettings.getState().settings.islandEnabled,
        beat: { status: beat.status, reason: beat.reason, level: +beat.level.toFixed(3), pulse: +beat.pulse.toFixed(3) },
        bg: getComputedStyle(document.documentElement).getPropertyValue('--bg3').trim(),
        fps: currentFps,
        frames: frameStats()
      }
    }
  }
}

// The lyrics island window loads the same page with ?island=1.
const isIsland = new URLSearchParams(location.search).has('island')
if (isIsland) document.documentElement.classList.add('island-page')

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>{isIsland ? <Island /> : <App />}</StrictMode>
)
