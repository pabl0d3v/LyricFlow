import { app, BrowserWindow, dialog } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import ffmpegStatic from 'ffmpeg-static'

/**
 * MP4 export: the renderer draws each frame deterministically and sends raw RGBA pixels;
 * ffmpeg (ffmpeg-static) encodes H.264. Audio only from a local file the user picks — never
 * downloaded from YouTube/Spotify. Silent by default.
 */
export interface ExportJob {
  width: number
  height: number
  fps: number
  outPath: string
  audioPath?: string
  /** Position in the audio file (ms) that lines up with the first frame. */
  audioStartMs?: number
}

const jobs = new Map<number, { proc: ChildProcessWithoutNullStreams; stderr: string[]; done: Promise<number> }>()
let nextId = 1

function ffmpegPath(): string {
  // Packaged app: the binary is unpacked next to app.asar (electron-builder asarUnpack).
  const p = String(ffmpegStatic ?? '').replace('app.asar', 'app.asar.unpacked')
  if (!p || p.length < 240 || !existsSync(p)) return p
  // Windows cannot start programs whose full path exceeds MAX_PATH (260): use a copy at a short path.
  const short = join(app.getPath('userData'), 'bin', 'ffmpeg.exe')
  try {
    if (!existsSync(short) || statSync(short).size !== statSync(p).size) {
      mkdirSync(dirname(short), { recursive: true })
      copyFileSync(p, short)
    }
    return short
  } catch {
    return p
  }
}

export async function pickAudio(win: BrowserWindow | null): Promise<string | null> {
  const opts = {
    title: 'Choose an audio file for the clip',
    properties: ['openFile' as const],
    filters: [{ name: 'Audio', extensions: ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'opus'] }]
  }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.canceled ? null : (r.filePaths[0] ?? null)
}

export async function pickOutput(win: BrowserWindow | null, suggested: string): Promise<string | null> {
  const safe = suggested.replace(/[<>:"/\\|?*]+/g, ' ').trim() || 'LyricFlow clip'
  const opts = {
    title: 'Save lyric video',
    defaultPath: join(app.getPath('videos'), `${safe}.mp4`),
    filters: [{ name: 'MP4 video', extensions: ['mp4'] }]
  }
  const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
  return r.canceled || !r.filePath ? null : r.filePath
}

export function startExport(job: ExportJob): { ok: true; id: number } | { ok: false; message: string } {
  const bin = ffmpegPath()
  if (!bin || !existsSync(bin)) return { ok: false, message: 'ffmpeg is missing from this installation.' }
  const w = Math.round(job.width)
  const h = Math.round(job.height)
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${w}x${h}`, '-r', String(job.fps), '-i', '-']
  if (job.audioPath) {
    if (!existsSync(job.audioPath)) return { ok: false, message: 'The audio file was not found.' }
    args.push('-ss', ((job.audioStartMs ?? 0) / 1000).toFixed(3), '-i', job.audioPath, '-map', '0:v', '-map', '1:a', '-c:a', 'aac', '-b:a', '192k', '-shortest')
  }
  args.push('-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', job.outPath)

  const proc = spawn(bin, args, { windowsHide: true })
  const stderr: string[] = []
  proc.stderr.on('data', (d: Buffer) => {
    stderr.push(d.toString())
    if (stderr.length > 50) stderr.shift()
  })
  // 'error' (e.g. ENOENT) must be handled, or it becomes an uncaught main-process exception.
  const done = new Promise<number>((resolve) => {
    proc.on('error', (e) => {
      stderr.push(`Could not start ffmpeg: ${e.message}`)
      resolve(-1)
    })
    proc.on('close', (code) => resolve(code ?? -1))
  })
  proc.stdin.on('error', () => undefined) // ffmpeg may close early on error; reported at finish
  const id = nextId++
  jobs.set(id, { proc, stderr, done })
  return { ok: true, id }
}

/** Writes one RGBA frame; resolves when ffmpeg has accepted it (back-pressure). */
export function writeFrame(id: number, data: Uint8Array): Promise<boolean> {
  const job = jobs.get(id)
  if (!job || job.proc.stdin.destroyed || job.proc.exitCode !== null || !job.proc.pid) return Promise.resolve(false)
  return new Promise((resolve) => {
    const ok = job.proc.stdin.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
    if (ok) resolve(true)
    else job.proc.stdin.once('drain', () => resolve(true))
  })
}

export async function finishExport(id: number): Promise<{ ok: boolean; message: string }> {
  const job = jobs.get(id)
  if (!job) return { ok: false, message: 'Unknown export.' }
  job.proc.stdin.end()
  const code = await job.done
  jobs.delete(id)
  return code === 0 ? { ok: true, message: '' } : { ok: false, message: job.stderr.join('').trim().slice(-600) || `ffmpeg exited with ${code}` }
}

export function cancelExport(id: number): void {
  const job = jobs.get(id)
  if (!job) return
  job.proc.kill()
  jobs.delete(id)
}
