import { SchoolProfile, Teacher, Student, Subject, KaldikDay, AssessmentData, CBTExam, CBTExamResult, ExamResultsResetMeta, ExamDeletionLogEntry, ActiveUser, StudentReportNotes, TKACpTp, TKAQuestion } from '../types';
import { DEFAULT_SCHOOL_PROFILE, DEFAULT_SUBJECTS, DEFAULT_KALDIK_HOLIDAYS, DEFAULT_CBT_EXAM, DEFAULT_TKA_CP_TP, DEFAULT_TKA_QUESTIONS } from '../data/defaultData';
import { getBlankSubjectsForGrade, getDefaultSubjectsForGrade, getGradeNumberFromClass } from '../data/classCurriculumData';
import { getLocalTodayStr } from './dateUtils';
import { idbGet, idbRemove, idbSet } from './idbStorage';
import {
  isDefaultInitialTerm,
  isSemesterOneLabel,
  makeTermSegment,
  normalizeSemesterLabel,
} from './semesterUtils';
import { extractSubjectReligion } from './religionUtils';
import { APP_VERSION, APP_VERSION_FOOTER_TEXT } from './appVersion';
import { deduplicateAndNormalizeSubjectList } from './subjectNormalization';

export const STORAGE_KEYS = {
  PROFILE: 'serbu21_data_school_profile',
  TEACHERS: 'serbu21_data_teachers',
  STUDENTS: 'serbu21_data_students',
  SUBJECTS: 'serbu21_data_subjects',
  SUBJECTS_BY_CLASS: 'serbu21_data_subjects_by_class',
  KALDIK: 'serbu21_data_kaldik_holidays',
  ATTENDANCE: 'serbu21_data_attendance_records',
  ASSESSMENTS: 'serbu21_data_assessments_data',
  AS_COUNT: 'serbu21_data_assessment_counts', // subject/class -> number of AS columns
  NOTES: 'serbu21_data_report_notes',
  CBT_EXAMS: 'serbu21_data_cbt_exams',
  CBT_DURATIONS: 'serbu21_data_cbt_durations',
  CBT_ACTIVE_PACKAGES: 'serbu21_data_cbt_active_packages',
  CBT_RESULTS: 'serbu21_data_cbt_results',
  TKA_CP_TP: 'serbu21_data_tka_cp_tp',
  TKA_QUESTIONS: 'serbu21_data_tka_questions',
  TKA_DURATIONS: 'serbu21_data_tka_durations',
  TKA_ACTIVE_PACKAGES: 'serbu21_data_tka_active_packages',
  TKA_RESULTS: 'serbu21_data_tka_results',
  TKA_SUBMISSIONS: 'serbu21_data_tka_submissions',
  EXAM_RESET_META: 'serbu21_data_exam_results_reset_meta',
  EXAM_DELETION_LOG: 'serbu21_data_exam_deletion_log',
  ACTIVE_USER: 'sekolahku_active_user',
  ACTIVE_YEAR: 'sekolahku_active_year',
  ACTIVE_SEMESTER: 'sekolahku_active_semester',
  ACTIVE_CLASS: 'sekolahku_active_class',
  ADMIN_PASSWORD: 'sekolahku_admin_password',
};

const LEGACY_KEY_MAP: Record<string, string[]> = {
  serbu21_data_school_profile: ['sekolahku_school_profile', 'sekolahku_profile_v1'],
  serbu21_data_teachers: ['sekolahku_teachers'],
  serbu21_data_students: ['sekolahku_students'],
  serbu21_data_subjects: ['sekolahku_subjects'],
  serbu21_data_subjects_by_class: ['sekolahku_subjects_by_class'],
  serbu21_data_kaldik_holidays: ['sekolahku_kaldik_holidays'],
  serbu21_data_attendance_records: ['sekolahku_attendance_records'],
  serbu21_data_assessment_counts: ['sekolahku_assessment_counts'],
  serbu21_data_report_notes: ['sekolahku_report_notes'],
  serbu21_data_cbt_exams: ['sekolahku_cbt_exams'],
  serbu21_data_cbt_durations: ['sekolahku_cbt_durations'],
  serbu21_data_cbt_active_packages: ['sekolahku_cbt_active_packages'],
  serbu21_data_cbt_results: ['sekolahku_cbt_results'],
  serbu21_data_tka_cp_tp: ['sekolahku_tka_cp_tp'],
  serbu21_data_tka_questions: ['sekolahku_tka_questions'],
  serbu21_data_tka_durations: ['sekolahku_tka_durations'],
  serbu21_data_tka_active_packages: ['sekolahku_tka_active_packages'],
  serbu21_data_tka_results: ['sekolahku_tka_results'],
  serbu21_data_tka_submissions: ['sekolahku_tka_submissions'],
  serbu21_data_exam_results_reset_meta: ['sekolahku_exam_results_reset_meta'],
  serbu21_data_exam_deletion_log: ['sekolahku_exam_deletion_log'],
};

const REVERSE_LEGACY_TO_CANONICAL: Record<string, string> = Object.entries(LEGACY_KEY_MAP).reduce(
  (acc, [canonical, legacyList]) => {
    legacyList.forEach((leg) => {
      acc[leg] = canonical;
    });
    return acc;
  },
  {} as Record<string, string>
);

export const normalizeImmutableStorageKey = (key: string): string => {
  if (!key) return key;
  if (REVERSE_LEGACY_TO_CANONICAL[key]) return REVERSE_LEGACY_TO_CANONICAL[key];
  if (key.startsWith('sekolahku_assessments_data_')) {
    return key.replace(/^sekolahku_assessments_data_/, `${STORAGE_KEYS.ASSESSMENTS}_`);
  }
  if (key.startsWith('sekolahku_report_notes_')) {
    return key.replace(/^sekolahku_report_notes_/, `${STORAGE_KEYS.NOTES}_`);
  }
  if (key.startsWith('sekolahku_manual_attendance_v1_')) {
    return key.replace(/^sekolahku_manual_attendance_v1_/, 'serbu21_data_manual_attendance_');
  }
  if (key.startsWith('sekolahku_kokurikuler_v7_')) {
    return key.replace(/^sekolahku_kokurikuler_v7_kokurikuler_v7_/, 'serbu21_data_kokurikuler_')
      .replace(/^sekolahku_kokurikuler_v7_/, 'serbu21_data_kokurikuler_');
  }
  if (key === 'sekolahku_final_grades_v1') return 'serbu21_data_final_grades';
  if (key === 'sekolahku_final_grade_lock_v1') return 'serbu21_data_final_grade_lock';
  if (key === 'sekolahku_inklusi_cp_tp_v1') return 'serbu21_data_inklusi_cp_tp';
  if (key === 'sekolahku_buku_induk_v1') return 'serbu21_data_buku_induk';
  if (key.startsWith('serbu21_media_ajar_')) {
    return key.replace(/^serbu21_media_ajar_/, 'serbu21_data_media_ajar_');
  }
  if (key.startsWith('serbu21_perpustakaan_')) {
    return key.replace(/^serbu21_perpustakaan_/, 'serbu21_data_perpustakaan_');
  }
  return key;
};

export const MAX_QUESTIONS_PER_PACKAGE = 50;
export const DEFAULT_STUDENT_AVATAR_URL =
  'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=150';

export const isKelas6Class = (kelas?: string): boolean => {
  const k = String(kelas || '').trim().toUpperCase();
  if (!k) return false;
  return /^(KELAS\s*)?6(\s*[-.]?\s*[A-Z0-9]+)?$/i.test(k) || /\bVI(\s*[-.]?\s*[A-Z0-9]+)?\b/.test(k);
};

export const sanitizeSubmissionFotoUrl = (fotoUrl?: string): string => {
  const val = String(fotoUrl || '').trim();
  if (!val) return '';
  if (val.startsWith('data:image/') && val.length > 2000) {
    return '';
  }
  return val;
};

const LARGE_COLLECTION_THRESHOLD_CHARS = 750_000;
const LARGE_COLLECTION_KEYS = [
  STORAGE_KEYS.TKA_QUESTIONS,
  STORAGE_KEYS.CBT_EXAMS,
  STORAGE_KEYS.STUDENTS,
  STORAGE_KEYS.TEACHERS,
  STORAGE_KEYS.ATTENDANCE,
  STORAGE_KEYS.TKA_SUBMISSIONS,
  STORAGE_KEYS.CBT_RESULTS,
  STORAGE_KEYS.TKA_RESULTS,
] as const;

const inMemoryLargeCache: Record<string, any> = {};
const cloudHydratedLargeKeys = new Set<string>();

export const safeSetLocalStorage = (key: string, serialized: string): boolean => {
  try {
    localStorage.setItem(key, serialized);
    return true;
  } catch (err) {
    console.warn(`Penyimpanan lokal penuh untuk ${key}, data tetap dilanjutkan:`, err);
    return false;
  }
};

export const safeRemoveLocalStorage = (key: string): void => {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage removal failures
  }
};

const idbMarkerForKey = (key: string) => `${key}_in_idb`;

const saveHeavyCollection = <T>(key: string, value: T): boolean => {
  inMemoryLargeCache[key] = value;
  void idbSet(key, value);

  try {
    const serialized = JSON.stringify(value);
    if (serialized.length <= LARGE_COLLECTION_THRESHOLD_CHARS) {
      const ok = safeSetLocalStorage(key, serialized);
      if (ok) {
        safeRemoveLocalStorage(idbMarkerForKey(key));
        return true;
      }
    }
    // Data besar (>750 KB) atau localStorage hampir penuh -> kosongkan key berat dari localStorage agar kuota lega
    safeRemoveLocalStorage(key);
    safeSetLocalStorage(idbMarkerForKey(key), 'true');
  } catch (err) {
    console.warn(`Gagal serialisasi cache lokal ${key}, disimpan di memori & IndexedDB:`, err);
    safeRemoveLocalStorage(key);
    safeSetLocalStorage(idbMarkerForKey(key), 'true');
  }
  return true;
};

export const getMigratedLocalStorageItem = (canonicalKey: string, extraLegacyKeys: string[] = []): string | null => {
  try {
    const direct = localStorage.getItem(canonicalKey);
    if (direct !== null) return direct;
    const legacyCandidates = [...(LEGACY_KEY_MAP[canonicalKey] || []), ...extraLegacyKeys];
    for (const legacyKey of legacyCandidates) {
      if (!legacyKey || legacyKey === canonicalKey) continue;
      const val = localStorage.getItem(legacyKey);
      if (val !== null) {
        safeSetLocalStorage(canonicalKey, val);
        return val;
      }
    }
  } catch {
    // ignore storage read errors
  }
  return null;
};

const getHeavyCollection = <T>(key: string, fallback: T | (() => T), emptyIfOffloaded: T): T => {
  if (Object.prototype.hasOwnProperty.call(inMemoryLargeCache, key)) {
    return inMemoryLargeCache[key] as T;
  }
  try {
    const raw = getMigratedLocalStorageItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as T;
      inMemoryLargeCache[key] = parsed;
      return parsed;
    }
    const legacyCandidates = LEGACY_KEY_MAP[key] || [];
    if (
      localStorage.getItem(idbMarkerForKey(key)) === 'true' ||
      legacyCandidates.some((leg) => localStorage.getItem(idbMarkerForKey(leg)) === 'true')
    ) {
      return emptyIfOffloaded;
    }
  } catch {
    // Fallback to default below
  }
  return typeof fallback === 'function' ? (fallback as () => T)() : fallback;
};

export const markLargeCollectionHydratedFromCloud = (key: string) => {
  cloudHydratedLargeKeys.add(normalizeImmutableStorageKey(key));
};

export const hasStoredTKAQuestionsLocal = (): boolean => {
  return (
    Object.prototype.hasOwnProperty.call(inMemoryLargeCache, STORAGE_KEYS.TKA_QUESTIONS) ||
    getMigratedLocalStorageItem(STORAGE_KEYS.TKA_QUESTIONS) !== null ||
    localStorage.getItem(idbMarkerForKey(STORAGE_KEYS.TKA_QUESTIONS)) === 'true' ||
    localStorage.getItem(idbMarkerForKey('sekolahku_tka_questions')) === 'true'
  );
};

export const hasStoredCBTExamsLocal = (): boolean => {
  return (
    Object.prototype.hasOwnProperty.call(inMemoryLargeCache, STORAGE_KEYS.CBT_EXAMS) ||
    getMigratedLocalStorageItem(STORAGE_KEYS.CBT_EXAMS) !== null ||
    localStorage.getItem(idbMarkerForKey(STORAGE_KEYS.CBT_EXAMS)) === 'true' ||
    localStorage.getItem(idbMarkerForKey('sekolahku_cbt_exams')) === 'true'
  );
};

export interface HydrateIDBCallbacks {
  onStudents?: (students: Student[]) => void;
  onTeachers?: (teachers: Teacher[]) => void;
  onAttendance?: (records: Record<string, AttendanceRecordItem>) => void;
  onTkaQuestions?: (questions: TKAQuestion[]) => void;
  onCbtExams?: (exams: CBTExam[]) => void;
  onTkaSubmissions?: (subs: TKASubmissionItem[]) => void;
}

