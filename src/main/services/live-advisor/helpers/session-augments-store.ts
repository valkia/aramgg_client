import {
  MAX_LIVE_ADVISOR_OWNED_AUGMENTS,
  type LiveAdvisorMatchSnapshot,
} from '../../../../shared/live-advisor-types.ts'

const STORAGE_KEY = 'liveAdvisor.sessionAugments'
const MATCH_START_DRIFT_MS = 180_000
const MAX_RECORD_AGE_MS = 90 * 60 * 1000

export interface PersistedSessionAugments {
  championId: number
  matchStartApproxMs: number
  updatedAt: number
  myAugments: number[]
}

export interface KeyValueStoreLike {
  get(key: string): unknown
  set(key: string, value: unknown): void
  delete?(key: string): void
}

function normalizeAugmentIds(ids: unknown): number[] {
  if (!Array.isArray(ids)) return []
  const seen = new Set<number>()
  const result: number[] = []
  for (const raw of ids) {
    const id = Number(raw)
    if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue
    seen.add(id)
    result.push(id)
    if (result.length >= MAX_LIVE_ADVISOR_OWNED_AUGMENTS) break
  }
  return result
}

function isSameMatchRecord(
  record: PersistedSessionAugments,
  championId: number,
  gameTimeSeconds: number,
  now: number,
): boolean {
  if (record.championId !== championId) return false
  if (now - record.updatedAt > MAX_RECORD_AGE_MS) return false
  const estimatedStartMs = now - Math.max(0, gameTimeSeconds) * 1000
  return Math.abs(record.matchStartApproxMs - estimatedStartMs) <= MATCH_START_DRIFT_MS
}

export function savePersistedSessionAugments(
  store: KeyValueStoreLike,
  params: { championId: number; gameTimeSeconds: number; myAugments: number[]; now?: number },
): void {
  const myAugments = normalizeAugmentIds(params.myAugments)
  if (!Number.isSafeInteger(params.championId) || params.championId <= 0 || myAugments.length === 0) return
  const now = params.now ?? Date.now()
  const payload: PersistedSessionAugments = {
    championId: params.championId,
    matchStartApproxMs: now - Math.max(0, params.gameTimeSeconds) * 1000,
    updatedAt: now,
    myAugments,
  }
  try {
    store.set(STORAGE_KEY, payload)
  } catch {
    // 忽略本地持久化写入异常，不影响局内分析主流程。
  }
}

export function loadPersistedSessionAugments(
  store: KeyValueStoreLike,
  params: { championId: number; gameTimeSeconds: number; now?: number },
): number[] {
  const raw = store.get(STORAGE_KEY) as PersistedSessionAugments | null | undefined
  if (!raw || typeof raw !== 'object') return []
  const now = params.now ?? Date.now()
  if (!isSameMatchRecord(raw, params.championId, params.gameTimeSeconds, now)) return []
  return normalizeAugmentIds(raw.myAugments)
}

export function clearPersistedSessionAugments(store: KeyValueStoreLike): void {
  try {
    if (typeof store.delete === 'function') store.delete(STORAGE_KEY)
    else store.set(STORAGE_KEY, null)
  } catch {
    // 忽略清理异常。
  }
}

export function syncSnapshotPersistedAugments(
  store: KeyValueStoreLike,
  snapshot: LiveAdvisorMatchSnapshot,
  gameTimeSeconds: number,
  onRestore?: (ids: number[]) => void,
): LiveAdvisorMatchSnapshot {
  const championId = snapshot.summary.myChampionId
  const currentOwned = snapshot.request.myAugments ?? []
  if (currentOwned.length > 0) {
    savePersistedSessionAugments(store, { championId, gameTimeSeconds, myAugments: currentOwned })
    return snapshot
  }
  const restored = loadPersistedSessionAugments(store, { championId, gameTimeSeconds })
  if (restored.length === 0) return snapshot
  onRestore?.(restored)
  return {
    ...snapshot,
    request: { ...snapshot.request, myAugments: restored },
    summary: { ...snapshot.summary, myAugmentCount: restored.length },
  }
}
