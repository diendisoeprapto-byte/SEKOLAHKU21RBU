import {
  deleteField,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  enqueueOutboxWrite,
  formatFirebaseTechnicalError,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isPermissionDeniedError,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  resolveTenantNpsn,
  sanitizeForFirestore,
  withFirestoreWriteTimeout,
  isDataLoadedRef,
} from './firebase';

export { sanitizeForFirestore, formatFirebaseTechnicalError };

export const SERBU21_LOCAL_PREFIX = 'serbu21_data_';

/**
 * Kunci localStorage permanen tanpa nomor versi agar data lintas rilis
 * (v7 -> v8 -> v9 ...) selalu terbaca langsung tanpa reset.
 */
export const IMMUTABLE_LOCAL_KEYS = {
  PROFILE: 'serbu21_data_school_profile',
  TEACHERS: 'serbu21_data_teachers',
  STUDENTS: 'serbu21_data_students',
  USERS: 'serbu21_data_users',
  SUBJECTS: 'serbu21_data_subjects',
  SUBJECTS_BY_CLASS: 'serbu21_data_subjects_by_class',
  KALDIK: 'serbu21_data_kaldik_holidays',
  ATTENDANCE: 'serbu21_data_attendance_records',
  MANUAL_ATTENDANCE_PREFIX: 'serbu21_data_manual_attendance',
  ASSESSMENTS: 'serbu21_data_assessments_data',
  AS_COUNT: 'serbu21_data_assessment_counts',
  NOTES: 'serbu21_data_report_notes',
  FINAL_GRADES: 'serbu21_data_final_grades',
  FINAL_GRADE_LOCK: 'serbu21_data_final_grade_lock',
  KOKURIKULER_PREFIX: 'serbu21_data_kokurikuler_',
  INKLUSI_CP_TP: 'serbu21_data_inklusi_cp_tp',
  KKTP_SETTINGS: 'serbu21_data_kktp_settings',
  KKTP_INKLUSI_SETTINGS: 'serbu21_data_kktp_inklusi_settings',
  BUKU_INDUK: 'serbu21_data_buku_induk',
  MEDIA_AJAR_PREFIX: 'serbu21_data_media_ajar_',
  PERPUSTAKAAN_PREFIX: 'serbu21_data_perpustakaan_',
} as const;

export const IMMUTABLE_BUNDLE_IDS = {
  STUDENTS: 'students',
  TEACHERS: 'teachers',
  USERS: 'users',
  ATTENDANCE: 'attendance',
  CP_TP: 'cp_tp',
  KKTP_SETTINGS: 'kktp_settings',
  AKADEMIK_META: 'akademik_meta',
  BUKU_INDUK: 'buku_induk',
  MEDIA_AJAR: 'media_ajar',
  PERPUSTAKAAN: 'perpustakaan',
} as const;

export function sanitizeBundleSegment(raw: string): string {
  return (
    String(raw || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'default'
  );
}

/**
 * Menghasilkan kunci dokumen Firestore yang aman (`^[a-zA-Z0-9_-]+$`)
 * serta dijamin <= maxLen karakter dengan hash deterministik bila dipotong.
 */
export function makeSafeDocKey(raw: string, maxLen: number = 180): string {
  const clean = sanitizeBundleSegment(raw);
  if (clean.length <= maxLen) return clean;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hashSuffix = (hash >>> 0).toString(36).slice(0, 7);
  const keepLen = Math.max(12, maxLen - hashSuffix.length - 1);
  return `${clean.slice(0, keepLen).replace(/_+$/g, '')}_${hashSuffix}`;
}

export function getImmutableGradesBundleId(className: string, semester: string): string {
  return `grades_${sanitizeBundleSegment(className)}_${sanitizeBundleSegment(semester)}`;
}

export function getImmutableAssessmentsBundleId(className: string, semester: string): string {
  return `assess_${sanitizeBundleSegment(className)}_${sanitizeBundleSegment(semester)}`;
}

export function getImmutableKokurikulerBundleId(className: string, semester: string): string {
  return `kokurikuler_${sanitizeBundleSegment(className)}_${sanitizeBundleSegment(semester)}`;
}

/**
 * Membaca nilai string dari localStorage memakai kunci baru `serbu21_data_*`.
 * Jika belum ada, otomatis bermigrasi dari daftar kunci lama (`sekolahku_*` / `*_v1` / `*_v7`)
 * tanpa menghapus atau menimpa data yang sudah ada.
 */
export function readLocalRawWithMigration(
  canonicalKey: string,
  legacyKeys: string[] = []
): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const direct = window.localStorage.getItem(canonicalKey);
    if (direct !== null) return direct;

    for (const legacyKey of legacyKeys) {
      if (!legacyKey || legacyKey === canonicalKey) continue;
      const legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal !== null) {
        try {
          window.localStorage.setItem(canonicalKey, legacyVal);
        } catch {
          // ignore localStorage quota errors
        }
        return legacyVal;
      }
    }
  } catch {
    // ignore storage read errors
  }
  return null;
}

