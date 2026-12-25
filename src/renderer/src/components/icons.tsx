// Inline stroke icons (no icon font, no default look).
type P = { size?: number }
const S = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {children}
  </svg>
)
export const IconPlay = (_: P): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M7 4.8v14.4a1 1 0 0 0 1.5.86l12-7.2a1 1 0 0 0 0-1.72l-12-7.2A1 1 0 0 0 7 4.8z" />
  </svg>
)
export const IconPause = (_: P): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <rect x="6" y="4.5" width="4.2" height="15" rx="1.4" />
    <rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4" />
  </svg>
)
export const IconPrev = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M18 6.2v11.6a.9.9 0 0 1-1.4.75L8.5 13a1.2 1.2 0 0 1 0-2l8.1-5.55a.9.9 0 0 1 1.4.75zM6 5h2v14H6z" />
  </svg>
)
export const IconNext = (): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M6 6.2v11.6a.9.9 0 0 0 1.4.75L15.5 13a1.2 1.2 0 0 0 0-2L7.4 5.45A.9.9 0 0 0 6 6.2zM16 5h2v14h-2z" />
  </svg>
)
export const IconVolume = (): React.JSX.Element => (
  <S>
    <path d="M11 5 6 9H3v6h3l5 4z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
  </S>
)
export const IconMute = (): React.JSX.Element => (
  <S>
    <path d="M11 5 6 9H3v6h3l5 4z" />
    <path d="m22 9-6 6M16 9l6 6" />
  </S>
)
export const IconSearch = (): React.JSX.Element => (
  <S>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </S>
)
export const IconSettings = (): React.JSX.Element => (
  <S>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </S>
)
export const IconLibrary = (): React.JSX.Element => (
  <S>
    <path d="M4 6h16M4 12h10M4 18h7" />
    <circle cx="18" cy="17" r="3" />
    <path d="M21 17V9" />
  </S>
)
export const IconPanel = (): React.JSX.Element => (
  <S>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M10 4v16" />
  </S>
)
export const IconFullscreen = (): React.JSX.Element => (
  <S>
    <path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />
  </S>
)
export const IconHeart = ({ filled }: { filled?: boolean }): React.JSX.Element => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden>
    <path d="M12 20.5s-7.5-4.6-9.3-9.4C1.5 7.8 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.5 3.3 4.3 6.6-1.8 4.8-9.3 9.4-9.3 9.4z" />
  </svg>
)
export const IconEdit = (): React.JSX.Element => (
  <S>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </S>
)
export const IconClose = (): React.JSX.Element => (
  <S>
    <path d="M18 6 6 18M6 6l12 12" />
  </S>
)
export const IconMinus = (): React.JSX.Element => (
  <S>
    <path d="M5 12h14" />
  </S>
)
export const IconPlus = (): React.JSX.Element => (
  <S>
    <path d="M12 5v14M5 12h14" />
  </S>
)
export const IconTranslate = (): React.JSX.Element => (
  <S>
    <path d="M4 5h9M8.5 3v2M11 5c-.7 3.6-3 6.4-6.5 8M6 8c1.2 2.3 3.2 4 5.5 5" />
    <path d="m12 21 4.5-10L21 21M13.6 17.5h5.8" />
  </S>
)
export const IconIsland = (): React.JSX.Element => (
  <S>
    <rect x="3" y="4" width="18" height="16" rx="3" />
    <path d="M9 8.5h6" strokeWidth="3.4" />
  </S>
)
export const IconExport = (): React.JSX.Element => (
  <S>
    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
    <path d="M12 8v7M9 12l3 3 3-3" />
  </S>
)
export const IconQueueAdd = (): React.JSX.Element => (
  <S>
    <path d="M3 6h12M3 12h12M3 18h7M18 14v7M14.5 17.5h7" />
  </S>
)
