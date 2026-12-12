import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  db,
  enqueueOutboxWrite,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { safeSetLocalStorage } from './storage';

export const DEFAULT_NPSN = '20100673';
export const DEFAULT_FACE_MATCH_PERCENT = 90;
export const DEFAULT_MIN_FACE_MATCH_PERCENT = DEFAULT_FACE_MATCH_PERCENT;
export const MIN_FACE_MATCH_PERCENT = 70;
export const MAX_FACE_MATCH_PERCENT = 98;
export const ATTENDANCE_SETTINGS_POLICY_VERSION = 4;

export const ATTENDANCE_SETTINGS_STORAGE_KEY = 'sekolahku_attendance_settings_v2';
export const ATTENDANCE_SETTINGS_EVENT = 'sekolahku-attendance-settings-updated';

export interface AttendanceFaceSettings {
  minFaceMatchPercent: number;
  policyVersion?: number;
  updatedAt?: string;
  updatedBy?: string;
}

export function clampFaceMatchPercent(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULT_FACE_MATCH_PERCENT;
  return Math.max(MIN_FACE_MATCH_PERCENT, Math.min(MAX_FACE_MATCH_PERCENT, Math.round(num)));
}

export function getFaceMatchSensitivityMeta(percent: number): {
  label: string;
  description: string;
  badgeCls: string;
} {
  const p = clampFaceMatchPercent(percent);
  if (p < 85) {
    return {
      label: 'Longgar',
      description: 'Lebih toleran terhadap pencahayaan redup, namun berisiko mencocokkan wajah mirip.',
      badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
    };
  }
  if (p < 90) {
    return {
      label: 'Seimbang',
      description: 'Validasi cukup ketat, namun tetap disarankan memakai standar minimal 90% untuk keamanan optimal.',
      badgeCls: 'bg-sky-100 text-sky-900 border-sky-300',
    };
  }
  return {
    label: 'Ketat / Aman Tinggi',
    description: 'Standar aman tinggi (≥ 90%) untuk mencegah salah cocok ke nama siswa lain.',
    badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  };
}

export function getStoredAttendanceSettings(): AttendanceFaceSettings {
  try {
    const raw = localStorage.getItem(ATTENDANCE_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        minFaceMatchPercent: DEFAULT_FACE_MATCH_PERCENT,
        policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AttendanceFaceSettings>;
    if ((parsed?.policyVersion ?? 0) < ATTENDANCE_SETTINGS_POLICY_VERSION) {
      return {
        minFaceMatchPercent: DEFAULT_FACE_MATCH_PERCENT,
        policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
      };
    }
    return {
      minFaceMatchPercent: clampFaceMatchPercent(parsed?.minFaceMatchPercent),
      policyVersion: parsed?.policyVersion ?? ATTENDANCE_SETTINGS_POLICY_VERSION,
      updatedAt: typeof parsed?.updatedAt === 'string' ? parsed.updatedAt : undefined,
      updatedBy: typeof parsed?.updatedBy === 'string' ? parsed.updatedBy : undefined,
    };
  } catch {
    return {
      minFaceMatchPercent: DEFAULT_FACE_MATCH_PERCENT,
      policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
    };
  }
}

export function saveLocalAttendanceSettings(settings: AttendanceFaceSettings): AttendanceFaceSettings {
  const normalized: AttendanceFaceSettings = {
    minFaceMatchPercent: clampFaceMatchPercent(settings.minFaceMatchPercent),
    policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
    updatedAt: settings.updatedAt || new Date().toISOString(),
    updatedBy: settings.updatedBy,
  };
  try {
    safeSetLocalStorage(ATTENDANCE_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ATTENDANCE_SETTINGS_EVENT, { detail: normalized })
      );
    }
  } catch {
    // Ignore storage dispatch error
  }
  return normalized;
}

export async function saveAttendanceSettingsToCloud(
  settings: AttendanceFaceSettings,
  npsn?: string
): Promise<AttendanceFaceSettings> {
  guardReadOnlyFirestore('Simpan Pengaturan Presensi Wajah');
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const normalized = saveLocalAttendanceSettings({
    ...settings,
    policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
    updatedAt: new Date().toISOString(),
  });

  const payload = {
    minFaceMatchPercent: normalized.minFaceMatchPercent,
    policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
    updatedAt: normalized.updatedAt,
    updatedBy: normalized.updatedBy || 'admin',
  };

  if (isFirestoreQuotaPaused()) {
    enqueueOutboxWrite(['schools', safeNpsn, 'settings', 'attendance'], 'set', payload, true);
    return normalized;
  }

  try {
    await setDoc(
      doc(db, 'schools', safeNpsn, 'settings', 'attendance'),
      {
        ...payload,
        serverUpdatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
      enqueueOutboxWrite(['schools', safeNpsn, 'settings', 'attendance'], 'set', payload, true);
      return normalized;
    }
    throw err;
  }

  return normalized;
}

export function subscribeAttendanceSettingsFromCloud(
  npsn: string | undefined,
  onSync: (settings: AttendanceFaceSettings) => void
): () => void {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<AttendanceFaceSettings>;
    if (custom?.detail) {
      onSync({
        minFaceMatchPercent: clampFaceMatchPercent(custom.detail.minFaceMatchPercent),
        policyVersion: custom.detail.policyVersion ?? ATTENDANCE_SETTINGS_POLICY_VERSION,
        updatedAt: custom.detail.updatedAt,
        updatedBy: custom.detail.updatedBy,
      });
    } else {
      onSync(getStoredAttendanceSettings());
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(ATTENDANCE_SETTINGS_EVENT, handleLocalEvent);
  }

  let unsubFirestore = () => {};
  try {
    unsubFirestore = onSnapshot(
      doc(db, 'schools', safeNpsn, 'settings', 'attendance'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<AttendanceFaceSettings> | undefined;
        if (!data || data.minFaceMatchPercent === undefined) return;
        // If migrating from legacy v1/v2/v3 settings, enforce new minimum default 90% until Admin explicitly saves v4 setting
        const effectivePercent =
          (data.policyVersion ?? 0) < ATTENDANCE_SETTINGS_POLICY_VERSION
            ? DEFAULT_FACE_MATCH_PERCENT
            : clampFaceMatchPercent(data.minFaceMatchPercent);
        const normalized: AttendanceFaceSettings = {
          minFaceMatchPercent: effectivePercent,
          policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
          updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
        };
        try {
          safeSetLocalStorage(ATTENDANCE_SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
        } catch {
          // Ignore storage error
        }
        onSync(normalized);
      },
      (err) => {
        console.warn('Attendance settings snapshot warning:', err);
      }
    );
  } catch {
    // Ignore listener setup failure
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(ATTENDANCE_SETTINGS_EVENT, handleLocalEvent);
    }
    unsubFirestore();
  };
}
