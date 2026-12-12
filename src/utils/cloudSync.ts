import {
  doc,
  getDoc,
  setDoc,
  writeBatch,
  onSnapshot,
  serverTimestamp,
  deleteField,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  isCurrentSessionReadOnly,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  notifyCloudSyncState,
  tenantDoc,
  withFirestoreWriteTimeout,
} from './firebase';
import {
  SchoolProfile,
  Teacher,
  Student,
  Subject,
  KaldikDay,
  StudentReportNotes,
  ExamResultsResetMeta,
  ExamDeletionLogEntry,
  CBTExamResult,
} from '../types';
import {
  getStoredProfile,
  getStoredTeachers,
  saveStoredTeachers,
  getStoredStudents,
  saveStoredStudents,
  getStoredSubjects,
  syncSubjectsByClassPerGrade,
  getStoredKaldik,
  saveStoredKaldik,
  getStoredAttendance,
  saveStoredAttendance,
  getStoredReportNotes,
  getStoredTKADurations,
  saveStoredTKADurations,
  getStoredCBTDurations,
  getStoredTKAActivePackages,
  getStoredCBTActivePackages,
  getStoredCBTExams,
  saveStoredCBTExams,
  getStoredTKAQuestions,
  saveStoredTKAQuestions,
  getStoredTKASubmissions,
  saveStoredTKASubmissions,
  getStoredCBTResults,
  saveStoredCBTResults,
  getStoredTKAResults,
  saveStoredTKAResults,
  getStoredExamResultsResetMeta,
  mergeExamResultsResetMeta,
  filterExamResultsByResetMeta,
  clearTkaResetMetaFromStorage,
  extractBaseTkaPaket,
  saveStoredExamResultsResetMeta,
  getStoredExamDeletionLog,
  saveStoredExamDeletionLog,
  mergeExamDeletionLogArrays,
  markExamDeletionLogRestored,
  clearDeletionResetSuppressions,
  restoreSingleTkaSubmissionToStorage,
  restoreSingleCbtResultToStorage,
  isTkaResultEntry,
  runWithoutStorageSync,
  safeSetLocalStorage,
  safeRemoveLocalStorage,
  STORAGE_KEYS,
  getMigratedLocalStorageItem,
  normalizeImmutableStorageKey,
  AttendanceRecordItem,
  TKASubmissionItem,
} from './storage';
import { isEmptyCorePayload } from './immutableStorage';
import {
  replaceStudentsInFirestore,
  fetchStudentsFromFirestore,
} from './studentFirestore';
import {
  replaceAttendanceInFirestore,
  fetchAttendanceFromFirestore,
  saveKaldikToFirestore,
  fetchKaldikFromFirestore,
} from './attendanceFirestore';
import {
  replaceTkaQuestionsInFirestore,
  fetchTkaQuestionsFromFirestore,
  replaceTkaSubmissionsInFirestore,
  fetchTkaSubmissionsFromFirestore,
  saveTkaSubmissionToFirestore,
  saveTkaSubmissionsBatchToFirestore,
  mergeTkaSubmissionLists,
  reconcileTkaResultsToSubmissions,
  getPendingTkaSubmissions,
  flushPendingTkaSubmissionsToFirestore,
  alignTkaSubmissionsWithStudents,
  deleteTkaSubmissionDocsInFirestore,
} from './tkaFirestore';
import {
  replaceCbtExamsInFirestore,
  fetchCbtExamsFromFirestore,
} from './cbtFirestore';
import {
  replaceTeachersInFirestore,
  fetchTeachersFromFirestore,
} from './teacherFirestore';
import {
  stripAnswerKeysFromCbtExam,
  stripAnswerKeysFromQuestion,
} from './examAnswerKeyFirestore';

export interface CloudSyncPayload {
  version: number;
  snapshotRevision?: number;
  snapshotChunkCount?: number;
  restoreVersion?: number;
  lastUpdated: string;
  updatedBy: string;
  profile?: SchoolProfile;
  teachers?: Teacher[];
  students?: Student[];
  subjects?: Subject[];
  subjectsByClass?: Record<string, Subject[]>;
  kaldikDays?: KaldikDay[];
  attendance?: Record<string, any>;
  reportNotes?: Record<string, StudentReportNotes>;
  ekskulList?: Array<{
    id?: string;
    nama: string;
    pembina: string;
    hari: string;
    waktu: string;
    anggotaIds?: string[];
  }>;
  penilaianEkskul?: Record<
    string,
    Array<{
      studentId: string;
      predikat: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang' | 'Perlu Bimbingan';
      keterangan: string;
    }>
  >;
  cbtAcakSoal?: boolean;
  cbtAcakJawaban?: boolean;
  tkaAcakSoal?: boolean;
  tkaAcakJawaban?: boolean;
  tkaDurations?: Record<string, number>;
  cbtDurations?: Record<string, number>;
  cbtActivePackages?: Record<string, boolean>;
  tkaActivePackages?: Record<string, boolean>;
  examResultsResetMeta?: ExamResultsResetMeta;
  localStorageSnapshot?: Record<string, any>;
}

export interface CloudBackupDocMeta {
  id: string;
  timestamp: string;
  version: string;
  updatedBy?: string;
  totalKeys?: number;
  chunkCount?: number;
  chunkRevision?: number | string;
  dataJson?: string;
  studentsStoredInCollection?: boolean;
}

const PRIMARY_DOC_PATH = 'school_data';
const PRIMARY_DOC_ID = 'primary_data';
const SNAPSHOT_CHUNK_PREFIX = 'snapshot_chunk';
const BACKUP_DOC_PATH = 'backups';
const BACKUP_DOC_ID = 'latest';
const BACKUP_CHUNK_PREFIX = 'latest_chunk';
const CHUNK_CHAR_LIMIT = 250000;
const PRIMARY_DOC_SAFE_CHAR_LIMIT = 620000;

export const LAST_SNAPSHOT_REV_KEY = 'sekolahku_last_snapshot_revision';
export const LAST_SNAPSHOT_HASH_KEY = 'sekolahku_last_snapshot_hash_v1';
export const LAST_PUSHED_VERSION_KEY = 'sekolahku_last_pushed_version';
export const LAST_RESTORE_VERSION_KEY = 'sekolahku_last_restore_version';

function computeStableHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 255);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${input.length}`;
}

const lastPushFragmentHashes = new Map<string, string>();

const SESSION_ONLY_KEYS = new Set([
  'sekolahku_active_user',
  'sekolahku_last_activity',
  'sekolahku_last_tab',
  'sekolahku_last_cloud_sync',
  LAST_RESTORE_VERSION_KEY,
  LAST_SNAPSHOT_REV_KEY,
  LAST_SNAPSHOT_HASH_KEY,
  LAST_PUSHED_VERSION_KEY,
  'sekolahku_students_seeded',
  'sekolahku_teachers_seeded',
  'sekolahku_attendance_seeded',
  'sekolahku_tka_questions_seeded',
  'sekolahku_tka_submissions_seeded',
  'sekolahku_cbt_exams_seeded',
  'sekolahku_separated_exams_synced_v1',
  'serbu21_firestore_quota_paused_until',
  'serbu21_pending_sync_queue',
  'serbu21_synced_session_sig_v1',
  'serbu21_app_version',
  'serbu21_auto_recalc_sig_v1',
]);

function isPersistentAppStorageKey(key: string | null | undefined): key is string {
  if (!key) return false;
  if (SESSION_ONLY_KEYS.has(key) || key.endsWith('_in_idb') || key.endsWith('_seeded')) return false;
  return key.startsWith('serbu21_data_') || key.startsWith('sekolahku_');
}

function dispatchCloudSyncEvents() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-cloud-sync-updated'));
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
    window.dispatchEvent(new Event('sekolahku-cbt-exams-updated'));
    window.dispatchEvent(new Event('sekolahku-cbt-durations-updated'));
    window.dispatchEvent(new Event('sekolahku-tka-durations-updated'));
    window.dispatchEvent(new Event('sekolahku-tka-active-updated'));
    window.dispatchEvent(new Event('sekolahku-tka-questions-updated'));
  }
}

let chunkedWriteLock: Promise<unknown> = Promise.resolve();

function runSerializedCloudWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = chunkedWriteLock.then(task, task);
  chunkedWriteLock = run.catch(() => undefined);
  return run;
}

/**
 * Memecah objek JSON besar menjadi dokumen chunk Firestore agar selalu aman di bawah batas 1 MiB.
 * Setiap chunk ditandai dengan `revision` dan ditulis secara berkelompok via `writeBatch` agar konsisten.
 */
async function writeChunkedJsonDocs(
  collectionName: string,
  prefix: string,
  dataObj: Record<string, any>,
  revision?: number | string
): Promise<number> {
  guardReadOnlyFirestore('Tulis Chunk Data Cloud');
  if (isFirestoreQuotaPaused()) {
    throw new Error('quota-paused');
  }
  const jsonStr = JSON.stringify(dataObj || {});
  const totalChunks = Math.max(1, Math.ceil(jsonStr.length / CHUNK_CHAR_LIMIT));
  const chunkRevision = String(revision ?? Date.now());
  const nowIso = new Date().toISOString();
  const MAX_CHUNKS_PER_BATCH = 3; // 3 * 250k chars ~= 750KB, aman di bawah batas request Firestore

  try {
    for (let start = 0; start < totalChunks; start += MAX_CHUNKS_PER_BATCH) {
      if (isFirestoreQuotaPaused()) {
        throw new Error('quota-paused');
      }
      const batch = writeBatch(db);
      const end = Math.min(totalChunks, start + MAX_CHUNKS_PER_BATCH);
      for (let i = start; i < end; i++) {
        const slice = jsonStr.slice(i * CHUNK_CHAR_LIMIT, (i + 1) * CHUNK_CHAR_LIMIT);
        batch.set(tenantDoc(collectionName, `${prefix}_${i}`), {
          index: i,
          totalChunks,
          revision: chunkRevision,
          data: slice,
          updatedAt: nowIso,
        });
      }
      await withFirestoreWriteTimeout(
        batch.commit(),
        `chunked-write:${collectionName}/${prefix}`,
        8000
      );
    }
  } catch (err) {
    if (isQuotaExhaustedError(err) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(err);
    }
    throw err;
  }

  return totalChunks;
}

/**
 * Membaca dan menggabungkan kembali dokumen chunk JSON dari Firestore secara aman.
 * Memverifikasi `index`, `totalChunks`, dan kesamaan `revision` antar-chunk agar tidak
 * menggabungkan potongan dari penulisan berbeda.
 */
export async function readChunkedJsonDocs(
  collectionName: string,
  prefix: string,
  chunkCount: number,
  expectedRevision?: number | string
): Promise<Record<string, any> | null> {
  if (!chunkCount || chunkCount <= 0) return null;
  try {
    let snaps = await Promise.all(
      Array.from({ length: chunkCount }, (_, i) =>
        getDoc(tenantDoc(collectionName, `${prefix}_${i}`))
      )
    );
    if (!snaps[0]?.exists()) {
      snaps = await Promise.all(
        Array.from({ length: chunkCount }, (_, i) =>
          getDoc(doc(db, collectionName, `${prefix}_${i}`))
        )
      );
    }

    let combined = '';
    let firstRevision: string | null = null;
    const expectedRevStr =
      expectedRevision !== undefined && expectedRevision !== null && String(expectedRevision) !== ''
        ? String(expectedRevision)
        : null;

    for (let i = 0; i < snaps.length; i++) {
      const snap = snaps[i];
      if (!snap.exists()) return null;
      const snapData = snap.data() as Record<string, any> | undefined;
      const chunkData = snapData?.data;
      if (typeof chunkData !== 'string') return null;

      if (typeof snapData?.index === 'number' && snapData.index !== i) {
        return null;
      }
      if (typeof snapData?.totalChunks === 'number' && snapData.totalChunks !== chunkCount) {
        console.warn(
          `Chunk ${collectionName}/${prefix} tidak sinkron (totalChunks=${snapData.totalChunks}, diharapkan=${chunkCount}).`
        );
        return null;
      }

      const chunkRev =
        snapData?.revision !== undefined && snapData?.revision !== null
          ? String(snapData.revision)
          : null;
      if (chunkRev) {
        if (firstRevision === null) {
          firstRevision = chunkRev;
        } else if (firstRevision !== chunkRev) {
          console.warn(
            `Chunk ${collectionName}/${prefix} tercampur antar revisi (${firstRevision} vs ${chunkRev}).`
          );
          return null;
        }
        if (expectedRevStr && chunkRev !== expectedRevStr) {
          console.warn(
            `Revisi chunk ${collectionName}/${prefix} (${chunkRev}) belum cocok dengan metadata (${expectedRevStr}).`
          );
          return null;
        }
      }

      combined += chunkData;
    }

    if (!combined) return null;
    try {
      const parsed = JSON.parse(combined);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch (parseErr) {
      console.warn(
        `Chunk JSON ${collectionName}/${prefix} tidak valid dan akan dilewati/dipulihkan otomatis:`,
        parseErr instanceof Error ? parseErr.message : parseErr
      );
      return null;
    }
  } catch (err) {
    console.warn(`Gagal membaca chunk ${collectionName}/${prefix}:`, err);
    return null;
  }
}

export async function pullSnapshotChunksFromCloud(
  chunkCount: number,
  expectedRevision?: number | string
): Promise<Record<string, any> | null> {
  return readChunkedJsonDocs(PRIMARY_DOC_PATH, SNAPSHOT_CHUNK_PREFIX, chunkCount, expectedRevision);
}

/**
 * Mengumpulkan seluruh key persistent (`serbu21_data_*` & `sekolahku_*`) dari localStorage
 */
export function collectPersistentLocalBackup(options?: {
  excludeLargeCollections?: boolean;
}): Record<string, any> {
  const backupData: Record<string, any> = {};
  const largeKeys = new Set([
    STORAGE_KEYS.STUDENTS,
    STORAGE_KEYS.TEACHERS,
    STORAGE_KEYS.ATTENDANCE,
    STORAGE_KEYS.CBT_EXAMS,
    STORAGE_KEYS.TKA_QUESTIONS,
    STORAGE_KEYS.TKA_SUBMISSIONS,
    STORAGE_KEYS.CBT_RESULTS,
    STORAGE_KEYS.TKA_RESULTS,
    'sekolahku_students',
    'sekolahku_teachers',
    'sekolahku_attendance_records',
    'sekolahku_cbt_exams',
    'sekolahku_tka_questions',
    'sekolahku_tka_submissions',
    'sekolahku_cbt_results',
    'sekolahku_tka_results',
    'sekolahku_student_exam_drafts_v1',
    'sekolahku_tka_exam_drafts_v1',
    'sekolahku_face_profiles_v1',
    'sekolahku_attendance_notif_logs_v1',
    'sekolahku_pending_attendance_upserts_v1',
    'sekolahku_pending_attendance_deletes_v1',
    'sekolahku_pending_assessments_v1',
    'sekolahku_pending_cbt_results_v1',
    'sekolahku_pending_tka_submissions_v1',
  ]);

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!isPersistentAppStorageKey(key)) {
      continue;
    }
    const normalized = normalizeImmutableStorageKey(key);
    if (
      options?.excludeLargeCollections &&
      (largeKeys.has(key) ||
        largeKeys.has(normalized) ||
        key.startsWith('sekolahku_pending_') ||
        key.includes('_pending_'))
    ) {
      continue;
    }
    const raw = localStorage.getItem(key);
    if (raw === null) continue;
    let parsedVal: any = raw;
    try {
      parsedVal = JSON.parse(raw);
    } catch {
      parsedVal = raw;
    }
    // Prioritaskan key kanonik `serbu21_data_*` bila sudah ada
    if (key === normalized || backupData[normalized] === undefined) {
      backupData[normalized] = parsedVal;
    }
  }

  if (!options?.excludeLargeCollections) {
    backupData[STORAGE_KEYS.CBT_RESULTS] = getStoredCBTResults();
    backupData[STORAGE_KEYS.TKA_RESULTS] = getStoredTKAResults();
    backupData[STORAGE_KEYS.STUDENTS] = getStoredStudents();
    backupData[STORAGE_KEYS.TEACHERS] = getStoredTeachers();
    backupData[STORAGE_KEYS.ATTENDANCE] = getStoredAttendance();
    backupData[STORAGE_KEYS.CBT_EXAMS] = getStoredCBTExams();
    backupData[STORAGE_KEYS.TKA_QUESTIONS] = getStoredTKAQuestions();
    backupData[STORAGE_KEYS.TKA_SUBMISSIONS] = getStoredTKASubmissions();
  }

  return backupData;
}

/**
 * Menggabungkan array hasil ujian (CBT/TKA) tanpa menghilangkan hasil siswa lain yang submit bersamaan
 */
function mergeExamResultsArrays(localArr: any[], incomingArr: any[]): any[] {
  const map = new Map<string, any>();
  const makeKey = (item: any, idx: number) =>
    item && (item.examId || item.studentId)
      ? `${item.examId || ''}__${item.studentId || ''}__${item.tanggal || ''}__${item.waktuSelesai || ''}`
      : `idx_${idx}_${JSON.stringify(item)}`;

  (Array.isArray(localArr) ? localArr : []).forEach((item, idx) => {
    map.set(makeKey(item, idx), item);
  });
  (Array.isArray(incomingArr) ? incomingArr : []).forEach((item, idx) => {
    const k = makeKey(item, idx);
    if (!map.has(k)) {
      map.set(k, item);
    }
  });
  return Array.from(map.values());
}

/**
 * Menggabungkan bucket draft ujian per studentId agar draft siswa lain tidak terhapus saat sinkronisasi
 */
function mergeDraftBucketsMap(
  localBuckets: Record<string, any>,
  incomingBuckets: Record<string, any>,
  nestedField: 'draftsByExam' | 'draftsByKey',
  currentStudentId?: string
): Record<string, any> {
  const merged: Record<string, any> = {
    ...(incomingBuckets && typeof incomingBuckets === 'object' ? incomingBuckets : {}),
  };

  if (localBuckets && typeof localBuckets === 'object') {
    Object.keys(localBuckets).forEach((sid) => {
      const localBucket = localBuckets[sid];
      const remoteBucket = merged[sid];
      if (!remoteBucket) {
        merged[sid] = localBucket;
        return;
      }

      // Selalu lindungi bucket milik siswa yang sedang aktif login di perangkat ini
      if (currentStudentId && sid === currentStudentId) {
        merged[sid] = localBucket;
        return;
      }

      const localNested = localBucket?.[nestedField] || {};
      const remoteNested = remoteBucket?.[nestedField] || {};
      const combinedNested: Record<string, any> = { ...remoteNested };

      Object.keys(localNested).forEach((draftId) => {
        const lDraft = localNested[draftId];
        const rDraft = combinedNested[draftId];
        if (!rDraft || (lDraft?.updatedAt || '') > (rDraft?.updatedAt || '')) {
          combinedNested[draftId] = lDraft;
        }
      });

      merged[sid] = {
        ...remoteBucket,
        ...localBucket,
        [nestedField]: combinedNested,
      };
    });
  }

  return merged;
}

/**
 * Menerapkan map key-value hasil cadangan ke localStorage tanpa menghapus sesi login aktif
 */
export function applyBackupMapToLocalStorage(
  dataMap: Record<string, any>,
  options?: { replaceAllNonSession?: boolean; currentStudentId?: string }
): number {
  if (!dataMap || typeof dataMap !== 'object') return 0;
  return runWithoutStorageSync(() => {
    const normalizedIncoming = new Map<string, any>();
    Object.entries(dataMap).forEach(([rawKey, val]) => {
      if (!isPersistentAppStorageKey(rawKey)) return;
      const canonical = normalizeImmutableStorageKey(rawKey);
      if (rawKey === canonical || !normalizedIncoming.has(canonical)) {
        normalizedIncoming.set(canonical, val);
      }
    });

    if (options?.replaceAllNonSession) {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!isPersistentAppStorageKey(k)) continue;
        if (k === STORAGE_KEYS.ADMIN_PASSWORD) continue;
        const canonical = normalizeImmutableStorageKey(k);
        if (!normalizedIncoming.has(canonical) && dataMap[k] === undefined) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => safeRemoveLocalStorage(k));
    }

    const isPartialRealtimeSync = !options?.replaceAllNonSession;
    const tkaSubmissionsSeeded = localStorage.getItem('sekolahku_tka_submissions_seeded') === 'true';
    const tkaQuestionsSeeded = localStorage.getItem('sekolahku_tka_questions_seeded') === 'true';
    const cbtExamsSeeded = localStorage.getItem('sekolahku_cbt_exams_seeded') === 'true';

    // Gabungkan & terapkan reset metadata TERLEBIH DAHULU sebelum memproses array hasil ujian
    const rawIncomingResetMeta =
      normalizedIncoming.get(STORAGE_KEYS.EXAM_RESET_META) ??
      dataMap.sekolahku_exam_results_reset_meta;
    const incomingResetMeta =
      rawIncomingResetMeta &&
      typeof rawIncomingResetMeta === 'object' &&
      !Array.isArray(rawIncomingResetMeta)
        ? (rawIncomingResetMeta as ExamResultsResetMeta)
        : undefined;
    const effectiveResetMeta = isPartialRealtimeSync
      ? mergeExamResultsResetMeta(getStoredExamResultsResetMeta(), incomingResetMeta)
      : incomingResetMeta || {};
    if (Object.keys(effectiveResetMeta).length > 0) {
      safeSetLocalStorage(STORAGE_KEYS.EXAM_RESET_META, JSON.stringify(effectiveResetMeta));
      // Pangkas langsung hasil lokal lama yang sudah di-reset dari perangkat lain
      try {
        const localCbt = getStoredCBTResults();
        if (localCbt.length > 0) {
          saveStoredCBTResults(filterExamResultsByResetMeta(localCbt, undefined, effectiveResetMeta));
        }
        const localTka = getStoredTKAResults();
        if (localTka.length > 0) {
          saveStoredTKAResults(filterExamResultsByResetMeta(localTka, 'tka', effectiveResetMeta));
        }
      } catch {}
    }

    let count = 0;
    normalizedIncoming.forEach((val, key) => {
      if (!isPersistentAppStorageKey(key)) return;
      if (key === STORAGE_KEYS.EXAM_RESET_META && isPartialRealtimeSync) return;
      if (val === undefined || val === null) return;

      if (isPartialRealtimeSync) {
        // Koleksi dedicated Firestore tetap menjadi single source of truth
        if (key === STORAGE_KEYS.TKA_SUBMISSIONS && tkaSubmissionsSeeded) return;
        if (key === STORAGE_KEYS.TKA_QUESTIONS && tkaQuestionsSeeded) return;
        if (key === STORAGE_KEYS.CBT_EXAMS && cbtExamsSeeded) return;

        // Gabungkan draft ujian per studentId agar siswa lain yang sedang ujian tidak terganggu
        if (
          (key === 'sekolahku_student_exam_drafts_v1' || key === 'sekolahku_tka_exam_drafts_v1') &&
          typeof val === 'object' &&
          !Array.isArray(val)
        ) {
          let localParsed: Record<string, any> = {};
          try {
            const rawLocal = localStorage.getItem(key);
            if (rawLocal) localParsed = JSON.parse(rawLocal) || {};
          } catch {}
          const nestedKey =
            key === 'sekolahku_student_exam_drafts_v1' ? 'draftsByExam' : 'draftsByKey';
          const merged = mergeDraftBucketsMap(
            localParsed,
            val,
            nestedKey,
            options?.currentStudentId
          );
          safeSetLocalStorage(key, JSON.stringify(merged));
          count++;
          return;
        }

        // Gabungkan hasil ujian CBT & TKA agar submit bersamaan tidak saling menimpa,
        // namun tetap mematuhi stempel waktu pengosongan data (effectiveResetMeta)
        if (
          (key === STORAGE_KEYS.CBT_RESULTS || key === STORAGE_KEYS.TKA_RESULTS) &&
          Array.isArray(val)
        ) {
          const isTkaKey = key === STORAGE_KEYS.TKA_RESULTS;
          const localArr = isTkaKey ? getStoredTKAResults() : getStoredCBTResults();
          const catHint = isTkaKey ? 'tka' : undefined;
          const cleanLocal = filterExamResultsByResetMeta(localArr, catHint, effectiveResetMeta);
          const cleanIncoming = filterExamResultsByResetMeta(val, catHint, effectiveResetMeta);
          const mergedArr = mergeExamResultsArrays(cleanLocal, cleanIncoming);
          if (isTkaKey) {
            saveStoredTKAResults(mergedArr);
          } else {
            saveStoredCBTResults(mergedArr);
          }
          count++;
          return;
        }

        // Gabungkan nilai asesmen per studentId agar submit mapel yang sama oleh siswa berbeda tetap utuh
        if (
          key.startsWith(`${STORAGE_KEYS.ASSESSMENTS}_`) &&
          typeof val === 'object' &&
          !Array.isArray(val)
        ) {
          let localAssess: Record<string, any> = {};
          try {
            const rawLocal = getMigratedLocalStorageItem(key, [
              key.replace(/^serbu21_data_assessments_data_/, 'sekolahku_assessments_data_'),
            ]);
            if (rawLocal) localAssess = JSON.parse(rawLocal) || {};
          } catch {}
          const mergedAssess: Record<string, any> = { ...localAssess };
          Object.keys(val).forEach((sid) => {
            const incomingStudent = val[sid];
            const localStudent = mergedAssess[sid];
            if (!localStudent) {
              mergedAssess[sid] = incomingStudent;
            } else {
              mergedAssess[sid] = {
                ...localStudent,
                ...incomingStudent,
                sumatif: { ...(localStudent.sumatif || {}), ...(incomingStudent.sumatif || {}) },
                remedial: { ...(localStudent.remedial || {}), ...(incomingStudent.remedial || {}) },
              };
            }
          });
          safeSetLocalStorage(key, JSON.stringify(mergedAssess));
          count++;
          return;
        }

        if (key === STORAGE_KEYS.EXAM_DELETION_LOG && Array.isArray(val)) {
          const mergedLog = mergeExamDeletionLogArrays(getStoredExamDeletionLog(), val);
          saveStoredExamDeletionLog(mergedLog);
          count++;
          return;
        }
      }

      if (key === STORAGE_KEYS.TKA_QUESTIONS && Array.isArray(val)) {
        const isStaffSession = (() => {
          try {
            const raw = localStorage.getItem('sekolahku_active_user');
            if (!raw) return false;
            const parsedUser = JSON.parse(raw);
            return Boolean(parsedUser?.role && parsedUser.role !== 'siswa');
          } catch {
            return false;
          }
        })();
        saveStoredTKAQuestions(isStaffSession ? val : val.map((q: any) => stripAnswerKeysFromQuestion(q)));
        count++;
        return;
      }
      if (key === STORAGE_KEYS.CBT_EXAMS && Array.isArray(val)) {
        const isStaffSession = (() => {
          try {
            const raw = localStorage.getItem('sekolahku_active_user');
            if (!raw) return false;
            const parsedUser = JSON.parse(raw);
            return Boolean(parsedUser?.role && parsedUser.role !== 'siswa');
          } catch {
            return false;
          }
        })();
        saveStoredCBTExams(isStaffSession ? val : val.map((ex: any) => stripAnswerKeysFromCbtExam(ex)));
        count++;
        return;
      }
      if (key === STORAGE_KEYS.STUDENTS && Array.isArray(val)) {
        if (val.length > 0) {
          saveStoredStudents(val);
          count++;
        }
        return;
      }
      if (key === STORAGE_KEYS.TEACHERS && Array.isArray(val)) {
        if (val.length > 0) {
          saveStoredTeachers(val);
          count++;
        }
        return;
      }
      if (key === STORAGE_KEYS.ATTENDANCE && typeof val === 'object') {
        if (!isEmptyCorePayload(val)) {
          saveStoredAttendance(val);
          count++;
        }
        return;
      }
      if (key === STORAGE_KEYS.TKA_SUBMISSIONS && Array.isArray(val)) {
        saveStoredTKASubmissions(val);
        count++;
        return;
      }
      if (key === STORAGE_KEYS.CBT_RESULTS && Array.isArray(val)) {
        saveStoredCBTResults(val);
        count++;
        return;
      }
      if (key === STORAGE_KEYS.TKA_RESULTS && Array.isArray(val)) {
        saveStoredTKAResults(val);
        count++;
        return;
      }

      if (key === STORAGE_KEYS.SUBJECTS_BY_CLASS && val && typeof val === 'object' && !Array.isArray(val)) {
        if (!isEmptyCorePayload(val)) {
          safeSetLocalStorage(key, JSON.stringify(syncSubjectsByClassPerGrade(val)));
          count++;
        }
        return;
      }

      if (typeof val === 'object') {
        safeSetLocalStorage(key, JSON.stringify(val));
      } else {
        safeSetLocalStorage(key, String(val));
      }
      count++;
    });
    return count;
  });
}

/**
 * Menjaga payload `school_data/primary_data` selalu aman di bawah batas 1 MiB Firestore.
 * Data siswa dan absensi selalu disimpan di koleksinya masing-masing, tidak di dokumen sentral.
 */
function buildSizeSafePrimaryPayload(basePayload: Record<string, any>): Record<string, any> {
  const cleanPayload: Record<string, any> = { ...basePayload };
  delete cleanPayload.students;
  delete cleanPayload.teachers;
  delete cleanPayload.attendance;
  delete cleanPayload.localStorageSnapshot;

  // Urutan prioritas field opsional bila ukuran mendekati batas 620 KB (datanya tetap aman di snapshot_chunk_*)
  const optionalLargeKeys = [
    'penilaianEkskul',
    'reportNotes',
    'subjectsByClass',
    'subjects',
    'profile',
    'kaldikDays',
  ];

  for (const key of optionalLargeKeys) {
    if (JSON.stringify(cleanPayload).length <= PRIMARY_DOC_SAFE_CHAR_LIMIT) {
      break;
    }
    delete cleanPayload[key];
  }

  return cleanPayload;
}

async function fetchCloudBackupSnapshot() {
  const tenantSnap = await getDoc(tenantDoc(BACKUP_DOC_PATH, BACKUP_DOC_ID));
  if (tenantSnap.exists()) return tenantSnap;
  return getDoc(doc(db, BACKUP_DOC_PATH, BACKUP_DOC_ID));
}

/**
 * Mengirim data ringan ke dokumen sentral `schools/{npsn}/school_data/primary_data`.
 */
export async function pushAllDataToCloud(
  payload: Partial<CloudSyncPayload>,
  username: string = 'admin'
): Promise<boolean> {
  if (isCurrentSessionReadOnly() || isFirestoreQuotaPaused()) return false;
  try {
    // Write-Guard: blokir field inti yang kosong agar array/map kosong tidak pernah menimpa Cloud
    const guardedPayload: Partial<CloudSyncPayload> = { ...(payload || {}) };
    if (guardedPayload.students !== undefined && isEmptyCorePayload(guardedPayload.students)) {
      delete guardedPayload.students;
    }
    if (guardedPayload.teachers !== undefined && isEmptyCorePayload(guardedPayload.teachers)) {
      delete guardedPayload.teachers;
    }
    if (guardedPayload.subjects !== undefined && isEmptyCorePayload(guardedPayload.subjects)) {
      delete guardedPayload.subjects;
    }
    if (guardedPayload.subjectsByClass !== undefined && isEmptyCorePayload(guardedPayload.subjectsByClass)) {
      delete guardedPayload.subjectsByClass;
    }
    if (guardedPayload.kaldikDays !== undefined && isEmptyCorePayload(guardedPayload.kaldikDays)) {
      delete guardedPayload.kaldikDays;
    }
    if (guardedPayload.attendance !== undefined && isEmptyCorePayload(guardedPayload.attendance)) {
      delete guardedPayload.attendance;
    }
    if (guardedPayload.reportNotes !== undefined && isEmptyCorePayload(guardedPayload.reportNotes)) {
      delete guardedPayload.reportNotes;
    }

    const fragmentKeys = Object.keys(guardedPayload).sort().join(',');
    if (!fragmentKeys) {
      return true;
    }
    const fragmentHash = computeStableHash(JSON.stringify(guardedPayload));
    if (fragmentKeys && lastPushFragmentHashes.get(fragmentKeys) === fragmentHash) {
      return true;
    }

    const docRef = tenantDoc(PRIMARY_DOC_PATH, PRIMARY_DOC_ID);
    const nextVersion = Date.now();
    const safeBody = buildSizeSafePrimaryPayload({
      ...guardedPayload,
      version: nextVersion,
      lastUpdated: new Date().toISOString(),
      updatedBy: username,
    });

    safeSetLocalStorage(LAST_PUSHED_VERSION_KEY, String(nextVersion));
    notifyCloudSyncState('syncing');

    await withFirestoreWriteTimeout(
      setDoc(
        docRef,
        {
          ...safeBody,
          students: deleteField(),
          teachers: deleteField(),
          attendance: deleteField(),
          localStorageSnapshot: deleteField(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      ),
      'pushAllDataToCloud',
      7000
    );
    if (fragmentKeys) {
      lastPushFragmentHashes.set(fragmentKeys, fragmentHash);
    }
    safeSetLocalStorage('sekolahku_last_cloud_sync', new Date().toISOString());
    notifyCloudSyncState('connected');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error) || isFirestoreQuotaPaused()) {
      markFirestoreQuotaPaused(error);
    } else {
      notifyCloudSyncState('offline');
    }
    console.error('Gagal mengirim data ke cloud:', error);
    return false;
  }
}

/**
 * Menarik data terbaru dari cloud Firestore untuk disinkronkan ke perangkat ini
 */
export async function pullAllDataFromCloud(): Promise<CloudSyncPayload | null> {
  try {
    const docRef = tenantDoc(PRIMARY_DOC_PATH, PRIMARY_DOC_ID);
    let snapshot = await getDoc(docRef);
    if (!snapshot.exists()) {
      snapshot = await getDoc(doc(db, PRIMARY_DOC_PATH, PRIMARY_DOC_ID));
    }
    if (snapshot.exists()) {
      const data = snapshot.data() as CloudSyncPayload;
      safeSetLocalStorage('sekolahku_last_cloud_sync', new Date().toISOString());
      return data;
    }
    return null;
  } catch (error) {
    console.error('Gagal menarik data dari cloud:', error);
    return null;
  }
}

/**
 * Listener realtime untuk perubahan data di perangkat lain (schools/{npsn}/school_data/primary_data)
 */
export function subscribeToCloudChanges(
  onDataChanged: (data: CloudSyncPayload) => void
): () => void {
  let checkedLegacy = false;
  try {
    const docRef = tenantDoc(PRIMARY_DOC_PATH, PRIMARY_DOC_ID);
    const unsubscribe = onSnapshot(
      docRef,
      (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data() as CloudSyncPayload;
          onDataChanged(data);
        } else if (!checkedLegacy && !snapshot.metadata?.fromCache) {
          checkedLegacy = true;
          void getDoc(doc(db, PRIMARY_DOC_PATH, PRIMARY_DOC_ID))
            .then((legacySnap) => {
              if (legacySnap.exists()) {
                onDataChanged(legacySnap.data() as CloudSyncPayload);
              }
            })
            .catch(() => {});
        }
      },
      (error) => {
        console.warn('Realtime cloud listener info:', error.message);
      }
    );
    return unsubscribe;
  } catch (e) {
    console.warn('Gagal memasang realtime sync:', e);
    return () => {};
  }
}

/**
 * Listener realtime untuk dokumen cadangan cloud (schools/{npsn}/backups/latest)
 */
export function subscribeToCloudBackupDoc(
  onUpdate: (meta: CloudBackupDocMeta | null) => void,
  onError?: (err: any) => void
): () => void {
  let checkedLegacy = false;
  try {
    const docRef = tenantDoc(BACKUP_DOC_PATH, BACKUP_DOC_ID);
    return onSnapshot(
      docRef,
      (snapshot) => {
        if (snapshot.exists()) {
          onUpdate(snapshot.data() as CloudBackupDocMeta);
        } else if (!checkedLegacy && !snapshot.metadata?.fromCache) {
          checkedLegacy = true;
          void getDoc(doc(db, BACKUP_DOC_PATH, BACKUP_DOC_ID))
            .then((legacySnap) => {
              onUpdate(legacySnap.exists() ? (legacySnap.data() as CloudBackupDocMeta) : null);
            })
            .catch(() => onUpdate(null));
        } else {
          onUpdate(null);
        }
      },
      (error) => {
        console.warn('Backup listener info:', error?.message);
        if (onError) onError(error);
      }
    );
  } catch (e) {
    if (onError) onError(e);
    return () => {};
  }
}

/**
 * Menulis cadangan penuh ke `schools/{npsn}/backups/latest` (dengan chunking otomatis bila besar).
 */
async function writeCloudBackupDocs(
  backupMap: Record<string, any>,
  username: string
): Promise<void> {
  guardReadOnlyFirestore('Tulis Cadangan Cloud');
  return runSerializedCloudWrite(async () => {
    const jsonStr = JSON.stringify(backupMap || {});
    const totalKeys = Object.keys(backupMap || {}).length;
    const chunkRevision = Date.now();

    if (jsonStr.length <= CHUNK_CHAR_LIMIT) {
      await setDoc(tenantDoc(BACKUP_DOC_PATH, BACKUP_DOC_ID), {
        id: BACKUP_DOC_ID,
        timestamp: new Date().toISOString(),
        version: '3.0',
        updatedBy: username,
        totalKeys,
        chunkCount: 0,
        chunkRevision,
        studentsStoredInCollection: true,
        dataJson: jsonStr,
      });
    } else {
      const chunkCount = await writeChunkedJsonDocs(
        BACKUP_DOC_PATH,
        BACKUP_CHUNK_PREFIX,
        backupMap,
        chunkRevision
      );
      await setDoc(tenantDoc(BACKUP_DOC_PATH, BACKUP_DOC_ID), {
        id: BACKUP_DOC_ID,
        timestamp: new Date().toISOString(),
        version: '3.0',
        updatedBy: username,
        totalKeys,
        chunkCount,
        chunkRevision,
        studentsStoredInCollection: true,
        dataJson: '',
      });
    }
  });
}

/**
 * Mengumpulkan semua metadata non-koleksi dan mengirimkannya secara aman (chunked) ke Firestore.
 */
async function pushSnapshotAndPrimaryDocs(
  username: string,
  options?: { restoreVersion?: number; force?: boolean; skipSnapshotChunks?: boolean }
): Promise<number> {
  guardReadOnlyFirestore('Sinkronisasi Snapshot Cloud');
  if (isFirestoreQuotaPaused()) return 0;
  return runSerializedCloudWrite(async () => {
    if (isFirestoreQuotaPaused()) return 0;
    const profile = getStoredProfile();
    const teachers = getStoredTeachers();
    const subjects = getStoredSubjects();
    const kaldikDays = getStoredKaldik();
    const reportNotes = getStoredReportNotes();
    const tkaDurations = getStoredTKADurations();
    const cbtDurations = getStoredCBTDurations();
    const cbtActivePackages = getStoredCBTActivePackages();
    const tkaActivePackages = getStoredTKAActivePackages();
    const examResultsResetMeta = getStoredExamResultsResetMeta();

    let ekskulList: any = [];
    try {
      const ek = localStorage.getItem('sekolahku_ekskul_list');
      if (ek) ekskulList = JSON.parse(ek);
    } catch {}

    let penilaianEkskul: any = {};
    try {
      const pe = localStorage.getItem('sekolahku_penilaian_ekskul');
      if (pe) penilaianEkskul = JSON.parse(pe);
    } catch {}

    let subjectsByClass: any = {};
    try {
      const sbc = getMigratedLocalStorageItem(STORAGE_KEYS.SUBJECTS_BY_CLASS);
      if (sbc) subjectsByClass = syncSubjectsByClassPerGrade(JSON.parse(sbc));
    } catch {}

    const cbtAcakSoal = localStorage.getItem('sekolahku_cbt_acak_soal') === 'true';
    const cbtAcakJawaban = localStorage.getItem('sekolahku_cbt_acak_jawaban') === 'true';
    const tkaAcakSoal = localStorage.getItem('sekolahku_tka_acak_soal') === 'true';
    const tkaAcakJawaban = localStorage.getItem('sekolahku_tka_acak_jawaban') === 'true';

    // Empty-Payload Write-Guard pada metadata inti
    const coreDraft: Record<string, any> = {
      profile,
      cbtAcakSoal,
      cbtAcakJawaban,
      tkaAcakSoal,
      tkaAcakJawaban,
      tkaDurations,
      cbtDurations,
      cbtActivePackages,
      tkaActivePackages,
      examResultsResetMeta,
    };
    if (!isEmptyCorePayload(teachers)) coreDraft.teachers = teachers;
    if (!isEmptyCorePayload(subjects)) coreDraft.subjects = subjects;
    if (!isEmptyCorePayload(subjectsByClass)) coreDraft.subjectsByClass = subjectsByClass;
    if (!isEmptyCorePayload(kaldikDays)) coreDraft.kaldikDays = kaldikDays;
    if (!isEmptyCorePayload(reportNotes)) coreDraft.reportNotes = reportNotes;
    if (!isEmptyCorePayload(ekskulList)) coreDraft.ekskulList = ekskulList;
    if (!isEmptyCorePayload(penilaianEkskul)) coreDraft.penilaianEkskul = penilaianEkskul;

    const primaryStableCore = buildSizeSafePrimaryPayload(coreDraft);

    const slimSnapshot = options?.skipSnapshotChunks
      ? null
      : collectPersistentLocalBackup({ excludeLargeCollections: true });

    const contentHash = computeStableHash(
      slimSnapshot
        ? `${JSON.stringify(slimSnapshot)}||${JSON.stringify(primaryStableCore)}`
        : `light||${JSON.stringify(primaryStableCore)}`
    );
    const prevHash = localStorage.getItem(LAST_SNAPSHOT_HASH_KEY) || '';
    const prevRev = Number(localStorage.getItem(LAST_SNAPSHOT_REV_KEY) || 0);
    if (!options?.force && !options?.restoreVersion && prevHash === contentHash && prevRev > 0) {
      return prevRev;
    }

    const revision = Math.max(Date.now(), prevRev + 1);
    safeSetLocalStorage(LAST_SNAPSHOT_REV_KEY, String(revision));
    safeSetLocalStorage(LAST_PUSHED_VERSION_KEY, String(revision));
    if (options?.restoreVersion) {
      safeSetLocalStorage(LAST_RESTORE_VERSION_KEY, String(options.restoreVersion));
    }

    notifyCloudSyncState('syncing');
    const snapshotChunkCount =
      slimSnapshot && !options?.skipSnapshotChunks
        ? await writeChunkedJsonDocs(
            PRIMARY_DOC_PATH,
            SNAPSHOT_CHUNK_PREFIX,
            slimSnapshot,
            revision
          )
        : 0;

    const primaryPayload = buildSizeSafePrimaryPayload({
      ...primaryStableCore,
      ...(snapshotChunkCount > 0
        ? { snapshotChunkCount, snapshotRevision: revision }
        : {}),
      ...(options?.restoreVersion ? { restoreVersion: options.restoreVersion } : {}),
      version: revision,
      lastUpdated: new Date().toISOString(),
      updatedBy: username,
    });

    await withFirestoreWriteTimeout(
      setDoc(
        tenantDoc(PRIMARY_DOC_PATH, PRIMARY_DOC_ID),
        {
          ...primaryPayload,
          students: deleteField(),
          teachers: deleteField(),
          attendance: deleteField(),
          localStorageSnapshot: deleteField(),
          serverTime: serverTimestamp(),
        },
        { merge: true }
      ),
      'pushSnapshotAndPrimaryDocs',
      7000
    );

    safeSetLocalStorage(LAST_SNAPSHOT_HASH_KEY, contentHash);
    safeSetLocalStorage('sekolahku_last_cloud_sync', new Date().toISOString());
    notifyCloudSyncState('connected');
    return revision;
  });
}

/**
 * Mengirim seluruh data localStorage (termasuk koleksi siswa, absensi, kaldik,
 * serta snapshot chunked untuk seluruh modul) ke cloud Firestore secara aman & real-time.
 */
export async function syncAllLocalToCloud(username: string = 'admin'): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Penuh ke Cloud');
  if (isFirestoreQuotaPaused()) return false;
  notifyCloudSyncState('syncing');
  try {
    const fullBackupMap = collectPersistentLocalBackup();
    await writeCloudBackupDocs(fullBackupMap, username);
    await pushSnapshotAndPrimaryDocs(username, { force: true });
    notifyCloudSyncState('connected');
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaPaused(err);
    } else {
      notifyCloudSyncState('offline');
    }
    console.error('Gagal sinkron penuh ke cloud:', err);
    return false;
  }
}

let moduleSyncTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Menjadwalkan sinkronisasi real-time otomatis (debounced & hemat kuota) untuk metadata modul ringan.
 * Tidak menulis ulang chunk snapshot penuh agar kuota tulis Firestore tidak cepat habis.
 */
export function scheduleRealtimeModuleSync(username?: string) {
  if (isCurrentSessionReadOnly() || isFirestoreQuotaPaused()) return;
  if (moduleSyncTimer) {
    clearTimeout(moduleSyncTimer);
  }
  moduleSyncTimer = setTimeout(async () => {
    if (isCurrentSessionReadOnly() || isFirestoreQuotaPaused()) return;
    try {
      const actor =
        username ||
        (() => {
          try {
            const raw = localStorage.getItem('sekolahku_active_user');
            return raw ? JSON.parse(raw).name || 'admin' : 'admin';
          } catch {
            return 'admin';
          }
        })();
      await pushSnapshotAndPrimaryDocs(actor, { skipSnapshotChunks: true });
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
      }
      console.warn('Auto module realtime sync warning:', err);
    }
  }, 12000);
}

export interface RestoreCloudResult {
  restoredKeysCount: number;
  studentsCount: number;
  attendanceCount: number;
  kaldikCount: number;
  restoreVersion: number;
}

/**
 * Memulihkan file cadangan JSON ke localStorage DAN langsung menyinkronkan seluruh koleksi
 * secara real-time ke Firebase Firestore (replace koleksi students & attendance agar bersih,
 * update settings/kaldik_days, tulis snapshot chunked ke school_data, dan backups/latest).
 */
export async function restoreBackupJsonToCloudRealtime(
  jsonString: string,
  username: string = 'admin'
): Promise<RestoreCloudResult> {
  guardReadOnlyFirestore('Pulihkan Backup JSON ke Cloud');
  const parsed = JSON.parse(jsonString);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Format file cadangan JSON tidak valid.');
  }

  // Batalkan auto-sync tertunda sebelum restore agar tidak menimpa data cadangan
  if (moduleSyncTimer) {
    clearTimeout(moduleSyncTimer);
    moduleSyncTimer = null;
  }

  const restoreVersion = Date.now();

  // 1. Terapkan seluruh kunci persistent ke localStorage lokal tanpa memicu hook auto-sync
  const isFullBackup = Object.keys(parsed).length >= 3;
  const restoredKeysCount = applyBackupMapToLocalStorage(parsed, {
    replaceAllNonSession: isFullBackup,
  });

  // 2. Ganti penuh koleksi 'students' di Firestore (hapus siswa usang + tulis siswa cadangan)
  const rawRestoredStudents = parsed[STORAGE_KEYS.STUDENTS] ?? parsed.sekolahku_students;
  const restoredStudents: Student[] = Array.isArray(rawRestoredStudents)
    ? rawRestoredStudents
    : getStoredStudents();
  await replaceStudentsInFirestore(restoredStudents, username);

  // 2b. Ganti penuh koleksi 'teachers' di Firestore (maksimal 60 guru/pegawai)
  const rawRestoredTeachers = parsed[STORAGE_KEYS.TEACHERS] ?? parsed.sekolahku_teachers;
  const restoredTeachers: Teacher[] = Array.isArray(rawRestoredTeachers)
    ? rawRestoredTeachers
    : getStoredTeachers();
  await replaceTeachersInFirestore(restoredTeachers);

  // 3. Ganti penuh koleksi 'attendance' di Firestore (hapus absensi usang + tulis absensi cadangan)
  const rawAttendance = parsed[STORAGE_KEYS.ATTENDANCE] ?? parsed.sekolahku_attendance_records;
  let attendanceList: AttendanceRecordItem[] = [];
  if (rawAttendance && typeof rawAttendance === 'object' && !Array.isArray(rawAttendance)) {
    attendanceList = Object.entries(rawAttendance)
      .map(([key, val]: [string, any]) => ({
        id: val?.id || key,
        studentId: val?.studentId || '',
        date: val?.date || '',
        status: val?.status || 'H',
        time: val?.time || '07:00',
      }))
      .filter((r) => Boolean(r.studentId && r.date));
    await replaceAttendanceInFirestore(attendanceList);
  } else {
    const existingAtt = getStoredAttendance();
    attendanceList = Object.values(existingAtt);
  }

  // 4. Sinkronkan Kaldik ke settings/kaldik_days
  const rawRestoredKaldik = parsed[STORAGE_KEYS.KALDIK] ?? parsed.sekolahku_kaldik_holidays;
  const restoredKaldik: KaldikDay[] = Array.isArray(rawRestoredKaldik)
    ? rawRestoredKaldik
    : getStoredKaldik();
  await saveKaldikToFirestore(restoredKaldik);

  // 4b. Ganti penuh koleksi 'tka_questions' di Firestore agar Bank Soal TKA ikut realtime
  const rawRestoredTkaQuestions = parsed[STORAGE_KEYS.TKA_QUESTIONS] ?? parsed.sekolahku_tka_questions;
  const restoredTkaQuestions = Array.isArray(rawRestoredTkaQuestions)
    ? rawRestoredTkaQuestions
    : getStoredTKAQuestions();
  await replaceTkaQuestionsInFirestore(restoredTkaQuestions);

  // 4c. Ganti penuh koleksi 'cbt_exams' di Firestore agar Paket Soal CBT ikut realtime
  const rawRestoredCbtExams = parsed[STORAGE_KEYS.CBT_EXAMS] ?? parsed.sekolahku_cbt_exams;
  const restoredCbtExams = Array.isArray(rawRestoredCbtExams)
    ? rawRestoredCbtExams
    : getStoredCBTExams();
  await replaceCbtExamsInFirestore(restoredCbtExams);

  // 4d. Ganti penuh koleksi 'tka_submissions' di Firestore agar Rekap & Hasil TKA (120+ siswa) ikut realtime
  const rawRestoredTkaSubs = parsed[STORAGE_KEYS.TKA_SUBMISSIONS] ?? parsed.sekolahku_tka_submissions;
  const restoredTkaSubs = Array.isArray(rawRestoredTkaSubs)
    ? rawRestoredTkaSubs
    : getStoredTKASubmissions();
  await replaceTkaSubmissionsInFirestore(restoredTkaSubs);

  // 5. Simpan cadangan penuh ke backups/latest (chunked otomatis bila > 250 KB)
  const fullBackupMap = collectPersistentLocalBackup();
  await writeCloudBackupDocs(fullBackupMap, username);

  // 6. Tulis snapshot chunked + dokumen sentral ringan school_data/primary_data (memicu onSnapshot di semua perangkat!)
  await pushSnapshotAndPrimaryDocs(username, { restoreVersion });

  dispatchCloudSyncEvents();

  return {
    restoredKeysCount,
    studentsCount: restoredStudents.length,
    attendanceCount: attendanceList.length,
    kaldikCount: restoredKaldik.length,
    restoreVersion,
  };
}

/**
 * Menarik cadangan terbaru langsung dari Firebase Firestore
 * (backups/latest + chunks + school_data + snapshot chunks + students + attendance + kaldik)
 * dan menerapkannya secara real-time ke aplikasi.
 */
export async function pullBackupFromCloudRealtime(): Promise<{
  restoredKeysCount: number;
  studentsCount: number;
  attendanceCount: number;
}> {
  let restoredKeysCount = 0;

  const [
    backupSnap,
    primaryCloud,
    firestoreStudents,
    firestoreTeachers,
    firestoreAttendance,
    firestoreKaldik,
    firestoreTkaQuestions,
    firestoreCbtExams,
    firestoreTkaSubmissions,
  ] = await Promise.all([
    fetchCloudBackupSnapshot(),
    pullAllDataFromCloud(),
    fetchStudentsFromFirestore(),
    fetchTeachersFromFirestore(),
    fetchAttendanceFromFirestore(),
    fetchKaldikFromFirestore(),
    fetchTkaQuestionsFromFirestore(),
    fetchCbtExamsFromFirestore(),
    fetchTkaSubmissionsFromFirestore(),
  ]);

  runWithoutStorageSync(() => {
    // Akan diisi dari async chunks di bawah sebelum blok ini tidak perlu async
  });

  if (backupSnap.exists()) {
    const bData = backupSnap.data() as CloudBackupDocMeta;
    let parsedBackup: Record<string, any> | null = null;
    if (bData?.chunkCount && bData.chunkCount > 0) {
      parsedBackup = await readChunkedJsonDocs(
        BACKUP_DOC_PATH,
        BACKUP_CHUNK_PREFIX,
        bData.chunkCount,
        bData.chunkRevision
      );
    } else if (bData?.dataJson) {
      try {
        parsedBackup = JSON.parse(bData.dataJson);
      } catch {}
    }
    if (parsedBackup) {
      restoredKeysCount += applyBackupMapToLocalStorage(parsedBackup);
    }
  }

  if (primaryCloud?.snapshotChunkCount && primaryCloud.snapshotChunkCount > 0) {
    const snapshotMap = await pullSnapshotChunksFromCloud(
      primaryCloud.snapshotChunkCount,
      primaryCloud.snapshotRevision
    );
    if (snapshotMap) {
      restoredKeysCount += applyBackupMapToLocalStorage(snapshotMap);
    }
  }

  runWithoutStorageSync(() => {
    if (primaryCloud?.localStorageSnapshot) {
      restoredKeysCount += applyBackupMapToLocalStorage(primaryCloud.localStorageSnapshot);
    }
    if (primaryCloud?.profile) {
      safeSetLocalStorage(STORAGE_KEYS.PROFILE, JSON.stringify(primaryCloud.profile));
      restoredKeysCount++;
    }
    if (Array.isArray(primaryCloud?.teachers) && primaryCloud.teachers.length > 0) {
      saveStoredTeachers(primaryCloud.teachers);
      restoredKeysCount++;
    }
    if (primaryCloud?.subjectsByClass && !isEmptyCorePayload(primaryCloud.subjectsByClass)) {
      safeSetLocalStorage(
        STORAGE_KEYS.SUBJECTS_BY_CLASS,
        JSON.stringify(syncSubjectsByClassPerGrade(primaryCloud.subjectsByClass))
      );
      restoredKeysCount++;
    }
    if (primaryCloud?.reportNotes && !isEmptyCorePayload(primaryCloud.reportNotes)) {
      safeSetLocalStorage(STORAGE_KEYS.NOTES, JSON.stringify(primaryCloud.reportNotes));
      restoredKeysCount++;
    }
    if (primaryCloud?.ekskulList) {
      safeSetLocalStorage('sekolahku_ekskul_list', JSON.stringify(primaryCloud.ekskulList));
      restoredKeysCount++;
    }
    if (primaryCloud?.penilaianEkskul) {
      safeSetLocalStorage(
        'sekolahku_penilaian_ekskul',
        JSON.stringify(primaryCloud.penilaianEkskul)
      );
      restoredKeysCount++;
    }
    if (primaryCloud?.tkaDurations) {
      saveStoredTKADurations(primaryCloud.tkaDurations);
      restoredKeysCount++;
    }

    if (firestoreStudents.length > 0) {
      saveStoredStudents(firestoreStudents);
      safeSetLocalStorage('sekolahku_students_seeded', 'true');
    }
    if (firestoreTeachers.length > 0) {
      saveStoredTeachers(firestoreTeachers);
      safeSetLocalStorage('sekolahku_teachers_seeded', 'true');
    }
    if (Object.keys(firestoreAttendance).length > 0) {
      saveStoredAttendance(firestoreAttendance);
      safeSetLocalStorage('sekolahku_attendance_seeded', 'true');
    }
    if (firestoreKaldik && firestoreKaldik.length > 0) {
      saveStoredKaldik(firestoreKaldik);
    }
    if (firestoreTkaQuestions && firestoreTkaQuestions.length > 0) {
      saveStoredTKAQuestions(firestoreTkaQuestions);
      safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
    }
    if (firestoreCbtExams && firestoreCbtExams.length > 0) {
      saveStoredCBTExams(firestoreCbtExams);
      safeSetLocalStorage('sekolahku_cbt_exams_seeded', 'true');
    }
    if (firestoreTkaSubmissions && firestoreTkaSubmissions.length > 0) {
      const pendingSubs = getPendingTkaSubmissions();
      const mergedSubs = mergeTkaSubmissionLists(firestoreTkaSubmissions, pendingSubs);
      saveStoredTKASubmissions(mergedSubs);
      safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    }

    const rev = primaryCloud?.snapshotRevision || primaryCloud?.restoreVersion || primaryCloud?.version;
    if (rev) {
      safeSetLocalStorage(LAST_SNAPSHOT_REV_KEY, String(rev));
      safeSetLocalStorage(LAST_PUSHED_VERSION_KEY, String(rev));
    }
  });

  // Rekonsiliasi hasil TKA yang tersimpan di cbt_results/backups apabila belum masuk ke koleksi tka_submissions
  await reconcileTkaFromCloudBackup().catch(() => {});

  dispatchCloudSyncEvents();

  return {
    restoredKeysCount,
    studentsCount: firestoreStudents.length,
    attendanceCount: Object.keys(firestoreAttendance).length,
  };
}

function filterTkaSubmissionsByResetMeta(
  subs: TKASubmissionItem[],
  resetMeta: ExamResultsResetMeta
): TKASubmissionItem[] {
  const list = Array.isArray(subs) ? subs : [];
  const tkaClearedAt = Number(resetMeta?.tkaClearedAt || 0);
  const paketEntries = Object.entries(resetMeta?.paketClearedAt || {});
  const deletedTkaIds = resetMeta?.deletedTkaIds || {};
  if (
    !tkaClearedAt &&
    paketEntries.length === 0 &&
    Object.keys(deletedTkaIds).length === 0
  ) {
    return list;
  }

  return list.filter((sub) => {
    if (!sub || typeof sub !== 'object') return false;
    const parsedTs = sub.updatedAt ? Date.parse(sub.updatedAt) : 0;
    const ts = Number.isFinite(parsedTs) ? parsedTs : 0;
    if (tkaClearedAt > 0 && ts <= tkaClearedAt) {
      return false;
    }
    const deletedTs = sub.id ? Number(deletedTkaIds[sub.id] || 0) : 0;
    if (deletedTs > 0 && ts <= deletedTs) {
      return false;
    }
    const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    for (const [key, clearedTs] of paketEntries) {
      const clearTime = Number(clearedTs || 0);
      if (clearTime <= 0 || ts > clearTime) continue;
      const parts = key.split('::');
      if (parts[0] === 'tka' && parts[1] && parts[1] === basePaket) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Memulihkan & menggabungkan hasil pengerjaan TKA siswa yang mungkin tersimpan
 * di `backups/latest`, `school_data` snapshot, antrean pending lokal, atau `sekolahku_cbt_results`
 * ke koleksi dedicated `tka_submissions` di Firestore.
 */
export async function reconcileTkaFromCloudBackup(options?: {
  ignoreResetMeta?: boolean;
}): Promise<{
  recoveredCount: number;
  syncedCount: number;
}> {
  const ignoreResetMeta = Boolean(options?.ignoreResetMeta);
  try {
    if (ignoreResetMeta) {
      runWithoutStorageSync(() => {
        clearTkaResetMetaFromStorage();
      });
    }

    await flushPendingTkaSubmissionsToFirestore().catch(() => 0);

    const [backupSnap, primaryCloud, firestoreTkaSubs, firestoreStudents] = await Promise.all([
      fetchCloudBackupSnapshot(),
      pullAllDataFromCloud(),
      fetchTkaSubmissionsFromFirestore(),
      fetchStudentsFromFirestore(),
    ]);

    let parsedBackup: Record<string, any> | null = null;
    if (backupSnap.exists()) {
      const bData = backupSnap.data() as CloudBackupDocMeta;
      if (bData?.chunkCount && bData.chunkCount > 0) {
        parsedBackup = await readChunkedJsonDocs(
          BACKUP_DOC_PATH,
          BACKUP_CHUNK_PREFIX,
          bData.chunkCount,
          bData.chunkRevision
        );
      } else if (bData?.dataJson) {
        try {
          parsedBackup = JSON.parse(bData.dataJson);
        } catch {}
      }
    }

    let snapshotMap: Record<string, any> | null = null;
    if (primaryCloud?.snapshotChunkCount && primaryCloud.snapshotChunkCount > 0) {
      snapshotMap = await pullSnapshotChunksFromCloud(
        primaryCloud.snapshotChunkCount,
        primaryCloud.snapshotRevision
      );
    }

    let effectiveResetMeta: ExamResultsResetMeta = {};
    if (!ignoreResetMeta) {
      effectiveResetMeta = mergeExamResultsResetMeta(
        getStoredExamResultsResetMeta(),
        primaryCloud?.examResultsResetMeta
      );
      if (snapshotMap?.sekolahku_exam_results_reset_meta) {
        effectiveResetMeta = mergeExamResultsResetMeta(
          effectiveResetMeta,
          snapshotMap.sekolahku_exam_results_reset_meta
        );
      }
      if (parsedBackup?.sekolahku_exam_results_reset_meta) {
        effectiveResetMeta = mergeExamResultsResetMeta(
          effectiveResetMeta,
          parsedBackup.sekolahku_exam_results_reset_meta
        );
      }
      if (Object.keys(effectiveResetMeta).length > 0) {
        runWithoutStorageSync(() => {
          saveStoredExamResultsResetMeta(effectiveResetMeta);
        });
      }
    }

    const studentsList = firestoreStudents.length > 0 ? firestoreStudents : getStoredStudents();

    const rawCbtPool = [
      ...(ignoreResetMeta ? [] : getStoredCBTResults()),
      ...(Array.isArray(parsedBackup?.sekolahku_cbt_results) ? parsedBackup!.sekolahku_cbt_results : []),
      ...(Array.isArray(snapshotMap?.sekolahku_cbt_results) ? snapshotMap!.sekolahku_cbt_results : []),
    ];
    if (ignoreResetMeta) {
      rawCbtPool.push(...getStoredCBTResults());
    }

    const allTkaResults = [
      ...getStoredTKAResults(),
      ...(Array.isArray(parsedBackup?.sekolahku_tka_results) ? parsedBackup!.sekolahku_tka_results : []),
      ...(Array.isArray(snapshotMap?.sekolahku_tka_results) ? snapshotMap!.sekolahku_tka_results : []),
    ];

    const candidateBackupSubs: TKASubmissionItem[] = [
      ...getPendingTkaSubmissions(),
      ...getStoredTKASubmissions(),
      ...(Array.isArray(parsedBackup?.sekolahku_tka_submissions) ? parsedBackup!.sekolahku_tka_submissions : []),
      ...(Array.isArray(snapshotMap?.sekolahku_tka_submissions) ? snapshotMap!.sekolahku_tka_submissions : []),
    ];
    const validBackupSubs = ignoreResetMeta
      ? candidateBackupSubs
      : filterTkaSubmissionsByResetMeta(candidateBackupSubs, effectiveResetMeta);

    const { recoveredItems } = reconcileTkaResultsToSubmissions({
      cbtResults: rawCbtPool,
      tkaResults: allTkaResults,
      existingSubmissions: firestoreTkaSubs,
      students: studentsList,
      resetMeta: ignoreResetMeta ? {} : effectiveResetMeta,
    });

    const mergedRaw = mergeTkaSubmissionLists(
      ignoreResetMeta ? firestoreTkaSubs : filterTkaSubmissionsByResetMeta(firestoreTkaSubs, effectiveResetMeta),
      [...validBackupSubs, ...recoveredItems]
    );
    const { alignedSubmissions: mergedAll, staleDocIds } = alignTkaSubmissionsWithStudents(
      mergedRaw,
      studentsList
    );

    const firestoreMap = new Map(firestoreTkaSubs.map((s) => [s.id, s]));
    const itemsToUpload = mergedAll.filter((item) => {
      const existing = firestoreMap.get(item.id);
      if (!existing) return true;
      if (
        existing.kelas !== item.kelas ||
        existing.studentName !== item.studentName ||
        (existing.nisn || '') !== (item.nisn || '') ||
        existing.studentId !== item.studentId
      ) {
        return true;
      }
      const existingCompletedLen = Array.isArray(existing.completedMapels) ? existing.completedMapels.length : 0;
      const newCompletedLen = Array.isArray(item.completedMapels) ? item.completedMapels.length : 0;
      if (newCompletedLen > existingCompletedLen) return true;
      if ((item.updatedAt || '') > (existing.updatedAt || '') && item.skorTotal !== existing.skorTotal) {
        return true;
      }
      return false;
    });

    if (staleDocIds.length > 0) {
      await deleteTkaSubmissionDocsInFirestore(staleDocIds);
    }
    if (itemsToUpload.length > 0) {
      await saveTkaSubmissionsBatchToFirestore(itemsToUpload);
    }

    if (mergedAll.length > 0 || firestoreTkaSubs.length > 0) {
      runWithoutStorageSync(() => {
        saveStoredTKASubmissions(mergedAll);
      });
      safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
      if (ignoreResetMeta && itemsToUpload.length > 0 && !isFirestoreQuotaPaused()) {
        await pushSnapshotAndPrimaryDocs('admin').catch(() => 0);
      }
      dispatchCloudSyncEvents();
    }

    return {
      recoveredCount: itemsToUpload.length,
      syncedCount: mergedAll.length,
    };
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Reconcile TKA from cloud backup warning:', err);
    return { recoveredCount: 0, syncedCount: 0 };
  }
}

/**
 * Menarik & menggabungkan log riwayat penghapusan nilai TKA/CBT dari Cloud Snapshot & Backup.
 */
export async function syncDeletionLogFromCloud(): Promise<ExamDeletionLogEntry[]> {
  try {
    const [backupSnap, primaryCloud] = await Promise.all([
      fetchCloudBackupSnapshot(),
      pullAllDataFromCloud(),
    ]);

    let incomingLogs: ExamDeletionLogEntry[] = [];
    if (backupSnap.exists()) {
      const bData = backupSnap.data() as CloudBackupDocMeta;
      let parsedBackup: Record<string, any> | null = null;
      if (bData?.chunkCount && bData.chunkCount > 0) {
        parsedBackup = await readChunkedJsonDocs(
          BACKUP_DOC_PATH,
          BACKUP_CHUNK_PREFIX,
          bData.chunkCount,
          bData.chunkRevision
        );
      } else if (bData?.dataJson) {
        try {
          parsedBackup = JSON.parse(bData.dataJson);
        } catch {}
      }
      if (Array.isArray(parsedBackup?.sekolahku_exam_deletion_log)) {
        incomingLogs = [...incomingLogs, ...parsedBackup!.sekolahku_exam_deletion_log];
      }
    }

    if (primaryCloud?.snapshotChunkCount && primaryCloud.snapshotChunkCount > 0) {
      const snapshotMap = await pullSnapshotChunksFromCloud(
        primaryCloud.snapshotChunkCount,
        primaryCloud.snapshotRevision
      );
      if (Array.isArray(snapshotMap?.sekolahku_exam_deletion_log)) {
        incomingLogs = [...incomingLogs, ...snapshotMap!.sekolahku_exam_deletion_log];
      }
    }

    if (incomingLogs.length > 0) {
      const merged = mergeExamDeletionLogArrays(getStoredExamDeletionLog(), incomingLogs);
      runWithoutStorageSync(() => {
        saveStoredExamDeletionLog(merged);
      });
      return merged;
    }
    return getStoredExamDeletionLog();
  } catch {
    return getStoredExamDeletionLog();
  }
}

/**
 * Memulihkan satu entri nilai TKA atau CBT yang terhapus dari log riwayat penghapusan.
 */
export async function restoreDeletionLogEntryFromLog(
  logId: string,
  actorName: string = 'Admin/Guru'
): Promise<{ ok: boolean; category?: 'tka' | 'cbt'; message: string }> {
  guardReadOnlyFirestore('Pulihkan Log Penghapusan Ujian');
  const logs = getStoredExamDeletionLog();
  const entry = logs.find((item) => item.logId === logId);
  if (!entry) {
    return { ok: false, message: 'Entri log penghapusan tidak ditemukan.' };
  }

  if (entry.category === 'tka') {
    let restoredSub: TKASubmissionItem | null = null;
    if (entry.snapshotTkaSubmission) {
      restoredSub = restoreSingleTkaSubmissionToStorage(
        entry.snapshotTkaSubmission as TKASubmissionItem,
        entry.snapshotTkaResults
      );
    } else if (Array.isArray(entry.snapshotTkaResults) && entry.snapshotTkaResults.length > 0) {
      const rec = reconcileTkaResultsToSubmissions({
        cbtResults: [],
        tkaResults: entry.snapshotTkaResults,
        existingSubmissions: getStoredTKASubmissions(),
        students: getStoredStudents(),
        resetMeta: {},
      });
      if (rec.recoveredItems.length > 0) {
        restoredSub = restoreSingleTkaSubmissionToStorage(
          rec.recoveredItems[0],
          entry.snapshotTkaResults
        );
      }
    }

    if (!restoredSub) {
      // Fallback: pindai cloud backup berdasarkan studentId
      const byId = await recoverDeletedExamDataByStudentId({
        studentId: entry.studentId,
        category: 'tka',
        actorName,
      });
      if (byId.recoveredTkaCount > 0) {
        return {
          ok: true,
          category: 'tka',
          message: `Berhasil memulihkan ${byId.recoveredTkaCount} data TKA untuk ${entry.studentName} (${entry.studentId}).`,
        };
      }
      return {
        ok: false,
        category: 'tka',
        message: 'Snapshot nilai TKA untuk entri ini tidak tersedia di log maupun cadangan cloud.',
      };
    }

    await saveTkaSubmissionToFirestore(restoredSub).catch(() => false);
    markExamDeletionLogRestored((item) => item.logId === logId, actorName);
    await syncAllLocalToCloud(actorName).catch(() => false);
    dispatchCloudSyncEvents();
    return {
      ok: true,
      category: 'tka',
      message: `Nilai TKA "${entry.studentName}" (${entry.paket}) berhasil dipulihkan!`,
    };
  }

  // CBT recovery
  if (!entry.snapshotCbtResult) {
    const byId = await recoverDeletedExamDataByStudentId({
      studentId: entry.studentId,
      category: 'cbt',
      actorName,
    });
    if (byId.recoveredCbtCount > 0) {
      return {
        ok: true,
        category: 'cbt',
        message: `Berhasil memulihkan ${byId.recoveredCbtCount} data CBT untuk ${entry.studentName} (${entry.studentId}).`,
      };
    }
    return {
      ok: false,
      category: 'cbt',
      message: 'Snapshot nilai CBT untuk entri ini tidak tersedia.',
    };
  }

  restoreSingleCbtResultToStorage(entry.snapshotCbtResult);
  markExamDeletionLogRestored((item) => item.logId === logId, actorName);
  await syncAllLocalToCloud(actorName).catch(() => false);
  dispatchCloudSyncEvents();
  return {
    ok: true,
    category: 'cbt',
    message: `Nilai CBT "${entry.studentName}" (${entry.mapel || entry.paket}) berhasil dipulihkan!`,
  };
}

/**
 * Memulihkan secara spesifik nilai TKA &/atau CBT milik satu siswa berdasarkan ID Siswa
 * dari kombinasi Log Penghapusan lokal/cloud, Cloud Backup (`backups/latest`), Snapshot, & koleksi Firestore.
 */
export async function recoverDeletedExamDataByStudentId(params: {
  studentId: string;
  category?: 'all' | 'tka' | 'cbt';
  actorName?: string;
}): Promise<{
  recoveredTkaCount: number;
  recoveredCbtCount: number;
  studentName?: string;
}> {
  guardReadOnlyFirestore('Pulihkan Data Ujian Siswa');
  const rawInputId = (params.studentId || '').trim();
  const category = params.category || 'all';
  const actorName = params.actorName || 'Admin/Guru';
  if (!rawInputId) {
    return { recoveredTkaCount: 0, recoveredCbtCount: 0 };
  }

  const studentsList = getStoredStudents();
  const matchedStudent = studentsList.find(
    (s) =>
      s.id === rawInputId ||
      s.id.toLowerCase() === rawInputId.toLowerCase() ||
      (s.nisn && s.nisn === rawInputId)
  );
  const targetStudentId = matchedStudent?.id || rawInputId;
  const studentName = matchedStudent?.nama;

  clearDeletionResetSuppressions({ studentId: targetStudentId });

  const logs = getStoredExamDeletionLog();
  const matchingLogs = logs.filter(
    (entry) =>
      (entry.studentId === targetStudentId ||
        entry.studentId.toLowerCase() === rawInputId.toLowerCase()) &&
      (category === 'all' || entry.category === category)
  );

  let recoveredTkaCount = 0;
  let recoveredCbtCount = 0;
  const uploadedTkaSubs: TKASubmissionItem[] = [];

  // 1. Pulihkan dari Log Penghapusan lokal terlebih dahulu
  const activeTkaBefore = getStoredTKASubmissions();
  const activeTkaKeys = new Set(
    activeTkaBefore
      .filter((s) => s.studentId === targetStudentId)
      .map((s) => `${s.id}::${s.paketDasar || extractBaseTkaPaket(s.paket)}`)
  );

  if (category === 'all' || category === 'tka') {
    matchingLogs
      .filter((l) => l.category === 'tka')
      .forEach((entry) => {
        if (entry.snapshotTkaSubmission) {
          const restored = restoreSingleTkaSubmissionToStorage(
            entry.snapshotTkaSubmission as TKASubmissionItem,
            entry.snapshotTkaResults
          );
          uploadedTkaSubs.push(restored);
          recoveredTkaCount++;
          activeTkaKeys.add(
            `${restored.id}::${restored.paketDasar || extractBaseTkaPaket(restored.paket)}`
          );
        }
      });
  }

  if (category === 'all' || category === 'cbt') {
    matchingLogs
      .filter((l) => l.category === 'cbt' && l.snapshotCbtResult)
      .forEach((entry) => {
        if (entry.snapshotCbtResult) {
          restoreSingleCbtResultToStorage(entry.snapshotCbtResult);
          recoveredCbtCount++;
        }
      });
  }

  // 2. Pindai Cloud Backup, Snapshot, & Firestore untuk data milik studentId tersebut yang mungkin terhapus sebelum pencatatan log
  try {
    const [backupSnap, primaryCloud, firestoreTkaSubs] = await Promise.all([
      fetchCloudBackupSnapshot(),
      pullAllDataFromCloud(),
      category === 'all' || category === 'tka'
        ? fetchTkaSubmissionsFromFirestore()
        : Promise.resolve([] as TKASubmissionItem[]),
    ]);

    let parsedBackup: Record<string, any> | null = null;
    if (backupSnap.exists()) {
      const bData = backupSnap.data() as CloudBackupDocMeta;
      if (bData?.chunkCount && bData.chunkCount > 0) {
        parsedBackup = await readChunkedJsonDocs(
          BACKUP_DOC_PATH,
          BACKUP_CHUNK_PREFIX,
          bData.chunkCount,
          bData.chunkRevision
        );
      } else if (bData?.dataJson) {
        try {
          parsedBackup = JSON.parse(bData.dataJson);
        } catch {}
      }
    }

    let snapshotMap: Record<string, any> | null = null;
    if (primaryCloud?.snapshotChunkCount && primaryCloud.snapshotChunkCount > 0) {
      snapshotMap = await pullSnapshotChunksFromCloud(
        primaryCloud.snapshotChunkCount,
        primaryCloud.snapshotRevision
      );
    }

    if (category === 'all' || category === 'tka') {
      const isForTargetStudent = (s: { studentId?: string; nisn?: string }) =>
        s.studentId === targetStudentId ||
        (s.studentId || '').toLowerCase() === rawInputId.toLowerCase() ||
        Boolean(matchedStudent?.nisn && s.nisn === matchedStudent.nisn);

      const candidateSubs: TKASubmissionItem[] = [
        ...firestoreTkaSubs.filter(isForTargetStudent),
        ...(Array.isArray(parsedBackup?.sekolahku_tka_submissions)
          ? parsedBackup!.sekolahku_tka_submissions.filter(isForTargetStudent)
          : []),
        ...(Array.isArray(snapshotMap?.sekolahku_tka_submissions)
          ? snapshotMap!.sekolahku_tka_submissions.filter(isForTargetStudent)
          : []),
      ];

      const candidateCbtTka = [
        ...(Array.isArray(parsedBackup?.sekolahku_cbt_results)
          ? parsedBackup!.sekolahku_cbt_results.filter(isForTargetStudent)
          : []),
        ...(Array.isArray(snapshotMap?.sekolahku_cbt_results)
          ? snapshotMap!.sekolahku_cbt_results.filter(isForTargetStudent)
          : []),
      ];
      const candidateTkaResults = [
        ...(Array.isArray(parsedBackup?.sekolahku_tka_results)
          ? parsedBackup!.sekolahku_tka_results.filter(isForTargetStudent)
          : []),
        ...(Array.isArray(snapshotMap?.sekolahku_tka_results)
          ? snapshotMap!.sekolahku_tka_results.filter(isForTargetStudent)
          : []),
      ];

      const { recoveredItems } = reconcileTkaResultsToSubmissions({
        cbtResults: candidateCbtTka,
        tkaResults: candidateTkaResults,
        existingSubmissions: candidateSubs,
        students: studentsList,
        resetMeta: {},
      });

      const mergedStudentSubs = mergeTkaSubmissionLists(candidateSubs, recoveredItems);
      mergedStudentSubs.forEach((sub) => {
        const key = `${sub.id}::${sub.paketDasar || extractBaseTkaPaket(sub.paket)}`;
        if (!activeTkaKeys.has(key)) {
          const restored = restoreSingleTkaSubmissionToStorage(sub);
          uploadedTkaSubs.push(restored);
          activeTkaKeys.add(key);
          recoveredTkaCount++;
        }
      });
    }

    if (category === 'all' || category === 'cbt') {
      const currentCbt = getStoredCBTResults().filter((r) => !isTkaResultEntry(r));
      const cbtSig = (r: CBTExamResult) =>
        `${r.examId || ''}__${r.studentId || ''}__${r.mapel || ''}__${r.tanggal || ''}__${r.waktuSelesai || ''}`;
      const existingCbtSigs = new Set(currentCbt.map(cbtSig));

      const isForTargetCbt = (r: CBTExamResult) =>
        !isTkaResultEntry(r) &&
        (r.studentId === targetStudentId ||
          (r.studentId || '').toLowerCase() === rawInputId.toLowerCase() ||
          Boolean(matchedStudent?.nisn && r.nisn === matchedStudent.nisn));

      const cloudCbtCandidates: CBTExamResult[] = [
        ...(Array.isArray(parsedBackup?.sekolahku_cbt_results)
          ? parsedBackup!.sekolahku_cbt_results.filter(isForTargetCbt)
          : []),
        ...(Array.isArray(snapshotMap?.sekolahku_cbt_results)
          ? snapshotMap!.sekolahku_cbt_results.filter(isForTargetCbt)
          : []),
      ];

      cloudCbtCandidates.forEach((res) => {
        const s = cbtSig(res);
        if (!existingCbtSigs.has(s)) {
          restoreSingleCbtResultToStorage(res);
          existingCbtSigs.add(s);
          recoveredCbtCount++;
        }
      });
    }
  } catch (err) {
    console.warn('Recover by studentId cloud scan warning:', err);
  }

  if (uploadedTkaSubs.length > 0) {
    await saveTkaSubmissionsBatchToFirestore(uploadedTkaSubs).catch(() => false);
  }

  if (recoveredTkaCount > 0 || recoveredCbtCount > 0) {
    markExamDeletionLogRestored(
      (entry) =>
        (entry.studentId === targetStudentId ||
          entry.studentId.toLowerCase() === rawInputId.toLowerCase()) &&
        (category === 'all' || entry.category === category),
      actorName
    );
    await syncAllLocalToCloud(actorName).catch(() => false);
    dispatchCloudSyncEvents();
  }

  return {
    recoveredTkaCount,
    recoveredCbtCount,
    studentName,
  };
}

/**
 * Menghitung estimasi ukuran data yang tersimpan dan informasi tier Firebase Firestore
 */
export function getStorageStats() {
  let totalBytes = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && (key.startsWith('serbu21_data_') || key.startsWith('sekolahku_'))) {
      const val = localStorage.getItem(key) || '';
      totalBytes += (key.length + val.length) * 2; // UTF-16 approx
    }
  }

  const FIREBASE_FREE_TIER_BYTES = 1073741824;
  const usedKB = Math.round(totalBytes / 1024);
  const usedMB = (totalBytes / (1024 * 1024)).toFixed(2);
  const usedPercent = Math.max(0.01, (totalBytes / FIREBASE_FREE_TIER_BYTES) * 100).toFixed(3);
  const remainingPercent = (100 - parseFloat(usedPercent)).toFixed(2);

  const lastSyncStr = localStorage.getItem('sekolahku_last_cloud_sync');

  return {
    usedBytes: totalBytes,
    usedKB,
    usedMB,
    usedPercent,
    remainingPercent,
    limitStr: '1.0 GiB (Firebase Spark Enterprise Tier Gratis)',
    dailyQuotaReads: '50.000 Dokumen / Hari',
    dailyQuotaWrites: '40.000 Write Units / Hari (1 KiB/unit)',
    lastSyncTime: lastSyncStr ? new Date(lastSyncStr).toLocaleString('id-ID') : 'Baru saja tersinkron',
  };
}