export const hydrateLargeCollectionsFromIDB = async (callbacks?: HydrateIDBCallbacks): Promise<void> => {
  const results = await Promise.all(
    LARGE_COLLECTION_KEYS.map(async (key) => {
      const val = await idbGet<any>(key);
      if (val !== null && val !== undefined) return val;
      for (const leg of LEGACY_KEY_MAP[key] || []) {
        const legacyVal = await idbGet<any>(leg);
        if (legacyVal !== null && legacyVal !== undefined) {
          void idbSet(key, legacyVal);
          return legacyVal;
        }
      }
      return null;
    })
  );

  LARGE_COLLECTION_KEYS.forEach((key, idx) => {
    const idbVal = results[idx];
    if (idbVal === null || idbVal === undefined) return;
    if (cloudHydratedLargeKeys.has(key)) return;

    const isOffloaded =
      localStorage.getItem(idbMarkerForKey(key)) === 'true' ||
      (LEGACY_KEY_MAP[key] || []).some((leg) => localStorage.getItem(idbMarkerForKey(leg)) === 'true');
    const hasMemory = Object.prototype.hasOwnProperty.call(inMemoryLargeCache, key);
    if (hasMemory && !isOffloaded) return;

    inMemoryLargeCache[key] = idbVal;

    if (key === STORAGE_KEYS.TKA_QUESTIONS && Array.isArray(idbVal)) {
      callbacks?.onTkaQuestions?.(idbVal);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
      }
    } else if (key === STORAGE_KEYS.CBT_EXAMS && Array.isArray(idbVal)) {
      callbacks?.onCbtExams?.(idbVal);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
      }
    } else if (key === STORAGE_KEYS.STUDENTS && Array.isArray(idbVal)) {
      callbacks?.onStudents?.(idbVal);
    } else if (key === STORAGE_KEYS.TEACHERS && Array.isArray(idbVal)) {
      callbacks?.onTeachers?.(idbVal);
    } else if (key === STORAGE_KEYS.ATTENDANCE && idbVal && typeof idbVal === 'object') {
      callbacks?.onAttendance?.(idbVal);
    } else if (key === STORAGE_KEYS.TKA_SUBMISSIONS && Array.isArray(idbVal)) {
      callbacks?.onTkaSubmissions?.(idbVal);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
      }
    } else if (
      (key === STORAGE_KEYS.CBT_RESULTS || key === STORAGE_KEYS.TKA_RESULTS) &&
      Array.isArray(idbVal)
    ) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
      }
    }
  });
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    if (e.key.endsWith('_in_idb')) {
      const baseKey = e.key.slice(0, -'_in_idb'.length);
      delete inMemoryLargeCache[baseKey];
      cloudHydratedLargeKeys.delete(baseKey);
      void hydrateLargeCollectionsFromIDB();
      return;
    }
    if ((LARGE_COLLECTION_KEYS as readonly string[]).includes(e.key)) {
      delete inMemoryLargeCache[e.key];
      if (e.key === STORAGE_KEYS.TKA_QUESTIONS) {
        window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
      } else if (e.key === STORAGE_KEYS.CBT_EXAMS) {
        window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
      }
    }
  });
}

let storageMutationHook: ((key: string) => void) | null = null;
let suppressStorageMutationHook = false;

export const registerStorageMutationHook = (hook: (key: string) => void) => {
  storageMutationHook = hook;
};

export const runWithoutStorageSync = <T>(fn: () => T): T => {
  const prev = suppressStorageMutationHook;
  suppressStorageMutationHook = true;
  try {
    return fn();
  } finally {
    suppressStorageMutationHook = prev;
  }
};

export const notifyStorageMutation = (key: string) => {
  if (suppressStorageMutationHook || !storageMutationHook) return;
  storageMutationHook(key);
};

export const getStoredAdminPassword = (): string => {
  return localStorage.getItem(STORAGE_KEYS.ADMIN_PASSWORD) || 'admin';
};

export const saveStoredAdminPassword = (password: string) => {
  safeSetLocalStorage(STORAGE_KEYS.ADMIN_PASSWORD, password);
  notifyStorageMutation(STORAGE_KEYS.ADMIN_PASSWORD);
};

export const resetStoredAdminPassword = () => {
  safeSetLocalStorage(STORAGE_KEYS.ADMIN_PASSWORD, 'admin');
  notifyStorageMutation(STORAGE_KEYS.ADMIN_PASSWORD);
};

export const getStoredProfile = (): SchoolProfile => {
  const data = getMigratedLocalStorageItem(STORAGE_KEYS.PROFILE);
  if (!data) return DEFAULT_SCHOOL_PROFILE;
  try {
    const parsed = JSON.parse(data) as SchoolProfile;
    const rawNpsn = String(parsed?.npsn || '').trim();
    if (!rawNpsn || rawNpsn === '20100789' || rawNpsn === '20105060') {
      return { ...parsed, npsn: '20100673' };
    }
    return parsed;
  } catch {
    return DEFAULT_SCHOOL_PROFILE;
  }
};

export const saveStoredProfile = (profile: SchoolProfile) => {
  safeSetLocalStorage(STORAGE_KEYS.PROFILE, JSON.stringify(profile));
};

/**
 * Mengembalikan daftar guru dari penyimpanan lokal (`serbu21_data_teachers`).
 * Tidak pernah melakukan auto-seed data dummy agar data asli sekolah di Cloud tidak tertimpa.
 */
const TEACHERS_SAFETY_BACKUP_KEY = 'serbu21_teachers_safety_backup_v1';

export const getTeachersSafetyBackup = (): Teacher[] => {
  try {
    const raw = localStorage.getItem(TEACHERS_SAFETY_BACKUP_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.nama) : [];
  } catch {
    return [];
  }
};

export const getStoredTeachers = (): Teacher[] => {
  const list = getHeavyCollection<Teacher[]>(STORAGE_KEYS.TEACHERS, [], []);
  if (Array.isArray(list) && list.length > 0) return list;
  // Fallback otomatis ke cadangan aman lokal bila storage utama terhapus/kosong
  const safety = getTeachersSafetyBackup();
  return safety.length > 0 ? safety : [];
};

export const saveStoredTeachers = (teachers: Teacher[]) => {
  if (!Array.isArray(teachers)) return;
  if (teachers.length === 0) {
    const existing = getHeavyCollection<Teacher[]>(STORAGE_KEYS.TEACHERS, [], []);
    const safety = getTeachersSafetyBackup();
    if (existing.length > 0 || safety.length > 0) {
      console.warn('[Storage-Guard] Penulisan daftar guru kosong diblokir agar data guru lokal tidak hilang.');
      return;
    }
  }
  saveHeavyCollection(STORAGE_KEYS.TEACHERS, teachers);
  if (teachers.length > 0) {
    try {
      const compactBackup = teachers.map((t) => ({
        ...t,
        // Hindari bloat base64 raksasa di cadangan pengaman localStorage
        fotoUrl:
          typeof t.fotoUrl === 'string' && t.fotoUrl.startsWith('data:image/') && t.fotoUrl.length > 15000
            ? ''
            : t.fotoUrl || '',
      }));
      safeSetLocalStorage(TEACHERS_SAFETY_BACKUP_KEY, JSON.stringify(compactBackup));
    } catch {
      // Ignore quota exceeded on secondary safety copy
    }
  }
};

/**
 * Mengembalikan daftar murid dari penyimpanan lokal (`serbu21_data_students`).
 * Tidak pernah melakukan auto-seed data dummy agar data asli sekolah di Cloud tidak tertimpa.
 */
export const getStoredStudents = (): Student[] => {
  return getHeavyCollection<Student[]>(STORAGE_KEYS.STUDENTS, [], []);
};

export const saveStoredStudents = (students: Student[]) => {
  saveHeavyCollection(STORAGE_KEYS.STUDENTS, students);
};

export const getSiblingClassesForGrade = (
  kelasName: string,
  allByClass?: Record<string, Subject[]>
): string[] => {
  const targetClass = kelasName || 'Kelas 6A';
  const grade = getGradeNumberFromClass(targetClass);
  const siblings = new Set<string>();

  CLASSES_LIST.forEach((cls) => {
    if (getGradeNumberFromClass(cls) === grade) {
      siblings.add(cls);
    }
  });

  if (allByClass && typeof allByClass === 'object') {
    Object.keys(allByClass).forEach((cls) => {
      if (cls && getGradeNumberFromClass(cls) === grade) {
        siblings.add(cls);
      }
    });
  }

  siblings.add(targetClass);
  return Array.from(siblings);
};

const ensureAllReligionSubjects = (list: Subject[], defaultList: Subject[]): Subject[] => {
  const withNormalizedAgama = list.map((sub) => {
    const rel = extractSubjectReligion(sub);
    if (rel && (!sub.agamaKhusus || sub.kategori !== 'agama')) {
      return { ...sub, kategori: 'agama' as const, agamaKhusus: rel };
    }
    return sub;
  });

  const existingReligions = new Set(
    withNormalizedAgama
      .map((sub) => extractSubjectReligion(sub))
      .filter((rel): rel is NonNullable<typeof rel> => Boolean(rel))
  );

  const missingReligions = defaultList.filter((defSub) => {
    const defRel = extractSubjectReligion(defSub);
    return Boolean(defRel && !existingReligions.has(defRel));
  });

  if (missingReligions.length === 0) return withNormalizedAgama;

  // Sisipkan mapel agama yang belum ada tepat setelah mapel agama terakhir agar urutannya rapi
  let lastReligionIndex = -1;
  withNormalizedAgama.forEach((sub, idx) => {
    if (extractSubjectReligion(sub)) {
      lastReligionIndex = idx;
    }
  });

  if (lastReligionIndex === -1) {
    return [...missingReligions, ...withNormalizedAgama];
  }

  return [
    ...withNormalizedAgama.slice(0, lastReligionIndex + 1),
    ...missingReligions,
    ...withNormalizedAgama.slice(lastReligionIndex + 1),
  ];
};

const normalizeSubjectsForGradeCurriculum = (
  list: Subject[],
  grade: number,
  defaultList: Subject[]
): Subject[] => {
  let normalized = deduplicateAndNormalizeSubjectList([...list], grade, defaultList);

  if (grade === 1 || grade === 2) {
    // Permendikdasmen No. 13 Tahun 2025 Fase A (Kelas 1 & 2): tidak ada IPAS, Bahasa Inggris, maupun KKA
    normalized = normalized.filter((s) => {
      const code = (s.code || '').toUpperCase();
      const id = (s.id || '').toLowerCase();
      const name = (s.name || '').toLowerCase();
      const isLegacyIpas =
        code.startsWith('IPAS') || id.includes('_ipas') || name.includes('ilmu pengetahuan alam');
      const isLegacyBing =
        code.startsWith('BING') || id.includes('_bing') || name === 'bahasa inggris';
      const isKka = code.startsWith('KKA') || id.includes('_kka') || name.includes('koding');
      return !isLegacyIpas && !isLegacyBing && !isKka;
    });
    return ensureAllReligionSubjects(normalized.length > 0 ? normalized : defaultList, defaultList);
  }

  if (grade === 3 || grade === 4) {
    normalized = normalized.filter((s) => {
      const code = (s.code || '').toUpperCase();
      const id = (s.id || '').toLowerCase();
      const name = (s.name || '').toLowerCase();
      return !(code.startsWith('KKA') || id.includes('_kka') || name.includes('koding'));
    });
    return ensureAllReligionSubjects(normalized.length > 0 ? normalized : defaultList, defaultList);
  }

  // Kelas 5 & 6: pastikan mapel KKA tersedia
  const hasKka = normalized.some(
    (s) =>
      (s.code || '').toUpperCase().startsWith('KKA') ||
      (s.name || '').toLowerCase().includes('koding') ||
      (s.name || '').toLowerCase().includes('kka')
  );
  if (!hasKka) {
    const kkaDefault = defaultList.find((s) => (s.code || '').toUpperCase().startsWith('KKA'));
    if (kkaDefault) normalized = [...normalized, kkaDefault];
  }
  return ensureAllReligionSubjects(normalized, defaultList);
};

const normalizeTpArray = (tps?: string[]): string[] =>
  Array.isArray(tps) ? tps.map((tp) => String(tp || '').trim()) : [];

const getSubjectBaseForGradeAndTerm = (
  grade: number,
  kelasName: string,
  year?: string,
  semester?: string
): Subject[] => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  if (isDefaultInitialTerm(y, sem)) {
    return getDefaultSubjectsForGrade(grade, kelasName);
  }
  return getBlankSubjectsForGrade(grade, kelasName, y, sem);
};

const getSubjectsByClassStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  if (isDefaultInitialTerm(y, sem)) {
    return STORAGE_KEYS.SUBJECTS_BY_CLASS;
  }
  return `${STORAGE_KEYS.SUBJECTS_BY_CLASS}__${makeTermSegment(y, sem)}`;
};

