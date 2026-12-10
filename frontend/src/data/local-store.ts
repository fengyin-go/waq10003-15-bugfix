import { SEED_ROWS } from './seed'
import type { EntryRow } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
// 历史上外业草图可能有几千张，每次动作都把整库重新序列化会让点击明显变慢，
// 因此按模块缓存序列化结果，动作只重写发生变化的那一个模块。
const STORAGE_KEY = 'survey-station:entries'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function readStorage(): Record<string, EntryRow[]> {
  const fallback = clone(SEED_ROWS)
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...fallback, ...parsed }
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback))
    return fallback
  }
}

let cache: Record<string, EntryRow[]> | null = null
let serialized: Record<string, string> = {}

function primeSerialized(store: Record<string, EntryRow[]>): void {
  serialized = {}
  for (const key of Object.keys(store)) {
    serialized[key] = JSON.stringify(store[key])
  }
}

function assemble(store: Record<string, EntryRow[]>): string {
  const parts: string[] = []
  for (const key of Object.keys(store)) {
    if (!(key in serialized)) serialized[key] = JSON.stringify(store[key])
    parts.push(`${JSON.stringify(key)}:${serialized[key]}`)
  }
  return `{${parts.join(',')}}`
}

export function allRows(): Record<string, EntryRow[]> {
  if (cache === null) {
    cache = readStorage()
    primeSerialized(cache)
  }
  return cache
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...allRows(), [key]: rows }
  cache = next
  serialized[key] = JSON.stringify(rows)
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, assemble(next))
  }
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}
