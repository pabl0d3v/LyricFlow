import { safeStorage } from 'electron'
import { JsonFile } from './jsonFile'
import { getEnv } from './config'
import type { KeySource } from '@shared/types'

/**
 * Secrets are encrypted with Electron safeStorage (Windows DPAPI, bound to this Windows user)
 * and never sent to the renderer. The renderer only learns *where* a key comes from.
 * Uses the async safeStorage API (the sync one is deprecated in Electron 45).
 */
interface SecretsShape {
  youtubeApiKey?: string // base64 of the encrypted bytes
  spotifyRefreshToken?: string
  googleTranslateKey?: string
}

let store: JsonFile<SecretsShape> | null = null
const file = (): JsonFile<SecretsShape> => (store ??= new JsonFile<SecretsShape>('secrets.json', {}))

export const secureStorageAvailable = (): Promise<boolean> => safeStorage.isAsyncEncryptionAvailable()

async function encrypt(value: string): Promise<string> {
  if (!(await secureStorageAvailable())) throw new Error('Secure storage is not available on this PC.')
  return (await safeStorage.encryptStringAsync(value)).toString('base64')
}

export async function setSecret(name: keyof SecretsShape, value: string): Promise<void> {
  const trimmed = value.trim()
  file().set({ [name]: trimmed ? await encrypt(trimmed) : undefined })
}

export async function getSecret(name: keyof SecretsShape): Promise<string> {
  const stored = file().get()[name]
  if (!stored) return ''
  try {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(stored, 'base64'))
    if (shouldReEncrypt) await setSecret(name, result)
    return result
  } catch {
    return ''
  }
}

export async function getYoutubeKey(): Promise<{ key: string; source: KeySource }> {
  const fromSettings = await getSecret('youtubeApiKey')
  if (fromSettings) return { key: fromSettings, source: 'settings' }
  const fromEnv = getEnv().youtubeApiKey
  if (fromEnv) return { key: fromEnv, source: 'env' }
  return { key: '', source: 'none' }
}