const getSubjectListCustomizationScore = (
  list: Subject[],
  grade: number,
  year?: string,
  semester?: string
): number => {
  if (!Array.isArray(list) || list.length === 0) return -1;
  const defaultList = getSubjectBaseForGradeAndTerm(grade, `Kelas ${grade}A`, year, semester);
  let score = 0;

  if (list.length !== defaultList.length) {
    score += Math.abs(list.length - defaultList.length) * 10;
  }

  list.forEach((sub) => {
    const def =
      defaultList.find((d) => d.id === sub.id) ||
      defaultList.find((d) => d.code.toLowerCase() === (sub.code || '').toLowerCase()) ||
      defaultList.find((d) => d.name.toLowerCase() === (sub.name || '').toLowerCase());

    if (!def) {
      score += 10;
      return;
    }

    if (String(sub.description || '').trim() !== String(def.description || '').trim()) {
      score += 5;
    }

    const subTps = normalizeTpArray(sub.tujuanPembelajaran);
    const defTps = normalizeTpArray(def.tujuanPembelajaran);
    if (subTps.length !== defTps.length) {
      score += 3 + Math.abs(subTps.length - defTps.length);
    }
    const maxLen = Math.max(subTps.length, defTps.length);
    for (let i = 0; i < maxLen; i++) {
      if ((subTps[i] || '') !== (defTps[i] || '')) {
        score += 2;
      }
    }

    if (Number(sub.kktp) !== Number(def.kktp)) {
      score += 1;
    }
    if (String(sub.name || '').trim() !== String(def.name || '').trim()) {
      score += 2;
    }
    if (String(sub.code || '').trim() !== String(def.code || '').trim()) {
      score += 1;
    }
  });

  return score;
};

const areSubjectListsContentEqual = (a: Subject[], b: Subject[]): boolean => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.id !== sb.id ||
      sa.code !== sb.code ||
      sa.name !== sb.name ||
      sa.kategori !== sb.kategori ||
      (sa.agamaKhusus || '') !== (sb.agamaKhusus || '') ||
      Number(sa.kktp) !== Number(sb.kktp) ||
      String(sa.description || '') !== String(sb.description || '')
    ) {
      return false;
    }
    const tpA = Array.isArray(sa.tujuanPembelajaran) ? sa.tujuanPembelajaran : [];
    const tpB = Array.isArray(sb.tujuanPembelajaran) ? sb.tujuanPembelajaran : [];
    if (tpA.length !== tpB.length) return false;
    for (let j = 0; j < tpA.length; j++) {
      if (tpA[j] !== tpB[j]) return false;
    }
  }
  return true;
};

const cloneSubjectsForClass = (
  subjects: Subject[],
  kelasName: string,
  year?: string,
  semester?: string
): Subject[] =>
  subjects.map((s) => ({
    ...s,
    kelas: kelasName,
    ...(year ? { tahun_ajaran: year } : {}),
    ...(semester ? { semester: normalizeSemesterLabel(semester) } : {}),
    tujuanPembelajaran: Array.isArray(s.tujuanPembelajaran) ? [...s.tujuanPembelajaran] : [],
  }));

export const getStoredSubjectsByClass = (
  year?: string,
  semester?: string
): Record<string, Subject[]> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const storageKey = getSubjectsByClassStorageKey(y, sem);
  const data = isDefaultInitialTerm(y, sem)
    ? getMigratedLocalStorageItem(storageKey)
    : localStorage.getItem(storageKey);
  if (data) {
    try {
      const parsed = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      console.error('Failed to parse subjects by class:', e);
    }
  }
  return {};
};

export const saveStoredSubjectsByClassForTerm = (
  subjectsByClass: Record<string, Subject[]>,
  year?: string,
  semester?: string
) => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const storageKey = getSubjectsByClassStorageKey(y, sem);
  const synced = syncSubjectsByClassPerGrade(subjectsByClass, y, sem);
  safeSetLocalStorage(storageKey, JSON.stringify(synced));
  notifyStorageMutation(storageKey);
  return synced;
};

export const syncSubjectsByClassPerGrade = (
  allByClassInput?: Record<string, Subject[]>,
  year?: string,
  semester?: string
): Record<string, Subject[]> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const source: Record<string, Subject[]> =
    allByClassInput && typeof allByClassInput === 'object'
      ? { ...allByClassInput }
      : getStoredSubjectsByClass(y, sem);
  const nextMap: Record<string, Subject[]> = { ...source };

  const grades = new Set<number>([1, 2, 3, 4, 5, 6]);
  Object.keys(source).forEach((cls) => {
    if (cls) grades.add(getGradeNumberFromClass(cls));
  });

  grades.forEach((grade) => {
    const siblings = getSiblingClassesForGrade(`Kelas ${grade}A`, source);
    const defaultList = getSubjectBaseForGradeAndTerm(
      grade,
      siblings[0] || `Kelas ${grade}A`,
      y,
      sem
    );

    let bestList: Subject[] | null = null;
    let bestScore = -1;

    siblings.forEach((sib) => {
      const candidate = source[sib];
      if (!Array.isArray(candidate) || candidate.length === 0) return;
      const normalized = normalizeSubjectsForGradeCurriculum(candidate, grade, defaultList);
      const score = getSubjectListCustomizationScore(normalized, grade, y, sem);
      if (score > bestScore) {
        bestScore = score;
        bestList = normalized;
      }
    });

    if (!bestList) {
      return;
    }

    siblings.forEach((sib) => {
      const current = nextMap[sib];
      if (
        !Array.isArray(current) ||
        current.length === 0 ||
        !areSubjectListsContentEqual(current, bestList!)
      ) {
        nextMap[sib] = cloneSubjectsForClass(bestList!, sib, y, sem);
      }
    });
  });

  return nextMap;
};

export const getStoredSubjectsForClass = (
  kelasName: string,
  year?: string,
  semester?: string
): Subject[] => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const targetClass = kelasName || 'Kelas 6A';
  const allByClass = getStoredSubjectsByClass(y, sem);
  const grade = getGradeNumberFromClass(targetClass);
  const defaultList = getSubjectBaseForGradeAndTerm(grade, targetClass, y, sem);
  const siblings = getSiblingClassesForGrade(targetClass, allByClass);

  let canonical: Subject[] | null = null;
  let bestScore = -1;

  // Prioritaskan targetClass bila sudah dikustomisasi setara atau lebih tinggi dibanding sibling
  const targetExisting = allByClass[targetClass];
  if (Array.isArray(targetExisting) && targetExisting.length > 0) {
    const targetNormalized = normalizeSubjectsForGradeCurriculum(targetExisting, grade, defaultList);
    canonical = targetNormalized;
    bestScore = getSubjectListCustomizationScore(targetNormalized, grade, y, sem);
  }

  siblings.forEach((sib) => {
    if (sib === targetClass) return;
    const candidate = allByClass[sib];
    if (!Array.isArray(candidate) || candidate.length === 0) return;
    const candidateNormalized = normalizeSubjectsForGradeCurriculum(candidate, grade, defaultList);
    const candidateScore = getSubjectListCustomizationScore(candidateNormalized, grade, y, sem);
    if (candidateScore > bestScore) {
      bestScore = candidateScore;
      canonical = candidateNormalized;
    }
  });

  const resolvedList = canonical || defaultList;

  // Hanya sinkronkan ke localStorage jika sudah ada data yang disimpan pada term ini atau ini adalah term awal default
  if (canonical !== null || isDefaultInitialTerm(y, sem)) {
    let hasChanged = false;
    siblings.forEach((sib) => {
      const current = allByClass[sib];
      if (
        !Array.isArray(current) ||
        current.length === 0 ||
        !areSubjectListsContentEqual(current, resolvedList)
      ) {
        allByClass[sib] = cloneSubjectsForClass(resolvedList, sib, y, sem);
        hasChanged = true;
      }
    });

    if (hasChanged) {
      safeSetLocalStorage(getSubjectsByClassStorageKey(y, sem), JSON.stringify(allByClass));
    }
  }

  return cloneSubjectsForClass(resolvedList, targetClass, y, sem);
};

export const saveStoredSubjectsForClass = (
  kelasName: string,
  subjects: Subject[],
  year?: string,
  semester?: string
) => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const targetClass = kelasName || 'Kelas 6A';
  const grade = getGradeNumberFromClass(targetClass);
  const defaultList = getSubjectBaseForGradeAndTerm(grade, targetClass, y, sem);
  const cleanedSubjects = normalizeSubjectsForGradeCurriculum(subjects, grade, defaultList);
  const allByClass = getStoredSubjectsByClass(y, sem);
  const siblings = getSiblingClassesForGrade(targetClass, allByClass);
  const storageKey = getSubjectsByClassStorageKey(y, sem);

  // Simpan CP, TP, dan KKTP yang sama ke seluruh rombel paralel pada jenjang yang sama (mis. 1A & 1B)
  siblings.forEach((sib) => {
    allByClass[sib] = cloneSubjectsForClass(cleanedSubjects, sib, y, sem);
  });

  safeSetLocalStorage(storageKey, JSON.stringify(allByClass));
  if (isDefaultInitialTerm(y, sem)) {
    safeSetLocalStorage(
      STORAGE_KEYS.SUBJECTS,
      JSON.stringify(cloneSubjectsForClass(cleanedSubjects, targetClass, y, sem))
    );
  }
  notifyStorageMutation(storageKey);
};

export const getStoredSubjects = (
  kelasName?: string,
  year?: string,
  semester?: string
): Subject[] => {
  if (kelasName) {
    return getStoredSubjectsForClass(kelasName, year, semester);
  }
  const activeClass = localStorage.getItem(STORAGE_KEYS.ACTIVE_CLASS) || 'Kelas 6A';
  return getStoredSubjectsForClass(activeClass, year, semester);
};

export const saveStoredSubjects = (
  subjects: Subject[],
  kelasName?: string,
  year?: string,
  semester?: string
) => {
  const targetClass = kelasName || localStorage.getItem(STORAGE_KEYS.ACTIVE_CLASS) || 'Kelas 6A';
  saveStoredSubjectsForClass(targetClass, subjects, year, semester);
};

export interface StoredEkskulEntry {
  id: string;
  nama: string;
  pembina: string;
  hari: string;
  waktu: string;
  anggotaIds?: string[];
}

export const DEFAULT_EKSKUL_SEED: StoredEkskulEntry[] = [
  { id: 'ek_1', nama: 'Pramuka', pembina: 'Kak Budi Santoso', hari: 'Jumat', waktu: '14:00 - 15:30', anggotaIds: [] },
  { id: 'ek_2', nama: 'Seni Tari Tradisional', pembina: 'Ibu Dewi Lestari', hari: 'Rabu', waktu: '15:00 - 16:30', anggotaIds: [] },
  { id: 'ek_3', nama: 'Pencak Silat', pembina: 'Pak Eko Prasetyo', hari: 'Sabtu', waktu: '08:00 - 10:00', anggotaIds: [] },
  { id: 'ek_4', nama: 'Tahfidz & Tilawah Quran', pembina: 'Ustadz Ahmad', hari: 'Selasa', waktu: '14:00 - 15:00', anggotaIds: [] },
  { id: 'ek_5', nama: 'Futsal & Olahraga', pembina: 'Pak Rian Hidayat', hari: 'Kamis', waktu: '15:00 - 16:30', anggotaIds: [] },
];

export const getEkskulStorageKeyForTerm = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  if (isDefaultInitialTerm(y, sem)) {
    return 'sekolahku_ekskul_list';
  }
  return `sekolahku_ekskul_list__${makeTermSegment(y, sem)}`;
};

export const getStoredEkskulListForTerm = (
  year?: string,
  semester?: string
): StoredEkskulEntry[] => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getEkskulStorageKeyForTerm(y, sem);
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    // ignore parse error
  }
  if (isDefaultInitialTerm(y, sem)) {
    return DEFAULT_EKSKUL_SEED;
  }
  return [];
};

export const saveStoredEkskulListForTerm = (
  list: StoredEkskulEntry[],
  year?: string,
  semester?: string
) => {
  const key = getEkskulStorageKeyForTerm(year, semester);
  safeSetLocalStorage(key, JSON.stringify(Array.isArray(list) ? list : []));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-ekskul-list-updated'));
  }
  notifyStorageMutation(key);
};

export const getStoredKaldik = (): KaldikDay[] => {
  const data = getMigratedLocalStorageItem(STORAGE_KEYS.KALDIK);
  if (!data) return DEFAULT_KALDIK_HOLIDAYS;
  try {
    return JSON.parse(data);
  } catch {
    return DEFAULT_KALDIK_HOLIDAYS;
  }
};

export const saveStoredKaldik = (days: KaldikDay[]) => {
  safeSetLocalStorage(STORAGE_KEYS.KALDIK, JSON.stringify(days));
};

export interface AttendanceRecordItem {
  id: string; // date_studentId
  studentId: string;
  date: string;
  status: 'H' | 'S' | 'I' | 'A';
  time: string;
  updatedAt?: string;
}

export const getStoredAttendance = (): Record<string, AttendanceRecordItem> => {
  return getHeavyCollection<Record<string, AttendanceRecordItem>>(
    STORAGE_KEYS.ATTENDANCE,
    {},
    {}
  );
};

export const saveStoredAttendance = (records: Record<string, AttendanceRecordItem>) => {
  saveHeavyCollection(STORAGE_KEYS.ATTENDANCE, records);
};

// Assessment counts map: key is `${year}_${semester}_${kelas}_${subjectId}`, value is number of AS (default 4)
export const getAssessmentCount = (key: string): number => {
  const data = getMigratedLocalStorageItem(STORAGE_KEYS.AS_COUNT);
  if (!data) return 4;
  try {
    const parsed = JSON.parse(data);
    return parsed[key] || 4;
  } catch {
    return 4;
  }
};

