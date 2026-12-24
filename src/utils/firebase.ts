import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  Firestore,
  collection,
  deleteDoc,
  disableNetwork,
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
} from 'firebase/firestore';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export const DEFAULT_TENANT_NPSN = '20100673';
export const FIRESTORE_DATABASE_ID =
  firebaseAppletConfig.firestoreDatabaseId || '(default)';

// Konfigurasi resmi Firebase Firestore dari firebase-applet-config.json
export const USER_FIREBASE_CONFIG = {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain: firebaseAppletConfig.authDomain,
  projectId: firebaseAppletConfig.projectId,
  storageBucket: firebaseAppletConfig.storageBucket,
  messagingSenderId: firebaseAppletConfig.messagingSenderId,
  appId: firebaseAppletConfig.appId,
  measurementId: firebaseAppletConfig.measurementId,
};

export function assertValidFirebaseConfig(
  cfg: Record<string, any> = USER_FIREBASE_CONFIG
): { valid: boolean; reason?: string } {
  const isPlaceholder = (val: unknown): boolean => {
    const s = String(val || '').trim();
    if (!s) return true;
    const lower = s.toLowerCase();
    return (
      lower.includes('placeholder') ||
      lower.includes('your_') ||
      lower.includes('your-') ||
      lower === 'xxx' ||
      lower === 'null' ||
      lower === 'undefined'
    );
  };
  const missing: string[] = [];
  if (isPlaceholder(cfg.apiKey)) missing.push('apiKey');
  if (isPlaceholder(cfg.projectId)) missing.push('projectId');
  if (isPlaceholder(cfg.appId)) missing.push('appId');
  if (isPlaceholder(cfg.authDomain)) missing.push('authDomain');

  if (missing.length > 0) {
    const reason = `Konfigurasi Firebase tidak valid/kosong pada field: ${missing.join(', ')}`;
    console.error('[Firebase Config Error]', reason);
    return { valid: false, reason };
  }
  return { valid: true };
}

const _firebaseConfigCheck = assertValidFirebaseConfig(USER_FIREBASE_CONFIG);
if (!_firebaseConfigCheck.valid) {
  throw new Error(_firebaseConfigCheck.reason);
}

// Initialize Firebase App (Singleton)
export const app =
  getApps().length === 0 ? initializeApp(USER_FIREBASE_CONFIG) : getApp();

// Initialize Firestore Singleton with persistentLocalCache (multi-tab) + long-polling auto-detect.
// Fallback otomatis ke memoryLocalCache bila IndexedDB dibatasi (mis. mode private/iframe ketat).
let firestoreInstance: Firestore;
try {
  firestoreInstance = initializeFirestore(
    app,
    {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    FIRESTORE_DATABASE_ID
  );
} catch {
  try {
    firestoreInstance = initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache(),
      },
      FIRESTORE_DATABASE_ID
    );
  } catch {
    firestoreInstance = getFirestore(app, FIRESTORE_DATABASE_ID);
  }
}
export const db: Firestore = firestoreInstance;

// Initialize Firebase Auth
export const auth = getAuth(app);

export const isDataLoadedRef = { current: false };

// Resolve canonical NPSN tenant ID (20100673 for SDN Rawa Badak Utara 21)
const LEGACY_RBU21_NPSNS = new Set(['20100789', '20105060', '']);

export function resolveTenantNpsn(overrideNpsn?: string | null): string {
  const clean = (raw?: string | null) =>
    String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '')
      .slice(0, 60);

  if (overrideNpsn && overrideNpsn.trim()) {
    const val = clean(overrideNpsn);
    return LEGACY_RBU21_NPSNS.has(val) ? DEFAULT_TENANT_NPSN : val;
  }

  try {
    const rawProfile =
      localStorage.getItem('serbu21_data_school_profile') ||
      localStorage.getItem('sekolahku_school_profile') ||
      localStorage.getItem('sekolahku_profile_v1');
    if (rawProfile) {
      const parsed = JSON.parse(rawProfile);
      const val = clean(parsed?.npsn);
      if (val && !LEGACY_RBU21_NPSNS.has(val)) {
        return val;
      }
    }
  } catch {
    // ignore storage read error
  }

  return DEFAULT_TENANT_NPSN;
}

export function tenantCollection(subcollectionName: string, npsn?: string | null) {
  return collection(db, 'schools', resolveTenantNpsn(npsn), subcollectionName);
}

export function tenantDoc(
  subcollectionName: string,
  docId: string,
  npsn?: string | null
) {
  return doc(db, 'schools', resolveTenantNpsn(npsn), subcollectionName, docId);
}

// Connection state helper
export type CloudConnectionState = 'connected' | 'syncing' | 'offline';

let currentCloudState: CloudConnectionState =
  typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected';
const cloudStatusListeners = new Set<(state: CloudConnectionState) => void>();
let syncingTimer: ReturnType<typeof setTimeout> | null = null;

export function notifyCloudSyncState(state: CloudConnectionState): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false && state !== 'offline') {
    state = 'offline';
  }
  currentCloudState = state;
  cloudStatusListeners.forEach((cb) => {
    try {
      cb(state);
    } catch {
      // ignore subscriber errors
    }
  });
  if (state === 'syncing') {
    if (syncingTimer) clearTimeout(syncingTimer);
    syncingTimer = setTimeout(() => {
      if (currentCloudState === 'syncing') {
        notifyCloudSyncState(
          typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
        );
      }
    }, 3500);
  }
}

