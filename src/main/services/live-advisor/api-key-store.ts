import type { LiveAdvisorKeyStatus, LiveAdvisorStorageMode } from '../../../shared/live-advisor-types.ts'

const API_KEY_STORE_KEY = 'liveAdvisor.apiKeyRecord'
const API_KEY_PATTERN = /^hx_live_[A-Za-z0-9_-]{12,160}$/

export interface StoredKeyRecord {
  mode: Exclude<LiveAdvisorStorageMode, 'none'>
  value: string
  updatedAt: number
}

export interface KeyValueStoreAdapter {
  get(key: string): unknown
  set(key: string, value: unknown): void
  delete(key: string): void
}

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export function validateApiKeyFormat(rawKey: unknown): string | null {
  if (typeof rawKey !== 'string') return null
  const trimmed = rawKey.trim()
  if (!API_KEY_PATTERN.test(trimmed)) return null
  return trimmed
}

export function maskApiKey(apiKey: string): string {
  if (apiKey.length <= 12) return 'hx_live_****'
  const tail = apiKey.slice(-4)
  return `hx_live_****${tail}`
}

function isStoredKeyRecord(value: unknown): value is StoredKeyRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return (
    (record.mode === 'safeStorage' || record.mode === 'plain-fallback') &&
    typeof record.value === 'string' &&
    record.value.length > 0
  )
}

export class LiveAdvisorApiKeyStore {
  private readonly store: KeyValueStoreAdapter
  private readonly safeStorage: SafeStorageAdapter | null
  private readonly apiOrigin: string

  constructor(options: {
    store: KeyValueStoreAdapter
    safeStorage?: SafeStorageAdapter | null
    apiOrigin: string
  }) {
    this.store = options.store
    this.safeStorage = options.safeStorage ?? null
    this.apiOrigin = options.apiOrigin
  }

  private canEncrypt(): boolean {
    try {
      return Boolean(this.safeStorage?.isEncryptionAvailable())
    } catch {
      return false
    }
  }

  private decodeKey(raw: StoredKeyRecord, encryptionAvailable: boolean | null): string | null {
    if (raw.mode === 'safeStorage') {
      if (!encryptionAvailable || !this.safeStorage) return null
      try {
        const decrypted = this.safeStorage.decryptString(Buffer.from(raw.value, 'base64'))
        return validateApiKeyFormat(decrypted)
      } catch {
        return null
      }
    }
    return validateApiKeyFormat(raw.value)
  }

  readPlainKey(): string | null {
    const raw = this.store.get(API_KEY_STORE_KEY)
    if (!isStoredKeyRecord(raw)) return null
    return this.decodeKey(raw, raw.mode === 'safeStorage' ? this.canEncrypt() : null)
  }

  getStatus(): LiveAdvisorKeyStatus {
    const raw = this.store.get(API_KEY_STORE_KEY)
    // macOS 上探测加密能力也可能弹出钥匙串对话框。只为已加密的记录检查一次。
    const record = isStoredKeyRecord(raw) ? raw : null
    const encryptionAvailable = record?.mode === 'safeStorage' ? this.canEncrypt() : null
    const key = record && this.decodeKey(record, encryptionAvailable)
    if (!key || !record) {
      return {
        configured: false,
        maskedKey: null,
        encryptionAvailable,
        storageMode: 'none',
        apiOrigin: this.apiOrigin,
      }
    }
    return {
      configured: true,
      maskedKey: maskApiKey(key),
      encryptionAvailable,
      storageMode: record.mode,
      apiOrigin: this.apiOrigin,
    }
  }

  saveKey(rawKey: unknown): { ok: true; status: LiveAdvisorKeyStatus } | { ok: false; error: string } {
    const validated = validateApiKeyFormat(rawKey)
    if (!validated) {
      return { ok: false, error: 'Invalid API key format; expected hx_live_...' }
    }

    const useSafeStorage = this.canEncrypt() && Boolean(this.safeStorage)
    const record: StoredKeyRecord = useSafeStorage
      ? {
          mode: 'safeStorage',
          value: this.safeStorage!.encryptString(validated).toString('base64'),
          updatedAt: Date.now(),
        }
      : {
          mode: 'plain-fallback',
          value: validated,
          updatedAt: Date.now(),
        }

    this.store.set(API_KEY_STORE_KEY, record)
    return { ok: true, status: this.getStatus() }
  }

  clearKey(): LiveAdvisorKeyStatus {
    this.store.delete(API_KEY_STORE_KEY)
    return this.getStatus()
  }
}
