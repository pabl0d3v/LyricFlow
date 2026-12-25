import { contextBridge, ipcRenderer } from 'electron'
import type { LyricFlowApi } from './api'
import type { IslandCommand, IslandState } from '../shared/types'

const api: LyricFlowApi = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  setYoutubeKey: (key) => ipcRenderer.invoke('secrets:setYoutubeKey', key),
  setTranslateKey: (key) => ipcRenderer.invoke('secrets:setTranslateKey', key),
  translate: (lines, target) => ipcRenderer.invoke('translate:lines', lines, target),
  islandDrag: (phase) => ipcRenderer.send('island:drag', phase),
  youtubeSearch: (q) => ipcRenderer.invoke('youtube:search', q),
  youtubeVideos: (ids) => ipcRenderer.invoke('youtube:videos', ids),
  youtubeUsage: () => ipcRenderer.invoke('youtube:usage'),
  lrclibGet: (q) => ipcRenderer.invoke('lrclib:get', q),
  lrclibSearch: (q) => ipcRenderer.invoke('lrclib:search', q),
  fetchImage: (url) => ipcRenderer.invoke('image:fetch', url),
  lrclibGetById: (id) => ipcRenderer.invoke('lrclib:getById', id),
  exportPickAudio: () => ipcRenderer.invoke('export:pickAudio'),
  exportPickOutput: (name) => ipcRenderer.invoke('export:pickOutput', name),
  exportStart: (job) => ipcRenderer.invoke('export:start', job),
  exportFrame: (id, data) => ipcRenderer.invoke('export:frame', id, data),
  exportFinish: (id) => ipcRenderer.invoke('export:finish', id),
  exportCancel: (id) => ipcRenderer.invoke('export:cancel', id),
  showItemInFolder: (path) => ipcRenderer.invoke('shell:showItem', path),
  lrcSave: (key, text) => ipcRenderer.invoke('lrc:save', key, text),
  lrcLoad: (key) => ipcRenderer.invoke('lrc:load', key),
  spotifyLogin: () => ipcRenderer.invoke('spotify:login'),
  spotifyLogout: () => ipcRenderer.invoke('spotify:logout'),
  spotifyStatus: () => ipcRenderer.invoke('spotify:status'),
  spotifyToken: () => ipcRenderer.invoke('spotify:token'),
  spotifySearch: (q) => ipcRenderer.invoke('spotify:search', q),
  spotifyPlay: (o) => ipcRenderer.invoke('spotify:play', o),
  spotifyPause: (deviceId) => ipcRenderer.invoke('spotify:pause', deviceId),
  spotifySeek: (ms, deviceId) => ipcRenderer.invoke('spotify:seek', ms, deviceId),
  spotifyDevices: () => ipcRenderer.invoke('spotify:devices'),
  spotifyPlayback: () => ipcRenderer.invoke('spotify:playback'),
  widevineStatus: () => ipcRenderer.invoke('widevine:status'),
  islandPublish: (state) => ipcRenderer.send('island:state', state),
  onIslandState: (cb) => {
    const l = (_e: unknown, s: IslandState): void => cb(s)
    ipcRenderer.on('island:state', l)
    return () => ipcRenderer.removeListener('island:state', l)
  },
  islandCommand: (cmd) => ipcRenderer.send('island:command', cmd),
  onIslandCommand: (cb) => {
    const l = (_e: unknown, cmd: IslandCommand): void => cb(cmd)
    ipcRenderer.on('island:command', l)
    return () => ipcRenderer.removeListener('island:command', l)
  },
  toggleFullscreen: () => ipcRenderer.invoke('window:toggleFullscreen'),
  onFullscreenChange: (cb) => {
    const listener = (_e: unknown, value: boolean): void => cb(value)
    ipcRenderer.on('window:fullscreen', listener)
    return () => ipcRenderer.removeListener('window:fullscreen', listener)
  }
}

contextBridge.exposeInMainWorld('lyricflow', api)
