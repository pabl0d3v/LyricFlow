import type { IslandState } from '@shared/types'
import { emptyState } from './sync/timeline'
import { getAdapter, lyricTimeMs, next, prev, seekTo, togglePlay, totalOffsetMs } from '../player/controller'
import { usePlayer } from '../store/player'
import { currentTheme } from '../visuals/theme'
import { useSettings } from '../store/settings'
import { toggleTranslation } from './translation'

const TICK_MS = 33
const wallNow = (): number => performance.timeOrigin + performance.now()

/**
 * Main window side of the lyrics island. Instead of streaming progress values, it sends the
 * current line's word timings plus a clock anchor whenever something changes (and ~4×/s to
 * correct drift); the island animates the fill locally at 60 fps.
 * It runs on a timer, not on animation frames: Windows drops a minimised or hidden window to one
 * frame a second, which made the island's lines arrive late and look frozen.
 */
export function startIslandPublisher(): () => void {
  const st = emptyState()
  let lastSent = 0
  let lastKey = ''
  const publish = (): void => {
    const playerMs = getAdapter()?.getCurrentTimeMs() ?? 0
    const t = lyricTimeMs()
    const p = usePlayer.getState()
    const playing = p.status === 'playing' || p.status === 'buffering'
    let lineIdx = -1
    let brk: IslandState['brk'] = null
    if (p.timeline) {
      const s = p.timeline.at(t, st)
      if (s.inBreak) brk = { startMs: s.inBreak.startMs, endMs: s.inBreak.endMs }
      else if (s.lineIndex >= 0 && !p.timeline.lines[s.lineIndex]!.isBreak) lineIdx = s.lineIndex
    }
    const translate = useSettings.getState().settings.translate
    const translation = translate && lineIdx >= 0 ? (p.translations?.[lineIdx] ?? '') : ''
    const key = `${translate}|${p.translating}|${translation}|${p.track?.key}|${lineIdx}|${brk?.startMs ?? ''}|${playing}|${p.lyricsStatus}|${currentTheme.accent}|${totalOffsetMs()}`
    const now = performance.now()
    // Send on any change immediately; otherwise refresh the clock anchor 4×/s (1×/s when paused).
    if (key === lastKey && now - lastSent < (playing ? 250 : 1000)) return
    lastKey = key
    lastSent = now
    const l = lineIdx >= 0 ? p.timeline!.lines[lineIdx]! : null
    window.lyricflow.islandPublish({
      hasTrack: !!p.track && p.lyricsStatus === 'synced',
      playing,
      anchor: { playerMs, offsetMs: totalOffsetMs(), wall: wallNow() },
      durationMs: getAdapter()?.getDurationMs() ?? 0,
      line: l ? { key: l.index, rtl: l.rtl, words: l.words.map((w) => ({ text: w.text, startMs: w.startMs, endMs: w.endMs })) } : null,
      brk,
      theme: { active: currentTheme.active, inactive: currentTheme.inactive, accent: currentTheme.accent, bg: currentTheme.bg[3] },
      artworkUrl: p.track?.artworkUrl ?? '',
      title: [p.query?.title ?? p.track?.title, p.query?.artist ?? p.track?.artist].filter(Boolean).join(' — '),
      translate,
      translating: p.translating,
      translation
    })
  }
  const timer = window.setInterval(publish, TICK_MS)
  const offCmd = window.lyricflow.onIslandCommand((cmd) => {
    if (cmd === 'toggle') togglePlay()
    else if (cmd === 'next') void next()
    else if (cmd === 'prev') void prev()
    else if (cmd === 'translate') toggleTranslation()
    else if (cmd === 'close') useSettings.getState().update({ islandEnabled: false })
    else if (cmd.startsWith('seek:')) {
      const ratio = Number(cmd.slice(5))
      const d = getAdapter()?.getDurationMs() ?? 0
      if (d && ratio >= 0 && ratio <= 1) seekTo(ratio * d)
    }
  })
  return () => {
    window.clearInterval(timer)
    offCmd()
  }
}
