import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, guardReadOnlyFirestore } from './firebase';
import { safeSetLocalStorage } from './storage';

export const DEFAULT_NPSN = '20100673';
export const DEFAULT_FACE_MATCH_PERCENT = 88;
export const DEFAULT_MIN_FACE_MATCH_PERCENT = DEFAULT_FACE_MATCH_PERCENT;
export const MIN_FACE_MATCH_PERCENT = 88;
export const MAX_FACE_MATCH_PERCENT = 98;
export const ATTENDANCE_SETTINGS_POLICY_VERSION = 3;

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
  if (p < 90) {
    return {
      label: 'Ketat / Aman (88–89%)',
      description: 'Standar minimum aman (≥ 88%) yang responsif sekaligus menjaga ketepatan identitas siswa.',
      badgeCls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    };
  }
  if (p < 94) {
    return {
      label: 'Sangat Ketat',
      description: 'Validasi ketat (90–93%) untuk meminimalkan risiko salah cocok ke nama siswa lain.',
      badgeCls: 'bg-sky-100 text-sky-900 border-sky-300',
    };
  }
  return {
    label: 'Ekstra Ketat',
    description: 'Validasi maksimal (≥ 94%) untuk pencahayaan optimal dan pendaftaran wajah beresolusi jernih.',
    badgeCls: 'bg-indigo-100 text-indigo-900 border-indigo-300',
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

  await setDoc(
    doc(db, 'schools', safeNpsn, 'settings', 'attendance'),
    {
      minFaceMatchPercent: normalized.minFaceMatchPercent,
      policyVersion: ATTENDANCE_SETTINGS_POLICY_VERSION,
      updatedAt: normalized.updatedAt,
      updatedBy: normalized.updatedBy || 'admin',
      serverUpdatedAt: serverTimestamp(),
    },
    { merge: true }
  );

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
        // If migrating from legacy v1/v2 settings, enforce new minimum default 88% until Admin explicitly saves v3 setting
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
