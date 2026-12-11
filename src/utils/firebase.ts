import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  Firestore,
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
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

// Initialize Firebase App (Singleton)
export const app =
  getApps().length === 0 ? initializeApp(USER_FIREBASE_CONFIG) : getApp();

// Initialize Firestore Singleton with persistent multi-tab cache + long-polling auto-detect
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
  firestoreInstance = getFirestore(app, FIRESTORE_DATABASE_ID);
}
export const db: Firestore = firestoreInstance;

// Initialize Firebase Auth
export const auth = getAuth(app);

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
    notifyCloudSyncState('syncing');
    void autoSyncPendingData().finally(() => {
      if (isFirestoreQuotaPaused()) {
        notifyCloudSyncState('offline');
        return;
      }
      void testConnection().then((ok) => {
        notifyCloudSyncState(ok ? 'connected' : 'offline');
      });
    });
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
  try {
    await getDocFromServer(doc(db, 'schools', DEFAULT_TENANT_NPSN, 'settings', 'connection_ping'));
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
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
const QUOTA_PAUSE_DURATION_MS = 15 * 60 * 1000; // 15 minutes cooldown for background writes
let inMemoryQuotaPausedUntil = 0;
let lastQuotaWarnLoggedAt = 0;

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
    msg.includes('quota exceeded')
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
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(FIRESTORE_QUOTA_PAUSE_KEY);
      const until = raw ? Number(raw) : 0;
      if (Number.isFinite(until) && until > now) {
        inMemoryQuotaPausedUntil = until;
        return true;
      }
    }
  } catch {
    // ignore sessionStorage error
  }
  return false;
}

export function markFirestoreQuotaPaused(error?: unknown): void {
  const now = Date.now();
  const until = now + QUOTA_PAUSE_DURATION_MS;
  inMemoryQuotaPausedUntil = until;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(FIRESTORE_QUOTA_PAUSE_KEY, String(until));
    }
  } catch {
    // ignore sessionStorage error
  }
  if (now - lastQuotaWarnLoggedAt > 30_000) {
    lastQuotaWarnLoggedAt = now;
    console.warn(
      '[Firestore Quota] Kuota tulis harian Firestore tercapai (resource-exhausted). Sinkronisasi latar belakang dijeda sementara 15 menit agar tidak membebani backend.',
      error ? formatFirestoreErrorSummary(error) : ''
    );
  }
  notifyCloudSyncState('offline');
}

export function clearFirestoreQuotaPause(): void {
  inMemoryQuotaPausedUntil = 0;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(FIRESTORE_QUOTA_PAUSE_KEY);
    }
  } catch {
    // ignore
  }
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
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
// OFFLINE OUTBOX QUEUE (serbu21_pending_sync_queue) & AUTO-SYNC
// =====================================================================
export const PENDING_SYNC_QUEUE_KEY = 'serbu21_pending_sync_queue';
const MAX_PENDING_SYNC_ITEMS = 250;

export interface PendingSyncQueueItem {
  id: string;
  pathSegments: string[];
  method: 'set' | 'delete';
  payload?: Record<string, any>;
  merge?: boolean;
  enqueuedAt: string;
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
  try {
    if (items.length === 0) {
      localStorage.removeItem(PENDING_SYNC_QUEUE_KEY);
      return;
    }
    localStorage.setItem(
      PENDING_SYNC_QUEUE_KEY,
      JSON.stringify(items.slice(-MAX_PENDING_SYNC_ITEMS))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getPendingSyncCount(): number {
  return readPendingSyncQueue().length;
}

export function enqueueOutboxWrite(
  pathSegments: string[],
  method: 'set' | 'delete',
  payload?: Record<string, any>,
  merge = true
): void {
  if (isCurrentSessionReadOnly() || pathSegments.length < 2 || pathSegments.length % 2 !== 0) {
    return;
  }
  const key = pathSegments.join('/');
  const existing = readPendingSyncQueue().filter((item) => item.id !== key);
  existing.push({
    id: key,
    pathSegments,
    method,
    payload,
    merge,
    enqueuedAt: new Date().toISOString(),
  });
  writePendingSyncQueue(existing);
}

export async function safeFirestoreWrite(
  pathSegments: string[],
  payload: Record<string, any>,
  merge = true
): Promise<{ ok: boolean; queued: boolean; error?: string }> {
  if (isCurrentSessionReadOnly()) {
    return { ok: false, queued: false, error: 'read-only-session' };
  }
  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(pathSegments, 'set', payload, merge);
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'quota-paused' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(pathSegments, 'set', payload, merge);
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'offline' };
  }
  notifyCloudSyncState('syncing');
  try {
    const ref = doc(db, pathSegments[0], ...pathSegments.slice(1));
    await setDoc(ref, payload, { merge });
    clearFirestoreQuotaPause();
    notifyCloudSyncState('connected');
    return { ok: true, queued: false };
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(pathSegments, 'set', payload, merge);
      return { ok: false, queued: true, error: 'resource-exhausted' };
    }
    if (isPermissionDeniedError(err)) {
      notifyCloudSyncState('offline');
      logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
      return { ok: false, queued: false, error: formatFirestoreErrorSummary(err) };
    }
    notifyCloudSyncState(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
    );
    enqueueOutboxWrite(pathSegments, 'set', payload, merge);
    logFirestoreError(err, OperationType.WRITE, pathSegments.join('/'));
    return { ok: false, queued: true, error: formatFirestoreErrorSummary(err) };
  }
}