export const setAssessmentCount = (key: string, count: number) => {
  const data = getMigratedLocalStorageItem(STORAGE_KEYS.AS_COUNT);
  let parsed: Record<string, number> = {};
  if (data) {
    try {
      parsed = JSON.parse(data);
    } catch {
      parsed = {};
    }
  }
  parsed[key] = Math.max(1, count);
  safeSetLocalStorage(STORAGE_KEYS.AS_COUNT, JSON.stringify(parsed));
  notifyStorageMutation(STORAGE_KEYS.AS_COUNT);
};

// Assessment data: key is `${year}_${semester}_${kelas}_${subjectId}`
export const getStoredAssessments = (key: string): AssessmentData => {
  const data = getMigratedLocalStorageItem(`${STORAGE_KEYS.ASSESSMENTS}_${key}`, [
    `sekolahku_assessments_data_${key}`,
  ]);
  if (!data) {
    return {};
  }
  try {
    return JSON.parse(data);
  } catch {
    return {};
  }
};

export const saveStoredAssessments = (key: string, data: AssessmentData) => {
  const storageKey = `${STORAGE_KEYS.ASSESSMENTS}_${key}`;
  safeSetLocalStorage(storageKey, JSON.stringify(data));
  notifyStorageMutation(storageKey);
};

// Report notes per student
export const getStoredReportNotes = (): Record<string, StudentReportNotes> => {
  const data = getMigratedLocalStorageItem(STORAGE_KEYS.NOTES);
  if (!data) {
    return {};
  }
  try {
    return JSON.parse(data);
  } catch {
    return {};
  }
};

export const saveStoredReportNotes = (notes: Record<string, StudentReportNotes>) => {
  safeSetLocalStorage(STORAGE_KEYS.NOTES, JSON.stringify(notes));
  notifyStorageMutation(STORAGE_KEYS.NOTES);
};

export const getStoredReportNotesForTerm = (
  year: string = '2026/2027',
  semester: string = 'Semester 1'
): Record<string, StudentReportNotes> => {
  const termKey = `${STORAGE_KEYS.NOTES}_${year}_${semester}`;
  const termRaw = getMigratedLocalStorageItem(termKey, [
    `sekolahku_report_notes_${year}_${semester}`,
  ]);
  if (termRaw) {
    try {
      return JSON.parse(termRaw);
    } catch {
      return {};
    }
  }
  if (year === '2026/2027' && isSemesterOneLabel(semester)) {
    return getStoredReportNotes();
  }
  return {};
};

export const saveStoredReportNotesForTerm = (
  year: string,
  semester: string,
  notes: Record<string, StudentReportNotes>
) => {
  const termKey = `${STORAGE_KEYS.NOTES}_${year}_${semester}`;
  safeSetLocalStorage(termKey, JSON.stringify(notes));
  notifyStorageMutation(termKey);
  if (year === '2026/2027' && isSemesterOneLabel(semester)) {
    saveStoredReportNotes(notes);
  }
};

export const getStoredCBTExams = (): CBTExam[] => {
  const filters = getActiveFilters();
  const fallback = () =>
    isDefaultInitialTerm(filters.year, filters.semester) ? [DEFAULT_CBT_EXAM] : [];
  return getHeavyCollection<CBTExam[]>(STORAGE_KEYS.CBT_EXAMS, fallback, []);
};

export const saveStoredCBTExams = (exams: CBTExam[]): boolean => {
  const ok = saveHeavyCollection(STORAGE_KEYS.CBT_EXAMS, exams);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
    if (!suppressStorageMutationHook) {
      window.dispatchEvent(new Event('sekolahku-local-exam-mutation'));
    }
  }
  notifyStorageMutation(STORAGE_KEYS.CBT_EXAMS);
  return ok;
};

const getCBTActivePackagesStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  return isDefaultInitialTerm(y, sem)
    ? STORAGE_KEYS.CBT_ACTIVE_PACKAGES
    : `${STORAGE_KEYS.CBT_ACTIVE_PACKAGES}__${makeTermSegment(y, sem)}`;
};

export const getStoredCBTActivePackages = (
  year?: string,
  semester?: string
): Record<string, boolean> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getCBTActivePackagesStorageKey(y, sem);
  const data = isDefaultInitialTerm(y, sem)
    ? getMigratedLocalStorageItem(key)
    : localStorage.getItem(key);
  if (!data) return {};
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredCBTActivePackages = (
  activeMap: Record<string, boolean>,
  year?: string,
  semester?: string
) => {
  const key = getCBTActivePackagesStorageKey(year, semester);
  safeSetLocalStorage(key, JSON.stringify(activeMap));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
  }
  notifyStorageMutation(key);
};

const getCBTDurationsStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  return isDefaultInitialTerm(y, sem)
    ? STORAGE_KEYS.CBT_DURATIONS
    : `${STORAGE_KEYS.CBT_DURATIONS}__${makeTermSegment(y, sem)}`;
};

export const getStoredCBTDurations = (
  year?: string,
  semester?: string
): Record<string, number> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getCBTDurationsStorageKey(y, sem);
  const data = isDefaultInitialTerm(y, sem)
    ? getMigratedLocalStorageItem(key)
    : localStorage.getItem(key);
  if (!data) return {};
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredCBTDurations = (
  durations: Record<string, number>,
  year?: string,
  semester?: string
) => {
  const key = getCBTDurationsStorageKey(year, semester);
  safeSetLocalStorage(key, JSON.stringify(durations));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-cbt-durations-updated'));
    window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
  }
  notifyStorageMutation(key);
};

export const getCBTDurationKey = (paket: string, mapel?: string | null): string => {
  return mapel && mapel !== 'all' ? `${paket}__${mapel}` : `${paket}__ALL`;
};

export const getCBTDurationMinutes = (
  durations: Record<string, number>,
  options: { examId?: string; paket?: string; mapel?: string | null; fallback?: number }
): number => {
  const { examId, paket, mapel, fallback } = options;
  if (examId && typeof durations[examId] === 'number' && durations[examId] > 0) {
    return durations[examId];
  }
  if (paket && mapel && mapel !== 'all') {
    const exact = durations[`${paket}__${mapel}`];
    if (typeof exact === 'number' && exact > 0) return exact;
  }
  if (paket) {
    const pkgAll = durations[`${paket}__ALL`];
    if (typeof pkgAll === 'number' && pkgAll > 0) return pkgAll;
  }
  if (typeof fallback === 'number' && fallback > 0) return fallback;
  return 60;
};

export const isTkaResultEntry = (res?: Partial<CBTExamResult> | null): boolean => {
  if (!res) return false;
  if (res.category === 'tka') return true;
  if (res.category === 'cbt') return false;
  return String(res.examId || '').toLowerCase().startsWith('tka_');
};

const toSlugToken = (val?: string): string =>
  String(val || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

const hasSlugToken = (haystackSlug: string, needleSlug: string): boolean => {
  if (!haystackSlug || !needleSlug) return false;
  return (
    haystackSlug === needleSlug ||
    haystackSlug.startsWith(`${needleSlug}_`) ||
    haystackSlug.endsWith(`_${needleSlug}`) ||
    haystackSlug.includes(`_${needleSlug}_`)
  );
};

export const doesExamResultMatchTarget = (
  res: CBTExamResult,
  targetPaket: string,
  targetMapel?: string
): boolean => {
  if (targetMapel && targetMapel !== 'all') {
    const mTarget = targetMapel.trim().toLowerCase();
    const resMapel = (res.mapel || '').trim().toLowerCase();
    const resJudul = (res.judul || '').trim().toLowerCase();
    const resExamSlug = toSlugToken(res.examId);
    const targetMapelSlug = toSlugToken(targetMapel);
    const mapelMatched =
      (resMapel && (resMapel === mTarget || resMapel.includes(mTarget) || mTarget.includes(resMapel))) ||
      (resJudul && resJudul.includes(mTarget)) ||
      hasSlugToken(resExamSlug, targetMapelSlug);
    if (!mapelMatched) return false;
  }

  if (!targetPaket || targetPaket === 'all') return true;

  const targetLower = targetPaket.trim().toLowerCase();
  const baseTarget = extractBaseTkaPaket(targetPaket).toLowerCase();
  const baseTargetSlug = toSlugToken(baseTarget);
  const fullTargetSlug = toSlugToken(targetPaket);

  const candidates = [res.paketName || '', res.judul || '']
    .map((s) => s.trim())
    .filter(Boolean);

  for (const cand of candidates) {
    const candLower = cand.toLowerCase();
    const candBase = extractBaseTkaPaket(cand).toLowerCase();
    if (
      candLower === targetLower ||
      candLower === baseTarget ||
      candBase === baseTarget ||
      candLower.startsWith(`${baseTarget} -`) ||
      candLower.startsWith(`${targetLower} -`)
    ) {
      return true;
    }
    const candSlug = toSlugToken(cand);
    if (hasSlugToken(candSlug, baseTargetSlug) || hasSlugToken(candSlug, fullTargetSlug)) {
      return true;
    }
  }

  const examSlug = toSlugToken(res.examId);
  if (hasSlugToken(examSlug, baseTargetSlug) || hasSlugToken(examSlug, fullTargetSlug)) {
    return true;
  }

  // Fallback untuk alias ASAS / ASTS (mis. "Asesmen Sumatif Akhir Semester (ASAS)" vs "ASAS ...")
  if (targetLower.includes('asas') && (toSlugToken(res.paketName).includes('asas') || toSlugToken(res.judul).includes('asas') || hasSlugToken(examSlug, 'asas'))) {
    return true;
  }
  if (targetLower.includes('asts') && (toSlugToken(res.paketName).includes('asts') || toSlugToken(res.judul).includes('asts') || hasSlugToken(examSlug, 'asts'))) {
    return true;
  }

  return false;
};

export const getStoredExamResultsResetMeta = (): ExamResultsResetMeta => {
  try {
    const raw = getMigratedLocalStorageItem(STORAGE_KEYS.EXAM_RESET_META);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredExamResultsResetMeta = (meta: ExamResultsResetMeta) => {
  safeSetLocalStorage(STORAGE_KEYS.EXAM_RESET_META, JSON.stringify(meta || {}));
  notifyStorageMutation(STORAGE_KEYS.EXAM_RESET_META);
};

export const getCbtResultDeleteKey = (
  res: Partial<Pick<CBTExamResult, 'examId' | 'studentId' | 'recordedAt' | 'tanggal' | 'waktuSelesai'>>
): string => {
  return `${res.examId || ''}__${res.studentId || ''}__${res.recordedAt || `${res.tanggal || ''}_${res.waktuSelesai || ''}`}`;
};

const MAX_DELETION_LOG_ENTRIES = 160;
const MAX_DELETION_LOG_CHARS = 220_000;

const getActiveActorNameForLog = (): string => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ACTIVE_USER);
    if (!raw) return 'Admin/Guru';
    const parsed = JSON.parse(raw);
    return String(parsed?.name || parsed?.username || 'Admin/Guru');
  } catch {
    return 'Admin/Guru';
  }
};

const trimSnapshotAnswersForLog = (answers?: Record<string, any>): Record<string, any> => {
  if (!answers || typeof answers !== 'object') return {};
  const out: Record<string, any> = {};
  Object.entries(answers).forEach(([k, v]) => {
    if (v === undefined) return;
    if (typeof v === 'string' && v.length > 500) {
      out[k] = v.slice(0, 500);
    } else {
      out[k] = v;
    }
  });
  return out;
};

const makeLeanTkaSnapshot = (sub: TKASubmissionItem): Record<string, any> => ({
  ...sub,
  fotoUrl: sanitizeSubmissionFotoUrl(sub.fotoUrl),
  answers: trimSnapshotAnswersForLog(sub.answers),
});

const makeLeanCbtSnapshot = (res: CBTExamResult): CBTExamResult => ({
  ...res,
  jawabanSiswa: trimSnapshotAnswersForLog(res.jawabanSiswa),
});

