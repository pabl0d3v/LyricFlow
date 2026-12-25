import { desktopCapturer, session } from 'electron'

/**
 * Beat reactivity: answers getDisplayMedia() from our own page with Windows system-audio
 * loopback (Electron Streams.audio = 'loopback', Windows only). Never the microphone.
 * A screen source must accompany it; the renderer stops that video track immediately.
 * Audio is analysed in the renderer only — nothing is recorded or stored.
 */
export function installLoopbackHandler(getOrigin: () => string): void {
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    const origin = request.securityOrigin ?? ''
    if (process.platform !== 'win32' || !request.audioRequested || !getOrigin() || !origin.startsWith(getOrigin())) {
      callback(null)
      return
    }
    void desktopCapturer
      .getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
      .then((sources) => {
        const screen = sources[0]
        callback(screen ? { video: screen, audio: 'loopback' } : null)
      })
      .catch(() => callback(null))
  })
}