export function subscribeCloudConnectionStatus(
  cb: (state: CloudConnectionState) => void
): () => void {
  cloudStatusListeners.add(cb);
  cb(currentCloudState);

  const handleOnline = () => {
    if (isFirestoreQuotaPaused()) {
      notifyCloudSyncState('offline');
      return;
    }
    notifyCloudSyncState('connected');
  };
  const handleOffline = () => {
    notifyCloudSyncState('offline');
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
  }

  return () => {
    cloudStatusListeners.delete(cb);
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    }
  };
}

export async function testConnection(): Promise<boolean> {
  if (isFirestoreQuotaPaused() || isFirestoreNetworkDisabled) {
    notifyCloudSyncState('offline');
    return false;
  }
  try {
    await getDocFromServer(doc(db, 'schools', DEFAULT_TENANT_NPSN, 'settings', 'connection_ping'));
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    if (error instanceof Error && error.message.includes('the client is offline')) {
      notifyCloudSyncState('offline');
    } else {
      notifyCloudSyncState(
        typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
      );
    }
    return false;
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function isFirestoreSentinelOrSpecial(val: unknown): boolean {
  if (!val || typeof val !== 'object') return false;
  if (val instanceof Date) return true;
  if (typeof (val as { toDate?: unknown }).toDate === 'function') return true;
  const ctorName = (val as { constructor?: { name?: string } }).constructor?.name || '';
  if (
    ctorName.includes('FieldValue') ||
    ctorName.includes('Timestamp') ||
    '_methodName' in (val as Record<string, unknown>)
  ) {
    return true;
  }
  return false;
}

/**
 * Membersihkan seluruh properti / elemen array bernilai `undefined` (menjadi `null`)
 * serta angka tidak valid (`NaN` / `Infinity` -> `null`) secara rekursif sebelum
 * memanggil `setDoc` / `updateDoc` / `writeBatch` agar Firestore tidak menolak transaksi.
 */
export function sanitizeForFirestore<T>(obj: T): T {
  if (obj === undefined) return null as unknown as T;
  if (obj === null) return obj;
  if (typeof obj === 'number') {
    return (Number.isFinite(obj) ? obj : null) as unknown as T;
  }
  if (typeof obj !== 'object') return obj;
  if (isFirestoreSentinelOrSpecial(obj)) return obj;

  if (Array.isArray(obj)) {
    return obj.map((item) =>
      item === undefined ? null : sanitizeForFirestore(item)
    ) as unknown as T;
  }

  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj as Record<string, any>)) {
    if (!k) continue;
    out[k] = v === undefined ? null : sanitizeForFirestore(v);
  }
  return out as T;
}

export interface FirebaseTechnicalErrorInfo {
  code: string;
  message: string;
  display: string;
}

export function formatFirebaseTechnicalError(error: unknown): FirebaseTechnicalErrorInfo {
  if (!error) {
    return { code: 'unknown', message: 'Kesalahan tidak diketahui', display: '[unknown] Kesalahan tidak diketahui' };
  }
  if (typeof error === 'object' && error !== null) {
    const rawCode = 'code' in error ? String((error as { code?: unknown }).code || '').trim() : '';
    const rawMsg =
      'message' in error
        ? String((error as { message?: unknown }).message || '').trim()
        : String(error);
    const code = rawCode || (rawMsg.includes('timeout') ? 'deadline-exceeded' : 'firestore-error');
    const message = rawMsg || 'Operasi Firestore gagal';
    return {
      code,
      message,
      display: `[${code}] ${message}`,
    };
  }
  const msg = String(error);
  return { code: 'firestore-error', message: msg, display: `[firestore-error] ${msg}` };
}

export function formatFirestoreErrorSummary(error: unknown): string {
  if (!error) return 'unknown';
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String((error as { code?: unknown }).code || '').trim();
    const message =
      'message' in error ? String((error as { message?: unknown }).message || '').trim() : '';
    return code ? `${code}${message ? `: ${message}` : ''}` : message || 'unknown';
  }
  return error instanceof Error ? error.message : String(error);
}

const FIRESTORE_QUOTA_PAUSE_KEY = 'serbu21_firestore_quota_paused_until';
const TRANSIENT_QUOTA_COOLDOWN_MS = 5 * 60 * 1000; // 5 menit untuk pembatasan laju sementara (bukan habis kuota harian)
const DAILY_QUOTA_MIN_COOLDOWN_MS = 2 * 60 * 60 * 1000; // Minimal 2 jam jika reset tengah malam Pasifik tak terbaca
const MAX_QUOTA_COOLDOWN_MS = 24 * 60 * 60 * 1000;
let inMemoryQuotaPausedUntil = 0;
let lastQuotaWarnLoggedAt = 0;
let isFirestoreNetworkDisabled = false;
let pendingEnableNetworkPromise: Promise<void> | null = null;
let circuitBreakerRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
let recoveryFlushHook: (() => Promise<void>) | null = null;

async function ensureFirestoreNetworkEnabled(waitMs: number = 4000): Promise<void> {
  if (!isFirestoreNetworkDisabled && !pendingEnableNetworkPromise) return;
  if (isFirestoreNetworkDisabled) {
    isFirestoreNetworkDisabled = false;
    pendingEnableNetworkPromise = enableNetwork(db)
      .catch(() => {})
      .finally(() => {
        pendingEnableNetworkPromise = null;
      });
  }
  const activePromise = pendingEnableNetworkPromise;
  if (!activePromise) return;
  await Promise.race([
    activePromise,
    new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
  ]);
}