export function readLocalJsonWithMigration<T>(
  canonicalKey: string,
  legacyKeys: string[],
  fallback: T
): T {
  const raw = readLocalRawWithMigration(canonicalKey, legacyKeys);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeImmutableLocalJson(
  canonicalKey: string,
  value: unknown,
  legacyMirrorKey?: string
): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const serialized = JSON.stringify(value);
    window.localStorage.setItem(canonicalKey, serialized);
    if (legacyMirrorKey && legacyMirrorKey !== canonicalKey) {
      try {
        window.localStorage.setItem(legacyMirrorKey, serialized);
      } catch {
        // ignore quota errors on legacy mirror
      }
    }
    return true;
  } catch (err) {
    console.warn(`Gagal menulis localStorage (${canonicalKey}):`, err);
    return false;
  }
}

/**
 * Write-Guard: Memastikan payload inti (array / map) tidak kosong agar state loading / refresh
 * tidak pernah menimpa atau menghapus data asli sekolah di Firebase Firestore.
 */
export function isEmptyCorePayload(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>).length === 0;
  }
  if (typeof value === 'string') return value.trim().length === 0;
  return false;
}

export function stripUndefinedDeep<T>(input: T): T {
  return sanitizeForFirestore(input);
}

const BUNDLE_MAX_SAFE_CHARS = 760_000;

/**
 * Menjaga ukuran dokumen bundle Firestore tetap aman di bawah batas 1 MiB.
 * Jika ukuran mendekati batas, URL gambar base64 inline (>4000 char) diringkas pada salinan bundle
 * (data penuh tetap aman di koleksi individual & lokal).
 */
export function compactPayloadForFirestoreBundle<T>(payload: T): T {
  const clean = stripUndefinedDeep(payload);
  try {
    if (JSON.stringify(clean).length <= BUNDLE_MAX_SAFE_CHARS) {
      return clean;
    }
  } catch {
    return clean;
  }

  const stripLargeDataUrls = (val: any): any => {
    if (val === null || val === undefined) return val;
    if (typeof val === 'string') {
      if (val.startsWith('data:image/') && val.length > 4000) {
        return '';
      }
      return val;
    }
    if (Array.isArray(val)) return val.map(stripLargeDataUrls);
    if (typeof val === 'object') {
      const proto = Object.getPrototypeOf(val);
      if (proto !== Object.prototype && proto !== null) return val;
      const out: Record<string, any> = {};
      Object.entries(val).forEach(([k, v]) => {
        out[k] = stripLargeDataUrls(v);
      });
      return out;
    }
    return val;
  };

  return stripLargeDataUrls(clean) as T;
}

export const isDeletingRef = { current: false };
export const hasPendingLocalChangesRef = { current: false };

export function isCurrentlyDeleting(): boolean {
  return isDeletingRef.current;
}

export function setCurrentlyDeleting(value: boolean): void {
  isDeletingRef.current = value;
}