export const getStoredExamDeletionLog = (): ExamDeletionLogEntry[] => {
  try {
    const raw = getMigratedLocalStorageItem(STORAGE_KEYS.EXAM_DELETION_LOG);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveStoredExamDeletionLog = (entries: ExamDeletionLogEntry[]): void => {
  const sorted = (Array.isArray(entries) ? entries : [])
    .slice()
    .sort((a, b) => Number(b.deletedAt || 0) - Number(a.deletedAt || 0))
    .slice(0, MAX_DELETION_LOG_ENTRIES);

  let trimmed = sorted;
  try {
    let serialized = JSON.stringify(trimmed);
    while (serialized.length > MAX_DELETION_LOG_CHARS && trimmed.length > 10) {
      trimmed = trimmed.slice(0, Math.max(10, Math.floor(trimmed.length * 0.8)));
      serialized = JSON.stringify(trimmed);
    }
    safeSetLocalStorage(STORAGE_KEYS.EXAM_DELETION_LOG, serialized);
  } catch {
    safeSetLocalStorage(STORAGE_KEYS.EXAM_DELETION_LOG, JSON.stringify(trimmed.slice(0, 40)));
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-deletion-log-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.EXAM_DELETION_LOG);
};

export const mergeExamDeletionLogArrays = (
  localList: ExamDeletionLogEntry[],
  incomingList: ExamDeletionLogEntry[]
): ExamDeletionLogEntry[] => {
  const map = new Map<string, ExamDeletionLogEntry>();
  [...(Array.isArray(localList) ? localList : []), ...(Array.isArray(incomingList) ? incomingList : [])].forEach(
    (entry) => {
      if (!entry || !entry.logId) return;
      const prev = map.get(entry.logId);
      if (!prev) {
        map.set(entry.logId, entry);
      } else {
        const prevRestored = Number(prev.restoredAt || 0);
        const curRestored = Number(entry.restoredAt || 0);
        map.set(entry.logId, {
          ...prev,
          ...entry,
          snapshotTkaSubmission: entry.snapshotTkaSubmission || prev.snapshotTkaSubmission,
          snapshotTkaResults: entry.snapshotTkaResults || prev.snapshotTkaResults,
          snapshotCbtResult: entry.snapshotCbtResult || prev.snapshotCbtResult,
          restoredAt: curRestored >= prevRestored ? entry.restoredAt : prev.restoredAt,
          restoredBy: curRestored >= prevRestored ? entry.restoredBy : prev.restoredBy,
        });
      }
    }
  );
  return Array.from(map.values())
    .sort((a, b) => Number(b.deletedAt || 0) - Number(a.deletedAt || 0))
    .slice(0, MAX_DELETION_LOG_ENTRIES);
};

export const appendExamDeletionLogEntries = (newEntries: ExamDeletionLogEntry[]): void => {
  if (!Array.isArray(newEntries) || newEntries.length === 0) return;
  const merged = mergeExamDeletionLogArrays(getStoredExamDeletionLog(), newEntries);
  saveStoredExamDeletionLog(merged);
};

export const markExamDeletionLogRestored = (
  matcher: (entry: ExamDeletionLogEntry) => boolean,
  restoredBy: string = getActiveActorNameForLog()
): ExamDeletionLogEntry[] => {
  const now = Date.now();
  const next = getStoredExamDeletionLog().map((entry) =>
    matcher(entry)
      ? {
          ...entry,
          restoredAt: now,
          restoredBy,
        }
      : entry
  );
  saveStoredExamDeletionLog(next);
  return next;
};

export const clearDeletionResetSuppressions = (params: {
  tkaIds?: string[];
  cbtKeys?: string[];
  studentId?: string;
}): ExamResultsResetMeta => {
  const prev = getStoredExamResultsResetMeta();
  const next: ExamResultsResetMeta = { ...prev };

  if (next.deletedTkaIds) {
    const nextTka = { ...next.deletedTkaIds };
    (params.tkaIds || []).forEach((id) => {
      if (id) delete nextTka[id];
    });
    if (params.studentId) {
      const cleanStudent = params.studentId.trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
      Object.keys(nextTka).forEach((k) => {
        if (k.startsWith(`sub_${cleanStudent}_`) || k.includes(`_${params.studentId}_`)) {
          delete nextTka[k];
        }
      });
    }
    if (Object.keys(nextTka).length > 0) {
      next.deletedTkaIds = nextTka;
    } else {
      delete next.deletedTkaIds;
    }
  }

  if (next.deletedCbtKeys) {
    const nextCbt = { ...next.deletedCbtKeys };
    (params.cbtKeys || []).forEach((key) => {
      if (key) delete nextCbt[key];
    });
    if (params.studentId) {
      const token = `__${params.studentId}__`;
      Object.keys(nextCbt).forEach((k) => {
        if (k.includes(token)) {
          delete nextCbt[k];
        }
      });
    }
    if (Object.keys(nextCbt).length > 0) {
      next.deletedCbtKeys = nextCbt;
    } else {
      delete next.deletedCbtKeys;
    }
  }

  saveStoredExamResultsResetMeta(next);
  return next;
};

export const restoreSingleTkaSubmissionToStorage = (
  sub: TKASubmissionItem,
  extraTkaResults?: CBTExamResult[]
): TKASubmissionItem => {
  const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
  const restoredItem: TKASubmissionItem = {
    ...sub,
    paket: basePaket,
    paketDasar: basePaket,
    fotoUrl: sanitizeSubmissionFotoUrl(sub.fotoUrl),
    updatedAt: new Date().toISOString(),
  };

  clearDeletionResetSuppressions({
    tkaIds: [restoredItem.id],
    studentId: restoredItem.studentId,
  });

  const existingSubs = getStoredTKASubmissions();
  const filteredSubs = existingSubs.filter((item) => {
    if (item.id === restoredItem.id) return false;
    const itemBase = item.paketDasar || extractBaseTkaPaket(item.paket);
    if (item.studentId === restoredItem.studentId && itemBase === basePaket) return false;
    return true;
  });
  saveStoredTKASubmissions([restoredItem, ...filteredSubs]);

  if (Array.isArray(extraTkaResults) && extraTkaResults.length > 0) {
    const now = Date.now();
    const bumped = extraTkaResults.map((r) => ({
      ...r,
      recordedAt: Math.max(Number(r.recordedAt || 0), now),
    }));
    const existingRes = getStoredTKAResults();
    const sig = (r: CBTExamResult) =>
      `${r.examId || ''}__${r.studentId || ''}__${r.mapel || ''}__${r.paketName || ''}`;
    const incomingSigs = new Set(bumped.map(sig));
    const keptRes = existingRes.filter((r) => !incomingSigs.has(sig(r)));
    saveStoredTKAResults([...bumped, ...keptRes]);
  }

  return restoredItem;
};

export const restoreSingleCbtResultToStorage = (res: CBTExamResult): CBTExamResult => {
  const oldDeleteKey = getCbtResultDeleteKey(res);
  clearDeletionResetSuppressions({
    cbtKeys: [oldDeleteKey],
    studentId: res.studentId,
  });

  const now = Date.now();
  const restored: CBTExamResult = {
    ...res,
    recordedAt: Math.max(Number(res.recordedAt || 0), now),
  };

  const existing = getStoredCBTResults();
  const isSameRecord = (item: CBTExamResult) =>
    !isTkaResultEntry(item) &&
    item.studentId === restored.studentId &&
    item.examId === restored.examId &&
    (item.mapel || '') === (restored.mapel || '') &&
    (item.tanggal || '') === (restored.tanggal || '') &&
    (item.waktuSelesai || '') === (restored.waktuSelesai || '');

  const kept = existing.filter((item) => !isSameRecord(item));
  saveStoredCBTResults([restored, ...kept]);
  return restored;
};

export const mergeExamResultsResetMeta = (
  a?: ExamResultsResetMeta,
  b?: ExamResultsResetMeta
): ExamResultsResetMeta => {
  const merged: ExamResultsResetMeta = {};
  const cbtTs = Math.max(Number(a?.cbtClearedAt || 0), Number(b?.cbtClearedAt || 0));
  if (cbtTs > 0) merged.cbtClearedAt = cbtTs;
  const tkaTs = Math.max(Number(a?.tkaClearedAt || 0), Number(b?.tkaClearedAt || 0));
  if (tkaTs > 0) merged.tkaClearedAt = tkaTs;

  const mergeTimestampMap = (
    mapA?: Record<string, number>,
    mapB?: Record<string, number>
  ): Record<string, number> | undefined => {
    const out: Record<string, number> = {};
    [mapA, mapB].forEach((src) => {
      if (!src || typeof src !== 'object') return;
      Object.entries(src).forEach(([k, v]) => {
        const ts = Number(v || 0);
        if (ts > 0) {
          out[k] = Math.max(out[k] || 0, ts);
        }
      });
    });
    return Object.keys(out).length > 0 ? out : undefined;
  };

  const paketMap = mergeTimestampMap(a?.paketClearedAt, b?.paketClearedAt);
  if (paketMap) merged.paketClearedAt = paketMap;

  const deletedTkaMap = mergeTimestampMap(a?.deletedTkaIds, b?.deletedTkaIds);
  if (deletedTkaMap) merged.deletedTkaIds = deletedTkaMap;

  const deletedCbtMap = mergeTimestampMap(a?.deletedCbtKeys, b?.deletedCbtKeys);
  if (deletedCbtMap) merged.deletedCbtKeys = deletedCbtMap;

  return merged;
};

export const markExamResultsResetMeta = (update: {
  clearAllCbt?: boolean;
  clearAllTka?: boolean;
  paketKeys?: Array<{ category: 'cbt' | 'tka'; paket: string; mapel?: string }>;
  deletedTkaIds?: string[];
  deletedCbtKeys?: string[];
  timestamp?: number;
}): ExamResultsResetMeta => {
  const now = update.timestamp || Date.now();
  const prev = getStoredExamResultsResetMeta();
  const next: ExamResultsResetMeta = {
    ...prev,
    paketClearedAt: { ...(prev.paketClearedAt || {}) },
    deletedTkaIds: { ...(prev.deletedTkaIds || {}) },
    deletedCbtKeys: { ...(prev.deletedCbtKeys || {}) },
  };
  if (update.clearAllCbt) {
    next.cbtClearedAt = Math.max(Number(next.cbtClearedAt || 0), now);
  }
  if (update.clearAllTka) {
    next.tkaClearedAt = Math.max(Number(next.tkaClearedAt || 0), now);
  }
  if (update.paketKeys && update.paketKeys.length > 0) {
    update.paketKeys.forEach(({ category, paket, mapel }) => {
      const base = extractBaseTkaPaket(paket);
      const key = `${category}::${base}::${mapel && mapel !== 'all' ? mapel : 'ALL'}`;
      next.paketClearedAt![key] = Math.max(Number(next.paketClearedAt![key] || 0), now);
    });
  }
  if (update.deletedTkaIds && update.deletedTkaIds.length > 0) {
    update.deletedTkaIds.forEach((id) => {
      if (id) {
        next.deletedTkaIds![id] = Math.max(Number(next.deletedTkaIds![id] || 0), now);
      }
    });
  }
  if (update.deletedCbtKeys && update.deletedCbtKeys.length > 0) {
    update.deletedCbtKeys.forEach((key) => {
      if (key) {
        next.deletedCbtKeys![key] = Math.max(Number(next.deletedCbtKeys![key] || 0), now);
      }
    });
  }
  if (Object.keys(next.paketClearedAt || {}).length === 0) {
    delete next.paketClearedAt;
  }
  if (Object.keys(next.deletedTkaIds || {}).length === 0) {
    delete next.deletedTkaIds;
  }
  if (Object.keys(next.deletedCbtKeys || {}).length === 0) {
    delete next.deletedCbtKeys;
  }
  saveStoredExamResultsResetMeta(next);
  return next;
};

export const clearTkaResetMetaFromStorage = (): ExamResultsResetMeta => {
  const prev = getStoredExamResultsResetMeta();
  const next: ExamResultsResetMeta = { ...prev };
  delete next.tkaClearedAt;
  delete next.deletedTkaIds;
  if (next.paketClearedAt) {
    const kept: Record<string, number> = {};
    Object.entries(next.paketClearedAt).forEach(([k, v]) => {
      if (!k.startsWith('tka::')) {
        kept[k] = v;
      }
    });
    if (Object.keys(kept).length > 0) {
      next.paketClearedAt = kept;
    } else {
      delete next.paketClearedAt;
    }
  }
  saveStoredExamResultsResetMeta(next);
  return next;
};

export const filterExamResultsByResetMeta = (
  results: CBTExamResult[],
  categoryHint?: 'cbt' | 'tka',
  metaOverride?: ExamResultsResetMeta
): CBTExamResult[] => {
  const list = Array.isArray(results) ? results : [];
  const meta = metaOverride || getStoredExamResultsResetMeta();
  const cbtClearedAt = Number(meta.cbtClearedAt || 0);
  const tkaClearedAt = Number(meta.tkaClearedAt || 0);
  const paketEntries = Object.entries(meta.paketClearedAt || {});
  const deletedCbtKeys = meta.deletedCbtKeys || {};

  if (
    !cbtClearedAt &&
    !tkaClearedAt &&
    paketEntries.length === 0 &&
    Object.keys(deletedCbtKeys).length === 0
  ) {
    return list;
  }

  return list.filter((res) => {
    if (!res || typeof res !== 'object') return false;
    const isTka = categoryHint === 'tka' || isTkaResultEntry(res);
    const ts =
      typeof res.recordedAt === 'number' && Number.isFinite(res.recordedAt) ? res.recordedAt : 0;

    if (isTka && tkaClearedAt > 0 && ts <= tkaClearedAt) {
      return false;
    }
    if (!isTka && cbtClearedAt > 0 && ts <= cbtClearedAt) {
      return false;
    }

    if (!isTka) {
      const delKey = getCbtResultDeleteKey(res);
      const deletedTs = Number(deletedCbtKeys[delKey] || 0);
      if (deletedTs > 0 && ts <= deletedTs) {
        return false;
      }
    }

    for (const [key, clearedTs] of paketEntries) {
      const clearTime = Number(clearedTs || 0);
      if (clearTime <= 0 || ts > clearTime) continue;
      const parts = key.split('::');
      const cat = parts[0] as 'cbt' | 'tka';
      const pkt = parts[1] || '';
      const mapelPart = parts[2] && parts[2] !== 'ALL' ? parts[2] : undefined;
      if ((cat === 'tka') !== isTka) continue;
      if (doesExamResultMatchTarget(res, pkt, mapelPart)) {
        return false;
      }
    }

    return true;
  });
};

export const getStoredCBTResults = (): CBTExamResult[] => {
  const list = getHeavyCollection<CBTExamResult[]>(STORAGE_KEYS.CBT_RESULTS, [], []);
  return filterExamResultsByResetMeta(Array.isArray(list) ? list : []);
};

export const saveStoredCBTResults = (results: CBTExamResult[]) => {
  saveHeavyCollection(STORAGE_KEYS.CBT_RESULTS, Array.isArray(results) ? results : []);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
    window.dispatchEvent(new Event('sekolahku-cbt-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.CBT_RESULTS);
};

const getTKACpTpStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  return isDefaultInitialTerm(y, sem)
    ? STORAGE_KEYS.TKA_CP_TP
    : `${STORAGE_KEYS.TKA_CP_TP}__${makeTermSegment(y, sem)}`;
};

export const getStoredTKACpTp = (year?: string, semester?: string): TKACpTp[] => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getTKACpTpStorageKey(y, sem);
  const isDefaultTerm = isDefaultInitialTerm(y, sem);
  const data = isDefaultTerm ? getMigratedLocalStorageItem(key) : localStorage.getItem(key);
  if (!data) return isDefaultTerm ? DEFAULT_TKA_CP_TP : [];
  try {
    const parsed: TKACpTp[] = JSON.parse(data);
    if (Array.isArray(parsed)) {
      if (parsed.length === 0) return isDefaultTerm ? DEFAULT_TKA_CP_TP : [];
      let mutated = false;
      const sanitized = parsed.map((cp) => {
        let kode = cp.kodeCp || '';
        if (kode.toUpperCase().startsWith('CP') || kode.includes('CP') || !kode.startsWith('KOM-')) {
          kode = kode.replace(/^CP[-_]?/i, 'KOM-');
          if (!kode.startsWith('KOM-')) {
            kode = 'KOM-' + kode.replace(/^KOM[-_]?/i, '');
          }
          mutated = true;
        }
        return {
          ...cp,
          kodeCp: kode,
          tpList: (cp.tpList || []).map((tp) => {
            let tpKode = tp.kodeTp || '';
            if (tpKode.toUpperCase().startsWith('TP') || tpKode.includes('TP') || !tpKode.startsWith('SK-')) {
              tpKode = tpKode.replace(/^TP[-_]?/i, 'SK-');
              if (!tpKode.startsWith('SK-')) {
                tpKode = 'SK-' + tpKode.replace(/^SK[-_]?/i, '');
              }
              mutated = true;
            }
            return { ...tp, kodeTp: tpKode };
          }),
        };
      });
      const hasKka = sanitized.some(
        (c) => (c.mapel || '').toLowerCase().includes('koding') || (c.kodeCp || '').includes('KKA')
      );
      let result = sanitized;
      if (isDefaultTerm && !hasKka) {
        const kkaCp = DEFAULT_TKA_CP_TP.find((c) => c.id === 'cp_tka_05');
        if (kkaCp) {
          result = [...sanitized, kkaCp];
          mutated = true;
        }
      }
      if (mutated) {
        safeSetLocalStorage(key, JSON.stringify(result));
      }
      return result;
    }
    return isDefaultTerm ? DEFAULT_TKA_CP_TP : [];
  } catch {
    return isDefaultTerm ? DEFAULT_TKA_CP_TP : [];
  }
};

export const saveStoredTKACpTp = (
  cpList: TKACpTp[],
  year?: string,
  semester?: string
) => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getTKACpTpStorageKey(y, sem);
  const stamped = (Array.isArray(cpList) ? cpList : []).map((cp) => ({
    ...cp,
    tahunPelajaran: cp.tahunPelajaran || y,
    semester: cp.semester || sem,
  }));
  safeSetLocalStorage(key, JSON.stringify(stamped));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-tka-cptp-updated'));
  }
  notifyStorageMutation(key);
};

