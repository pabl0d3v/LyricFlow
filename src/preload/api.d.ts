import type {
  ApiResult,
  AppConfig,
  IslandCommand,
  IslandState,
  LrclibQuery,
  LrclibRecord,
  Settings,
  TranslateTarget,
  SpotifyDevice,
  SpotifyPlayback,
  SpotifyStatus,
  SpotifyTrack,
  YouTubeSearchItem
} from '../shared/types'

export interface LyricFlowApi {
  getConfig(): Promise<AppConfig>
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): Promise<Settings>
  /** Encrypts and stores the key in the main process. Empty string clears it. */
  setYoutubeKey(key: string): Promise<AppConfig>
  setTranslateKey(key: string): Promise<AppConfig>
  /** One translation per line; '' = nothing to show. */
  translate(lines: string[], target: TranslateTarget): Promise<ApiResult<string[]>>
  islandDrag(phase: 'start' | 'move' | 'end'): void
  youtubeSearch(q: string): Promise<ApiResult<YouTubeSearchItem[]>>
  youtubeVideos(ids: string[]): Promise<ApiResult<YouTubeSearchItem[]>>
  youtubeUsage(): Promise<{ day: string; searchCalls: number; dailyLimit: number }>
  lrclibGet(q: LrclibQuery): Promise<ApiResult<LrclibRecord>>
  lrclibSearch(q: { q?: string; trackName?: string; artistName?: string }): Promise<ApiResult<LrclibRecord[]>>
  /** Artwork bytes from an allow-listed image host (null if blocked or failed). */
  fetchImage(url: string): Promise<{ mime: string; data: Uint8Array } | null>
  lrclibGetById(id: number): Promise<ApiResult<LrclibRecord>>
  exportPickAudio(): Promise<string | null>
  exportPickOutput(suggestedName: string): Promise<string | null>
  exportStart(job: {
    width: number
    height: number
    fps: number
    outPath: string
    audioPath?: string
    audioStartMs?: number
  }): Promise<{ ok: true; id: number } | { ok: false; message: string }>
  exportFrame(id: number, rgba: Uint8Array): Promise<boolean>
  exportFinish(id: number): Promise<{ ok: boolean; message: string }>
  exportCancel(id: number): Promise<void>
  showItemInFolder(path: string): Promise<void>
  /** Saves a tap-to-sync result as <userData>/lrc/<track>.lrc; returns the path. */
  lrcSave(trackKey: string, text: string): Promise<string>
  lrcLoad(trackKey: string): Promise<string | null>
  spotifyLogin(): Promise<ApiResult<SpotifyStatus>>
  spotifyLogout(): Promise<SpotifyStatus>
  spotifyStatus(): Promise<SpotifyStatus>
  /** Short-lived access token for the Web Playback SDK ('' when logged out). */
  spotifyToken(): Promise<string>
  spotifySearch(q: string): Promise<ApiResult<SpotifyTrack[]>>
  spotifyPlay(o: { deviceId?: string; uri?: string; positionMs?: number }): Promise<ApiResult<null>>
  spotifyPause(deviceId?: string): Promise<ApiResult<null>>
  spotifySeek(ms: number, deviceId?: string): Promise<ApiResult<null>>
  spotifyDevices(): Promise<ApiResult<SpotifyDevice[]>>
  spotifyPlayback(): Promise<ApiResult<SpotifyPlayback | null>>
  widevineStatus(): Promise<{ state: string; detail: string }>
  /** Main window → lyrics island. */
  islandPublish(state: IslandState): void
  onIslandState(cb: (s: IslandState) => void): () => void
  /** Island → main: play/pause, prev/next, seek:<0–1>, or 'focus' (bring LyricFlow to front). */
  islandCommand(cmd: IslandCommand): void
  onIslandCommand(cb: (cmd: IslandCommand) => void): () => void
  toggleFullscreen(): Promise<boolean>
  onFullscreenChange(cb: (fullscreen: boolean) => void): () => void
}

declare global {
  interface Window {
    lyricflow: LyricFlowApi
  }
}