export function hasPendingLocalChanges(): boolean {
  return hasPendingLocalChangesRef.current;
}

export function setPendingLocalChanges(value: boolean): void {
  hasPendingLocalChangesRef.current = value;
}

export async function safeWriteBundledDoc(params: {
  bundleId: string;
  payload: Record<string, any>;
  guardNonEmptyTarget?: unknown;
  npsn?: string | null;
  merge?: boolean;
  allowEmptyWrite?: boolean;
}): Promise<{
  ok: boolean;
  blockedEmpty?: boolean;
  queued?: boolean;
  error?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (isCurrentSessionReadOnly()) {
    return {
      ok: false,
      errorCode: 'read-only-session',
      errorMessage: 'Sesi aktif adalah mode Lihat Saja.',
      error: '[read-only-session] Sesi aktif adalah mode Lihat Saja.',
    };
  }
  guardReadOnlyFirestore(`Simpan Bundled Cloud (${params.bundleId})`);

  if (
    !isDataLoadedRef.current &&
    !params.allowEmptyWrite &&
    params.guardNonEmptyTarget !== undefined &&
    isEmptyCorePayload(params.guardNonEmptyTarget)
  ) {
    console.warn(
      `[Write-Guard] Penulisan diblokir karena data belum selesai dimuat (isDataLoaded = false) untuk bundled/${params.bundleId}.`
    );
    return { ok: false, blockedEmpty: true };
  }

  if (
    !params.allowEmptyWrite &&
    params.guardNonEmptyTarget !== undefined &&
    isEmptyCorePayload(params.guardNonEmptyTarget)
  ) {
    console.warn(
      `[Write-Guard] Penulisan payload kosong ke schools/.../bundled/${params.bundleId} diblokir untuk melindungi data sekolah.`
    );
    return { ok: false, blockedEmpty: true };
  }

  const tenant = resolveTenantNpsn(params.npsn);
  const safeData = compactPayloadForFirestoreBundle({
    ...params.payload,
    bundleId: params.bundleId,
    npsn: tenant,
    updatedAt: params.payload.updatedAt || new Date().toISOString(),
  });

  if (isFirestoreQuotaPaused() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    enqueueOutboxWrite(
      ['schools', tenant, 'bundled', params.bundleId],
      'set',
      safeData,
      params.merge !== false
    );
    notifyCloudSyncState('offline');
    const code = isFirestoreQuotaPaused() ? 'resource-exhausted' : 'offline';
    const message = isFirestoreQuotaPaused()
      ? 'Kuota harian Firestore sedang terjeda sementara; perubahan masuk antrean sinkronisasi.'
      : 'Perangkat sedang offline; perubahan masuk antrean sinkronisasi.';
    return { ok: false, queued: true, errorCode: code, errorMessage: message, error: `[${code}] ${message}` };
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', tenant, 'bundled', params.bundleId),
        sanitizeForFirestore({
          ...safeData,
          serverTime: serverTimestamp(),
        }),
        { merge: params.merge !== false }
      ),
      `bundled/${params.bundleId}`,
      8000
    );
    notifyCloudSyncState('connected');
    return { ok: true };
  } catch (err) {
    const tech = formatFirebaseTechnicalError(err);
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(
        ['schools', tenant, 'bundled', params.bundleId],
        'set',
        safeData,
        params.merge !== false
      );
      return {
        ok: false,
        queued: true,
        errorCode: tech.code,
        errorMessage: tech.message,
        error: tech.display,
      };
    }
    if (isPermissionDeniedError(err) || tech.code === 'invalid-argument') {
      notifyCloudSyncState('offline');
      console.error(`[Firestore Error bundled/${params.bundleId}]`, tech.display, err);
      return {
        ok: false,
        queued: false,
        errorCode: tech.code,
        errorMessage: tech.message,
        error: tech.display,
      };
    }
    notifyCloudSyncState(
      typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'connected'
    );
    enqueueOutboxWrite(
      ['schools', tenant, 'bundled', params.bundleId],
      'set',
      safeData,
      params.merge !== false
    );
    console.warn(`[Firestore Bundled Write Warning bundled/${params.bundleId}]`, tech.display);
    return {
      ok: false,
      queued: true,
      errorCode: tech.code,
      errorMessage: tech.message,
      error: tech.display,
    };
  }
}

