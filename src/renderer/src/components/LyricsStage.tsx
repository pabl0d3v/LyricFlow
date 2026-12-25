import { FlowLyrics } from '../lyrics/FlowLyrics'
import { LineStage } from '../lyrics/LineStage'
import { TapSync } from '../lyrics/TapSync'
import { retryLyrics } from '../player/controller'
import { usePlayer } from '../store/player'
import { useSettings } from '../store/settings'
import { useUi } from '../store/ui'

export function LyricsStage(): React.JSX.Element {
  const track = usePlayer((s) => s.track)
  const status = usePlayer((s) => s.lyricsStatus)
  const message = usePlayer((s) => s.lyricsMessage)
  const timeline = usePlayer((s) => s.timeline)
  const lyrics = usePlayer((s) => s.lyrics)
  const fontScale = useSettings((s) => s.settings.fontScale)
  const focusSearch = useUi((s) => s.focusSearch)
  const style = useUi((s) => s.style)
  const setPickerOpen = useUi((s) => s.setPickerOpen)
  const tapSync = usePlayer((s) => s.tapSync)

  let content: React.JSX.Element
  if (!track) {
    content = (
      <div className="lyrics-state">
        <div className="idle-hero">
          <div className="big">
            Every word,
            <br />
            <em>right on the beat.</em>
          </div>
          <p>Search a song on YouTube and press play inside LyricFlow.</p>
          <button className="pill-btn primary" onClick={focusSearch}>
            Search (Ctrl K)
          </button>
        </div>
      </div>
    )
  } else if (tapSync && lyrics?.lines.length) {
    content = <TapSync key={track.key} />
  } else if (status === 'loading' || status === 'idle') {
    content = (
      <div className="lyrics-state">
        <div className="shimmer-lines">
          <span />
          <span />
          <span />
        </div>
      </div>
    )
  } else if (status === 'synced' && timeline) {
    content =
      style === 'flow' ? (
        <FlowLyrics key={`${track.key}-flow`} timeline={timeline} />
      ) : (
        <LineStage key={`${track.key}-${style}`} timeline={timeline} variant={style} />
      )
  } else if (status === 'instrumental') {
    content = (
      <div className="lyrics-state">
        <div className="inner">
          <div className="instrumental-orb" />
          <h2>Instrumental</h2>
          <p>No words in this one — just enjoy the music.</p>
        </div>
      </div>
    )
  } else if (status === 'plain' && lyrics) {
    content = (
      <div className="plain-lyrics" style={{ '--font-scale': fontScale } as React.CSSProperties}>
        <div className="note">
          Only unsynced lyrics exist for this song.{' '}
          <button className="pill-btn primary" onClick={() => usePlayer.getState().set({ tapSync: true })}>
            Sync them myself
          </button>{' '}
          <button className="pill-btn" onClick={() => setPickerOpen(true)}>
            Choose other lyrics
          </button>
        </div>
        {lyrics.lines.map((l, i) => (
          <p key={i} className={l.rtl ? 'rtl' : ''} dir={l.rtl ? 'rtl' : 'ltr'}>
            {l.text || ' '}
          </p>
        ))}
      </div>
    )
  } else {
    content = (
      <div className="lyrics-state">
        <div className="inner">
          <h2>{status === 'error' ? "Couldn't load lyrics" : 'No lyrics found'}</h2>
          <p>
            {message}{' '}
            {status === 'none' && 'Check the artist and title with the ✎ button next to the song name. A small fix often finds them.'}
          </p>
          <div className="actions">
            <button className="pill-btn primary" onClick={() => setPickerOpen(true)}>
              Choose lyrics manually
            </button>
            <button className="pill-btn" onClick={retryLyrics}>
              Try again
            </button>
          </div>
        </div>
      </div>
    )
  }

  return <section className="lyrics-stage">{content}</section>
}
