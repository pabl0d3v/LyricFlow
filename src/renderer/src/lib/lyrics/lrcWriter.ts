/** [mm:ss.xx] timestamp (centiseconds), as most LRC players expect. */
export function formatLrcTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10))
  const m = Math.floor(cs / 6000)
  const s = Math.floor((cs % 6000) / 100)
  const c = cs % 100
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

export interface StampedLine {
  text: string
  startMs: number
}

/** Builds an LRC file; lines are sorted by time, metadata tags first. */
export function buildLrc(lines: StampedLine[], meta: { title?: string; artist?: string; album?: string; lengthMs?: number } = {}): string {
  const out: string[] = []
  if (meta.artist) out.push(`[ar:${meta.artist}]`)
  if (meta.title) out.push(`[ti:${meta.title}]`)
  if (meta.album) out.push(`[al:${meta.album}]`)
  if (meta.lengthMs) out.push(`[length:${formatLrcTime(meta.lengthMs).slice(0, 5)}]`)
  out.push('[by:LyricFlow tap-to-sync]')
  for (const l of [...lines].sort((a, b) => a.startMs - b.startMs)) out.push(`[${formatLrcTime(l.startMs)}]${l.text}`)
  return out.join('\n') + '\n'
}