function isDailyWriteQuotaError(error: unknown): boolean {
  const msg = formatFirestoreErrorSummary(error).toLowerCase();
  return (
    msg.includes('free daily write units') ||
    msg.includes('free daily read units') ||
    msg.includes('free daily') ||
    msg.includes('quota exceeded for quota metric') ||
    msg.includes('per day')
  );
}

function getMsUntilNextPacificMidnight(nowMs: number = Date.now()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(nowMs));

    const getNum = (type: string) => {
      const val = Number(parts.find((p) => p.type === type)?.value || 0);
      return Number.isFinite(val) ? val : 0;
    };
    const hour = getNum('hour') % 24;
    const minute = getNum('minute');
    const second = getNum('second');
    const elapsedTodayMs = ((hour * 60 + minute) * 60 + second) * 1000;
    // Tambah buffer 5 menit setelah 00:00 waktu Pasifik agar reset kuota Firebase benar-benar aktif
    const remainingMs = 24 * 60 * 60 * 1000 - elapsedTodayMs + 5 * 60 * 1000;
    return Math.max(30 * 60 * 1000, Math.min(MAX_QUOTA_COOLDOWN_MS, remainingMs));
  } catch {
    return DAILY_QUOTA_MIN_COOLDOWN_MS;
  }
}

function pauseFirestoreNetworkStream(): void {
  if (isFirestoreNetworkDisabled) return;
  isFirestoreNetworkDisabled = true;
  void disableNetwork(db).catch(() => {});
}

function scheduleQuotaCircuitBreakerRecovery(delayMs: number): void {
  if (typeof window === 'undefined') return;
  if (circuitBreakerRecoveryTimer) {
    clearTimeout(circuitBreakerRecoveryTimer);
  }
  const safeDelay = Math.max(5000, Math.min(MAX_QUOTA_COOLDOWN_MS, delayMs));
  circuitBreakerRecoveryTimer = setTimeout(() => {
    circuitBreakerRecoveryTimer = null;
    if (isFirestoreQuotaPaused()) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (isCurrentSessionReadOnly()) return;
    const hasQueued = getPendingSyncCount() > 0;
    if (hasQueued || recoveryFlushHook) {
      void forceSyncPendingQueueNow();
    } else if (isFirestoreNetworkDisabled) {
      isFirestoreNetworkDisabled = false;
      void enableNetwork(db).catch(() => {});
      notifyCloudSyncState('connected');
    }
  }, safeDelay);
}

export function registerRecoveryFlushHook(hook: () => Promise<void>): () => void {
  recoveryFlushHook = hook;
  return () => {
    if (recoveryFlushHook === hook) {
      recoveryFlushHook = null;
    }
  };
}

