import { useEffect, useRef, useState } from 'react'
import { LANGUAGES } from '@shared/languages'
import { chooseTranslation } from '../lib/translation'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { IconTranslate } from './icons'

/** Translate button: opens a list to pick the language, or switch translation off. */
export function TranslateMenu(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const translating = usePlayer((s) => s.translating)
  const translate = useSettings((s) => s.settings.translate)
  const translateTo = useSettings((s) => s.settings.translateTo)

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false)
    }
    const blur = (): void => setOpen(false) // clicks inside the YouTube frame never reach this page
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', onKey)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('blur', blur)
    }
  }, [open])

  const current = translate ? translateTo : 'off'
  const item = (id: Parameters<typeof chooseTranslation>[0], label: string, note: string): React.JSX.Element => (
    <button
      key={id}
      role="menuitemradio"
      aria-checked={current === id}
      className={current === id ? 'active' : ''}
      onClick={() => {
        chooseTranslation(id)
        setOpen(false)
      }}
    >
      <span>{label}</span>
      <small dir="auto">{note}</small>
    </button>
  )

  return (
    <div className="tr-menu" ref={root}>
      <button
        className={`icon-btn${translate ? ' on' : ''}${translating ? ' busy' : ''}`}
        title="Translate the lyrics: choose a language (T switches it on and off)"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <IconTranslate />
      </button>
      {open && (
        <div className="tr-list" role="menu" aria-label="Translate to">
          {item('off', 'Off', 'No translation')}
          {item('auto', 'Automatic', 'Arabic ↔ English')}
          <hr />
          {LANGUAGES.map((l) => item(l.code, l.name, l.native))}
        </div>
      )}
    </div>
  )
}