export const getStoredTKAQuestions = (): TKAQuestion[] => {
  const filters = getActiveFilters();
  const fallback = () =>
    isDefaultInitialTerm(filters.year, filters.semester) ? DEFAULT_TKA_QUESTIONS : [];
  return getHeavyCollection<TKAQuestion[]>(STORAGE_KEYS.TKA_QUESTIONS, fallback, []);
};

export const saveStoredTKAQuestions = (questions: TKAQuestion[]): boolean => {
  const ok = saveHeavyCollection(STORAGE_KEYS.TKA_QUESTIONS, questions);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
    if (!suppressStorageMutationHook) {
      window.dispatchEvent(new Event('sekolahku-local-exam-mutation'));
    }
  }
  notifyStorageMutation(STORAGE_KEYS.TKA_QUESTIONS);
  return ok;
};

const getTKADurationsStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  return isDefaultInitialTerm(y, sem)
    ? STORAGE_KEYS.TKA_DURATIONS
    : `${STORAGE_KEYS.TKA_DURATIONS}__${makeTermSegment(y, sem)}`;
};

export const getStoredTKADurations = (
  year?: string,
  semester?: string
): Record<string, number> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getTKADurationsStorageKey(y, sem);
  const data = isDefaultInitialTerm(y, sem)
    ? getMigratedLocalStorageItem(key)
    : localStorage.getItem(key);
  if (!data) return {};
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredTKADurations = (
  durations: Record<string, number>,
  year?: string,
  semester?: string
) => {
  const key = getTKADurationsStorageKey(year, semester);
  safeSetLocalStorage(key, JSON.stringify(durations));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-tka-durations-updated'));
  }
  notifyStorageMutation(key);
};

export const getTKADurationKey = (jenisTka: string, mapel?: string | null): string => {
  return mapel && mapel !== 'all' ? `${jenisTka}__${mapel}` : `${jenisTka}__ALL`;
};

export const getTKADurationMinutes = (
  durations: Record<string, number>,
  jenisTka: string,
  mapel?: string | null
): number => {
  if (mapel && mapel !== 'all') {
    const exact = durations[`${jenisTka}__${mapel}`];
    if (typeof exact === 'number' && exact > 0) return exact;
  }
  const pkgAll = durations[`${jenisTka}__ALL`];
  if (typeof pkgAll === 'number' && pkgAll > 0) return pkgAll;
  if (!mapel || mapel === 'all') {
    const matchingValues = Object.entries(durations)
      .filter(([k, v]) => k.startsWith(`${jenisTka}__`) && typeof v === 'number' && v > 0)
      .map(([, v]) => v);
    if (matchingValues.length === 1) {
      return matchingValues[0];
    }
  }
  return 60;
};

const getTKAActivePackagesStorageKey = (year?: string, semester?: string): string => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  return isDefaultInitialTerm(y, sem)
    ? STORAGE_KEYS.TKA_ACTIVE_PACKAGES
    : `${STORAGE_KEYS.TKA_ACTIVE_PACKAGES}__${makeTermSegment(y, sem)}`;
};

export const getStoredTKAActivePackages = (
  year?: string,
  semester?: string
): Record<string, boolean> => {
  const filters = getActiveFilters();
  const y = year || filters.year;
  const sem = normalizeSemesterLabel(semester || filters.semester);
  const key = getTKAActivePackagesStorageKey(y, sem);
  const data = isDefaultInitialTerm(y, sem)
    ? getMigratedLocalStorageItem(key)
    : localStorage.getItem(key);
  if (!data) return {};
  try {
    const parsed = JSON.parse(data);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export const saveStoredTKAActivePackages = (
  activeMap: Record<string, boolean>,
  year?: string,
  semester?: string
) => {
  const key = getTKAActivePackagesStorageKey(year, semester);
  safeSetLocalStorage(key, JSON.stringify(activeMap));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-tka-active-updated'));
  }
  notifyStorageMutation(key);
};

export const isTKAPackageActive = (
  activeMap: Record<string, boolean>,
  jenisTka: string,
  mapel?: string | null
): boolean => {
  if (mapel && mapel !== 'all') {
    const exact = activeMap[`${jenisTka}__${mapel}`];
    if (typeof exact === 'boolean') return exact;
  }
  const pkgAll = activeMap[`${jenisTka}__ALL`];
  if (typeof pkgAll === 'boolean') return pkgAll;
  return false;
};

export const getStoredTKAResults = (): CBTExamResult[] => {
  const list = getHeavyCollection<CBTExamResult[]>(STORAGE_KEYS.TKA_RESULTS, [], []);
  return filterExamResultsByResetMeta(Array.isArray(list) ? list : [], 'tka');
};

export const saveStoredTKAResults = (results: CBTExamResult[]) => {
  saveHeavyCollection(STORAGE_KEYS.TKA_RESULTS, Array.isArray(results) ? results : []);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.TKA_RESULTS);
};

export type TKAMapelScoreKey =
  | 'Bahasa Indonesia'
  | 'Matematika'
  | 'IPAS'
  | 'Bahasa Inggris'
  | 'Koding dan Kecerdasan Artifisial (KKA)';

export const normalizeTkaMapelKey = (mapel: string): TKAMapelScoreKey => {
  const m = (mapel || '').toLowerCase();
  if (m.includes('ipas') || m.includes('alam dan sosial')) return 'IPAS';
  if (m.includes('koding') || m.includes('kka') || m.includes('artifisial')) {
    return 'Koding dan Kecerdasan Artifisial (KKA)';
  }
  if (m.includes('matematika')) return 'Matematika';
  if (m.includes('inggris')) return 'Bahasa Inggris';
  return 'Bahasa Indonesia';
};

export const extractBaseTkaPaket = (paket: string): string => {
  return (paket || '').replace(/\s*\([^)]*\)\s*$/, '').trim() || 'Simulasi 1';
};

export interface TKASubmissionItem {
  id: string;
  studentId: string;
  studentName: string;
  nisn: string;
  kelas: string;
  fotoUrl: string;
  paket: string;
  paketDasar?: string;
  completedMapels?: string[];
  answers: Record<string, any>;
  scoresPerMapel: {
    'Bahasa Indonesia': number;
    'Matematika': number;
    'IPAS': number;
    'Bahasa Inggris': number;
    'Koding dan Kecerdasan Artifisial (KKA)'?: number;
  };
  skorTotal: number;
  predikat: 'A' | 'B' | 'C' | 'D';
  status: 'Tuntas' | 'Remedial';
  tanggalUjian: string;
  durasiPengerjaan?: string;
  durasiDetik?: number;
  benarHots?: number;
  totalHots?: number;
  jenjang?: string;
  statusPengerjaan?: 'sedang_mengerjakan' | 'selesai';
  tahunPelajaran?: string;
  semester?: string;
  updatedAt?: string;
  sumberNilai?: 'UJIAN_TKA' | 'INPUT_MANUAL';
  isLocked?: boolean;
  isScoreLocked?: boolean;
  isCompleted?: boolean;
  hasAttempted?: boolean;
  waktuTerkunci?: string;
  unlockedAndRecalculatedBy?: string;
  unlockedAt?: string;
  recalculatedAt?: string;
  lockedMapels?: Record<
    string,
    {
      score: number;
      waktuTerkunci: string;
      sumberNilai: 'UJIAN_TKA';
    }
  >;
}

export const sanitizeTkaSubmissionsList = (
  submissions: TKASubmissionItem[]
): TKASubmissionItem[] => {
  return (Array.isArray(submissions) ? submissions : []).map((sub) => ({
    ...sub,
    fotoUrl: sanitizeSubmissionFotoUrl(sub.fotoUrl),
  }));
};

export const getStoredTKASubmissions = (): TKASubmissionItem[] => {
  const list = getHeavyCollection<TKASubmissionItem[]>(STORAGE_KEYS.TKA_SUBMISSIONS, [], []);
  return Array.isArray(list) ? list : [];
};

export const saveStoredTKASubmissions = (submissions: TKASubmissionItem[]) => {
  saveHeavyCollection(STORAGE_KEYS.TKA_SUBMISSIONS, sanitizeTkaSubmissionsList(submissions));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.TKA_SUBMISSIONS);
};

export const clearStoredTKASubmissions = () => {
  inMemoryLargeCache[STORAGE_KEYS.TKA_SUBMISSIONS] = [];
  void idbRemove(STORAGE_KEYS.TKA_SUBMISSIONS);
  safeRemoveLocalStorage(STORAGE_KEYS.TKA_SUBMISSIONS);
  safeRemoveLocalStorage(idbMarkerForKey(STORAGE_KEYS.TKA_SUBMISSIONS));
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.TKA_SUBMISSIONS);
};

