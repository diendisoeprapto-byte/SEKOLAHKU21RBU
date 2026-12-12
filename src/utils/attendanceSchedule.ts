import { doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, guardReadOnlyFirestore, isFirestoreQuotaPaused, isQuotaExhaustedError, markFirestoreQuotaPaused } from './firebase';
import { safeSetLocalStorage, CLASSES_LIST } from './storage';

export type ShiftType = 'pagi' | 'siang';
export type SchedulePreset = 'all_pagi' | 'high_pagi_low_siang' | 'custom';

export type ClassScheduleMap = Record<string, ShiftType>;

export const DEFAULT_NPSN = '20100673';
export const CUTOFF_TIME_PAGI = '07:00';
export const CUTOFF_TIME_SIANG = '11:30';

export const MINUTES_PAGI = 7 * 60; // 420 menit (07:00)
export const MINUTES_SIANG = 11 * 60 + 30; // 690 menit (11:30)

export const ATTENDANCE_SCHEDULE_STORAGE_KEY = 'serbu21_attendance_schedule';
export const ATTENDANCE_SCHEDULE_EVENT = 'sekolahku-attendance-schedule-updated';

/**
 * Preset Bawaan:
 * - all_pagi: Seluruh 12 Rombel masuk Pagi (07:00)
 * - high_pagi_low_siang: Kelas 1-3 masuk Siang (11:30), Kelas 4-6 masuk Pagi (07:00)
 */
export function generatePresetSchedule(preset: SchedulePreset): ClassScheduleMap {
  const map: ClassScheduleMap = {};
  CLASSES_LIST.forEach((cls) => {
    if (preset === 'high_pagi_low_siang') {
      const match = cls.match(/\b([1-6])\b/);
      const grade = match ? Number(match[1]) : 1;
      map[cls] = grade <= 3 ? 'siang' : 'pagi';
    } else {
      map[cls] = 'pagi';
    }
  });
  return map;
}

export const DEFAULT_CLASS_SCHEDULE: ClassScheduleMap = generatePresetSchedule('all_pagi');

export interface AttendanceScheduleConfig {
  schedule: ClassScheduleMap;
  preset: SchedulePreset;
  updatedAt?: string;
  updatedBy?: string;
}

/**
 * Normalisasi nama rombel ke format baku (misal: "1A", "kelas 1a", "1 A" -> "Kelas 1A")
 */
export function normalizeClassName(rawClass?: string): string {
  if (!rawClass) return CLASSES_LIST[0] || 'Kelas 1A';
  const trimmed = String(rawClass).trim();
  const directMatch = CLASSES_LIST.find(
    (c) => c.toLowerCase() === trimmed.toLowerCase()
  );
  if (directMatch) return directMatch;

  const match = trimmed.match(/(?:kelas\s*)?([1-6])\s*([a-zA-Z])?/i);
  if (match) {
    const digit = match[1];
    const letter = (match[2] || 'A').toUpperCase();
    const candidate = `Kelas ${digit}${letter}`;
    if (CLASSES_LIST.includes(candidate)) return candidate;
  }
  return trimmed;
}

/**
 * Mendapatkan sesi shift (Pagi atau Siang) untuk kelas tertentu
 */
export function getClassShift(
  kelas?: string,
  schedule?: ClassScheduleMap
): ShiftType {
  const currentSchedule = schedule || getStoredClassSchedule();
  const normalized = normalizeClassName(kelas);
  return currentSchedule[normalized] || 'pagi';
}

/**
 * Mendapatkan batas waktu terlambat dalam menit untuk kelas tertentu
 * - Pagi: 420 menit (07:00)
 * - Siang: 690 menit (11:30)
 */
export function getClassLateCutoffMinutes(
  kelas?: string,
  schedule?: ClassScheduleMap
): number {
  const shift = getClassShift(kelas, schedule);
  return shift === 'siang' ? MINUTES_SIANG : MINUTES_PAGI;
}

/**
 * Mendapatkan label batas waktu keterlambatan (misal: "07:00" atau "11:30")
 */
export function getClassLateCutoffTimeStr(
  kelas?: string,
  schedule?: ClassScheduleMap
): string {
  const shift = getClassShift(kelas, schedule);
  return shift === 'siang' ? CUTOFF_TIME_SIANG : CUTOFF_TIME_PAGI;
}

/**
 * Memeriksa apakah kedatangan siswa terlambat berdasarkan rombel dan jam kedatangannya
 */
export function isStudentArrivalLate(
  kelas?: string,
  timeStr?: string,
  schedule?: ClassScheduleMap
): boolean {
  const cutoffMinutes = getClassLateCutoffMinutes(kelas, schedule);
  if (!timeStr) {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes() > cutoffMinutes;
  }
  const match = String(timeStr).match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return false;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return false;
  }
  return h * 60 + m > cutoffMinutes;
}

/**
 * Mendapatkan konfigurasi jadwal masuk dari localStorage
 */
