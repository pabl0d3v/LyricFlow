import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { cancelExport, finishExport, pickAudio, pickOutput, startExport, writeFrame, type ExportJob } from './exporter'
import { DEFAULT_SETTINGS, type AppConfig, type LrclibQuery, type Settings, type TranslateTarget } from '@shared/types'
import { isTarget } from '@shared/languages'
import { JsonFile } from './jsonFile'
import { getEnv } from './config'
import { getSecret, getYoutubeKey, secureStorageAvailable, setSecret } from './secrets'
import { getSearchUsage, getVideos, searchYouTube } from './youtube'
import { lrclibGet, lrclibGetById, lrclibSearch } from './lrclib'
import { loadLrc, saveLrc } from './lrcFiles'
import { fetchImage } from './images'
import { translateLines } from './translate'
import * as spotify from './spotify'
import { registerIslandIpc, setIslandEnabled } from './island'
import { widevineStatus } from './widevine'

let settingsFile: JsonFile<Settings> | null = null
const settings = (): JsonFile<Settings> => (settingsFile ??= new JsonFile<Settings>('settings.json', DEFAULT_SETTINGS))

async function appConfig(): Promise<AppConfig> {
  const env = getEnv()
  return {
    spotifyClientId: env.spotifyClientId,
    spotifyRedirectUri: env.spotifyRedirectUri,
    youtubeKeySource: (await getYoutubeKey()).source,
    googleTranslateKey: !!(await getSecret('googleTranslateKey')),
    envFilePath: env.envFilePath,
    secureStorageAvailable: await secureStorageAvailable(),
    appVersion: app.getVersion()
  }
}

export function registerIpc(): void {
  ipcMain.handle('config:get', () => appConfig())
  ipcMain.handle('settings:get', () => settings().get())
  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
    if (patch && 'islandEnabled' in patch) setIslandEnabled(patch.islandEnabled !== false)
    return settings().set(patch)
  })
  registerIslandIpc()
  setIslandEnabled(settings().get().islandEnabled !== false)

  ipcMain.handle('secrets:setYoutubeKey', async (_e, key: string) => {
    await setSecret('youtubeApiKey', String(key ?? ''))
    return appConfig()
  })

  ipcMain.handle('secrets:setTranslateKey', async (_e, key: string) => {
    await setSecret('googleTranslateKey', String(key ?? ''))
    return appConfig()
  })
  ipcMain.handle('translate:lines', (_e, lines: string[], target: TranslateTarget) =>
    translateLines(lines.slice(0, 128).map((l) => String(l).slice(0, 400)), isTarget(target) ? target : 'en')
  )

  ipcMain.handle('youtube:search', (_e, q: string) => searchYouTube(String(q).slice(0, 200)))
  ipcMain.handle('youtube:videos', (_e, ids: string[]) => getVideos(ids.slice(0, 50)))
  ipcMain.handle('youtube:usage', () => getSearchUsage())

  ipcMain.handle('lrclib:get', (_e, q: LrclibQuery) => lrclibGet(q))
  ipcMain.handle('lrclib:search', (_e, q: { q?: string; trackName?: string; artistName?: string }) => lrclibSearch(q))

  ipcMain.handle('image:fetch', (_e, url: string) => fetchImage(String(url)))
  ipcMain.handle('export:pickAudio', (e) => pickAudio(BrowserWindow.fromWebContents(e.sender)))
  ipcMain.handle('export:pickOutput', (e, name: string) => pickOutput(BrowserWindow.fromWebContents(e.sender), String(name)))
  ipcMain.handle('export:start', (_e, job: ExportJob) => startExport(job))
  ipcMain.handle('export:frame', (_e, id: number, data: Uint8Array) => writeFrame(id, data))
  ipcMain.handle('export:finish', (_e, id: number) => finishExport(id))
  ipcMain.handle('export:cancel', (_e, id: number) => cancelExport(id))
  ipcMain.handle('shell:showItem', (_e, path: string) => shell.showItemInFolder(String(path)))
  ipcMain.handle('lrclib:getById', (_e, id: number) => lrclibGetById(Number(id)))
  ipcMain.handle('lrc:save', (_e, key: string, text: string) => saveLrc(String(key), String(text)))
  ipcMain.handle('lrc:load', (_e, key: string) => loadLrc(String(key)))

  ipcMain.handle('spotify:login', async () => {
    try {
      return { ok: true, data: await spotify.login() }
    } catch (e) {
      return { ok: false, code: 'http', message: (e as Error).message }
    }
  })
  ipcMain.handle('spotify:logout', () => spotify.logout())
  ipcMain.handle('spotify:status', () => spotify.status())
  // The Web Playback SDK runs in the renderer and needs a short-lived access token (1 h).
  ipcMain.handle('spotify:token', async () => {
    try {
      return await spotify.getAccessToken()
    } catch {
      return ''
    }
  })
  ipcMain.handle('spotify:search', (_e, q: string) => spotify.search(String(q).slice(0, 200)))
  ipcMain.handle('spotify:play', (_e, o: { deviceId?: string; uri?: string; positionMs?: number }) => spotify.play(o))
  ipcMain.handle('spotify:pause', (_e, deviceId?: string) => spotify.pause(deviceId))
  ipcMain.handle('spotify:seek', (_e, ms: number, deviceId?: string) => spotify.seek(Number(ms), deviceId))
  ipcMain.handle('spotify:devices', () => spotify.devices())
  ipcMain.handle('spotify:playback', () => spotify.playback())
  ipcMain.handle('widevine:status', () => widevineStatus())

  ipcMain.handle('window:toggleFullscreen', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return false
    win.setFullScreen(!win.isFullScreen())
    return win.isFullScreen()
  })
}
