import { create } from 'zustand'
import type { LyricStyle } from '@shared/types'

export interface Toast {
  id: number
  kind: 'info' | 'error'
  message: string
  action?: { label: string; run: () => void }
}

interface UiState {
  style: LyricStyle
  settingsOpen: boolean
  settingsTab: string
  libraryOpen: boolean
  fullscreen: boolean
  toasts: Toast[]
  searchFocusTick: number
  pickerOpen: boolean
  setPickerOpen(v: boolean): void
  exportOpen: boolean
  setExportOpen(v: boolean): void
  setStyle(s: LyricStyle): void
  openSettings(tab?: string): void
  closeSettings(): void
  toggleLibrary(open?: boolean): void
  setFullscreen(v: boolean): void
  focusSearch(): void
  toast(t: Omit<Toast, 'id'>, ttlMs?: number): void
  dismissToast(id: number): void
}

let toastId = 0

export const useUi = create<UiState>((set, get) => ({
  style: 'flow',
  settingsOpen: false,
  settingsTab: 'api',
  libraryOpen: false,
  fullscreen: false,
  toasts: [],
  searchFocusTick: 0,
  pickerOpen: false,
  setPickerOpen: (pickerOpen) => set({ pickerOpen }),
  exportOpen: false,
  setExportOpen: (exportOpen) => set({ exportOpen }),
  setStyle: (style) => set({ style }),
  openSettings: (tab = 'api') => set({ settingsOpen: true, settingsTab: tab }),
  closeSettings: () => set({ settingsOpen: false }),
  toggleLibrary: (open) => set((s) => ({ libraryOpen: open ?? !s.libraryOpen })),
  setFullscreen: (fullscreen) => set({ fullscreen }),
  focusSearch: () => set((s) => ({ searchFocusTick: s.searchFocusTick + 1 })),
  toast(t, ttlMs = 6000) {
    const id = ++toastId
    // Same message twice in a row: don't stack duplicates.
    if (get().toasts.some((x) => x.message === t.message)) return
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }))
    if (ttlMs > 0) window.setTimeout(() => get().dismissToast(id), ttlMs)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) }))
}))