export function getStoredClassSchedule(npsn?: string): ClassScheduleMap {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const key = `${ATTENDANCE_SCHEDULE_STORAGE_KEY}_${safeNpsn}`;
  try {
    const raw = localStorage.getItem(key) || localStorage.getItem(ATTENDANCE_SCHEDULE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CLASS_SCHEDULE };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const schedule = parsed.schedule || parsed;
      const merged: ClassScheduleMap = { ...DEFAULT_CLASS_SCHEDULE };
      CLASSES_LIST.forEach((cls) => {
        if (schedule[cls] === 'siang' || schedule[cls] === 'pagi') {
          merged[cls] = schedule[cls];
        }
      });
      return merged;
    }
    return { ...DEFAULT_CLASS_SCHEDULE };
  } catch {
    return { ...DEFAULT_CLASS_SCHEDULE };
  }
}

/**
 * Mendapatkan metadata konfigurasi jadwal masuk tersimpan
 */
export function getStoredScheduleConfig(npsn?: string): AttendanceScheduleConfig {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const key = `${ATTENDANCE_SCHEDULE_STORAGE_KEY}_${safeNpsn}`;
  const schedule = getStoredClassSchedule(safeNpsn);
  try {
    const raw = localStorage.getItem(key) || localStorage.getItem(ATTENDANCE_SCHEDULE_STORAGE_KEY);
    if (!raw) {
      return { schedule, preset: 'all_pagi' };
    }
    const parsed = JSON.parse(raw);
    const preset: SchedulePreset = parsed?.preset || 'custom';
    return {
      schedule,
      preset,
      updatedAt: parsed?.updatedAt,
      updatedBy: parsed?.updatedBy,
    };
  } catch {
    return { schedule, preset: 'custom' };
  }
}

/**
 * Menyimpan konfigurasi jadwal masuk ke localStorage & Cloud Firestore
 */
export async function saveClassScheduleToLocalAndCloud(
  schedule: ClassScheduleMap,
  preset: SchedulePreset = 'custom',
  npsn?: string,
  updatedBy?: string
): Promise<AttendanceScheduleConfig> {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;
  const key = `${ATTENDANCE_SCHEDULE_STORAGE_KEY}_${safeNpsn}`;

  const cleanSchedule: ClassScheduleMap = {};
  CLASSES_LIST.forEach((cls) => {
    cleanSchedule[cls] = schedule[cls] === 'siang' ? 'siang' : 'pagi';
  });

  const config: AttendanceScheduleConfig = {
    schedule: cleanSchedule,
    preset,
    updatedAt: new Date().toISOString(),
    updatedBy: updatedBy || 'admin',
  };

  // 1. Simpan instan ke localStorage (0 ms)
  try {
    const serialized = JSON.stringify(config);
    safeSetLocalStorage(key, serialized);
    safeSetLocalStorage(ATTENDANCE_SCHEDULE_STORAGE_KEY, serialized);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(ATTENDANCE_SCHEDULE_EVENT, { detail: config })
      );
    }
  } catch {
    // Ignore storage errors
  }

  // 2. Simpan ke Cloud Firestore di latar belakang jika kuota tidak dijeda
  if (!isFirestoreQuotaPaused()) {
    try {
      guardReadOnlyFirestore('Simpan Pengaturan Jadwal Masuk Kelas');
      await setDoc(
        doc(db, 'schools', safeNpsn, 'settings', 'attendance_schedule'),
        {
          ...config,
          serverUpdatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
      }
      console.warn('Gagal sinkronisasi cloud jadwal masuk rombel (data lokal aman):', err);
    }
  }

  return config;
}

/**
 * Berlangganan perubahan jadwal masuk kelas secara real-time
 */
export function subscribeClassSchedule(
  npsn: string | undefined,
  onSync: (config: AttendanceScheduleConfig) => void
): () => void {
  const safeNpsn = String(npsn || DEFAULT_NPSN).trim() || DEFAULT_NPSN;

  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<AttendanceScheduleConfig>;
    if (custom?.detail) {
      onSync(custom.detail);
    } else {
      onSync(getStoredScheduleConfig(safeNpsn));
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(ATTENDANCE_SCHEDULE_EVENT, handleLocalEvent);
  }

  let unsubFirestore = () => {};
  try {
    unsubFirestore = onSnapshot(
      doc(db, 'schools', safeNpsn, 'settings', 'attendance_schedule'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Partial<AttendanceScheduleConfig> | undefined;
        if (!data || !data.schedule) return;
        const cleanSchedule: ClassScheduleMap = { ...DEFAULT_CLASS_SCHEDULE };
        CLASSES_LIST.forEach((cls) => {
          if (data.schedule?.[cls] === 'siang' || data.schedule?.[cls] === 'pagi') {
            cleanSchedule[cls] = data.schedule[cls];
          }
        });
        const syncedConfig: AttendanceScheduleConfig = {
          schedule: cleanSchedule,
          preset: data.preset || 'custom',
          updatedAt: data.updatedAt,
          updatedBy: data.updatedBy,
        };
        try {
          const key = `${ATTENDANCE_SCHEDULE_STORAGE_KEY}_${safeNpsn}`;
          const serialized = JSON.stringify(syncedConfig);
          safeSetLocalStorage(key, serialized);
          safeSetLocalStorage(ATTENDANCE_SCHEDULE_STORAGE_KEY, serialized);
        } catch {
          // ignore
        }
        onSync(syncedConfig);
      },
      (err) => {
        console.warn('Attendance schedule snapshot warning:', err);
      }
    );
  } catch {
    // Ignore listener setup errors
  }

  return () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener(ATTENDANCE_SCHEDULE_EVENT, handleLocalEvent);
    }
    unsubFirestore();
  };
}
