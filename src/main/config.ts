import { app } from 'electron'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { config as loadDotenv } from 'dotenv'

/**
 * .env lookup order (first file found wins):
 *  1. next to LyricFlow.exe (installed build)
 *  2. the app's user-data folder
 *  3. the project root (dev)
 */
function findEnvFile(): string | null {
  const candidates = [
    join(dirname(app.getPath('exe')), '.env'),
    join(app.getPath('userData'), '.env'),
    join(app.getAppPath(), '.env'),
    join(process.cwd(), '.env')
  ]
  return candidates.find((p) => existsSync(p)) ?? null
}

export interface EnvConfig {
  youtubeApiKey: string
  spotifyClientId: string
  spotifyRedirectUri: string
  envFilePath: string | null
}

let cached: EnvConfig | null = null

export function getEnv(): EnvConfig {
  if (cached) return cached
  const envFilePath = findEnvFile()
  const parsed = envFilePath ? (loadDotenv({ path: envFilePath, quiet: true }).parsed ?? {}) : {}
  const read = (k: string): string => (parsed[k] ?? process.env[k] ?? '').trim()
  cached = {
    youtubeApiKey: read('YOUTUBE_API_KEY'),
    spotifyClientId: read('SPOTIFY_CLIENT_ID'),
    spotifyRedirectUri: read('SPOTIFY_REDIRECT_URI') || 'http://127.0.0.1:8888/callback',
    envFilePath
  }
  return cached
}
