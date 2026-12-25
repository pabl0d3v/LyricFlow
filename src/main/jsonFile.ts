import { app } from 'electron'
import { readFileSync, renameSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

/** Tiny atomic JSON file store in the user-data folder. */
export class JsonFile<T extends object> {
  private readonly path: string
  private value: T

  constructor(name: string, defaults: T) {
    const dir = app.getPath('userData')
    mkdirSync(dir, { recursive: true })
    this.path = join(dir, name)
    let loaded: Partial<T> = {}
    try {
      loaded = JSON.parse(readFileSync(this.path, 'utf8')) as Partial<T>
    } catch {
      // first run or unreadable file: start from defaults
    }
    this.value = { ...defaults, ...loaded }
  }

  get(): T {
    return this.value
  }

  set(patch: Partial<T>): T {
    this.value = { ...this.value, ...patch }
    const tmp = `${this.path}.tmp`
    writeFileSync(tmp, JSON.stringify(this.value, null, 2), 'utf8')
    renameSync(tmp, this.path)
    return this.value
  }
}
