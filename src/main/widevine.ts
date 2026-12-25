import { components } from 'electron'

/**
 * castLabs Electron for Content Security: Widevine is installed as a component.
 * From ECS v46 nothing installs until whenReady() is called; awaiting it before the window opens
 * is the castLabs recommendation. With stock Electron `components` is undefined → Path B only.
 */
let state: 'unavailable' | 'pending' | 'ready' | 'failed' = 'pending'
let detail = ''

export async function initWidevine(timeoutMs = 20_000): Promise<void> {
  if (!components?.whenReady) {
    state = 'unavailable'
    detail = 'Stock Electron (no Widevine).'
    return
  }
  try {
    await Promise.race([
      components.whenReady(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs))
    ])
    state = 'ready'
    detail = JSON.stringify(components.status())
  } catch (e) {
    state = 'failed'
    detail = (e as Error).message
  }
  console.log(`[widevine] ${state} ${detail}`)
}

export function widevineStatus(): { state: string; detail: string } {
  return { state, detail }
}