export const clearTKAResultsFromStorage = (options?: {
  scope?: 'paket' | 'all';
  targetPaket?: string;
}): TKASubmissionItem[] => {
  const scope = options?.scope || 'all';
  const targetPaket = options?.targetPaket || 'all';
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();

  const currentSubs = getStoredTKASubmissions();
  const currentTkaRes = getStoredTKAResults();

  if (scope === 'paket' && targetPaket && targetPaket !== 'all') {
    const baseTarget = extractBaseTkaPaket(targetPaket);
    const removedSubs = currentSubs.filter((s) => {
      const subBase = s.paketDasar || extractBaseTkaPaket(s.paket);
      return subBase === baseTarget || s.paket === targetPaket;
    });
    const removedTkaRes = currentTkaRes.filter((r) => doesExamResultMatchTarget(r, targetPaket));

    const logs: ExamDeletionLogEntry[] = removedSubs.map((sub, idx) => ({
      logId: `del_tka_${now}_${idx}_${sub.studentId || 'unknown'}`,
      category: 'tka',
      actionType: 'paket',
      studentId: sub.studentId || '',
      studentName: sub.studentName || '-',
      nisn: sub.nisn || '',
      kelas: sub.kelas || '-',
      paket: sub.paketDasar || extractBaseTkaPaket(sub.paket),
      skorRingkas: sub.skorTotal,
      deletedAt: now,
      deletedAtIso: nowIso,
      deletedBy: actor,
      targetKey: sub.id,
      snapshotTkaSubmission: makeLeanTkaSnapshot(sub),
      snapshotTkaResults: removedTkaRes
        .filter((r) => r.studentId === sub.studentId)
        .map(makeLeanCbtSnapshot),
    }));
    appendExamDeletionLogEntries(logs);

    markExamResultsResetMeta({
      paketKeys: [{ category: 'tka', paket: baseTarget }],
      timestamp: now,
    });

    const remainingSubs = currentSubs.filter((s) => {
      const subBase = s.paketDasar || extractBaseTkaPaket(s.paket);
      return subBase !== baseTarget && s.paket !== targetPaket;
    });
    saveStoredTKASubmissions(remainingSubs);

    const remainingTkaRes = currentTkaRes.filter(
      (r) => !doesExamResultMatchTarget(r, targetPaket)
    );
    saveStoredTKAResults(remainingTkaRes);

    const remainingCbtRes = getStoredCBTResults().filter(
      (r) => !(isTkaResultEntry(r) && doesExamResultMatchTarget(r, targetPaket))
    );
    saveStoredCBTResults(remainingCbtRes);
    return remainingSubs;
  }

  const allLogs: ExamDeletionLogEntry[] = currentSubs.map((sub, idx) => ({
    logId: `del_tka_all_${now}_${idx}_${sub.studentId || 'unknown'}`,
    category: 'tka',
    actionType: 'all',
    studentId: sub.studentId || '',
    studentName: sub.studentName || '-',
    nisn: sub.nisn || '',
    kelas: sub.kelas || '-',
    paket: sub.paketDasar || extractBaseTkaPaket(sub.paket),
    skorRingkas: sub.skorTotal,
    deletedAt: now,
    deletedAtIso: nowIso,
    deletedBy: actor,
    targetKey: sub.id,
    snapshotTkaSubmission: makeLeanTkaSnapshot(sub),
    snapshotTkaResults: currentTkaRes
      .filter((r) => r.studentId === sub.studentId)
      .map(makeLeanCbtSnapshot),
  }));
  appendExamDeletionLogEntries(allLogs);

  markExamResultsResetMeta({ clearAllTka: true, timestamp: now });
  clearStoredTKASubmissions();
  saveStoredTKAResults([]);

  const remainingCbtRes = getStoredCBTResults().filter((r) => !isTkaResultEntry(r));
  saveStoredCBTResults(remainingCbtRes);
  return [];
};

export const clearCBTResultsFromStorage = (options?: {
  scope?: 'paket' | 'all';
  targetPaket?: string;
  targetMapel?: string;
  studentIds?: string[];
}): CBTExamResult[] => {
  const scope = options?.scope || 'all';
  const targetPaket = options?.targetPaket || 'all';
  const targetMapel = options?.targetMapel;
  const studentIdSet =
    options?.studentIds && options.studentIds.length > 0 ? new Set(options.studentIds) : null;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();

  const logRemovedCbt = (removed: CBTExamResult[], actionType: 'paket' | 'all') => {
    const logs: ExamDeletionLogEntry[] = removed.map((res, idx) => ({
      logId: `del_cbt_${actionType}_${now}_${idx}_${res.studentId || 'unknown'}`,
      category: 'cbt',
      actionType,
      studentId: res.studentId || '',
      studentName: res.studentName || '-',
      nisn: res.nisn || '',
      kelas: res.kelas || '-',
      paket: res.paketName || res.judul || 'CBT',
      mapel: res.mapel || '-',
      skorRingkas: typeof res.nilai === 'number' ? res.nilai : res.skor,
      deletedAt: now,
      deletedAtIso: nowIso,
      deletedBy: actor,
      targetKey: getCbtResultDeleteKey(res),
      snapshotCbtResult: makeLeanCbtSnapshot(res),
    }));
    appendExamDeletionLogEntries(logs);
  };

  if (scope === 'paket' && targetPaket && targetPaket !== 'all') {
    if (!studentIdSet) {
      markExamResultsResetMeta({
        paketKeys: [{ category: 'cbt', paket: targetPaket, mapel: targetMapel }],
        timestamp: now,
      });
    }
    const existing = getStoredCBTResults();
    const removed: CBTExamResult[] = [];
    const remaining = existing.filter((r) => {
      if (isTkaResultEntry(r)) return true;
      if (studentIdSet && !studentIdSet.has(r.studentId)) return true;
      const shouldRemove = doesExamResultMatchTarget(r, targetPaket, targetMapel);
      if (shouldRemove) removed.push(r);
      return !shouldRemove;
    });
    logRemovedCbt(removed, 'paket');
    saveStoredCBTResults(remaining);
    return remaining;
  }

  if (!studentIdSet && (!targetMapel || targetMapel === 'all')) {
    markExamResultsResetMeta({ clearAllCbt: true, timestamp: now });
  }
  const existing = getStoredCBTResults();
  const removed: CBTExamResult[] = [];
  const remaining = existing.filter((r) => {
    if (isTkaResultEntry(r)) return true;
    if (studentIdSet && !studentIdSet.has(r.studentId)) return true;
    if (targetMapel && targetMapel !== 'all') {
      const shouldRemove = doesExamResultMatchTarget(r, 'all', targetMapel);
      if (shouldRemove) removed.push(r);
      return !shouldRemove;
    }
    removed.push(r);
    return false;
  });
  logRemovedCbt(removed, 'all');
  saveStoredCBTResults(remaining);
  return remaining;
};

export const deleteSingleTkaSubmissionFromStorage = (target: {
  id?: string;
  studentId?: string;
  nisn?: string;
  studentName?: string;
  paket?: string;
}): TKASubmissionItem[] => {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();
  const baseTargetPaket = target.paket ? extractBaseTkaPaket(target.paket) : '';
  const targetName = String(target.studentName || '').trim().toLowerCase();

  const isMatchingSubmission = (sub: TKASubmissionItem): boolean => {
    if (target.id && sub.id === target.id) return true;
    const sameStudent =
      (target.studentId && sub.studentId === target.studentId) ||
      (target.nisn && target.nisn !== '-' && sub.nisn === target.nisn) ||
      (targetName && String(sub.studentName || '').trim().toLowerCase() === targetName);
    if (!sameStudent) return false;
    if (!baseTargetPaket) return true;
    const subBase = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    return subBase === baseTargetPaket || sub.paket === target.paket;
  };

  const isMatchingTkaRes = (r: CBTExamResult): boolean => {
    if (!isTkaResultEntry(r)) return false;
    const sameStudent =
      (target.studentId && r.studentId === target.studentId) ||
      (target.nisn && target.nisn !== '-' && r.nisn === target.nisn) ||
      (targetName && String(r.studentName || '').trim().toLowerCase() === targetName);
    if (!sameStudent) return false;
    return !baseTargetPaket || doesExamResultMatchTarget(r, baseTargetPaket);
  };

  const currentSubs = getStoredTKASubmissions();
  const matchedSubs = currentSubs.filter((s) => isMatchingSubmission(s));
  const tkaResults = getStoredTKAResults();
  const matchedTkaRes = tkaResults.filter((r) => isMatchingTkaRes(r));

  const deletedIds: string[] = [];
  if (target.id) deletedIds.push(target.id);
  matchedSubs.forEach((s) => {
    if (s.id) deletedIds.push(s.id);
  });
  if (deletedIds.length > 0) {
    markExamResultsResetMeta({ deletedTkaIds: Array.from(new Set(deletedIds)), timestamp: now });
  }

  if (matchedSubs.length > 0) {
    const logs: ExamDeletionLogEntry[] = matchedSubs.map((sub, idx) => ({
      logId: `del_tka_single_${now}_${idx}_${sub.studentId || target.studentId || 'unknown'}`,
      category: 'tka',
      actionType: 'single',
      studentId: sub.studentId || target.studentId || '',
      studentName: sub.studentName || target.studentName || '-',
      nisn: sub.nisn || target.nisn || '',
      kelas: sub.kelas || '-',
      paket: sub.paketDasar || extractBaseTkaPaket(sub.paket),
      skorRingkas: sub.skorTotal,
      deletedAt: now,
      deletedAtIso: nowIso,
      deletedBy: actor,
      targetKey: sub.id,
      snapshotTkaSubmission: makeLeanTkaSnapshot(sub),
      snapshotTkaResults: matchedTkaRes.map(makeLeanCbtSnapshot),
    }));
    appendExamDeletionLogEntries(logs);
  }

  const remainingSubs = currentSubs.filter((s) => !isMatchingSubmission(s));
  saveStoredTKASubmissions(remainingSubs);

  const remainingTkaRes = tkaResults.filter((r) => !isMatchingTkaRes(r));
  if (remainingTkaRes.length !== tkaResults.length) {
    saveStoredTKAResults(remainingTkaRes);
  }

  const cbtResults = getStoredCBTResults();
  const remainingCbtRes = cbtResults.filter((r) => !isMatchingTkaRes(r));
  if (remainingCbtRes.length !== cbtResults.length) {
    saveStoredCBTResults(remainingCbtRes);
  }

  return remainingSubs;
};

export const deleteSingleCbtResultFromStorage = (target: {
  examId?: string;
  studentId?: string;
  recordedAt?: number;
  tanggal?: string;
  waktuSelesai?: string;
  studentName?: string;
  mapel?: string;
  paketName?: string;
}): CBTExamResult[] => {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();
  const current = getStoredCBTResults();
  const deletedKeys: string[] = [];
  const removedItems: CBTExamResult[] = [];
  let removedOnce = false;

  const targetName = String(target.studentName || '').trim().toLowerCase();

  const remaining = current.filter((res) => {
    if (isTkaResultEntry(res)) return true;

    const exactKey =
      target.examId !== undefined && target.studentId !== undefined
        ? getCbtResultDeleteKey(res) === getCbtResultDeleteKey(target)
        : false;

    const fallbackMatch =
      !exactKey &&
      !removedOnce &&
      (!target.examId || res.examId === target.examId) &&
      ((target.studentId && res.studentId === target.studentId) ||
        (targetName && String(res.studentName || '').trim().toLowerCase() === targetName)) &&
      (!target.mapel || !res.mapel || res.mapel === target.mapel) &&
      (!target.paketName || doesExamResultMatchTarget(res, target.paketName, target.mapel));

    if (exactKey || fallbackMatch) {
      removedOnce = true;
      deletedKeys.push(getCbtResultDeleteKey(res));
      removedItems.push(res);
      return false;
    }
    return true;
  });

  if (deletedKeys.length > 0) {
    markExamResultsResetMeta({ deletedCbtKeys: deletedKeys, timestamp: now });
  }
  if (removedItems.length > 0) {
    const logs: ExamDeletionLogEntry[] = removedItems.map((res, idx) => ({
      logId: `del_cbt_single_${now}_${idx}_${res.studentId || target.studentId || 'unknown'}`,
      category: 'cbt',
      actionType: 'single',
      studentId: res.studentId || target.studentId || '',
      studentName: res.studentName || target.studentName || '-',
      nisn: res.nisn || '',
      kelas: res.kelas || '-',
      paket: res.paketName || res.judul || target.paketName || 'CBT',
      mapel: res.mapel || target.mapel || '-',
      skorRingkas: typeof res.nilai === 'number' ? res.nilai : res.skor,
      deletedAt: now,
      deletedAtIso: nowIso,
      deletedBy: actor,
      targetKey: getCbtResultDeleteKey(res),
      snapshotCbtResult: makeLeanCbtSnapshot(res),
    }));
    appendExamDeletionLogEntries(logs);
  }
  saveStoredCBTResults(remaining);
  return remaining;
};

