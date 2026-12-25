import { useEffect, useState } from 'react'
import { LANGUAGES } from '@shared/languages'
import type { FontChoice, Intensity, LyricStyle, Settings, Source } from '@shared/types'
import { clearCaches, db } from '../lib/db'
import { spotifyLogin, spotifyLogout } from '../player/controller'
import { usePlayer } from '../store/player'
import { beat } from '../visuals/beat'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'
import { STYLES } from './BottomBar'
import { formatOffset } from './format'
import { IconClose } from './icons'

const TABS = [
  { id: 'api', label: 'API & accounts' },
  { id: 'playback', label: 'Playback' },
  { id: 'display', label: 'Lyrics display' },
  { id: 'storage', label: 'Storage' },
  { id: 'help', label: 'Help' }
]

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }): React.JSX.Element {
  return <button className={`toggle${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)} />
}

function Slider(props: { min: number; max: number; step: number; value: number; onChange: (v: number) => void; label: string }): React.JSX.Element {
  const pct = ((props.value - props.min) / (props.max - props.min)) * 100
  return (
    <input
      type="range"
      aria-label={props.label}
      min={props.min}
      max={props.max}
      step={props.step}
      value={props.value}
      style={{ '--fill': `${pct}%` } as React.CSSProperties}
      onChange={(e) => props.onChange(Number(e.target.value))}
    />
  )
}

function SpotifyAccount(): React.JSX.Element {
  const sp = usePlayer((s) => s.spotify)
  const path = usePlayer((s) => s.spotifyPath)
  const reason = usePlayer((s) => s.spotifyPathReason)
  const [busy, setBusy] = useState(false)
  const [widevine, setWidevine] = useState('')
  useEffect(() => {
    void window.lyricflow.widevineStatus().then((w) => setWidevine(w.state))
  }, [])
  return (
    <div className="field">
      <div className="switch-row">
        <div>
          <div className="label">Spotify account</div>
          <div className="hint">
            {sp.loggedIn ? `Logged in${sp.displayName ? ` as ${sp.displayName}` : ''}.` : 'Not logged in. Spotify Premium is required.'}
          </div>
        </div>
        {sp.loggedIn ? (
          <button className="pill-btn" onClick={() => void spotifyLogout()}>
            Log out
          </button>
        ) : (
          <button
            className="pill-btn primary"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void spotifyLogin().finally(() => setBusy(false))
            }}
          >
            {busy ? 'Waiting for the browser…' : 'Log in with Spotify'}
          </button>
        )}
      </div>
      <div className="hint">
        Login opens in your web browser; you type your password there, never in LyricFlow. Playback:{' '}
        {path === 'B'
          ? `controlling your Spotify app (Path B) — ${reason}`
          : path === 'A'
            ? 'inside LyricFlow (Path A, Web Playback SDK)'
            : 'not started yet'}
        . Widevine: {widevine || '…'}.
      </div>
    </div>
  )
}

function ApiTab(): React.JSX.Element {
  const config = useSettings((s) => s.config)
  const setConfig = useSettings((s) => s.setConfig)
  const [key, setKey] = useState('')
  const [saving, setSaving] = useState(false)
  const [usage, setUsage] = useState<{ searchCalls: number; dailyLimit: number } | null>(null)

  useEffect(() => {
    void window.lyricflow.youtubeUsage().then(setUsage)
  }, [])

  const src = config?.youtubeKeySource ?? 'none'
  async function save(value: string): Promise<void> {
    setSaving(true)
    try {
      setConfig(await window.lyricflow.setYoutubeKey(value))
      setKey('')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <h3>API & accounts</h3>
      <p className="lead">Keys stay on this PC. The YouTube key is encrypted with Windows (DPAPI) and never shown again.</p>

      <div className="field">
        <div className="label">YouTube Data API v3 key</div>
        <div>
          <span className={`status-chip${src === 'none' ? ' warn' : ''}`}>
            {src === 'settings' ? 'Saved in Settings' : src === 'env' ? 'Loaded from .env' : 'Not set'}
          </span>
        </div>
        <div className="row">
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={src === 'none' ? 'Paste your key here' : 'Paste a new key to replace it'}
            autoComplete="off"
            spellCheck={false}
          />
          <button className="pill-btn primary" disabled={!key.trim() || saving || !config?.secureStorageAvailable} onClick={() => void save(key)}>
            Save
          </button>
          {src === 'settings' && (
            <button className="pill-btn" onClick={() => void save('')}>
              Remove
            </button>
          )}
        </div>
        {!config?.secureStorageAvailable && <div className="hint">Secure storage is unavailable on this PC. Use the .env file instead.</div>}
        <div className="hint">
          Quota: each search uses 1 of your <b>100 daily search calls</b> plus 1 unit (of 10,000/day) for video details.
          Today: <b>{usage ? `${usage.searchCalls} / ${usage.dailyLimit}` : '…'}</b> searches. It resets at midnight Pacific
          Time. Repeated searches are served from a 24-hour cache and cost nothing.
        </div>
      </div>

      <div className="field">
        <div className="label">Spotify Client ID</div>
        <input type="text" value={config?.spotifyClientId ?? ''} readOnly />
        <div className="hint">From .env (SPOTIFY_CLIENT_ID).</div>
      </div>
      <div className="field">
        <div className="label">Redirect URI</div>
        <input type="text" value={config?.spotifyRedirectUri ?? ''} readOnly />
        <div className="hint">Must match your Spotify dashboard exactly.</div>
      </div>
      <SpotifyAccount />
      {config?.envFilePath && (
        <div className="hint" style={{ fontSize: 12, opacity: 0.7 }}>
          .env in use: {config.envFilePath}
        </div>
      )}
    </>
  )
}

function BeatStatusText(): React.JSX.Element {
  const [s, setS] = useState(beat.status)
  useEffect(() => beat.onStatus(setS), [])
  const text =
    s === 'listening'
      ? 'listening to system audio.'
      : s === 'starting'
        ? 'starting…'
        : s === 'unavailable'
          ? `unavailable (${beat.reason || 'unknown reason'}) — using time-based motion. It retries on your next click.`
          : 'off.'
  return <b>{text}</b>
}

function PlaybackTab(): React.JSX.Element {
  const s = useSettings((x) => x.settings)
  const update = useSettings((x) => x.update)
  return (
    <>
      <h3>Playback</h3>
      <p className="lead">Defaults for new sessions.</p>
      <div className="field">
        <div className="label">Default source</div>
        <div className="segmented">
          {(['youtube', 'spotify'] as Source[]).map((v) => (
            <button key={v} className={s.defaultSource === v ? 'active' : ''} onClick={() => update({ defaultSource: v })}>
              {v === 'youtube' ? 'YouTube' : 'Spotify'}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="label">Default lyrics style</div>
        <div className="segmented">
          {STYLES.map((st) => (
            <button
              key={st.id}
              disabled={!st.ready}
              className={s.defaultStyle === st.id ? 'active' : ''}
              onClick={() => update({ defaultStyle: st.id as LyricStyle })}
            >
              {st.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="label">Global lyrics offset: {formatOffset(s.globalOffsetMs)}</div>
        <Slider label="Global offset" min={-2000} max={2000} step={50} value={s.globalOffsetMs} onChange={(v) => update({ globalOffsetMs: v })} />
        <div className="hint">Applies to every song, on top of the per-video offset ([ and ]). Positive = lyrics later.</div>
      </div>
      <div className="field">
        <div className="switch-row">
          <div>
            <div className="label">Lyrics island</div>
            <div className="hint">
              A floating pill with the current line, on top of your other apps. Drag it anywhere, click to play/pause,
              double-click to open LyricFlow, ✕ to close it. The island button in the bottom bar brings it back.
            </div>
          </div>
          <Toggle label="Lyrics island" on={s.islandEnabled} onChange={(v) => update({ islandEnabled: v })} />
        </div>
      </div>
      <div className="field">
        <div className="switch-row">
          <div>
            <div className="label">Beat reactivity</div>
            <div className="hint">
              Background and the current line pulse with the music, using Windows system-audio loopback (never the
              microphone; analysed live, nothing is recorded). Status: <BeatStatusText />
            </div>
          </div>
          <Toggle label="Beat reactivity" on={s.beatReactive} onChange={(v) => update({ beatReactive: v })} />
        </div>
      </div>
    </>
  )
}

function TranslationFields(): React.JSX.Element {
  const s = useSettings((x) => x.settings)
  const update = useSettings((x) => x.update)
  const config = useSettings((x) => x.config)
  const setConfig = useSettings((x) => x.setConfig)
  const [key, setKey] = useState('')
  const save = (v: string): void => {
    void window.lyricflow.setTranslateKey(v).then((c) => {
      setConfig(c)
      setKey('')
    })
  }
  return (
    <>
      <div className="field">
        <div className="switch-row">
          <div>
            <div className="label">Translate lyrics</div>
            <div className="hint">
              Shows a translation under each line, here and in the island (shortcut T). The lyrics text is sent to{' '}
              {config?.googleTranslateKey ? 'Google Translate' : 'MyMemory, a free online translator'}. Machine
              translation is approximate, especially for dialects and slang.
            </div>
          </div>
          <Toggle label="Translate lyrics" on={s.translate} onChange={(v) => update({ translate: v })} />
        </div>
        <select
          aria-label="Translate to"
          value={s.translateTo}
          onChange={(e) => update({ translateTo: e.target.value as Settings['translateTo'] })}
        >
          <option value="auto">Automatic (Arabic songs to English, all others to Arabic)</option>
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.name} · {l.native}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <div className="label">Google Translate key (optional)</div>
        <div className="row">
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder={config?.googleTranslateKey ? 'Saved. Paste a new key to replace it' : 'Not needed'}
            autoComplete="off"
          />
          <button className="pill-btn primary" disabled={!key.trim() || !config?.secureStorageAvailable} onClick={() => save(key)}>
            Save
          </button>
          {config?.googleTranslateKey && (
            <button className="pill-btn" onClick={() => save('')}>
              Remove
            </button>
          )}
        </div>
        <div className="hint">
          Without a key: about 3 new songs a day. Every translated song is saved and stays free. With a Google Cloud
          Translation key: about 300 songs a month for free, usually better quality.
        </div>
      </div>
    </>
  )
}

function DisplayTab(): React.JSX.Element {
  const s = useSettings((x) => x.settings)
  const update = useSettings((x) => x.update)
  return (
    <>
      <h3>Lyrics display</h3>
      <p className="lead">Changes apply live.</p>
      <TranslationFields />
      <div className="field">
        <div className="label">Colours</div>
        <div className="segmented" style={{ justifySelf: 'start' }}>
          <button className={s.colorMode === 'song' ? 'active' : ''} onClick={() => update({ colorMode: 'song' })}>
            From each song
          </button>
          <button className={s.colorMode === 'brand' ? 'active' : ''} onClick={() => update({ colorMode: 'brand' })}>
            LyricFlow green–cyan
          </button>
        </div>
      </div>
      <div className="field">
        <div className="label">Font</div>
        <select value={s.font} onChange={(e) => update({ font: e.target.value as FontChoice })}>
          <option value="manrope">Manrope (Latin) + IBM Plex Sans Arabic</option>
          <option value="plex-arabic">IBM Plex Sans Arabic for everything</option>
        </select>
      </div>
      <div className="field">
        <div className="label">Size: {Math.round(s.fontScale * 100)}%</div>
        <Slider label="Size" min={0.7} max={1.5} step={0.05} value={s.fontScale} onChange={(v) => update({ fontScale: v })} />
      </div>
      <div className="field">
        <div className="label">Line spacing: {Math.round(s.lineSpacing * 100)}%</div>
        <Slider label="Line spacing" min={0.6} max={1.8} step={0.05} value={s.lineSpacing} onChange={(v) => update({ lineSpacing: v })} />
      </div>
      <div className="field">
        <div className="label">Blur amount: {Math.round(s.blurAmount * 100)}%</div>
        <Slider label="Blur" min={0} max={1} step={0.05} value={s.blurAmount} onChange={(v) => update({ blurAmount: v })} />
      </div>
      <div className="field">
        <div className="label">Animation intensity</div>
        <div className="segmented">
          {(['subtle', 'normal', 'wild'] as Intensity[]).map((v) => (
            <button key={v} className={s.intensity === v ? 'active' : ''} onClick={() => update({ intensity: v })}>
              {v[0]!.toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <div className="switch-row">
          <div>
            <div className="label">Artwork layer</div>
            <div className="hint">A heavily blurred, slowly zooming copy of the artwork over the animated background.</div>
          </div>
          <Toggle label="Artwork layer" on={s.artworkLayer} onChange={(v) => update({ artworkLayer: v })} />
        </div>
      </div>
      <div className="field">
        <div className="switch-row">
          <div>
            <div className="label">Reduce motion</div>
            <div className="hint">No blur, no bounce, no background drift.</div>
          </div>
          <Toggle label="Reduce motion" on={s.reduceMotion} onChange={(v) => update({ reduceMotion: v })} />
        </div>
      </div>
    </>
  )
}

function StorageTab(): React.JSX.Element {
  const toast = useUi((x) => x.toast)
  const [info, setInfo] = useState<{ usage: number; lyrics: number; searches: number; history: number; favorites: number } | null>(null)
  const refresh = async (): Promise<void> => {
    const est = await navigator.storage.estimate()
    const [lyrics, searches, history, favorites] = await Promise.all([
      db.lyricsCache.count(),
      db.searchCache.count(),
      db.history.count(),
      db.favorites.count()
    ])
    setInfo({ usage: est.usage ?? 0, lyrics, searches, history, favorites })
  }
  useEffect(() => {
    void refresh()
  }, [])
  return (
    <>
      <h3>Storage</h3>
      <p className="lead">Everything is stored locally on this PC (IndexedDB). Nothing is sent to any server of ours.</p>
      <div className="field">
        <div className="label">Cache</div>
        <div className="hint">
          {info
            ? `${(info.usage / 1024 / 1024).toFixed(1)} MB used · ${info.lyrics} cached lyrics · ${info.searches} cached searches · ${info.history} history entries · ${info.favorites} favorites`
            : '…'}
        </div>
        <div className="row">
          <button
            className="pill-btn"
            onClick={() =>
              void clearCaches().then(() => {
                toast({ kind: 'info', message: 'Lyrics and search cache cleared.' }, 2500)
                void refresh()
              })
            }
          >
            Clear lyrics & search cache
          </button>
        </div>
        <div className="hint">History, favorites, queue, offsets and manual corrections are kept.</div>
      </div>
    </>
  )
}

function HelpTab(): React.JSX.Element {
  return (
    <div className="help">
      <h3>Setup help</h3>
      <p className="lead">Short steps for the keys.</p>
      <b>YouTube Data API key</b>
      <ol>
        <li>Open the Google Cloud Console and create (or pick) a project.</li>
        <li>Enable <b>YouTube Data API v3</b> under “APIs & Services → Library”.</li>
        <li>Create an <b>API key</b> under “Credentials”, and restrict it to YouTube Data API v3.</li>
        <li>Paste it in <b>API & accounts</b> (encrypted on this PC), or put it in <code>.env</code> as <code>YOUTUBE_API_KEY=</code>.</li>
      </ol>
      <b>Spotify (M4)</b>
      <ol>
        <li>Your app in the Spotify Developer Dashboard must list the redirect URI <code>http://127.0.0.1:8888/callback</code>.</li>
        <li>Each person who logs in must be added under “User Management” and have Spotify Premium.</li>
      </ol>
      <b>Keyboard</b>
      <ol>
        <li>Space play/pause · ← → seek 5 s · [ ] lyrics offset −/+ 50 ms · G “singing starts now” (aligns the first line) · F or F11 stage mode · S change style · T translate · Ctrl+K search · Ctrl+Shift+P FPS meter</li>
      </ol>
    </div>
  )
}

export function SettingsModal(): React.JSX.Element | null {
  const open = useUi((s) => s.settingsOpen)
  const tab = useUi((s) => s.settingsTab)
  const openSettings = useUi((s) => s.openSettings)
  const close = useUi((s) => s.closeSettings)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, close])

  if (!open) return null
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal" style={{ position: 'relative' }} role="dialog" aria-label="Settings">
        <nav>
          <h2>Settings</h2>
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => openSettings(t.id)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="body">
          {tab === 'api' && <ApiTab />}
          {tab === 'playback' && <PlaybackTab />}
          {tab === 'display' && <DisplayTab />}
          {tab === 'storage' && <StorageTab />}
          {tab === 'help' && <HelpTab />}
        </div>
        <button className="icon-btn close-x" onClick={close} aria-label="Close">
          <IconClose />
        </button>
      </div>
    </div>
  )
}