export async function withFirestoreWriteTimeout<T>(
  promise: Promise<T>,
  label: string = 'firestore-write',
  timeoutMs: number = 5500
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`firestore-write-timeout:${label}`));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export function isQuotaExhaustedError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = formatFirestoreErrorSummary(error).toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code.includes('resource-exhausted') ||
    msg.includes('resource-exhausted') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('quota exceeded') ||
    msg.includes('free daily write units') ||
    msg.includes('free daily read units')
  );
}

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error) return false;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = formatFirestoreErrorSummary(error).toLowerCase();
  return (
    code === 'permission-denied' ||
    code.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

export function isFirestoreQuotaPaused(): boolean {
  const now = Date.now();
  if (inMemoryQuotaPausedUntil > now) return true;
  if (typeof window !== 'undefined') {
    for (const store of [window.localStorage, window.sessionStorage]) {
      try {
        if (!store) continue;
        const raw = store.getItem(FIRESTORE_QUOTA_PAUSE_KEY);
        const until = raw ? Number(raw) : 0;
        if (Number.isFinite(until) && until > now) {
          inMemoryQuotaPausedUntil = until;
          pauseFirestoreNetworkStream();
          scheduleQuotaCircuitBreakerRecovery(until - now + 500);
          return true;
        }
      } catch {
        // ignore storage errors
      }
    }
  }
  return false;
}

export function getFirestoreQuotaPauseInfo(): {
  paused: boolean;
  remainingMinutes: number;
  pausedUntil: number;
} {
  const paused = isFirestoreQuotaPaused();
  if (!paused) return { paused: false, remainingMinutes: 0, pausedUntil: 0 };
  const remainingMs = Math.max(0, inMemoryQuotaPausedUntil - Date.now());
  return {
    paused: true,
    remainingMinutes: Math.max(1, Math.ceil(remainingMs / 60_000)),
    pausedUntil: inMemoryQuotaPausedUntil,
  };
}

export function markFirestoreQuotaPaused(error?: unknown): void {
  const now = Date.now();
  const isDaily = isDailyWriteQuotaError(error);
  const cooldownMs = isDaily
    ? getMsUntilNextPacificMidnight(now)
    : TRANSIENT_QUOTA_COOLDOWN_MS;
  const nextReset = now + cooldownMs;
  const until = Math.max(inMemoryQuotaPausedUntil, nextReset);
  inMemoryQuotaPausedUntil = until;
  if (typeof window !== 'undefined') {
    for (const store of [window.localStorage, window.sessionStorage]) {
      try {
        if (store) store.setItem(FIRESTORE_QUOTA_PAUSE_KEY, String(until));
      } catch {
        // ignore storage errors
      }
    }
  }
  pauseFirestoreNetworkStream();
  scheduleQuotaCircuitBreakerRecovery(until - now + 500);
  if (now - lastQuotaWarnLoggedAt > 60_000) {
    lastQuotaWarnLoggedAt = now;
    const waitMinutes = Math.max(1, Math.round((until - now) / 60_000));
    console.warn(
      isDaily
        ? `[Firestore Quota] Kuota harian Firestore tercapai. Koneksi dijeda ~${waitMinutes} menit hingga reset Pasifik; perubahan lokal tersimpan aman di antrean lokal.`
        : `[Firestore Quota] Pembatasan sementara / koneksi sibuk terdeteksi. Koneksi dijeda ~${waitMinutes} menit lalu otomatis mencoba tersambung kembali.`,
      error ? formatFirestoreErrorSummary(error) : ''
    );
  }
  notifyCloudSyncState('offline');
}

export function clearFirestoreQuotaPause(): void {
  inMemoryQuotaPausedUntil = 0;
  if (circuitBreakerRecoveryTimer) {
    clearTimeout(circuitBreakerRecoveryTimer);
    circuitBreakerRecoveryTimer = null;
  }
  if (typeof window !== 'undefined') {
    for (const store of [window.localStorage, window.sessionStorage]) {
      try {
        if (store) store.removeItem(FIRESTORE_QUOTA_PAUSE_KEY);
      } catch {
        // ignore
      }
    }
  }
  if (isFirestoreNetworkDisabled) {
    isFirestoreNetworkDisabled = false;
    pendingEnableNetworkPromise = enableNetwork(db)
      .catch(() => {})
      .finally(() => {
        pendingEnableNetworkPromise = null;
      });
  }
}

// Observe internal @firebase/firestore WriteStream logs because the Firestore v13 JS SDK
// logs `[code=resource-exhausted]` + `Using maximum backoff delay` and retries indefinitely
// without rejecting pending setDoc()/batch.commit() promises.
function installFirestoreSdkQuotaObserver(): void {
  if (typeof globalThis === 'undefined' || typeof console === 'undefined') return;
  const markerKey = '__serbu21FirestoreQuotaObserverInstalled';
  if ((globalThis as any)[markerKey]) return;
  (globalThis as any)[markerKey] = true;

  const inspectSdkLog = (args: unknown[]): { kind: 'quota' | 'offline'; text: string } | null => {
    const joined = args
      .map((arg) => {
        if (typeof arg === 'string') return arg;
        if (arg instanceof Error) return arg.message;
        try {
          return String(arg);
        } catch {
          return '';
        }
      })
      .join(' ');

    // Jangan anggap 'Using maximum backoff delay' sendirian sebagai habis kuota harian (bisa hanya gangguan jaringan sesaat)
    const isFirestoreSdkQuotaLog =
      joined.includes('@firebase/firestore') &&
      (joined.includes('resource-exhausted') ||
        joined.includes('Quota limit exceeded') ||
        joined.includes('Free daily write units') ||
        joined.includes('Free daily read units'));

    if (isFirestoreSdkQuotaLog) return { kind: 'quota', text: joined };

    const isOfflineLog =
      joined.includes('Failed to get document because the client is offline') ||
      (joined.includes('@firebase/firestore') && joined.includes('client is offline'));

    if (isOfflineLog) return { kind: 'offline', text: joined };
    return null;
  };

  const origConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const hit = inspectSdkLog(args);
      if (hit?.kind === 'quota') {
        markFirestoreQuotaPaused(hit.text);
        return;
      }
      if (hit?.kind === 'offline') {
        notifyCloudSyncState('offline');
        return;
      }
    } catch {
      // Never block error logging
    }
    origConsoleError(...args);
  };

  const origConsoleWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    try {
      const hit = inspectSdkLog(args);
      if (hit?.kind === 'quota') {
        markFirestoreQuotaPaused(hit.text);
        return;
      }
    } catch {
      // Never block warning logging
    }
    origConsoleWarn(...args);
  };
}

installFirestoreSdkQuotaObserver();

