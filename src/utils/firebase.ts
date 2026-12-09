import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';

// Konfigurasi resmi Firebase Firestore dari pengguna (Project: appadministrasi)
export const USER_FIREBASE_CONFIG = {
  apiKey: "AIzaSyCsZr3o19fL_Rl0K9cDuv2sDQaRPaQpMDA",
  authDomain: "appadministrasi.firebaseapp.com",
  projectId: "appadministrasi",
  storageBucket: "appadministrasi.firebasestorage.app",
  messagingSenderId: "656212188216",
  appId: "1:656212188216:web:1d7ca777550627f5de9acd",
  measurementId: "G-R8MTNPS69M"
};

// Initialize Firebase App
export const app = getApps().length === 0 ? initializeApp(USER_FIREBASE_CONFIG) : getApp();

// Initialize Firestore (default database of appadministrasi)
export const db = getFirestore(app);

// Initialize Firebase Auth
export const auth = getAuth(app);

// Connection test helper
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
    notifyCloudSyncState('syncing');
    void testConnection().then((ok) => {
      notifyCloudSyncState(ok ? 'connected' : 'offline');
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
    await getDocFromServer(doc(db, 'test', 'connection'));
    console.log('Firebase connection established successfully to appadministrasi.');
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration or internet connection.');
      notifyCloudSyncState('offline');
    } else {
      console.log('Firebase ping check completed:', error);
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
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
  } catch {}
  return false;
}

export function guardReadOnlyFirestore(actionName = 'Operasi Firestore'): void {
  if (isCurrentSessionReadOnly()) {
    const msg = `[Akses Ditolak] ${actionName} diblokir untuk akun Tamu dan Orang Tua / Wali Murid (Mode Lihat Saja).`;
    console.warn(msg);
    throw new Error(msg);
  }
}