export const deleteBatchTkaSubmissionsFromStorage = (
  targets: Array<{
    id?: string;
    studentId?: string;
    nisn?: string;
    studentName?: string;
    paket?: string;
  }>
): TKASubmissionItem[] => {
  if (!Array.isArray(targets) || targets.length === 0) {
    return getStoredTKASubmissions();
  }
  if (targets.length === 1) {
    return deleteSingleTkaSubmissionFromStorage(targets[0]);
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();

  const normalizedTargets = targets.map((t) => ({
    id: t.id,
    studentId: t.studentId,
    nisn: t.nisn && t.nisn !== '-' ? t.nisn : '',
    targetName: String(t.studentName || '').trim().toLowerCase(),
    baseTargetPaket: t.paket ? extractBaseTkaPaket(t.paket) : '',
    rawPaket: t.paket || '',
  }));

  const matchesAnySubmission = (sub: TKASubmissionItem): boolean => {
    const subName = String(sub.studentName || '').trim().toLowerCase();
    const subBase = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    return normalizedTargets.some((t) => {
      if (t.id && sub.id === t.id) return true;
      const sameStudent =
        (t.studentId && sub.studentId === t.studentId) ||
        (t.nisn && sub.nisn === t.nisn) ||
        (t.targetName && subName === t.targetName);
      if (!sameStudent) return false;
      if (!t.baseTargetPaket) return true;
      return subBase === t.baseTargetPaket || sub.paket === t.rawPaket;
    });
  };

  const matchesAnyTkaRes = (r: CBTExamResult): boolean => {
    if (!isTkaResultEntry(r)) return false;
    const rName = String(r.studentName || '').trim().toLowerCase();
    return normalizedTargets.some((t) => {
      const sameStudent =
        (t.studentId && r.studentId === t.studentId) ||
        (t.nisn && r.nisn === t.nisn) ||
        (t.targetName && rName === t.targetName);
      if (!sameStudent) return false;
      return !t.baseTargetPaket || doesExamResultMatchTarget(r, t.baseTargetPaket);
    });
  };

  const currentSubs = getStoredTKASubmissions();
  const tkaResults = getStoredTKAResults();
  const cbtResults = getStoredCBTResults();

  const matchedSubs: TKASubmissionItem[] = [];
  const remainingSubs: TKASubmissionItem[] = [];
  currentSubs.forEach((s) => {
    if (matchesAnySubmission(s)) {
      matchedSubs.push(s);
    } else {
      remainingSubs.push(s);
    }
  });

  const matchedTkaRes = tkaResults.filter((r) => matchesAnyTkaRes(r));
  const remainingTkaRes = tkaResults.filter((r) => !matchesAnyTkaRes(r));
  const remainingCbtRes = cbtResults.filter((r) => !matchesAnyTkaRes(r));

  const deletedIds = new Set<string>();
  normalizedTargets.forEach((t) => {
    if (t.id) deletedIds.add(t.id);
  });
  matchedSubs.forEach((s) => {
    if (s.id) deletedIds.add(s.id);
  });

  runWithoutStorageSync(() => {
    if (deletedIds.size > 0) {
      markExamResultsResetMeta({
        deletedTkaIds: Array.from(deletedIds),
        timestamp: now,
      });
    }

    if (matchedSubs.length > 0) {
      const logs: ExamDeletionLogEntry[] = matchedSubs.map((sub, idx) => ({
        logId: `del_tka_single_${now}_${idx}_${sub.studentId || 'unknown'}`,
        category: 'tka',
        actionType: matchedSubs.length > 1 ? 'paket' : 'single',
        studentId: sub.studentId || '',
        studentName: sub.studentName || '-',
        nisn: sub.nisn || '',
        kelas: sub.kelas || '-',
        paket: sub.paketDasar || extractBaseTkaPaket(sub.paket),
        skorRingkas: sub.skorTotal,
        deletedAt: now,
        deletedAtIso: nowIso,
        deletedBy: actor,
        targetKey: sub.id,
        snapshotTkaSubmission: makeLeanTkaSnapshot(sub),
        snapshotTkaResults: matchedTkaRes
          .filter(
            (r) =>
              (sub.studentId && r.studentId === sub.studentId) ||
              (sub.nisn && r.nisn === sub.nisn)
          )
          .map(makeLeanCbtSnapshot),
      }));
      appendExamDeletionLogEntries(logs);
    }

    saveHeavyCollection(STORAGE_KEYS.TKA_SUBMISSIONS, sanitizeTkaSubmissionsList(remainingSubs));
    if (remainingTkaRes.length !== tkaResults.length) {
      saveHeavyCollection(STORAGE_KEYS.TKA_RESULTS, remainingTkaRes);
    }
    if (remainingCbtRes.length !== cbtResults.length) {
      saveHeavyCollection(STORAGE_KEYS.CBT_RESULTS, remainingCbtRes);
    }
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.TKA_SUBMISSIONS);
  return remainingSubs;
};

export const deleteBatchCbtResultsFromStorage = (
  targets: Array<{
    examId?: string;
    studentId?: string;
    recordedAt?: number;
    tanggal?: string;
    waktuSelesai?: string;
    studentName?: string;
    mapel?: string;
    paketName?: string;
  }>
): CBTExamResult[] => {
  if (!Array.isArray(targets) || targets.length === 0) {
    return getStoredCBTResults();
  }
  if (targets.length === 1) {
    return deleteSingleCbtResultFromStorage(targets[0]);
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const actor = getActiveActorNameForLog();
  const current = getStoredCBTResults();

  const targetExactKeys = new Set<string>();
  const remainingFallbackTargets: Array<{
    examId?: string;
    studentId?: string;
    targetName: string;
    mapel?: string;
    paketName?: string;
  }> = [];

  targets.forEach((t) => {
    if (t.examId !== undefined && t.studentId !== undefined) {
      targetExactKeys.add(getCbtResultDeleteKey(t));
    }
    remainingFallbackTargets.push({
      examId: t.examId,
      studentId: t.studentId,
      targetName: String(t.studentName || '').trim().toLowerCase(),
      mapel: t.mapel,
      paketName: t.paketName,
    });
  });

  const deletedKeys: string[] = [];
  const removedItems: CBTExamResult[] = [];
  const usedFallbackIndices = new Set<number>();

  const remaining = current.filter((res) => {
    if (isTkaResultEntry(res)) return true;

    const resKey = getCbtResultDeleteKey(res);
    if (targetExactKeys.has(resKey)) {
      deletedKeys.push(resKey);
      removedItems.push(res);
      return false;
    }

    const resName = String(res.studentName || '').trim().toLowerCase();
    const fallbackIdx = remainingFallbackTargets.findIndex((t, idx) => {
      if (usedFallbackIndices.has(idx)) return false;
      return (
        (!t.examId || res.examId === t.examId) &&
        ((t.studentId && res.studentId === t.studentId) ||
          (t.targetName && resName === t.targetName)) &&
        (!t.mapel || !res.mapel || res.mapel === t.mapel) &&
        (!t.paketName || doesExamResultMatchTarget(res, t.paketName, t.mapel))
      );
    });

    if (fallbackIdx >= 0) {
      usedFallbackIndices.add(fallbackIdx);
      deletedKeys.push(resKey);
      removedItems.push(res);
      return false;
    }

    return true;
  });

  runWithoutStorageSync(() => {
    if (deletedKeys.length > 0) {
      markExamResultsResetMeta({ deletedCbtKeys: deletedKeys, timestamp: now });
    }
    if (removedItems.length > 0) {
      const logs: ExamDeletionLogEntry[] = removedItems.map((res, idx) => ({
        logId: `del_cbt_single_${now}_${idx}_${res.studentId || 'unknown'}`,
        category: 'cbt',
        actionType: removedItems.length > 1 ? 'paket' : 'single',
        studentId: res.studentId || '',
        studentName: res.studentName || '-',
        nisn: res.nisn || '',
        kelas: res.kelas || '-',
        paket: res.paketName || res.judul || 'CBT',
        mapel: res.mapel || '-',
        skorRingkas: typeof res.nilai === 'number' ? res.nilai : res.skor,
        deletedAt: now,
        deletedAtIso: nowIso,
        deletedBy: actor,
        targetKey: getCbtResultDeleteKey(res),
        snapshotCbtResult: makeLeanCbtSnapshot(res),
      }));
      appendExamDeletionLogEntries(logs);
    }
    saveHeavyCollection(STORAGE_KEYS.CBT_RESULTS, remaining);
  });

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
    window.dispatchEvent(new Event('sekolahku-cbt-results-updated'));
  }
  notifyStorageMutation(STORAGE_KEYS.CBT_RESULTS);
  return remaining;
};

export const getStoredActiveUser = (): ActiveUser => {
  const data = localStorage.getItem(STORAGE_KEYS.ACTIVE_USER);
  if (!data) {
    return {
      role: 'admin',
      username: 'admin',
      name: 'Administrator Sekolah',
      detail: 'Admin Utama SDN RBU 21',
      fotoUrl: DEFAULT_SCHOOL_PROFILE.logoSekolahUrl,
    };
  }
  try {
    return JSON.parse(data);
  } catch {
    return {
      role: 'admin',
      username: 'admin',
      name: 'Administrator Sekolah',
      detail: 'Admin Utama SDN RBU 21',
      fotoUrl: DEFAULT_SCHOOL_PROFILE.logoSekolahUrl,
    };
  }
};

export const saveStoredActiveUser = (user: ActiveUser) => {
  safeSetLocalStorage(STORAGE_KEYS.ACTIVE_USER, JSON.stringify(user));
};

// 20 Academic Years: 2020/2021 to 2039/2040
export const ACADEMIC_YEARS: string[] = Array.from({ length: 20 }, (_, i) => {
  const start = 2020 + i;
  return `${start}/${start + 1}`;
});

export const CLASSES_LIST: string[] = [
  'Kelas 1A', 'Kelas 1B',
  'Kelas 2A', 'Kelas 2B',
  'Kelas 3A', 'Kelas 3B',
  'Kelas 4A', 'Kelas 4B',
  'Kelas 5A', 'Kelas 5B',
  'Kelas 6A', 'Kelas 6B',
];

export const getActiveFilters = () => {
  return {
    year: localStorage.getItem(STORAGE_KEYS.ACTIVE_YEAR) || '2026/2027',
    semester: localStorage.getItem(STORAGE_KEYS.ACTIVE_SEMESTER) || 'Semester 1',
    kelas: localStorage.getItem(STORAGE_KEYS.ACTIVE_CLASS) || 'Kelas 6A',
  };
};

export const saveActiveFilters = (year: string, semester: string, kelas: string) => {
  safeSetLocalStorage(STORAGE_KEYS.ACTIVE_YEAR, year);
  safeSetLocalStorage(STORAGE_KEYS.ACTIVE_SEMESTER, semester);
  safeSetLocalStorage(STORAGE_KEYS.ACTIVE_CLASS, kelas);
};

// Backup and Restore
export const exportFullSystemJSON = () => {
  const backupData: Record<string, any> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (
      key &&
      (key.startsWith('serbu21_data_') || key.startsWith('sekolahku_')) &&
      !key.endsWith('_in_idb')
    ) {
      const normalizedKey = normalizeImmutableStorageKey(key);
      try {
        backupData[normalizedKey] = JSON.parse(localStorage.getItem(key) || 'null');
      } catch {
        backupData[normalizedKey] = localStorage.getItem(key);
      }
    }
  }
  // Pastikan koleksi besar yang tersimpan di IndexedDB / memori ikut ter-ekspor utuh
  backupData[STORAGE_KEYS.TKA_QUESTIONS] = getStoredTKAQuestions();
  backupData[STORAGE_KEYS.CBT_EXAMS] = getStoredCBTExams();
  backupData[STORAGE_KEYS.STUDENTS] = getStoredStudents();
  backupData[STORAGE_KEYS.TEACHERS] = getStoredTeachers();
  backupData[STORAGE_KEYS.ATTENDANCE] = getStoredAttendance();
  backupData[STORAGE_KEYS.TKA_SUBMISSIONS] = getStoredTKASubmissions();
  backupData[STORAGE_KEYS.CBT_RESULTS] = getStoredCBTResults();
  backupData[STORAGE_KEYS.TKA_RESULTS] = getStoredTKAResults();
  backupData.serbu21_data_backup_metadata = {
    appName: 'SERBU 21',
    schoolName: 'SDN Rawa Badak Utara 21',
    npsn: '20100673',
    appVersion: APP_VERSION,
    releaseName: APP_VERSION_FOOTER_TEXT,
    exportedAt: new Date().toISOString(),
  };

  const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `BACKUP_SERBU_21_SDN_RBU_21_${getLocalTodayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
};

export const restoreFullSystemJSON = (jsonString: string) => {
  try {
    const data = JSON.parse(jsonString);
    Object.keys(data).forEach((rawKey) => {
      if (
        rawKey.endsWith('_in_idb') ||
        rawKey === 'sekolahku_backup_metadata' ||
        rawKey === 'serbu21_data_backup_metadata'
      ) {
        return;
      }
      const key = normalizeImmutableStorageKey(rawKey);
      const val = data[rawKey];
      if (key === STORAGE_KEYS.TKA_QUESTIONS && Array.isArray(val)) {
        saveHeavyCollection(key, val);
        return;
      }
      if (key === STORAGE_KEYS.CBT_EXAMS && Array.isArray(val)) {
        saveHeavyCollection(key, val);
        return;
      }
      if (key === STORAGE_KEYS.STUDENTS && Array.isArray(val)) {
        saveHeavyCollection(key, val);
        return;
      }
      if (key === STORAGE_KEYS.TEACHERS && Array.isArray(val)) {
        saveHeavyCollection(key, val);
        return;
      }
      if (key === STORAGE_KEYS.ATTENDANCE && val && typeof val === 'object') {
        saveHeavyCollection(key, val);
        return;
      }
      if (key === STORAGE_KEYS.TKA_SUBMISSIONS && Array.isArray(val)) {
        saveHeavyCollection(key, sanitizeTkaSubmissionsList(val));
        return;
      }
      if ((key === STORAGE_KEYS.CBT_RESULTS || key === STORAGE_KEYS.TKA_RESULTS) && Array.isArray(val)) {
        saveHeavyCollection(key, val);
        return;
      }
      if (typeof val === 'object') {
        safeSetLocalStorage(key, JSON.stringify(val));
      } else {
        safeSetLocalStorage(key, String(val));
      }
    });
    return true;
  } catch (err) {
    console.error('Failed to restore backup:', err);
    return false;
  }
};