if (isFirestoreQuotaPaused()) {
  pauseFirestoreNetworkStream();
  currentCloudState = 'offline';
} else if (typeof window !== 'undefined' && navigator.onLine !== false) {
  void testConnection();
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  if (isQuotaExhaustedError(error)) {
    markFirestoreQuotaPaused(error);
  }
  const errInfo: FirestoreErrorInfo = {
    error: formatFirestoreErrorSummary(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.warn('[Firestore]', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

export function isCurrentSessionReadOnly(): boolean {
  try {
    const raw = localStorage.getItem('sekolahku_active_user');
    if (raw) {
      const u = JSON.parse(raw);
      if (u && (u.role === 'guest' || u.role === 'wali_murid')) {
        return true;
      }
    }
  } catch {
    // ignore storage read error
  }
  return false;
}

export function guardReadOnlyFirestore(actionName = 'Operasi Firestore'): void {
  if (isCurrentSessionReadOnly()) {
    const msg = `[Akses Ditolak] ${actionName} diblokir untuk akun Tamu dan Orang Tua / Wali Murid (Mode Lihat Saja).`;
    console.warn(msg);
    throw new Error(msg);
  }
}

// =====================================================================
// OFFLINE / QUOTA RECOVERY QUEUE (serbu21_pending_sync_queue) & AUTO-SYNC
// =====================================================================
export const PENDING_SYNC_QUEUE_KEY = 'serbu21_pending_sync_queue';
const MAX_PENDING_SYNC_ITEMS = 250;

export interface PendingSyncQueueItem {
  id: string;
  docPath?: string;
  fieldKey?: string;
  timestamp?: number;
  pathSegments: string[];
  method: 'set' | 'delete';
  payload?: any;
  merge?: boolean;
  enqueuedAt: string;
}

const pendingSyncCountListeners = new Set<(count: number) => void>();

function notifyPendingSyncCountChanged(count: number): void {
  pendingSyncCountListeners.forEach((cb) => {
    try {
      cb(count);
    } catch {
      // ignore subscriber errors
    }
  });
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent('serbu21-pending-sync-changed', { detail: { count } })
      );
    } catch {
      // ignore
    }
  }
}

export function subscribePendingSyncCount(cb: (count: number) => void): () => void {
  pendingSyncCountListeners.add(cb);
  cb(getPendingSyncCount());

  const handleStorage = (e: StorageEvent) => {
    if (e.key === PENDING_SYNC_QUEUE_KEY || e.key === null) {
      cb(getPendingSyncCount());
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', handleStorage);
  }

  return () => {
    pendingSyncCountListeners.delete(cb);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', handleStorage);
    }
  };
}

function readPendingSyncQueue(): PendingSyncQueueItem[] {
  try {
    const raw = localStorage.getItem(PENDING_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingSyncQueue(items: PendingSyncQueueItem[]): void {
  const sliced = items.slice(-MAX_PENDING_SYNC_ITEMS);
  if (sliced.length === 0) {
    try {
      localStorage.removeItem(PENDING_SYNC_QUEUE_KEY);
    } catch {
      // ignore
    }
    notifyPendingSyncCountChanged(0);
    return;
  }
  for (let start = 0; start < sliced.length; start++) {
    const candidate = sliced.slice(start);
    try {
      const serialized = JSON.stringify(candidate);
      if (serialized.length > 900_000 && candidate.length > 1) {
        continue;
      }
      localStorage.setItem(PENDING_SYNC_QUEUE_KEY, serialized);
      notifyPendingSyncCountChanged(candidate.length);
      return;
    } catch {
      // trim oldest and retry
    }
  }
}

export function getPendingSyncCount(): number {
  return readPendingSyncQueue().length;
}

export function enqueueOutboxWrite(
  pathSegments: string[],
  method: 'set' | 'delete',
  payload?: Record<string, any>,
  merge = true,
  meta?: { docPath?: string; fieldKey?: string }
): void {
  if (isCurrentSessionReadOnly() || pathSegments.length < 2 || pathSegments.length % 2 !== 0) {
    return;
  }
  const docPath = meta?.docPath || pathSegments.join('/');
  const fieldKey = meta?.fieldKey ? String(meta.fieldKey).trim() : '';
  const key = fieldKey ? `${docPath}::${fieldKey}` : docPath;
  const now = Date.now();
  const cleanPayload = payload !== undefined ? sanitizeForFirestore(payload) : undefined;
  try {
    if (cleanPayload && JSON.stringify(cleanPayload).length > 350_000) {
      // Hindari memenuhi kuota localStorage 5 MB dengan payload raksasa
      return;
    }
  } catch {
    return;
  }
  const existing = readPendingSyncQueue().filter((item) => item.id !== key);
  existing.push({
    id: key,
    docPath,
    ...(fieldKey ? { fieldKey } : {}),
    timestamp: now,
    pathSegments,
    method,
    payload: cleanPayload,
    merge,
    enqueuedAt: new Date(now).toISOString(),
  });
  writePendingSyncQueue(existing);
}

function toFirestoreRestValue(val: unknown): Record<string, any> {
  if (val === undefined || val === null) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val) && Math.abs(val) <= Number.MAX_SAFE_INTEGER) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (typeof (val as { toDate?: unknown }).toDate === 'function') {
    try {
      const dt = (val as { toDate: () => Date }).toDate();
      return { timestampValue: dt.toISOString() };
    } catch {
      return { nullValue: null };
    }
  }
  if (isFirestoreSentinelOrSpecial(val)) {
    return { timestampValue: new Date().toISOString() };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => toFirestoreRestValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (!k) continue;
      fields[k] = toFirestoreRestValue(v === undefined ? null : v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function escapeFirestoreFieldSegment(segment: string): string {
  return /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(segment)
    ? segment
    : `\`${segment.replace(/`/g, '\\`')}\``;
}

function collectFirestoreUpdateMaskPaths(
  obj: Record<string, any>,
  prefix = ''
): string[] {
  const paths: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (!k) continue;
    const escaped = escapeFirestoreFieldSegment(k);
    const fullPath = prefix ? `${prefix}.${escaped}` : escaped;
    if (
      v &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      !isFirestoreSentinelOrSpecial(v)
    ) {
      const nestedKeys = Object.keys(v).filter(Boolean);
      if (nestedKeys.length > 0) {
        paths.push(...collectFirestoreUpdateMaskPaths(v, fullPath));
        continue;
      }
    }
    paths.push(fullPath);
  }
  return paths;
}

function buildFirestoreRestDocUrl(pathSegments: string[]): string {
  const encodedPath = pathSegments.map((s) => encodeURIComponent(s)).join('/');
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    USER_FIREBASE_CONFIG.projectId
  )}/databases/${encodeURIComponent(
    FIRESTORE_DATABASE_ID
  )}/documents/${encodedPath}`;
}

async function getOptionalAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  try {
    const token = await auth.currentUser?.getIdToken?.();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Tetap lanjut memakai API key jika tidak memakai Firebase Auth token
  }
  return headers;
}

function createRestFirestoreError(status: number, bodyText: string): Error & { code?: string } {
  let apiStatus = '';
  let apiMessage = bodyText;
  try {
    const parsed = JSON.parse(bodyText);
    apiStatus = String(parsed?.error?.status || '').toUpperCase();
    apiMessage = String(parsed?.error?.message || bodyText);
  } catch {
    // gunakan bodyText apa adanya
  }

  let code = 'firestore-error';
  if (status === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    code = 'resource-exhausted';
  } else if (status === 403 || status === 401 || apiStatus === 'PERMISSION_DENIED') {
    code = 'permission-denied';
  } else if (status === 408 || status === 504 || apiStatus === 'DEADLINE_EXCEEDED') {
    code = 'deadline-exceeded';
  } else if (status === 503 || apiStatus === 'UNAVAILABLE') {
    code = 'unavailable';
  }

  const err = new Error(apiMessage || `Firestore REST HTTP ${status}`) as Error & {
    code?: string;
  };
  err.code = code;
  return err;
}

function shouldFallbackToRest(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (isQuotaExhaustedError(err) || isPermissionDeniedError(err) || isFirestoreQuotaPaused()) {
    return false;
  }
  if (err instanceof Error && err.message.startsWith('firestore-write-timeout:')) {
    return true;
  }
  const summary = formatFirestoreErrorSummary(err).toLowerCase();
  return (
    summary.includes('unavailable') ||
    summary.includes('deadline-exceeded') ||
    summary.includes('client is offline') ||
    summary.includes('failed to fetch') ||
    summary.includes('network')
  );
}

async function writeViaFirestoreRestFallback(
  pathSegments: string[],
  payload: Record<string, any>,
  merge = true,
  timeoutMs = 10000
): Promise<void> {
  const cleanPayload = sanitizeForFirestore(payload || {});
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(cleanPayload)) {
    if (!k) continue;
    fields[k] = toFirestoreRestValue(v);
  }

  const params = new URLSearchParams();
  params.set('key', USER_FIREBASE_CONFIG.apiKey);
  if (merge) {
    const maskPaths = collectFirestoreUpdateMaskPaths(cleanPayload);
    if (maskPaths.length === 0) return;
    maskPaths.forEach((fp) => params.append('updateMask.fieldPaths', fp));
  }

  const url = `${buildFirestoreRestDocUrl(pathSegments)}?${params.toString()}`;
  const headers = await getOptionalAuthHeaders();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const resp = await fetch(url, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ fields }),
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw createRestFirestoreError(resp.status, txt);
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      const timeoutErr = new Error(
        `firestore-write-timeout:${pathSegments.join('/')}`
      ) as Error & { code?: string };
      timeoutErr.code = 'deadline-exceeded';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function deleteViaFirestoreRestFallback(
  pathSegments: string[],
  timeoutMs = 10000
): Promise<void> {
  const params = new URLSearchParams();
  params.set('key', USER_FIREBASE_CONFIG.apiKey);
  const url = `${buildFirestoreRestDocUrl(pathSegments)}?${params.toString()}`;
  const headers = await getOptionalAuthHeaders();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const resp = await fetch(url, {
      method: 'DELETE',
      headers,
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (resp.status === 404) return;
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw createRestFirestoreError(resp.status, txt);
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      const timeoutErr = new Error(
        `firestore-write-timeout:${pathSegments.join('/')}`
      ) as Error & { code?: string };
      timeoutErr.code = 'deadline-exceeded';
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

/**
 * Menyimpan data ke Firestore (dengan merge) dan otomatis mencatat ke antrean lokal
 * `serbu21_pending_sync_queue` jika kuota Firestore habis atau perangkat offline.
 */
export async function safeSaveToCloud(
  docPath: string,
  fieldKey?: string | null,
  payload?: any
): Promise<{ ok: boolean; queued: boolean; error?: string }> {
  const pathSegments = String(docPath || '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (pathSegments.length < 2 || pathSegments.length % 2 !== 0) {
    return { ok: false, queued: false, error: 'invalid-doc-path' };
  }
  if (isCurrentSessionReadOnly()) {
    return { ok: false, queued: false, error: 'read-only-session' };
  }

  const cleanField = fieldKey ? String(fieldKey).trim() : '';
  const rawBody: Record<string, any> = cleanField
    ? { [cleanField]: payload, updatedAt: Date.now() }
    : payload && typeof payload === 'object' && !Array.isArray(payload)
    ? { ...payload }
    : { value: payload, updatedAt: Date.now() };
  const bodyToSave = sanitizeForFirestore(rawBody);

  const queueItem = () =>
    enqueueOutboxWrite(pathSegments, 'set', bodyToSave, true, {
      docPath: pathSegments.join('/'),
      ...(cleanField ? { fieldKey: cleanField } : {}),
    });

  if (isFirestoreQuotaPaused() || isFirestoreNetworkDisabled) {
    queueItem();
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'resource-exhausted: Kuota Firestore terjeda sementara' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    queueItem();
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'offline: Perangkat tidak terhubung ke internet' };
  }

  notifyCloudSyncState('syncing');
  try {
    await ensureFirestoreNetworkEnabled();
    const ref = doc(db, pathSegments[0], ...pathSegments.slice(1));
    await withFirestoreWriteTimeout(
      setDoc(ref, bodyToSave, { merge: true }),
      pathSegments.join('/'),
      12000
    );
    notifyCloudSyncState('connected');
    return { ok: true, queued: false };
  } catch (err) {
    if (shouldFallbackToRest(err)) {
      try {
        await writeViaFirestoreRestFallback(pathSegments, bodyToSave, true, 10000);
        notifyCloudSyncState('connected');
        return { ok: true, queued: false };
      } catch (restErr) {
        err = restErr;
      }
    }
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
      queueItem();
      return { ok: false, queued: true, error: formatFirebaseTechnicalError(err).display };
    }
    if (isPermissionDeniedError(err)) {
      notifyCloudSyncState('offline');
      logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
      return { ok: false, queued: false, error: formatFirebaseTechnicalError(err).display };
    }
    notifyCloudSyncState(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
    );
    queueItem();
    logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
    return { ok: false, queued: true, error: formatFirebaseTechnicalError(err).display };
  }
}

export async function safeFirestoreWrite(
  pathSegments: string[],
  payload: Record<string, any>,
  merge = true
): Promise<{ ok: boolean; queued: boolean; error?: string }> {
  if (isCurrentSessionReadOnly()) {
    return { ok: false, queued: false, error: 'read-only-session' };
  }
  const safePayload = sanitizeForFirestore(payload || {});
  if (isFirestoreQuotaPaused() || isFirestoreNetworkDisabled) {
    enqueueOutboxWrite(pathSegments, 'set', safePayload, merge);
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'resource-exhausted: Kuota Firestore terjeda sementara' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(pathSegments, 'set', safePayload, merge);
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'offline: Perangkat sedang offline' };
  }
  notifyCloudSyncState('syncing');
  try {
    await ensureFirestoreNetworkEnabled();
    const ref = doc(db, pathSegments[0], ...pathSegments.slice(1));
    await withFirestoreWriteTimeout(
      setDoc(ref, safePayload, { merge }),
      pathSegments.join('/'),
      12000
    );
    notifyCloudSyncState('connected');
    return { ok: true, queued: false };
  } catch (err) {
    if (shouldFallbackToRest(err)) {
      try {
        await writeViaFirestoreRestFallback(pathSegments, safePayload, merge, 10000);
        notifyCloudSyncState('connected');
        return { ok: true, queued: false };
      } catch (restErr) {
        err = restErr;
      }
    }
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(pathSegments, 'set', safePayload, merge);
      return { ok: false, queued: true, error: formatFirebaseTechnicalError(err).display };
    }
    if (isPermissionDeniedError(err)) {
      notifyCloudSyncState('offline');
      logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
      return { ok: false, queued: false, error: formatFirebaseTechnicalError(err).display };
    }
    notifyCloudSyncState(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
    );
    enqueueOutboxWrite(pathSegments, 'set', safePayload, merge);
    logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
    return { ok: false, queued: true, error: formatFirebaseTechnicalError(err).display };
  }
}

export async function safeFirestoreDelete(
  pathSegments: string[]
): Promise<{ ok: boolean; queued: boolean; error?: string }> {
  if (isCurrentSessionReadOnly()) {
    return { ok: false, queued: false, error: 'read-only-session' };
  }
  if (isFirestoreQuotaPaused() || isFirestoreNetworkDisabled) {
    enqueueOutboxWrite(pathSegments, 'delete');
    return { ok: false, queued: true, error: 'quota-paused' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(pathSegments, 'delete');
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'offline' };
  }
  try {
    await ensureFirestoreNetworkEnabled();
    const ref = doc(db, pathSegments[0], ...pathSegments.slice(1));
    await withFirestoreWriteTimeout(deleteDoc(ref), pathSegments.join('/'), 10000);
    return { ok: true, queued: false };
  } catch (err) {
    if (shouldFallbackToRest(err)) {
      try {
        await deleteViaFirestoreRestFallback(pathSegments, 10000);
        return { ok: true, queued: false };
      } catch (restErr) {
        err = restErr;
      }
    }
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(pathSegments, 'delete');
      return { ok: false, queued: true, error: 'resource-exhausted' };
    }
    if (isPermissionDeniedError(err)) {
      logFirestoreError(err, OperationType.DELETE, pathSegments.join('/'));
      return { ok: false, queued: false, error: formatFirestoreErrorSummary(err) };
    }
    enqueueOutboxWrite(pathSegments, 'delete');
    logFirestoreError(err, OperationType.DELETE, pathSegments.join('/'));
    return { ok: false, queued: true, error: formatFirestoreErrorSummary(err) };
  }
}

let isSyncingOutbox = false;

export async function autoSyncPendingData(): Promise<{
  synced: number;
  remaining: number;
  errors: Array<{ id: string; code: string; message: string; display: string }>;
}> {
  if (
    isSyncingOutbox ||
    isCurrentSessionReadOnly() ||
    isFirestoreQuotaPaused() ||
    isFirestoreNetworkDisabled
  ) {
    return { synced: 0, remaining: getPendingSyncCount(), errors: [] };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: 0,
      remaining: getPendingSyncCount(),
      errors: [{ id: 'network', code: 'offline', message: 'Perangkat sedang offline.', display: '[offline] Perangkat sedang offline.' }],
    };
  }
  const queue = readPendingSyncQueue();
  if (queue.length === 0) {
    return { synced: 0, remaining: 0, errors: [] };
  }

  isSyncingOutbox = true;
  notifyCloudSyncState('syncing');
  const remainingItems: PendingSyncQueueItem[] = [];
  const errors: Array<{ id: string; code: string; message: string; display: string }> = [];
  let synced = 0;

  try {
    await ensureFirestoreNetworkEnabled();
    for (let idx = 0; idx < queue.length; idx++) {
      const item = queue[idx];
      const segments =
        Array.isArray(item.pathSegments) && item.pathSegments.length >= 2
          ? item.pathSegments
          : String(item.docPath || '')
              .split('/')
              .map((s) => s.trim())
              .filter(Boolean);
      if (segments.length < 2 || segments.length % 2 !== 0) continue;

      if (isFirestoreQuotaPaused() || isFirestoreNetworkDisabled) {
        remainingItems.push(...queue.slice(idx));
        break;
      }

      const isDelete = item.method === 'delete';
      const rawWrite = isDelete
        ? {}
        : item.fieldKey &&
          (!item.payload ||
            typeof item.payload !== 'object' ||
            !(item.fieldKey in item.payload))
        ? { [item.fieldKey]: item.payload }
        : item.payload || {};
      const dataToWrite = isDelete ? {} : sanitizeForFirestore(rawWrite);
      const mergeWrite = item.merge !== false;

      try {
        const ref = doc(db, segments[0], ...segments.slice(1));
        if (isDelete) {
          await withFirestoreWriteTimeout(deleteDoc(ref), item.id, 12000);
        } else {
          await withFirestoreWriteTimeout(
            setDoc(ref, dataToWrite, { merge: mergeWrite }),
            item.id,
            12000
          );
        }
        synced += 1;
      } catch (err) {
        if (shouldFallbackToRest(err)) {
          try {
            if (isDelete) {
              await deleteViaFirestoreRestFallback(segments, 10000);
            } else {
              await writeViaFirestoreRestFallback(segments, dataToWrite, mergeWrite, 10000);
            }
            synced += 1;
            continue;
          } catch (restErr) {
            err = restErr;
          }
        }

        const tech = formatFirebaseTechnicalError(err);
        errors.push({ id: item.id, ...tech });
        if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
          markFirestoreQuotaPaused(err);
          remainingItems.push(...queue.slice(idx));
          break;
        }
        if (isPermissionDeniedError(err)) {
          logFirestoreError(
            err,
            isDelete ? OperationType.DELETE : OperationType.WRITE,
            segments.join('/')
          );
        }
        remainingItems.push(item);
        if (err instanceof Error && err.message.startsWith('firestore-write-timeout:')) {
          remainingItems.push(...queue.slice(idx + 1));
          break;
        }
      }
    }
    writePendingSyncQueue(remainingItems);
    notifyCloudSyncState(
      isFirestoreQuotaPaused() ||
        isFirestoreNetworkDisabled ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)
        ? 'offline'
        : 'connected'
    );
  } finally {
    isSyncingOutbox = false;
  }

  return { synced, remaining: remainingItems.length, errors };
}

export async function forceSyncPendingQueueNow(): Promise<{
  synced: number;
  remaining: number;
  quotaBlocked: boolean;
  errors: Array<{ id: string; code: string; message: string; display: string }>;
}> {
  if (isCurrentSessionReadOnly()) {
    return { synced: 0, remaining: getPendingSyncCount(), quotaBlocked: false, errors: [] };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    notifyCloudSyncState('offline');
    return {
      synced: 0,
      remaining: getPendingSyncCount(),
      quotaBlocked: false,
      errors: [{ id: 'network', code: 'offline', message: 'Perangkat tidak tersambung ke internet.', display: '[offline] Perangkat tidak tersambung ke internet.' }],
    };
  }

  clearFirestoreQuotaPause();
  notifyCloudSyncState('syncing');

  // Tunggu jaringan Firestore aktif kembali sebelum menulis antrean
  await ensureFirestoreNetworkEnabled(4000);

  const res = await autoSyncPendingData();
  const hookErrors: Array<{ id: string; code: string; message: string; display: string }> = [...res.errors];
  if (!isFirestoreQuotaPaused() && !isFirestoreNetworkDisabled && recoveryFlushHook) {
    try {
      await recoveryFlushHook();
    } catch (err) {
      const tech = formatFirebaseTechnicalError(err);
      hookErrors.push({ id: 'recovery-flush', ...tech });
    }
  }

  const quotaBlocked = isFirestoreQuotaPaused() || isFirestoreNetworkDisabled;
  notifyCloudSyncState(quotaBlocked ? 'offline' : 'connected');
  return {
    synced: res.synced,
    remaining: getPendingSyncCount(),
    quotaBlocked,
    errors: hookErrors,
  };
}