export async function safeFirestoreDelete(
  pathSegments: string[]
): Promise<{ ok: boolean; queued: boolean; error?: string }> {
  if (isCurrentSessionReadOnly()) {
    return { ok: false, queued: false, error: 'read-only-session' };
  }
  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(pathSegments, 'delete');
    return { ok: false, queued: true, error: 'quota-paused' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    enqueueOutboxWrite(pathSegments, 'delete');
    notifyCloudSyncState('offline');
    return { ok: false, queued: true, error: 'offline' };
  }
  try {
    const ref = doc(db, pathSegments[0], ...pathSegments.slice(1));
    await deleteDoc(ref);
    clearFirestoreQuotaPause();
    return { ok: true, queued: false };
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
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

export async function autoSyncPendingData(): Promise<{ synced: number; remaining: number }> {
  if (isSyncingOutbox || isCurrentSessionReadOnly() || isFirestoreQuotaPaused()) {
    return { synced: 0, remaining: getPendingSyncCount() };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { synced: 0, remaining: getPendingSyncCount() };
  }
  const queue = readPendingSyncQueue();
  if (queue.length === 0) {
    return { synced: 0, remaining: 0 };
  }

  isSyncingOutbox = true;
  notifyCloudSyncState('syncing');
  const remainingItems: PendingSyncQueueItem[] = [];
  let synced = 0;

  try {
    for (let idx = 0; idx < queue.length; idx++) {
      const item = queue[idx];
      if (!Array.isArray(item.pathSegments) || item.pathSegments.length < 2) continue;
      if (isFirestoreQuotaPaused()) {
        remainingItems.push(...queue.slice(idx));
        break;
      }
      try {
        const ref = doc(db, item.pathSegments[0], ...item.pathSegments.slice(1));
        if (item.method === 'delete') {
          await deleteDoc(ref);
        } else {
          await setDoc(ref, item.payload || {}, { merge: item.merge !== false });
        }
        synced += 1;
      } catch (err) {
        if (isQuotaExhaustedError(err)) {
          markFirestoreQuotaPaused(err);
          remainingItems.push(...queue.slice(idx));
          break;
        }
        if (isPermissionDeniedError(err)) {
          // Drop items that fail permanently due to permissions instead of retrying forever
          continue;
        }
        remainingItems.push(item);
      }
    }
    writePendingSyncQueue(remainingItems);
    notifyCloudSyncState(
      isFirestoreQuotaPaused() || (typeof navigator !== 'undefined' && navigator.onLine === false)
        ? 'offline'
        : 'connected'
    );
  } finally {
    isSyncingOutbox = false;
  }

  return { synced, remaining: remainingItems.length };
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (!isFirestoreQuotaPaused()) {
      void autoSyncPendingData();
    }
  });
  setTimeout(() => {
    if (
      !isFirestoreQuotaPaused() &&
      navigator.onLine !== false &&
      getPendingSyncCount() > 0
    ) {
      void autoSyncPendingData();
    }
  }, 2000);
}
