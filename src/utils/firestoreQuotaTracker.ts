export const FIRESTORE_DAILY_READ_LIMIT = 50_000;
export const FIRESTORE_DAILY_WRITE_LIMIT = 20_000;

export type FirestoreQuotaLevel = 'safe' | 'warning' | 'critical' | 'paused';

export interface FirestoreDailyUsage {
  dateKey: string;
  reads: number;
  writes: number;
  updatedAt: number;
}

const STORAGE_KEY = 'serbu21_firestore_daily_usage_v1';
const UPDATE_EVENT = 'serbu21_quota_metrics_updated';

function getPacificDateKey(date: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function readStoredUsage(): FirestoreDailyUsage {
  const today = getPacificDateKey();
  const empty: FirestoreDailyUsage = {
    dateKey: today,
    reads: 0,
    writes: 0,
    updatedAt: Date.now(),
  };

  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<FirestoreDailyUsage>;
    if (parsed.dateKey !== today) return empty;
    return {
      dateKey: today,
      reads: Number.isFinite(parsed.reads) && (parsed.reads ?? 0) > 0 ? Math.floor(parsed.reads!) : 0,
      writes: Number.isFinite(parsed.writes) && (parsed.writes ?? 0) > 0 ? Math.floor(parsed.writes!) : 0,
      updatedAt: Number.isFinite(parsed.updatedAt) ? parsed.updatedAt! : Date.now(),
    };
  } catch {
    return empty;
  }
}

function writeStoredUsage(usage: FirestoreDailyUsage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(usage));
    window.dispatchEvent(new CustomEvent<FirestoreDailyUsage>(UPDATE_EVENT, { detail: usage }));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function getFirestoreDailyUsage(): FirestoreDailyUsage {
  return readStoredUsage();
}

export function recordFirestoreReads(count: number): void {
  const safeCount = Math.floor(count);
  if (!Number.isFinite(safeCount) || safeCount <= 0) return;
  const current = readStoredUsage();
  writeStoredUsage({
    ...current,
    reads: current.reads + safeCount,
    updatedAt: Date.now(),
  });
}

export function recordFirestoreWrites(count: number): void {
  const safeCount = Math.floor(count);
  if (!Number.isFinite(safeCount) || safeCount <= 0) return;
  const current = readStoredUsage();
  writeStoredUsage({
    ...current,
    writes: current.writes + safeCount,
    updatedAt: Date.now(),
  });
}

export function resetFirestoreDailyUsage(): FirestoreDailyUsage {
  const empty: FirestoreDailyUsage = {
    dateKey: getPacificDateKey(),
    reads: 0,
    writes: 0,
    updatedAt: Date.now(),
  };
  writeStoredUsage(empty);
  return empty;
}

export function getQuotaLevel(
  used: number,
  limit: number,
  paused = false
): FirestoreQuotaLevel {
  if (paused) return 'paused';
  if (limit <= 0) return 'safe';
  const pct = (used / limit) * 100;
  if (pct >= 85) return 'critical';
  if (pct >= 60) return 'warning';
  return 'safe';
}

export function getWorstQuotaLevel(
  a: FirestoreQuotaLevel,
  b: FirestoreQuotaLevel
): FirestoreQuotaLevel {
  const rank: Record<FirestoreQuotaLevel, number> = {
    safe: 0,
    warning: 1,
    critical: 2,
    paused: 3,
  };
  return rank[a] >= rank[b] ? a : b;
}

export function subscribeToFirestoreUsage(
  callback: (usage: FirestoreDailyUsage) => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const handleCustomEvent = (event: Event) => {
    const custom = event as CustomEvent<FirestoreDailyUsage>;
    callback(custom.detail ?? readStoredUsage());
  };

  const handleStorageEvent = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      callback(readStoredUsage());
    }
  };

  window.addEventListener(UPDATE_EVENT, handleCustomEvent);
  window.addEventListener('storage', handleStorageEvent);

  return () => {
    window.removeEventListener(UPDATE_EVENT, handleCustomEvent);
    window.removeEventListener('storage', handleStorageEvent);
  };
}
