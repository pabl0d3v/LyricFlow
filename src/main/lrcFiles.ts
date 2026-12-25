import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

/** Tap-to-sync results: one .lrc file per track in <userData>/lrc/<source>_<id>.lrc */
function dir(): string {
  const d = join(app.getPath('userData'), 'lrc')
  mkdirSync(d, { recursive: true })
  return d
}

const fileFor = (trackKey: string): string => join(dir(), `${trackKey.replace(/[^a-z0-9_-]/gi, '_')}.lrc`)

export function saveLrc(trackKey: string, text: string): string {
  const path = fileFor(trackKey)
  writeFileSync(`${path}.tmp`, String(text).slice(0, 512 * 1024), 'utf8')
  renameSync(`${path}.tmp`, path)
  return path
}

export function loadLrc(trackKey: string): string | null {
  const path = fileFor(trackKey)
  return existsSync(path) ? readFileSync(path, 'utf8') : null
}
