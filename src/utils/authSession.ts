import { doc, getDoc } from 'firebase/firestore';
import { ActiveUser } from '../types';
import { auth, db } from './firebase';
import {
  IMMUTABLE_LOCAL_KEYS,
  readLocalJsonWithMigration,
  writeImmutableLocalJson,
} from './immutableStorage';

export const LOGIN_BG_CACHE_KEY = 'serbu21_login_bg_cache';
export const ADMIN_LOCKOUT_CACHE_KEY = 'serbu21_admin_lockout';
export const ADMIN_CREDENTIAL_CACHE_KEY = 'serbu21_admin_credentials_cache';
const SESSION_USER_SIG_KEY = 'serbu21_synced_session_sig_v1';
let lastSyncedSessionSig = '';

export interface LoginAppearanceDoc {
  imageDataUrl?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface AdminCredentialsDoc {
  password?: string;
  active?: boolean;
  failedAttempts?: number;
  lockedUntil?: number | null;
  lastAdminRecoveryBy?: string;
  lastAdminRecoveryAt?: string;
  updatedAt?: string;
}

export interface AdminLockoutState {
  failedAttempts: number;
  lockedUntil: number | null;
}

/**
 * Memanfaatkan auth.currentUser atau menghasilkan pseudo uid stabil berbasis username/role
 * tanpa menulis otomatis ke Firestore pada setiap proses login/refresh.
 */
export async function ensureFirebaseSessionUser(user: ActiveUser): Promise<string | null> {
  try {
    if (user.role === 'guest' || user.role === 'wali_murid') {
      return null;
    }

    const fbUser = auth.currentUser;
    const uid = fbUser?.uid || `user_${String(user.username || user.role || 'guest').toLowerCase().replace(/[^a-z0-9]/g, '_')}`;

    const username = String(user.username || '').trim().slice(0, 100);
    const nama = String(user.name || '').trim().slice(0, 160);
    const kelas = String(user.studentData?.kelas || user.kelasDiampu || '').trim().slice(0, 40);
    const nisn = String(user.studentData?.nisn || '').trim().slice(0, 40);
    const sig = `${uid}|${user.role}|${username}|${nama}|${kelas}|${nisn}`;

    let cachedSig = lastSyncedSessionSig;
    if (!cachedSig) {
      try {
        cachedSig =
          window.localStorage?.getItem(SESSION_USER_SIG_KEY) ||
          window.sessionStorage?.getItem(SESSION_USER_SIG_KEY) ||
          '';
      } catch {
        cachedSig = '';
      }
    }

    if (cachedSig === sig) {
      lastSyncedSessionSig = sig;
      return uid;
    }

    const bundleUserEntry = {
      uid,
      role: user.role,
      username,
      nama,
      kelas,
      nisn,
      detail: String(user.detail || '').trim().slice(0, 160),
      updatedAt: new Date().toISOString(),
    };

    try {
      const existingUsers = readLocalJsonWithMigration<Record<string, any>>(
        IMMUTABLE_LOCAL_KEYS.USERS,
        ['sekolahku_users'],
        {}
      );
      writeImmutableLocalJson(IMMUTABLE_LOCAL_KEYS.USERS, {
        ...existingUsers,
        [uid]: bundleUserEntry,
      });
    } catch {}

    lastSyncedSessionSig = sig;
    try {
      window.sessionStorage?.setItem(SESSION_USER_SIG_KEY, sig);
      window.localStorage?.setItem(SESSION_USER_SIG_KEY, sig);
    } catch {
      // ignore
    }

    return uid;
  } catch {
    return null;
  }
}

export function getCachedLoginAppearanceUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(LOGIN_BG_CACHE_KEY) || '';
  } catch {
    return '';
  }
}

export function setCachedLoginAppearanceUrl(dataUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (dataUrl) {
      window.localStorage.setItem(LOGIN_BG_CACHE_KEY, dataUrl);
    } else {
      window.localStorage.removeItem(LOGIN_BG_CACHE_KEY);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeToLoginAppearance(
  onChange: (data: LoginAppearanceDoc | null) => void
): () => void {
  let cancelled = false;
  void getDoc(doc(db, 'settings', 'login_appearance'))
    .then((snap) => {
      if (cancelled) return;
      if (snap.exists()) {
        const data = snap.data() as LoginAppearanceDoc;
        const img = typeof data?.imageDataUrl === 'string' ? data.imageDataUrl : '';
        setCachedLoginAppearanceUrl(img);
        onChange({ ...data, imageDataUrl: img });
      } else {
        setCachedLoginAppearanceUrl('');
        onChange(null);
      }
    })
    .catch(() => {
      if (cancelled) return;
      const cached = getCachedLoginAppearanceUrl();
      onChange(cached ? { imageDataUrl: cached } : null);
    });
  return () => {
    cancelled = true;
  };
}

export function getLocalAdminLockout(): AdminLockoutState {
  if (typeof window === 'undefined') return { failedAttempts: 0, lockedUntil: null };
  try {
    const raw = window.localStorage.getItem(ADMIN_LOCKOUT_CACHE_KEY);
    if (!raw) return { failedAttempts: 0, lockedUntil: null };
    const parsed = JSON.parse(raw);
    return {
      failedAttempts: Number(parsed?.failedAttempts) || 0,
      lockedUntil:
        typeof parsed?.lockedUntil === 'number' && Number.isFinite(parsed.lockedUntil)
          ? parsed.lockedUntil
          : null,
    };
  } catch {
    return { failedAttempts: 0, lockedUntil: null };
  }
}

export function saveLocalAdminLockout(state: AdminLockoutState): void {
  if (typeof window === 'undefined') return;
  try {
    if (state.failedAttempts <= 0 && !state.lockedUntil) {
      window.localStorage.removeItem(ADMIN_LOCKOUT_CACHE_KEY);
    } else {
      window.localStorage.setItem(ADMIN_LOCKOUT_CACHE_KEY, JSON.stringify(state));
    }
  } catch {
    // ignore
  }
}

export function clearLocalAdminLockout(): void {
  saveLocalAdminLockout({ failedAttempts: 0, lockedUntil: null });
}

export function subscribeToAdminCredentials(
  onChange: (data: AdminCredentialsDoc | null) => void
): () => void {
  let cancelled = false;
  void getDoc(doc(db, 'settings', 'admin_credentials'))
    .then((snap) => {
      if (cancelled) return;
      if (snap.exists()) {
        const data = snap.data() as AdminCredentialsDoc;
        try {
          window.localStorage.setItem(ADMIN_CREDENTIAL_CACHE_KEY, JSON.stringify(data));
        } catch {
          // ignore
        }
        onChange(data);
      } else {
        onChange(null);
      }
    })
    .catch(() => {
      if (cancelled) return;
      try {
        const raw = window.localStorage.getItem(ADMIN_CREDENTIAL_CACHE_KEY);
        onChange(raw ? (JSON.parse(raw) as AdminCredentialsDoc) : null);
      } catch {
        onChange(null);
      }
    });
  return () => {
    cancelled = true;
  };
}
