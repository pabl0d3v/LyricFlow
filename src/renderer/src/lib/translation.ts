import type { TranslateTarget } from '@shared/types'
import { db } from './db'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'

/**
 * Translates the current song's lines and keeps every line in IndexedDB, so a repeated line or a
 * replayed song never costs anything again. Lines arrive in small batches, starting near the
 * line being sung.
 */
const BATCH = 8
let run = 0

// v2: earlier entries could hold another user's sentence or an empty result saved by mistake.
const cacheKey = (target: TranslateTarget, text: string): string => `v2|${target}|${text}`

export async function refreshTranslation(): Promise<void> {
  const id = ++run
  const { timeline, set } = usePlayer.getState()
  const { translate, translateTo } = useSettings.getState().settings
  if (!translate || !timeline) {
    set({ translations: null, translating: false })
    return
  }
  const lines = timeline.lines
  const sung = lines.filter((l) => !l.isBreak)
  // Auto: Arabic songs → English, everything else → Arabic.
  const target: TranslateTarget =
    translateTo === 'auto' ? (sung.filter((l) => l.rtl).length * 2 >= sung.length ? 'en' : 'ar') : translateTo

  const unique = [...new Set(sung.map((l) => l.text))]
  const cached = await db.translations.bulkGet(unique.map((t) => cacheKey(target, t)))
  if (id !== run) return
  const known = new Map<string, string>()
  unique.forEach((t, i) => {
    const hit = cached[i]
    if (hit) known.set(t, hit.text)
  })
  const publish = (translating: boolean): void =>
    set({ translations: lines.map((l) => (l.isBreak ? '' : (known.get(l.text) ?? ''))), translating })

  const missing = unique.filter((t) => !known.has(t))
  publish(missing.length > 0)
  for (let i = 0; i < missing.length; i += BATCH) {
    const batch = missing.slice(i, i + BATCH)
    const r = await window.lyricflow.translate(batch, target)
    if (id !== run) return // song or language changed meanwhile
    if (!r.ok) {
      publish(false)
      useUi.getState().toast({ kind: 'error', message: r.message }, 9000)
      return
    }
    batch.forEach((t, k) => known.set(t, r.data[k] ?? ''))
    await db.translations.bulkPut(batch.map((t, k) => ({ key: cacheKey(target, t), text: r.data[k] ?? '' })))
    if (id !== run) return
    publish(i + BATCH < missing.length)
  }
}

/** Picks a language and switches translation on, or switches it off. */
export function chooseTranslation(to: 'off' | 'auto' | TranslateTarget): void {
  useSettings.getState().update(to === 'off' ? { translate: false } : { translate: true, translateTo: to })
}

export function toggleTranslation(): void {
  const { settings, update } = useSettings.getState()
  update({ translate: !settings.translate })
}
