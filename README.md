# LyricFlow

Windows desktop app: search a song on YouTube, play it **inside the app**, and watch time-synced, animated
lyrics in colours taken from the artwork. Personal use only — no servers, no analytics.

## Status (2026-11-27)

| Milestone | State |
| --- | --- |
| M1 Skeleton, layout, settings, .env, local storage | done |
| M2 YouTube search + playback + 60 fps clock + LRCLIB + Flow | done |
| M3 Artwork colours + WebGL background + theme cross-fade | done |
| M4 Spotify login + playback | **shelved** (see Known limitations) |
| M5 Kinetic / Spotlight / Karaoke, click-to-seek, offsets, breaks, RTL | done |
| M6 Tap-to-sync + manual lyrics choice | done |
| M7 Beat reactivity (system-audio loopback) | done |
| M8 9:16 / 16:9 MP4 export | done |
| M9 Polish, tests, installer, README | done |

## Install

Download the installer from the **Releases** page of this repository and run it (Windows 10/11 x64). Then add your own
YouTube Data API key in Settings → API & accounts (it is encrypted per Windows user).

## Develop

Requirements: Windows 10/11, Node.js 22+ (tested with 26.13). Git is not required.

```powershell
npm install
node node_modules/electron/install.js   # only if "Electron uninstall" appears (npm may skip install scripts)
node node_modules/ffmpeg-static/install.js  # only if ffmpeg.exe is missing
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Run with hot reload |
| `npm test` | Unit tests (49): LRC parser (enhanced, multi-timestamp, Arabic), LRC writer, title cleaner/matcher, word timing, sync engine, clock, theme contrast |
| `npm run typecheck` / `npm run lint` | Strict TypeScript / ESLint |
| `npm run dist` | Build + Windows installer into `release\` |

**Installer build note:** NSIS cannot read paths longer than 260 characters. If the project folder is deep,
build the installer from a short drive mapping:

```powershell
subst L: (Get-Location).Path; Push-Location L:\; npx electron-builder --win; Pop-Location; subst L: /d
```

## Keys and config

- **YouTube Data API v3 key** — Settings → API & accounts (encrypted with Windows DPAPI), or `.env` →
  `YOUTUBE_API_KEY=`. Each search uses 1 of **100 search calls per day** plus 1 unit (of 10,000) for video
  details; quotas reset at midnight Pacific. Searches are cached for 24 h (YouTube allows ≤ 30 days).
- `.env` is looked up next to `LyricFlow.exe`, in `%APPDATA%\LyricFlow`, then in the project root.
  See `.env.example`. Settings → Help has the setup steps.
- Spotify (shelved): `SPOTIFY_CLIENT_ID`, `SPOTIFY_REDIRECT_URI=http://127.0.0.1:8888/callback`.

## Using it

- **Ctrl+K** search, click a result. Lyrics come from LRCLIB; wrong match → ✎ (edit artist/title) or
  "change" under the title (pick another LRCLIB result; remembered per video).
- **Sync**: `[` / `]` nudge lyrics ±50 ms (saved per video). **G** = "singing starts now" aligns the first
  line to this moment (best fix for music-video intros).
- **Only plain lyrics?** "Sync them myself": press Space/Enter at each line start, Backspace undoes, then
  fine-tune ±50 ms and Save → `%APPDATA%\LyricFlow\lrc\youtube_<id>.lrc`.
- **Styles**: Flow · Kinetic · Spotlight · Karaoke (bottom bar or **S**). Click any line to seek there.
- **Export** (phone icon): 9:16 1080×1920 or 16:9, 15/30/60 s from the current position, 30/60 fps, any
  style. Silent unless you add a local audio file ("starts at" = position in that file). Audio is never
  downloaded from YouTube/Spotify.
- **Lyrics island**: a floating pill on top of other apps. Drag to move (remembered), click = play/pause,
  double-click = open LyricFlow, hover for previous / play / next / translate / close. The island button in the
  bottom bar brings it back.
- **Translate** (**T**, the bottom bar, or the island): pick any of 23 languages from the translate button, or Automatic: Arabic songs to English, others to Arabic (Settings →
  Lyrics display). Only the lyrics text is sent, to MyMemory, or to Google if a key is saved.
- **Beat reactivity** (Settings → Playback): system-audio loopback, never the microphone; analysed live,
  nothing recorded.
- Keyboard: Space play/pause · ←/→ seek 5 s · F / F11 stage mode · Ctrl+Shift+P FPS meter.

## Architecture

```
src/main       window + local http server (YouTube needs an http origin/Referer), .env, settings,
               DPAPI secrets, YouTube + LRCLIB + Spotify clients, loopback audio grant, ffmpeg export,
               .lrc files. API keys never reach the renderer.
src/preload    typed IPC bridge (window.lyricflow)
src/renderer   React UI
  player/      PlayerAdapter interface, YouTube adapter (IFrame API + interpolated clock), Spotify adapter
  lib/lyrics/  LRC parser/writer, word-timing estimation, title cleaner, matcher, lookup + cache
  lib/sync/    60 fps clock (slew + re-anchor > 150 ms), Timeline (binary search, breaks, 200 ms look-ahead)
  lib/export/  deterministic frame renderer (canvas + same WebGL shader) → ffmpeg
  lyrics/      Flow (spring engine) and Kinetic/Spotlight/Karaoke (line-window engine), tap-to-sync
  visuals/     OKLCH theme builder (WCAG AA), WebGL mesh gradient, beat detector
```

Storage: IndexedDB (Dexie) for history, favorites, queue, caches, per-video corrections — no native
modules, so the castLabs Electron build needs no rebuild. Settings/secrets are JSON + safeStorage in main.

## Measured

- Rendering: 56–60 fps in all styles with the WebGL background, on this development PC (not a
  mid-range laptop — that was not available to test).
- Export: ~4–5 frames/s at 1080×1920 → a 30 s clip at 30 fps takes ~3 minutes.

## Known limitations

- **Spotify shelved.** Login works; the in-app player (castLabs Electron + Widevine, ready) is refused by
  Spotify for the test account ("restricted to premium users only" — possibly a mobile-only Premium plan).
  Controlling the Spotify desktop app (fallback) is built but untested. The castLabs build is not VMP-signed
  for production (needs a castLabs EVS account).
- Some official label videos block playback outside YouTube → **Try next result**.
- Music videos differ from the audio release; the duration-based "+Xs" suggestion is only a guess — use **G**.
- YouTube's own player logs ad-measurement CORS errors to the console; they are not LyricFlow's.
- Export draws canvas versions of the styles (same timing, colours, background); motion is time-eased
  rather than spring-based, and Flow's dim lines use cached blur.
- Free translation (MyMemory) covers about 3 new songs a day; translated songs are saved. A Google key lifts that.