/**
 * Nested Field Merge untuk menulis 1 field/entry di dokumen bundle tanpa menimpa field guru/user lain.
 */
export async function safeMergeBundledField(params: {
  bundleId: string;
  rootField: string;
  entryKey: string;
  entryValue: unknown;
  extraFields?: Record<string, any>;
  npsn?: string | null;
}): Promise<{
  ok: boolean;
  blockedEmpty?: boolean;
  queued?: boolean;
  error?: string;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (isEmptyCorePayload(params.entryValue)) {
    console.warn(
      `[Write-Guard] Field kosong (${params.rootField}.${params.entryKey}) ke bundled/${params.bundleId} diblokir.`
    );
    return { ok: false, blockedEmpty: true };
  }
  const safeKey = sanitizeBundleSegment(params.entryKey);
  return safeWriteBundledDoc({
    bundleId: params.bundleId,
    npsn: params.npsn,
    payload: {
      ...(params.extraFields || {}),
      [params.rootField]: {
        [safeKey]: params.entryValue,
      },
    },
    merge: true,
  });
}

/**
 * Penghapusan 1 item secara eksplisit menggunakan `deleteField()` tanpa pernah menimpa seluruh dokumen.
 */
export async function safeDeleteBundledField(params: {
  bundleId: string;
  rootField: string;
  entryKey: string;
  npsn?: string | null;
}): Promise<boolean> {
  if (isCurrentSessionReadOnly()) return false;
  guardReadOnlyFirestore(`Hapus Entri Bundled (${params.bundleId})`);
  const tenant = resolveTenantNpsn(params.npsn);
  const safeKey = sanitizeBundleSegment(params.entryKey);

  if (isFirestoreQuotaPaused() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    notifyCloudSyncState('offline');
    return false;
  }

  notifyCloudSyncState('syncing');
  try {
    await withFirestoreWriteTimeout(
      setDoc(
        doc(db, 'schools', tenant, 'bundled', params.bundleId),
        {
          [params.rootField]: {
            [safeKey]: deleteField(),
          },
          updatedAt: new Date().toISOString(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      ),
      `delete-bundled/${params.bundleId}`,
      6000
    );
    notifyCloudSyncState('connected');
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
    } else {
      notifyCloudSyncState('offline');
    }
    return false;
  }
}

export async function readBundledDocOnce<T = Record<string, any>>(
  bundleId: string,
  npsn?: string | null
): Promise<T | null> {
  const tenant = resolveTenantNpsn(npsn);
  try {
    const snap = await getDoc(doc(db, 'schools', tenant, 'bundled', bundleId));
    if (snap.exists()) {
      return snap.data() as T;
    }
  } catch {
    // ignore read error; caller will keep localStorage
  }
  return null;
}

export function subscribeToBundledDoc<T = Record<string, any>>(params: {
  bundleId: string;
  npsn?: string | null;
  onData: (data: T, meta: { fromCache: boolean }) => void;
  onError?: (err: unknown) => void;
}): Unsubscribe {
  const tenant = resolveTenantNpsn(params.npsn);
  try {
    return onSnapshot(
      doc(db, 'schools', tenant, 'bundled', params.bundleId),
      (snap) => {
        if (isDeletingRef.current) {
          // Abaikan snapshot server sementara selama aksi hapus lokal berlangsung
          return;
        }
        if (snap.exists()) {
          params.onData(snap.data() as T, { fromCache: Boolean(snap.metadata?.fromCache) });
        }
      },
      (err) => {
        params.onError?.(err);
      }
    );
  } catch (err) {
    params.onError?.(err);
    return () => {};
  }
}
