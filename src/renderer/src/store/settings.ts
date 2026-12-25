import { create } from 'zustand'
import { DEFAULT_SETTINGS, type AppConfig, type Settings } from '@shared/types'

interface SettingsState {
  settings: Settings
  config: AppConfig | null
  loaded: boolean
  load(): Promise<void>
  update(patch: Partial<Settings>): void
  setConfig(config: AppConfig): void
}

let saveTimer = 0
let pending: Partial<Settings> = {}

export const useSettings = create<SettingsState>((set) => ({
  settings: DEFAULT_SETTINGS,
  config: null,
  loaded: false,
  async load() {
    const [settings, config] = await Promise.all([window.lyricflow.getSettings(), window.lyricflow.getConfig()])
    set({ settings: { ...DEFAULT_SETTINGS, ...settings }, config, loaded: true })
  },
  update(patch) {
    set((s) => ({ settings: { ...s.settings, ...patch } }))
    // Debounced write: sliders fire many updates per second.
    pending = { ...pending, ...patch }
    window.clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      const p = pending
      pending = {}
      void window.lyricflow.setSettings(p)
    }, 300)
  },
  setConfig(config) {
    set({ config })
  }
}))
