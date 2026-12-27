import {
  collection,
  doc,
  writeBatch,
  getDocs,
  getDoc,
  deleteDoc,
  setDoc,
  serverTimestamp,
  query,
  where,
} from 'firebase/firestore';
import {
  db,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
  sanitizeForFirestore,
} from './firebase';
import { recordFirestoreReads, recordFirestoreWrites } from './firestoreQuotaTracker';
import {
  DEFAULT_MASTER_CACHE_TTL_MS,
  isCloudFetchFresh,
  markCloudFetchFresh,
} from './firestoreCacheTtl';
import { CBTExamResult, ExamResultsResetMeta, Student, TKAQuestion } from '../types';
import { DEFAULT_STUDENTS } from '../data/defaultData';
import {
  runWithoutStorageSync,
  saveStoredTKAQuestions,
  getStoredTKAQuestions,
  getStoredTKASubmissions,
  saveStoredTKASubmissions,
  getStoredCBTResults,
  getStoredTKAResults,
  getStoredExamResultsResetMeta,
  saveStoredExamResultsResetMeta,
  getStoredStudents,
  filterExamResultsByResetMeta,
  isKelas6Class,
  isTkaResultEntry,
  normalizeTkaMapelKey,
  safeSetLocalStorage,
  sanitizeSubmissionFotoUrl,
  TKASubmissionItem,
  TKAMapelScoreKey,
  extractBaseTkaPaket,
} from './storage';
export { extractBaseTkaPaket };
import { compressDataUrlImage } from './imageUtils';
import { formatDurasiDetik } from './examRanking';
import { writeDocWithRetry } from './cbtResultFirestore';
import {
  SCHOOLS_COLLECTION,
  getActiveSchoolNpsn,
  syncSeparatedAllTkaQuestionsToTenant,
  syncSeparatedTkaBucketToTenant,
} from './examAnswerKeyFirestore';

export const TKA_QUESTIONS_COLLECTION = 'tka_questions';
export const TKA_SUBMISSIONS_COLLECTION = 'tka_submissions';

const withTkaFirestoreTimeout = async <T,>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
};

const withTkaThrowTimeout = async <T,>(promise: Promise<T>, ms: number, label: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
};

const normalizeStudentName = (name?: string): string =>
  String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const normalizeNisn = (nisn?: string): string => String(nisn || '').trim();

const isPlaceholderStudentName = (name?: string): boolean => {
  const n = normalizeStudentName(name);
  return !n || n === 'siswa' || n === 'peserta didik' || n === '-' || n === 'anonim';
};

export function hasRealNonDefaultStudents(students: Student[]): boolean {
  if (!Array.isArray(students) || students.length === 0) return false;
  const defaultIds = new Set(DEFAULT_STUDENTS.map((d) => d.id));
  const defaultNames = new Set(DEFAULT_STUDENTS.map((d) => normalizeStudentName(d.nama)));
  return students.some(
    (s) => !defaultIds.has(s.id) && !defaultNames.has(normalizeStudentName(s.nama))
  );
}

export function isSyntheticDefaultStudentRecord(
  ref: { studentId?: string; nisn?: string; studentName?: string; nama?: string },
  liveStudents: Student[]
): boolean {
  if (!hasRealNonDefaultStudents(liveStudents)) return false;
  const refId = String(ref.studentId || '').trim();
  const refName = normalizeStudentName(ref.studentName ?? ref.nama);
  const refNisn = normalizeNisn(ref.nisn);

  // Pastikan record benar-benar cocok dengan entri dummy DEFAULT_STUDENTS dan tidak ada di liveStudents
  const matchesLiveByNisn =
    Boolean(refNisn && refNisn !== '-') &&
    liveStudents.some((s) => normalizeNisn(s.nisn) === refNisn);
  const matchesLiveByName =
    !isPlaceholderStudentName(refName) &&
    liveStudents.some((s) => normalizeStudentName(s.nama) === refName);
  if (matchesLiveByNisn || matchesLiveByName) return false;

  return DEFAULT_STUDENTS.some((d) => {
    const dName = normalizeStudentName(d.nama);
    const dNisn = normalizeNisn(d.nisn);
    const idMatch = Boolean(refId && d.id === refId);
    const nameMatch = Boolean(refName && dName === refName);
    const nisnMatch = Boolean(refNisn && dNisn === refNisn);
    return (idMatch && nameMatch) || (nisnMatch && nameMatch) || (idMatch && !refName);
  });
}

/**
 * Mencocokkan record hasil ujian/submission dengan data peserta didik live (`Data Siswa`)
 * dengan memprioritaskan kecocokan NISN & nama dibandingkan kecocokan ID mentah,
 * sehingga tidak tertukar apabila ID pernah bergeser atau bentrok saat impor ulang.
 */
export function findLiveStudentForRecord(
  students: Student[],
  ref: { studentId?: string; nisn?: string; studentName?: string; nama?: string; username?: string }
): Student | undefined {
  if (!Array.isArray(students) || students.length === 0) return undefined;

  const refId = String(ref.studentId || '').trim();
  const refNisn = normalizeNisn(ref.nisn);
  const rawName = ref.studentName ?? ref.nama;
  const refName = normalizeStudentName(rawName);
  const refUser = String(ref.username || '').trim().toLowerCase();
  const hasValidNisn = refNisn.length > 0 && refNisn !== '-';
  const hasValidName = !isPlaceholderStudentName(rawName);

  const pickBest = (candidates: Student[]): Student | undefined => {
    if (candidates.length === 0) return undefined;
    if (candidates.length === 1) return candidates[0];
    return [...candidates].sort((a, b) => {
      const score = (s: Student) =>
        (refId && s.id === refId ? 4 : 0) +
        (isKelas6Class(s.kelas) ? 2 : 0) +
        (hasValidNisn && normalizeNisn(s.nisn) === refNisn ? 1 : 0);
      return score(b) - score(a);
    })[0];
  };

  // 1. NISN + Nama cocok persis
  if (hasValidNisn && hasValidName) {
    const m1 = students.filter(
      (s) => normalizeNisn(s.nisn) === refNisn && normalizeStudentName(s.nama) === refName
    );
    if (m1.length > 0) return pickBest(m1);
  }

  // 2. Student ID + Nama cocok persis
  if (refId && hasValidName) {
    const m2 = students.filter(
      (s) => s.id === refId && normalizeStudentName(s.nama) === refName
    );
    if (m2.length > 0) return pickBest(m2);
  }

  // 3. NISN cocok persis
  if (hasValidNisn) {
    const m3 = students.filter((s) => normalizeNisn(s.nisn) === refNisn);
    if (m3.length > 0) return pickBest(m3);
  }

  // 4. Username cocok persis
  if (refUser) {
    const m4 = students.filter((s) => String(s.username || '').trim().toLowerCase() === refUser);
    if (m4.length > 0) return pickBest(m4);
  }

  // 5. Nama ternormalisasi cocok persis
  if (hasValidName) {
    const m5 = students.filter((s) => normalizeStudentName(s.nama) === refName);
    if (m5.length > 0) return pickBest(m5);
  }

  // 6. Fallback ID saja (misal guru mengedit ejaan nama siswa sementara NISN kosong)
  if (refId) {
    return students.find((s) => s.id === refId);
  }

  return undefined;
}

export function alignTkaSubmissionsWithStudents(
  submissions: TKASubmissionItem[],
  students: Student[]
): {
  alignedSubmissions: TKASubmissionItem[];
  updatedItems: TKASubmissionItem[];
  staleDocIds: string[];
  hasChanges: boolean;
} {
  if (!Array.isArray(submissions) || submissions.length === 0) {
    return { alignedSubmissions: [], updatedItems: [], staleDocIds: [], hasChanges: false };
  }
  if (!Array.isArray(students) || students.length === 0) {
    return {
      alignedSubmissions: submissions,
      updatedItems: [],
      staleDocIds: [],
      hasChanges: false,
    };
  }

  const dedupMap = new Map<string, TKASubmissionItem>();
  const staleDocIdSet = new Set<string>();
  const changedKeySet = new Set<string>();
  let hasChanges = false;

  submissions.forEach((sub) => {
    if (!sub || typeof sub !== 'object') return;

    if (isSyntheticDefaultStudentRecord(sub, students)) {
      hasChanges = true;
      if (sub.id) staleDocIdSet.add(sub.id);
      return;
    }

    const basePaket = sub.paketDasar || extractBaseTkaPaket(sub.paket);
    const liveStudent = findLiveStudentForRecord(students, sub);
    const canonicalStudentId = liveStudent?.id || sub.studentId;
    const canonicalId = makeSubmissionDocId(canonicalStudentId, basePaket, sub.id);

    const alignedStudentName = liveStudent?.nama || sub.studentName;
    const alignedNisn = liveStudent?.nisn ?? sub.nisn ?? '';
    const alignedKelas = liveStudent?.kelas || sub.kelas;
    const alignedFotoUrl = sanitizeSubmissionFotoUrl(liveStudent?.fotoUrl || sub.fotoUrl);

    const metadataChanged = Boolean(
      liveStudent &&
        (sub.id !== canonicalId ||
          sub.studentId !== liveStudent.id ||
          sub.studentName !== alignedStudentName ||
          (sub.nisn || '') !== (alignedNisn || '') ||
          sub.kelas !== alignedKelas)
    );

    if (sub.id && sub.id !== canonicalId) {
      staleDocIdSet.add(sub.id);
      hasChanges = true;
    }

    const normalizedSub: TKASubmissionItem = {
      ...sub,
      id: canonicalId,
      studentId: canonicalStudentId,
      studentName: alignedStudentName,
      nisn: alignedNisn,
      kelas: alignedKelas,
      fotoUrl: alignedFotoUrl,
      paket: basePaket,
      paketDasar: basePaket,
    };

    const existing = dedupMap.get(canonicalId);
    if (existing) {
      hasChanges = true;
      const merged = mergeTwoTkaSubmissions(existing, normalizedSub);
      const finalMerged: TKASubmissionItem = {
        ...merged,
        id: canonicalId,
        studentId: canonicalStudentId,
        studentName: alignedStudentName,
        nisn: alignedNisn,
        kelas: alignedKelas,
        fotoUrl: alignedFotoUrl,
      };
      dedupMap.set(canonicalId, finalMerged);
      changedKeySet.add(canonicalId);
    } else {
      dedupMap.set(canonicalId, normalizedSub);
      if (metadataChanged) {
        hasChanges = true;
        changedKeySet.add(canonicalId);
      }
    }
  });

  const alignedSubmissions = Array.from(dedupMap.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  const updatedItems = alignedSubmissions.filter((item) => changedKeySet.has(item.id));
  const activeIds = new Set(alignedSubmissions.map((s) => s.id));
  const staleDocIds = Array.from(staleDocIdSet).filter((id) => !activeIds.has(id));

  return {
    alignedSubmissions,
    updatedItems,
    staleDocIds,
    hasChanges,
  };
}

export async function deleteTkaSubmissionDocsInFirestore(docIds: string[]): Promise<void> {
  guardReadOnlyFirestore('Hapus Dokumen TKA');
  if (!docIds || docIds.length === 0 || isFirestoreQuotaPaused()) return;
  try {
    const CHUNK_SIZE = 350;
    for (let i = 0; i < docIds.length; i += CHUNK_SIZE) {
      if (isFirestoreQuotaPaused()) return;
      const chunk = docIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((id) => batch.delete(doc(db, TKA_SUBMISSIONS_COLLECTION, id)));
      await batch.commit();
    }
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Hapus dokumen TKA duplikat/lama warning:', err);
  }
}

export async function syncTkaSubmissionsWithLiveStudents(
  studentsOverride?: Student[]
): Promise<TKASubmissionItem[]> {
  const studentsList =
    studentsOverride && studentsOverride.length > 0 ? studentsOverride : getStoredStudents();
  const currentSubs = getStoredTKASubmissions();
  if (studentsList.length === 0 || currentSubs.length === 0) return currentSubs;

  // Jangan menimpa data TKA sekolah asli apabila studentsList masih berupa DEFAULT_STUDENTS sebelum cloud terhidrasi
  if (!hasRealNonDefaultStudents(studentsList)) {
    const subsLookReal = currentSubs.some((s) => {
      const defaultIds = new Set(DEFAULT_STUDENTS.map((d) => d.id));
      const defaultNames = new Set(DEFAULT_STUDENTS.map((d) => normalizeStudentName(d.nama)));
      return !defaultIds.has(s.studentId) && !defaultNames.has(normalizeStudentName(s.studentName));
    });
    if (subsLookReal) return currentSubs;
  }

  const { alignedSubmissions, updatedItems, staleDocIds, hasChanges } =
    alignTkaSubmissionsWithStudents(currentSubs, studentsList);
  if (!hasChanges) return alignedSubmissions;

  runWithoutStorageSync(() => {
    saveStoredTKASubmissions(alignedSubmissions);
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('sekolahku-exam-results-updated'));
  }

  if (!isFirestoreQuotaPaused()) {
    if (staleDocIds.length > 0) {
      await deleteTkaSubmissionDocsInFirestore(staleDocIds);
    }
    if (updatedItems.length > 0) {
      await saveTkaSubmissionsBatchToFirestore(updatedItems);
    }
  }

  return alignedSubmissions;
}

function sanitizeQuestionId(rawId?: string, fallbackIdx: number = 0): string {
  const base = (rawId || `tka_q_${Date.now()}_${fallbackIdx}`).trim();
  return base.replace(/\//g, '_') || `tka_q_${Date.now()}_${fallbackIdx}`;
}

function stripUndefinedDeep<T>(value: T): T {
  return sanitizeForFirestore(value);
}

export function sortTkaQuestionsOrder(list: Array<TKAQuestion & { orderIndex?: number; updatedAt?: string }>): TKAQuestion[] {
  return [...list]
    .sort((a, b) => {
      const hasOrdA = typeof a.orderIndex === 'number';
      const hasOrdB = typeof b.orderIndex === 'number';
      if (hasOrdA && hasOrdB && a.orderIndex !== b.orderIndex) {
        return (a.orderIndex as number) - (b.orderIndex as number);
      }
      if (hasOrdA !== hasOrdB) return hasOrdA ? -1 : 1;
      return String(a.id || '').localeCompare(String(b.id || ''));
    })
    .map(({ orderIndex: _oi, updatedAt: _ua, serverTime: _st, ...q }: any) => q as TKAQuestion);
}

async function ensureTkaQuestionWithinFirestoreLimit(question: TKAQuestion): Promise<TKAQuestion> {
  const SAFE_DOC_BYTES = 820_000;
  const estimateBytes = (obj: unknown) => {
    const str = JSON.stringify(obj);
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length * 2;
  };

  if (estimateBytes(question) <= SAFE_DOC_BYTES) {
    return question;
  }

  let candidate: TKAQuestion = { ...question };
  const passes = [
    { maxWidth: 720, maxHeight: 540, quality: 0.65 },
    { maxWidth: 480, maxHeight: 360, quality: 0.5 },
  ];

  for (const opts of passes) {
    if (candidate.gambarUrl) {
      candidate.gambarUrl = await compressDataUrlImage(candidate.gambarUrl, opts);
    }
    if (candidate.gambarUrl2) {
      candidate.gambarUrl2 = await compressDataUrlImage(candidate.gambarUrl2, opts);
    }
    if (candidate.opsiGambar && typeof candidate.opsiGambar === 'object') {
      const nextOpsiGambar: Record<string, string> = {};
      for (const [k, v] of Object.entries(candidate.opsiGambar)) {
        nextOpsiGambar[k] = v ? await compressDataUrlImage(v, opts) : v;
      }
      candidate.opsiGambar = nextOpsiGambar;
    }
    if (estimateBytes(candidate) <= SAFE_DOC_BYTES) {
      return candidate;
    }
  }

  return candidate;
}

/**
 * Menyimpan satu butir soal TKA secara langsung dan real-time ke koleksi 'tka_questions' di Firestore.
 */
export async function saveSingleTkaQuestionToFirestore(
  question: TKAQuestion,
  orderIndex?: number
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Soal TKA');
  if (isFirestoreQuotaPaused()) return false;
  try {
    const questionId = sanitizeQuestionId(question.id);
    const sizeSafeQuestion = await ensureTkaQuestionWithinFirestoreLimit(question);
    const docRef = doc(db, TKA_QUESTIONS_COLLECTION, questionId);
    const cleanQuestion = stripUndefinedDeep({
      ...sizeSafeQuestion,
      id: questionId,
      ...(typeof orderIndex === 'number' ? { orderIndex } : {}),
      updatedAt: new Date().toISOString(),
      serverTime: serverTimestamp(),
    });
    await setDoc(docRef, cleanQuestion, { merge: true });
    recordFirestoreWrites(1);
    const mergedBucket = [
      ...getStoredTKAQuestions().filter(
        (q) =>
          q.id !== questionId &&
          q.jenisTka === sizeSafeQuestion.jenisTka &&
          q.mapel === sizeSafeQuestion.mapel
      ),
      { ...sizeSafeQuestion, id: questionId },
    ];
    if (!isFirestoreQuotaPaused()) {
      await syncSeparatedTkaBucketToTenant(
        mergedBucket,
        sizeSafeQuestion.jenisTka,
        sizeSafeQuestion.mapel
      );
    }
    safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error(`Gagal menyimpan soal TKA ${question.id} ke Firestore:`, error);
    return false;
  }
}

/**
 * Menghapus satu butir soal TKA dari koleksi 'tka_questions' di Firestore secara real-time.
 */
export async function deleteTkaQuestionFromFirestore(questionId: string): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Soal TKA');
  if (isFirestoreQuotaPaused()) return false;
  try {
    const safeId = sanitizeQuestionId(questionId);
    await deleteDoc(doc(db, TKA_QUESTIONS_COLLECTION, safeId));
    recordFirestoreWrites(1);
    safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error(`Gagal menghapus soal TKA ${questionId} dari Firestore:`, error);
    return false;
  }
}

/**
 * Menghapus banyak butir soal TKA sekaligus menggunakan writeBatch (maks 400 operasi/batch).
 * Setiap soal menghapus dokumen root + mirror tenant (2 ops), sehingga chunk maks 200 soal = 400 ops.
 * Tidak melakukan refetch getDocs() setelah commit.
 */
export async function deleteTkaQuestionsBatchFromFirestore(
  questionIds: string[],
  options?: { paketName?: string; deleteSubmissions?: boolean }
): Promise<{ success: boolean; deletedCount: number }> {
  guardReadOnlyFirestore('Hapus Massal Soal TKA');
  if (isFirestoreQuotaPaused()) return { success: false, deletedCount: 0 };
  const uniqueIds = Array.from(
    new Set((questionIds || []).map((id) => sanitizeQuestionId(id)).filter(Boolean))
  );
  if (uniqueIds.length === 0) return { success: true, deletedCount: 0 };

  const MAX_IDS_PER_BATCH = 400; // Hemat 50% operasi tulis: hapus root koleksi saja (tanpa mirror ganda)
  let deletedCount = 0;

  try {
    for (let i = 0; i < uniqueIds.length; i += MAX_IDS_PER_BATCH) {
      if (isFirestoreQuotaPaused()) break;
      const chunk = uniqueIds.slice(i, i + MAX_IDS_PER_BATCH);
      const batch = writeBatch(db);
      chunk.forEach((safeId) => {
        batch.delete(doc(db, TKA_QUESTIONS_COLLECTION, safeId));
      });
      await batch.commit();
      recordFirestoreWrites(chunk.length);
      deletedCount += chunk.length;
    }

    if (options?.deleteSubmissions && options.paketName) {
      await deleteTkaSubmissionsByPaketInFirestore(options.paketName);
    }

    safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
    return { success: true, deletedCount };
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal menghapus batch soal TKA dari Firestore:', error);
    return { success: false, deletedCount };
  }
}

/**
 * Mengosongkan field status selesai/nilai (`completedBy`, `scores`) pada dokumen soal TKA
 * HANYA jika field tersebut memang ada, tanpa menghapus butir soal maupun ilustrasi 3D.
 */
export async function resetTkaQuestionsStatusFields(paketName?: string): Promise<number> {
  guardReadOnlyFirestore('Reset Status Soal TKA');
  if (isFirestoreQuotaPaused()) return 0;
  try {
    const colRef = collection(db, TKA_QUESTIONS_COLLECTION);
    const snap = await withTkaFirestoreTimeout(
      paketName && paketName !== 'all'
        ? getDocs(query(colRef, where('jenisTka', '==', paketName)))
        : getDocs(colRef),
      4500,
      null
    );
    if (!snap) return 0;

    const docsToReset: string[] = [];
    const docUpdates: Array<{ id: string; fields: Record<string, any> }> = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Record<string, any>;
      const fields: Record<string, any> = {};
      if (Array.isArray(data?.completedBy) && data.completedBy.length > 0) {
        fields.completedBy = [];
      }
      if (data?.scores && typeof data.scores === 'object' && Object.keys(data.scores).length > 0) {
        fields.scores = {};
      }
      if (Object.keys(fields).length > 0) {
        docUpdates.push({ id: docSnap.id, fields });
        docsToReset.push(docSnap.id);
      }
    });

    if (docUpdates.length === 0) return 0;

    const MAX_UPDATES_PER_BATCH = 400; // Hemat 50% operasi tulis: update root koleksi saja
    for (let i = 0; i < docUpdates.length; i += MAX_UPDATES_PER_BATCH) {
      if (isFirestoreQuotaPaused()) break;
      const chunk = docUpdates.slice(i, i + MAX_UPDATES_PER_BATCH);
      const batch = writeBatch(db);
      chunk.forEach(({ id, fields }) => {
        batch.set(doc(db, TKA_QUESTIONS_COLLECTION, id), fields, { merge: true });
      });
      await batch.commit();
      recordFirestoreWrites(chunk.length);
    }
    return docsToReset.length;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.warn('Reset status field soal TKA warning:', error);
    return 0;
  }
}

/**
 * Menyimpan daftar soal TKA dalam batch ke koleksi 'tka_questions' di Firestore.
 */
export async function saveTkaQuestionsBatchToFirestore(
  questions: TKAQuestion[],
  startOrderIndex: number = 0
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Soal TKA');
  if (isFirestoreQuotaPaused()) return false;
  try {
    if (questions && questions.length > 0) {
      const sizeSafeQuestions = await Promise.all(
        questions.map((q) => ensureTkaQuestionWithinFirestoreLimit(q))
      );
      const activeNpsn = getActiveSchoolNpsn();
      const MAX_DOCS_PER_BATCH = 120;
      const MAX_BYTES_PER_BATCH = 1_600_000;
      const nowIso = new Date().toISOString();

      type PreparedChunk = Array<{ id: string; payload: Record<string, any> }>;
      const preparedChunks: PreparedChunk[] = [];
      let currentChunk: PreparedChunk = [];
      let currentBytes = 0;

      sizeSafeQuestions.forEach((q, idx) => {
        const orderIndex = startOrderIndex + idx;
        const questionId = sanitizeQuestionId(q.id, orderIndex);
        const cleanQuestion = stripUndefinedDeep({
          ...q,
          id: questionId,
          orderIndex,
          updatedAt: nowIso,
          serverTime: serverTimestamp(),
        });
        const approxBytes = estimateJsonBytes(cleanQuestion) + 512;
        if (
          currentChunk.length > 0 &&
          (currentChunk.length >= MAX_DOCS_PER_BATCH || currentBytes + approxBytes > MAX_BYTES_PER_BATCH)
        ) {
          preparedChunks.push(currentChunk);
          currentChunk = [];
          currentBytes = 0;
        }
        currentChunk.push({ id: questionId, payload: cleanQuestion });
        currentBytes += approxBytes;
      });
      if (currentChunk.length > 0) {
        preparedChunks.push(currentChunk);
      }

      const BATCH_CONCURRENCY = 3;
      for (let i = 0; i < preparedChunks.length; i += BATCH_CONCURRENCY) {
        if (isFirestoreQuotaPaused()) return false;
        const group = preparedChunks.slice(i, i + BATCH_CONCURRENCY);
        await Promise.all(
          group.map(async (items) => {
            const batch = writeBatch(db);
            items.forEach((item) => {
              batch.set(doc(db, TKA_QUESTIONS_COLLECTION, item.id), item.payload, { merge: true });
            });
            await withTkaThrowTimeout(batch.commit(), 6000, 'Simpan Batch Soal TKA').then(() => {
              recordFirestoreWrites(items.length);
            });
          })
        );
      }

      if (isFirestoreQuotaPaused()) return false;

      const existingAll = getStoredTKAQuestions();
      const mapById = new Map<string, TKAQuestion>();
      existingAll.forEach((q) => mapById.set(q.id, q));
      sizeSafeQuestions.forEach((q, idx) => {
        const qId = sanitizeQuestionId(q.id, startOrderIndex + idx);
        mapById.set(qId, { ...q, id: qId });
      });
      const affectedPairs = new Map<string, { jenisTka: string; mapel: string }>();
      sizeSafeQuestions.forEach((q) => {
        const key = `${q.jenisTka}__${q.mapel}`;
        if (!affectedPairs.has(key)) {
          affectedPairs.set(key, { jenisTka: q.jenisTka, mapel: q.mapel });
        }
      });
      const mergedAll = Array.from(mapById.values());
      const pairList = Array.from(affectedPairs.values());
      const PAIR_CONCURRENCY = 4;
      for (let i = 0; i < pairList.length; i += PAIR_CONCURRENCY) {
        if (isFirestoreQuotaPaused()) return false;
        await Promise.all(
          pairList.slice(i, i + PAIR_CONCURRENCY).map((pair) => {
            const bucketQs = mergedAll.filter(
              (q) => q.jenisTka === pair.jenisTka && q.mapel === pair.mapel
            );
            return withTkaFirestoreTimeout(
              syncSeparatedTkaBucketToTenant(bucketQs, pair.jenisTka, pair.mapel),
              6000,
              false
            );
          })
        );
      }
    }
    safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal menyimpan batch soal TKA ke Firestore:', error);
    return false;
  }
}

/**
 * Mengganti penuh isi koleksi 'tka_questions' di Firestore (dipakai saat Restore Backup).
 */
export async function replaceTkaQuestionsInFirestore(
  questions: TKAQuestion[]
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Soal TKA');
  const normalized = (questions || []).map((q, idx) => ({
    ...q,
    id: sanitizeQuestionId(q.id, idx),
  }));
  safeSetLocalStorage('sekolahku_tka_questions_seeded', 'true');
  runWithoutStorageSync(() => {
    saveStoredTKAQuestions(normalized);
  });
  if (isFirestoreQuotaPaused()) return false;
  try {
    const targetIds = new Set(normalized.map((q) => q.id));

    const existingSnap = await getDocs(collection(db, TKA_QUESTIONS_COLLECTION));
    const staleIds: string[] = [];
    existingSnap.forEach((docSnap) => {
      if (!targetIds.has(docSnap.id)) {
        staleIds.push(docSnap.id);
      }
    });

    if (staleIds.length > 0) {
      const CHUNK_SIZE = 350;
      for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) return false;
        const chunk = staleIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, TKA_QUESTIONS_COLLECTION, id)));
        await batch.commit();
      }
    }

    if (normalized.length > 0 && !isFirestoreQuotaPaused()) {
      await saveTkaQuestionsBatchToFirestore(normalized);
    }
    if (!isFirestoreQuotaPaused()) {
      await syncSeparatedAllTkaQuestionsToTenant(normalized);
    }
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) {
      markFirestoreQuotaPaused(error);
      return false;
    }
    console.error('Gagal mengganti koleksi soal TKA di Firestore:', error);
    throw error;
  }
}

/**
 * Mengambil seluruh soal TKA dari koleksi 'tka_questions' di Firestore.
 */
export async function fetchTkaQuestionsFromFirestore(options?: {
  force?: boolean;
  ttlMs?: number;
}): Promise<TKAQuestion[]> {
  const ttlKey = 'tka_questions_all';
  const ttlMs = options?.ttlMs ?? DEFAULT_MASTER_CACHE_TTL_MS;

  if (!options?.force && isCloudFetchFresh(ttlKey, ttlMs)) {
    const cached = getStoredTKAQuestions();
    if (cached.length > 0) {
      return sortTkaQuestionsOrder(cached);
    }
  }

  try {
    const snapshot = await getDocs(collection(db, TKA_QUESTIONS_COLLECTION));
    if (!snapshot.metadata?.fromCache) {
      recordFirestoreReads(snapshot.size || 1);
    }
    const rawList: Array<TKAQuestion & { orderIndex?: number; updatedAt?: string }> = [];
    snapshot.forEach((docSnap) => {
      rawList.push({ ...(docSnap.data() as TKAQuestion), id: docSnap.id });
    });
    if (rawList.length > 0) {
      markCloudFetchFresh(ttlKey);
    }
    return sortTkaQuestionsOrder(rawList);
  } catch (error) {
    console.error('Gagal mengambil soal TKA dari Firestore:', error);
    return [];
  }
}

/**
 * Mengambil koleksi 'tka_questions' 1 kali dengan getDocs() (tanpa onSnapshot agar hemat read).
 */
export function subscribeToTkaQuestionsCollection(
  onUpdate: (questions: TKAQuestion[]) => void,
  onError?: (err: any) => void
): () => void {
  let cancelled = false;
  if (isFirestoreQuotaPaused()) {
    return () => {};
  }
  void getDocs(collection(db, TKA_QUESTIONS_COLLECTION))
    .then((snapshot) => {
      if (cancelled) return;
      if (!snapshot.metadata?.fromCache) {
        recordFirestoreReads(snapshot.size || 1);
      }
      const rawList: Array<TKAQuestion & { orderIndex?: number; updatedAt?: string }> = [];
      snapshot.forEach((docSnap) => {
        rawList.push({ ...(docSnap.data() as TKAQuestion), id: docSnap.id });
      });
      onUpdate(sortTkaQuestionsOrder(rawList));
    })
    .catch((error) => {
      if (cancelled) return;
      if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
      console.warn('TKA questions fetch info:', error?.message);
      if (onError) onError(error);
    });
  return () => {
    cancelled = true;
  };
}

// ============================================================================
// TKA SUBMISSIONS (ANALISIS & REKAP HASIL TKA REAL-TIME FIRESTORE)
// ============================================================================

export function makeSubmissionDocId(studentId: string, basePaket: string, fallbackId?: string): string {
  const cleanStudent = (studentId || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 90);
  const cleanPaket = (basePaket || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 120);
  if (cleanStudent && cleanPaket) {
    return `sub_${cleanStudent}_${cleanPaket}`.slice(0, 220);
  }
  return sanitizeQuestionId(fallbackId, 0).slice(0, 220);
}

function estimateJsonBytes(obj: unknown): number {
  const str = JSON.stringify(obj);
  return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length * 2;
}

function sanitizeSubmissionForStorage(
  submission: TKASubmissionItem,
  fallbackId?: string
): Record<string, any> {
  const rawBasePaket = submission.paketDasar || extractBaseTkaPaket(submission.paket);
  const basePaket = (String(rawBasePaket || 'Paket TKA').trim() || 'Paket TKA').slice(0, 160);
  const safeStudentId = (
    String(submission.studentId || submission.nisn || 'siswa_anon').trim() || 'siswa_anon'
  ).slice(0, 120);
  const docId = makeSubmissionDocId(safeStudentId, basePaket, fallbackId || submission.id).slice(0, 220);

  // Jangan gandakan base64 foto siswa berukuran besar ke setiap dokumen hasil TKA;
  // UI Report TKA akan mengambil foto asli siswa secara dinamis dari koleksi students.
  const safeFotoUrl = sanitizeSubmissionFotoUrl(submission.fotoUrl);

  // Pastikan setiap entri jawaban tidak menyimpan payload tak wajar (> 10 KB/butir)
  const rawAnswers = submission.answers && typeof submission.answers === 'object' ? submission.answers : {};
  const safeAnswers: Record<string, any> = {};
  Object.entries(rawAnswers).forEach(([qId, val]) => {
    if (val === undefined) return;
    if (typeof val === 'string' && val.length > 10_000) {
      safeAnswers[qId] = val.slice(0, 10_000);
    } else {
      safeAnswers[qId] = val;
    }
  });

  const rawTotal = Number(submission.skorTotal);
  const safeSkorTotal = Number.isFinite(rawTotal) ? Math.max(0, Math.min(100, rawTotal)) : 0;

  const candidate = stripUndefinedDeep({
    ...submission,
    id: docId,
    studentId: safeStudentId,
    fotoUrl: safeFotoUrl,
    paket: basePaket,
    paketDasar: basePaket,
    skorTotal: safeSkorTotal,
    answers: safeAnswers,
    updatedAt: submission.updatedAt || new Date().toISOString(),
  });

  // Jaga konsistensi lockedMapels dan scoresPerMapel terhadap aturan Firestore
  if (candidate.lockedMapels && typeof candidate.lockedMapels === 'object') {
    const nextScores = { ...(candidate.scoresPerMapel || {}) };
    ALL_TKA_MAPEL_KEYS.forEach((mKey) => {
      const entry = candidate.lockedMapels?.[mKey];
      if (entry && entry.sumberNilai === 'UJIAN_TKA') {
        const safeScore = Number.isFinite(Number(entry.score)) ? Number(entry.score) : 0;
        entry.score = safeScore;
        nextScores[mKey] = safeScore;
      }
    });
    candidate.scoresPerMapel = nextScores;
  }

  // Pengaman batas 1 MiB dokumen Firestore (target <= 800 KB)
  if (estimateJsonBytes(candidate) > 800_000) {
    candidate.answers = {};
  }

  return candidate;
}

const PENDING_TKA_SUBMISSIONS_KEY = 'sekolahku_pending_tka_submissions_v1';

const ALL_TKA_MAPEL_KEYS: TKAMapelScoreKey[] = [
  'Bahasa Indonesia',
  'Matematika',
  'IPAS',
  'Bahasa Inggris',
  'Koding dan Kecerdasan Artifisial (KKA)',
];

export function getPendingTkaSubmissions(): TKASubmissionItem[] {
  try {
    const raw = localStorage.getItem(PENDING_TKA_SUBMISSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueuePendingTkaSubmission(sub: TKASubmissionItem): void {
  try {
    const clean = sanitizeSubmissionForStorage(sub, sub.id) as TKASubmissionItem;
    const current = getPendingTkaSubmissions().filter((item) => item.id !== clean.id);
    safeSetLocalStorage(PENDING_TKA_SUBMISSIONS_KEY, JSON.stringify([clean, ...current]));
  } catch {
    // Ignore local pending queue storage errors
  }
}

export function removePendingTkaSubmission(docId: string): void {
  try {
    const current = getPendingTkaSubmissions();
    const filtered = current.filter((item) => item.id !== docId);
    if (filtered.length === 0) {
      localStorage.removeItem(PENDING_TKA_SUBMISSIONS_KEY);
    } else if (filtered.length !== current.length) {
      safeSetLocalStorage(PENDING_TKA_SUBMISSIONS_KEY, JSON.stringify(filtered));
    }
  } catch {
    // Ignore
  }
}

export function clearPendingTkaSubmissions(): void {
  try {
    localStorage.removeItem(PENDING_TKA_SUBMISSIONS_KEY);
  } catch {
    // Ignore
  }
}

export function isTkaMapelLocked(
  sub: TKASubmissionItem | undefined | null,
  mapelKey: TKAMapelScoreKey
): boolean {
  if (!sub) return false;
  const lockedEntry = sub.lockedMapels?.[mapelKey];
  if (lockedEntry && lockedEntry.sumberNilai === 'UJIAN_TKA') {
    return true;
  }
  if (sub.sumberNilai === 'UJIAN_TKA' && sub.isLocked === true) {
    const completed = Array.isArray(sub.completedMapels)
      ? sub.completedMapels.map((m) => normalizeTkaMapelKey(m))
      : [];
    if (completed.length > 0) {
      return completed.includes(mapelKey);
    }
    return Number(sub.scoresPerMapel?.[mapelKey] ?? 0) > 0;
  }
  return false;
}

export function isAnyTkaMapelLocked(sub: TKASubmissionItem | undefined | null): boolean {
  if (!sub) return false;
  if (sub.lockedMapels && Object.keys(sub.lockedMapels).length > 0) {
    return Object.values(sub.lockedMapels).some((v) => v?.sumberNilai === 'UJIAN_TKA');
  }
  return sub.sumberNilai === 'UJIAN_TKA' && sub.isLocked === true;
}

export function mergeTwoTkaSubmissions(
  older: TKASubmissionItem,
  newer: TKASubmissionItem
): TKASubmissionItem {
  const basePaket = newer.paketDasar || extractBaseTkaPaket(newer.paket) || older.paketDasar || extractBaseTkaPaket(older.paket);
  const olderCompleted: TKAMapelScoreKey[] = Array.isArray(older.completedMapels)
    ? (older.completedMapels as TKAMapelScoreKey[])
    : ALL_TKA_MAPEL_KEYS.filter((k) => Number(older.scoresPerMapel?.[k] || 0) > 0);
  const newerCompleted: TKAMapelScoreKey[] = Array.isArray(newer.completedMapels)
    ? (newer.completedMapels as TKAMapelScoreKey[])
    : ALL_TKA_MAPEL_KEYS.filter((k) => Number(newer.scoresPerMapel?.[k] || 0) > 0);

  const mergedCompleted = Array.from(new Set<TKAMapelScoreKey>([...olderCompleted, ...newerCompleted]));
  const olderSet = new Set(olderCompleted);
  const newerSet = new Set(newerCompleted);

  const mergedLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {};
  ALL_TKA_MAPEL_KEYS.forEach((key) => {
    const olderExplicit = older.lockedMapels?.[key];
    const newerExplicit = newer.lockedMapels?.[key];
    const olderLocked = isTkaMapelLocked(older, key);
    const newerLocked = isTkaMapelLocked(newer, key);
    if (olderExplicit?.sumberNilai === 'UJIAN_TKA') {
      const exactScore = Number.isFinite(Number(olderExplicit.score))
        ? Number(olderExplicit.score)
        : Number(older.scoresPerMapel?.[key] ?? 0);
      mergedLockedMapels[key] = {
        ...olderExplicit,
        score: exactScore,
        waktuTerkunci: olderExplicit.waktuTerkunci || older.waktuTerkunci || older.updatedAt || new Date().toISOString(),
        sumberNilai: 'UJIAN_TKA',
      };
    } else if (olderLocked) {
      mergedLockedMapels[key] = {
        score: Number.isFinite(Number(older.scoresPerMapel?.[key])) ? Number(older.scoresPerMapel?.[key]) : 0,
        waktuTerkunci: older.waktuTerkunci || older.updatedAt || new Date().toISOString(),
        sumberNilai: 'UJIAN_TKA',
      };
    } else if (newerExplicit?.sumberNilai === 'UJIAN_TKA') {
      const exactScore = Number.isFinite(Number(newerExplicit.score))
        ? Number(newerExplicit.score)
        : Number(newer.scoresPerMapel?.[key] ?? 0);
      mergedLockedMapels[key] = {
        ...newerExplicit,
        score: exactScore,
        waktuTerkunci: newerExplicit.waktuTerkunci || newer.waktuTerkunci || newer.updatedAt || new Date().toISOString(),
        sumberNilai: 'UJIAN_TKA',
      };
    } else if (newerLocked) {
      mergedLockedMapels[key] = {
        score: Number.isFinite(Number(newer.scoresPerMapel?.[key])) ? Number(newer.scoresPerMapel?.[key]) : 0,
        waktuTerkunci: newer.waktuTerkunci || newer.updatedAt || new Date().toISOString(),
        sumberNilai: 'UJIAN_TKA',
      };
    }
  });

  const pickMapelScore = (key: TKAMapelScoreKey): number => {
    if (mergedLockedMapels[key]) {
      return Number.isFinite(mergedLockedMapels[key]!.score) ? mergedLockedMapels[key]!.score : 0;
    }
    const newerAttempted = newerSet.has(key);
    const olderAttempted = olderSet.has(key);
    const nVal = Number(newer.scoresPerMapel?.[key] ?? 0);
    const oVal = Number(older.scoresPerMapel?.[key] ?? 0);
    if (newerAttempted && (!olderAttempted || (newer.updatedAt || '') >= (older.updatedAt || ''))) {
      return Number.isFinite(nVal) ? nVal : 0;
    }
    if (olderAttempted) {
      return Number.isFinite(oVal) ? oVal : 0;
    }
    const fallback = nVal || oVal || 0;
    return Number.isFinite(fallback) ? fallback : 0;
  };

  const mergedScores: TKASubmissionItem['scoresPerMapel'] = {
    'Bahasa Indonesia': pickMapelScore('Bahasa Indonesia'),
    'Matematika': pickMapelScore('Matematika'),
    'IPAS': pickMapelScore('IPAS'),
    'Bahasa Inggris': pickMapelScore('Bahasa Inggris'),
    'Koding dan Kecerdasan Artifisial (KKA)': pickValSafe(
      pickMapelScore('Koding dan Kecerdasan Artifisial (KKA)')
    ),
  };

  const hasAnyLock =
    Object.keys(mergedLockedMapels).length > 0 ||
    (older.isLocked === true && older.sumberNilai === 'UJIAN_TKA') ||
    (newer.isLocked === true && newer.sumberNilai === 'UJIAN_TKA');

  function pickValSafe(v: number): number {
    return Number.isFinite(v) ? v : 0;
  }

  const mergedHotsByMapel: Record<string, { benar: number; total: number }> = {
    ...((older as any).hotsByMapel || {}),
    ...((newer as any).hotsByMapel || {}),
  };
  const mergedDurasiByMapel: Record<string, number> = {
    ...((older as any).durasiDetikByMapel || {}),
    ...((newer as any).durasiDetikByMapel || {}),
  };

  const hasHotsMap = Object.keys(mergedHotsByMapel).length > 0;
  const computedBenarHots = hasHotsMap
    ? Object.values(mergedHotsByMapel).reduce((acc, v) => acc + (Number(v?.benar) || 0), 0)
    : Math.max(Number(older.benarHots || 0), Number(newer.benarHots || 0));
  const computedTotalHots = hasHotsMap
    ? Object.values(mergedHotsByMapel).reduce((acc, v) => acc + (Number(v?.total) || 0), 0)
    : Math.max(Number(older.totalHots || 0), Number(newer.totalHots || 0));

  const hasDurasiMap = Object.keys(mergedDurasiByMapel).length > 0;
  const computedDurasiDetik = hasDurasiMap
    ? Object.values(mergedDurasiByMapel).reduce((acc, v) => acc + (Number(v) || 0), 0)
    : newer.durasiDetik || older.durasiDetik;

  const keysForAvg = mergedCompleted.length > 0 ? mergedCompleted : ALL_TKA_MAPEL_KEYS;
  const sum = keysForAvg.reduce((acc, k) => acc + Number(mergedScores[k] || 0), 0);
  const avgTotal = keysForAvg.length > 0 ? Math.round(sum / keysForAvg.length) : 0;
  const predikat: 'A' | 'B' | 'C' | 'D' =
    avgTotal >= 88 ? 'A' : avgTotal >= 78 ? 'B' : avgTotal >= 68 ? 'C' : 'D';
  const status: 'Tuntas' | 'Remedial' = avgTotal >= 75 ? 'Tuntas' : 'Remedial';

  return {
    ...older,
    ...newer,
    id: makeSubmissionDocId(newer.studentId || older.studentId, basePaket, newer.id || older.id),
    fotoUrl: sanitizeSubmissionFotoUrl(newer.fotoUrl || older.fotoUrl),
    paket: basePaket,
    paketDasar: basePaket,
    completedMapels: mergedCompleted,
    answers: {
      ...(older.answers || {}),
      ...(newer.answers || {}),
    },
    scoresPerMapel: mergedScores,
    skorTotal: avgTotal,
    predikat,
    status,
    ...(hasHotsMap ? { hotsByMapel: mergedHotsByMapel } : {}),
    ...(hasDurasiMap ? { durasiDetikByMapel: mergedDurasiByMapel } : {}),
    ...(computedTotalHots > 0 || computedBenarHots > 0
      ? { benarHots: computedBenarHots, totalHots: computedTotalHots }
      : {}),
    ...(computedDurasiDetik && computedDurasiDetik > 0
      ? {
          durasiDetik: computedDurasiDetik,
          durasiPengerjaan: formatDurasiDetik(computedDurasiDetik),
        }
      : {}),
    jenjang: newer.jenjang || older.jenjang || 'Kelas 6',
    statusPengerjaan: 'selesai',
    tahunPelajaran: newer.tahunPelajaran || older.tahunPelajaran,
    semester: newer.semester || older.semester,
    sumberNilai: hasAnyLock
      ? 'UJIAN_TKA'
      : newer.sumberNilai || older.sumberNilai || undefined,
    isLocked: hasAnyLock,
    waktuTerkunci: hasAnyLock
      ? older.waktuTerkunci ||
        newer.waktuTerkunci ||
        Object.values(mergedLockedMapels)[0]?.waktuTerkunci
      : undefined,
    ...(hasAnyLock ? { lockedMapels: mergedLockedMapels } : {}),
    updatedAt:
      (newer.updatedAt || '') >= (older.updatedAt || '')
        ? newer.updatedAt || new Date().toISOString()
        : older.updatedAt || new Date().toISOString(),
  } as TKASubmissionItem;
}

export function mergeTkaSubmissionLists(
  baseList: TKASubmissionItem[],
  incomingList: TKASubmissionItem[]
): TKASubmissionItem[] {
  const map = new Map<string, TKASubmissionItem>();
  const keyOf = (s: TKASubmissionItem) =>
    makeSubmissionDocId(s.studentId, s.paketDasar || extractBaseTkaPaket(s.paket), s.id);

  (Array.isArray(baseList) ? baseList : []).forEach((s) => {
    const k = keyOf(s);
    const prev = map.get(k);
    map.set(k, prev ? mergeTwoTkaSubmissions(prev, s) : s);
  });

  (Array.isArray(incomingList) ? incomingList : []).forEach((s) => {
    const k = keyOf(s);
    const prev = map.get(k);
    map.set(k, prev ? mergeTwoTkaSubmissions(prev, s) : s);
  });

  return Array.from(map.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
}

function isRemoteSubmissionAlreadyCoveringLocal(
  remoteSub: TKASubmissionItem,
  localSub: TKASubmissionItem
): boolean {
  if (!(remoteSub.isLocked === true && remoteSub.sumberNilai === 'UJIAN_TKA')) {
    return false;
  }
  const localCompleted: TKAMapelScoreKey[] = Array.isArray(localSub.completedMapels)
    ? (localSub.completedMapels.map((m) => normalizeTkaMapelKey(m)) as TKAMapelScoreKey[])
    : ALL_TKA_MAPEL_KEYS.filter((k) => Number(localSub.scoresPerMapel?.[k] || 0) > 0);
  if (localCompleted.length === 0) return true;
  return localCompleted.every((mKey) => isTkaMapelLocked(remoteSub, mKey));
}

export async function saveTkaSubmissionToFirestore(submission: TKASubmissionItem): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Hasil TKA');
  let activeSub = sanitizeSubmissionForStorage(submission) as TKASubmissionItem;
  const docId = activeSub.id;
  try {
    const meta = getStoredExamResultsResetMeta();
    if (meta?.deletedTkaIds && docId in meta.deletedTkaIds) {
      const nextDeleted = { ...meta.deletedTkaIds };
      delete nextDeleted[docId];
      const nextMeta: ExamResultsResetMeta = { ...meta, deletedTkaIds: nextDeleted };
      if (Object.keys(nextDeleted).length === 0) {
        delete nextMeta.deletedTkaIds;
      }
      runWithoutStorageSync(() => {
        saveStoredExamResultsResetMeta(nextMeta);
      });
    }
  } catch {}
  enqueuePendingTkaSubmission(activeSub);

  const buildPayload = (subItem: TKASubmissionItem): Record<string, any> => {
    const sanitized = sanitizeSubmissionForStorage(subItem, docId);
    const rawScore = Number(sanitized.skorTotal);
    const safeTotal = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, rawScore)) : 0;
    return Object.fromEntries(
      Object.entries({
        ...sanitized,
        skorTotal: safeTotal,
        statusPengerjaan: 'selesai',
        updatedAt: sanitized.updatedAt || new Date().toISOString(),
        serverTime: serverTimestamp(),
      }).filter(([, v]) => v !== undefined)
    );
  };

  const docRef = doc(db, TKA_SUBMISSIONS_COLLECTION, docId);
  let coveredByLockedRemote = false;

  const ok = await writeDocWithRetry(async () => {
    try {
      await setDoc(docRef, buildPayload(activeSub), { merge: true });
      recordFirestoreWrites(1);
    } catch (err: any) {
      const errCode = String(err?.code || '').toLowerCase();
      const errMsg = String(err?.message || '').toLowerCase();
      if (errCode.includes('permission') || errMsg.includes('permission')) {
        // Re-sync with remote lockedMapels if another device locked a mapel first
        const snap = await withTkaFirestoreTimeout(getDoc(docRef).catch(() => null), 4000, null);
        if (snap && !snap.metadata?.fromCache) recordFirestoreReads(1);
        if (snap && snap.exists()) {
          const remoteSub = { ...(snap.data() as TKASubmissionItem), id: snap.id };
          if (isRemoteSubmissionAlreadyCoveringLocal(remoteSub, activeSub)) {
            coveredByLockedRemote = true;
            runWithoutStorageSync(() => {
              saveStoredTKASubmissions(mergeTkaSubmissionLists(getStoredTKASubmissions(), [remoteSub]));
            });
            return;
          }
          const healed = mergeTwoTkaSubmissions(remoteSub, activeSub);
          activeSub = sanitizeSubmissionForStorage(healed, docId) as TKASubmissionItem;
          enqueuePendingTkaSubmission(activeSub);
          runWithoutStorageSync(() => {
            saveStoredTKASubmissions(mergeTkaSubmissionLists(getStoredTKASubmissions(), [activeSub]));
          });
          await setDoc(docRef, buildPayload(activeSub), { merge: true });
          recordFirestoreWrites(1);
          return;
        }
      }
      throw err;
    }
  }, 9000);

  if (ok || coveredByLockedRemote) {
    removePendingTkaSubmission(docId);
    safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    return true;
  }
  console.warn(
    `Penyimpanan hasil TKA (${docId}) ditunda ke antrean lokal untuk sinkronisasi otomatis.`
  );
  return false;
}

/**
 * Checkpoint auto-save berkala untuk pengerjaan TKA (setiap 45 detik atau 5 soal terjawab).
 * Hanya menulis progres jawaban ke `tka_submissions/{docId}` tanpa menimpa status 'selesai'
 * atau nilai mapel yang sudah final.
 */
export async function savePeriodicTkaDraftToFirestore(params: {
  student: {
    id: string;
    nama: string;
    nisn: string;
    kelas: string;
    fotoUrl?: string;
  };
  paketName: string;
  questionAnswers: Record<string, any>;
}): Promise<void> {
  guardReadOnlyFirestore('Simpan Draf TKA');
  if (isFirestoreQuotaPaused()) return;
  if (!params.student?.id && !params.student?.nisn) return;
  const basePaket = extractBaseTkaPaket(params.paketName);
  const stableStudentId = params.student.id || params.student.nisn || 'siswa_anon';
  const docId = makeSubmissionDocId(stableStudentId, basePaket);
  try {
    const docRef = doc(db, TKA_SUBMISSIONS_COLLECTION, docId);
    const localMatches = [...getStoredTKASubmissions(), ...getPendingTkaSubmissions()].filter(
      (s) =>
        s.id === docId ||
        ((s.studentId === stableStudentId || (params.student.nisn && s.nisn === params.student.nisn)) &&
          (s.paket === basePaket || s.paketDasar === basePaket || extractBaseTkaPaket(s.paket) === basePaket))
    );

    let existingCompleted = localMatches.some(
      (s) =>
        s.statusPengerjaan === 'selesai' ||
        s.isLocked === true ||
        s.sumberNilai === 'UJIAN_TKA' ||
        (Array.isArray(s.completedMapels) && s.completedMapels.length > 0)
    );
    let existingAnswers: Record<string, any> = {};
    localMatches.forEach((s) => {
      if (s.answers && typeof s.answers === 'object') {
        existingAnswers = { ...existingAnswers, ...s.answers };
      }
    });

    const snap = await withTkaFirestoreTimeout(getDoc(docRef).catch(() => null), 2500, null);
    if (snap && snap.exists()) {
      const d = snap.data() as any;
      if (
        d?.statusPengerjaan === 'selesai' ||
        d?.isLocked === true ||
        d?.sumberNilai === 'UJIAN_TKA' ||
        (Array.isArray(d?.completedMapels) && d.completedMapels.length > 0)
      ) {
        existingCompleted = true;
      }
      if (d?.answers && typeof d.answers === 'object') {
        existingAnswers = { ...existingAnswers, ...d.answers };
      }
    }

    const checkpointPayload: Record<string, any> = {
      id: docId,
      studentId: stableStudentId,
      studentName: params.student.nama,
      nisn: params.student.nisn,
      kelas: params.student.kelas,
      jenjang: 'Kelas 6',
      paket: basePaket,
      paketDasar: basePaket,
      answers: {
        ...existingAnswers,
        ...(params.questionAnswers || {}),
      },
      updatedAt: new Date().toISOString(),
      serverTime: serverTimestamp(),
    };
    if (!existingCompleted) {
      checkpointPayload.statusPengerjaan = 'sedang_mengerjakan';
    }
    await withTkaFirestoreTimeout(
      setDoc(docRef, checkpointPayload, { merge: true }).catch((err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        return undefined;
      }),
      4000,
      undefined
    );
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    // Checkpoint bersifat best-effort agar tidak mengganggu pengerjaan siswa
  }
}

export async function flushPendingTkaSubmissionsToFirestore(): Promise<number> {
  guardReadOnlyFirestore('Sinkronisasi Antrean TKA');
  if (isFirestoreQuotaPaused()) return 0;
  const pending = getPendingTkaSubmissions();
  if (pending.length === 0) return 0;

  let uploaded = 0;
  for (const item of pending) {
    if (isFirestoreQuotaPaused()) break;
    try {
      const basePaket = item.paketDasar || extractBaseTkaPaket(item.paket);
      const docId = makeSubmissionDocId(item.studentId, basePaket, item.id);
      let finalItem = item;
      const snap = await withTkaFirestoreTimeout(
        getDoc(doc(db, TKA_SUBMISSIONS_COLLECTION, docId)).catch(() => null),
        3500,
        null
      );
      if (snap && snap.exists()) {
        const remote = { ...(snap.data() as TKASubmissionItem), id: snap.id };
        if (isRemoteSubmissionAlreadyCoveringLocal(remote, item)) {
          removePendingTkaSubmission(docId);
          removePendingTkaSubmission(item.id);
          runWithoutStorageSync(() => {
            saveStoredTKASubmissions(mergeTkaSubmissionLists(getStoredTKASubmissions(), [remote]));
          });
          uploaded++;
          continue;
        }
        finalItem = mergeTwoTkaSubmissions(remote, item);
      }
      const ok = await saveTkaSubmissionToFirestore(finalItem);
      if (ok) {
        uploaded++;
        runWithoutStorageSync(() => {
          saveStoredTKASubmissions(mergeTkaSubmissionLists(getStoredTKASubmissions(), [finalItem]));
        });
      }
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
        break;
      }
      // Keep remaining items in queue for next retry
    }
  }
  return uploaded;
}

export async function saveTkaSubmissionsBatchToFirestore(
  submissions: TKASubmissionItem[]
): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Batch Hasil TKA');
  if (isFirestoreQuotaPaused()) return false;
  try {
    if (!submissions || submissions.length === 0) return true;
    const MAX_DOCS_PER_BATCH = 40;
    const MAX_BYTES_PER_BATCH = 2_500_000;
    const nowIso = new Date().toISOString();
    const cleanedSubmissions = submissions.map((sub, i) =>
      sanitizeSubmissionForStorage(sub, sub.id || `sim_${i}`)
    );

    try {
      const meta = getStoredExamResultsResetMeta();
      if (meta?.deletedTkaIds) {
        const nextDeleted = { ...meta.deletedTkaIds };
        let changed = false;
        cleanedSubmissions.forEach((cleanSub) => {
          if (cleanSub.id in nextDeleted) {
            delete nextDeleted[cleanSub.id];
            changed = true;
          }
        });
        if (changed) {
          const nextMeta: ExamResultsResetMeta = { ...meta, deletedTkaIds: nextDeleted };
          if (Object.keys(nextDeleted).length === 0) {
            delete nextMeta.deletedTkaIds;
          }
          runWithoutStorageSync(() => {
            saveStoredExamResultsResetMeta(nextMeta);
          });
        }
      }
    } catch {}

    let batch = writeBatch(db);
    let batchDocs = 0;
    let batchBytes = 0;

    for (let i = 0; i < cleanedSubmissions.length; i++) {
      const cleanSub = cleanedSubmissions[i];
      const approxBytes = estimateJsonBytes(cleanSub) + 512;

      if (
        batchDocs > 0 &&
        (batchDocs >= MAX_DOCS_PER_BATCH || batchBytes + approxBytes > MAX_BYTES_PER_BATCH)
      ) {
        if (isFirestoreQuotaPaused()) return false;
        await batch.commit();
        batch = writeBatch(db);
        batchDocs = 0;
        batchBytes = 0;
      }

      batch.set(
        doc(db, TKA_SUBMISSIONS_COLLECTION, cleanSub.id),
        {
          ...cleanSub,
          updatedAt: nowIso,
          serverTime: serverTimestamp(),
        },
        { merge: true }
      );
      batchDocs++;
      batchBytes += approxBytes;
    }

    if (batchDocs > 0 && !isFirestoreQuotaPaused()) {
      await batch.commit();
    }

    safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal menyimpan batch hasil TKA ke Firestore:', error);
    return false;
  }
}

export async function fetchTkaSubmissionsFromFirestore(): Promise<TKASubmissionItem[]> {
  try {
    const snapshot = await getDocs(collection(db, TKA_SUBMISSIONS_COLLECTION));
    const list: TKASubmissionItem[] = [];
    snapshot.forEach((docSnap) => {
      const raw = docSnap.data() as any;
      const { serverTime: _st, ...rest } = raw || {};
      list.push({
        ...(rest as TKASubmissionItem),
        id: docSnap.id,
        fotoUrl: sanitizeSubmissionFotoUrl(rest?.fotoUrl),
      });
    });
    list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return list;
  } catch (error) {
    console.error('Gagal mengambil hasil TKA dari Firestore:', error);
    return [];
  }
}

export async function replaceTkaSubmissionsInFirestore(
  submissions: TKASubmissionItem[]
): Promise<boolean> {
  guardReadOnlyFirestore('Sinkronisasi Koleksi Hasil TKA');
  const sanitized = (submissions || []).map((sub, idx) =>
    sanitizeSubmissionForStorage(sub, sub.id || `rest_${idx}`) as TKASubmissionItem
  );
  safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
  runWithoutStorageSync(() => {
    saveStoredTKASubmissions(sanitized);
  });
  if (isFirestoreQuotaPaused()) return false;
  try {
    const targetIds = new Set(sanitized.map((s) => s.id));

    const existingSnap = await getDocs(collection(db, TKA_SUBMISSIONS_COLLECTION));
    const staleIds: string[] = [];
    existingSnap.forEach((d) => {
      if (!targetIds.has(d.id)) {
        staleIds.push(d.id);
      }
    });

    if (staleIds.length > 0) {
      const CHUNK_SIZE = 350;
      for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
        if (isFirestoreQuotaPaused()) return false;
        const chunk = staleIds.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, TKA_SUBMISSIONS_COLLECTION, id)));
        await batch.commit();
      }
    }

    if (sanitized.length > 0 && !isFirestoreQuotaPaused()) {
      await saveTkaSubmissionsBatchToFirestore(sanitized);
    }

    return true;
  } catch (error) {
    if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
    console.error('Gagal mengganti koleksi tka_submissions di Firestore:', error);
    return false;
  }
}

const commitTkaDeleteChunksParallel = async (ids: string[]): Promise<void> => {
  if (ids.length === 0 || isFirestoreQuotaPaused()) return;
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)));
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 250) {
    chunks.push(uniqueIds.slice(i, i + 250));
  }
  for (let i = 0; i < chunks.length; i += 3) {
    if (isFirestoreQuotaPaused()) return;
    const group = chunks.slice(i, i + 3);
    await Promise.all(
      group.map((chunk) => {
        const batch = writeBatch(db);
        chunk.forEach((id) => batch.delete(doc(db, TKA_SUBMISSIONS_COLLECTION, id)));
        return withTkaFirestoreTimeout(
          batch.commit().catch((err) => {
            if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
            return undefined;
          }),
          4500,
          undefined
        );
      })
    );
  }
};

export async function clearTkaSubmissionsInFirestore(): Promise<boolean> {
  guardReadOnlyFirestore('Kosongkan Hasil TKA');
  try {
    clearPendingTkaSubmissions();
    const snap = await withTkaFirestoreTimeout(
      getDocs(collection(db, TKA_SUBMISSIONS_COLLECTION)),
      4500,
      null
    );
    if (snap) {
      const ids: string[] = [];
      snap.forEach((d) => ids.push(d.id));
      await commitTkaDeleteChunksParallel(ids);
    }
    safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    return true;
  } catch (error) {
    console.error('Gagal menghapus koleksi tka_submissions di Firestore:', error);
    return false;
  }
}

export async function deleteTkaSubmissionsByPaketInFirestore(paketName: string): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Hasil TKA per Paket');
  try {
    const baseTarget = extractBaseTkaPaket(paketName);
    const snap = await withTkaFirestoreTimeout(
      getDocs(collection(db, TKA_SUBMISSIONS_COLLECTION)),
      4500,
      null
    );
    if (snap) {
      const idsToDelete: string[] = [];
      snap.forEach((d) => {
        const data = d.data() as any;
        const subPaketBase = data?.paketDasar || extractBaseTkaPaket(data?.paket);
        if (subPaketBase === baseTarget || data?.paket === paketName) {
          idsToDelete.push(d.id);
        }
      });
      await commitTkaDeleteChunksParallel(idsToDelete);
    }
    safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    return true;
  } catch (error) {
    console.error(`Gagal menghapus submission paket ${paketName} di Firestore:`, error);
    return false;
  }
}

export async function deleteSingleTkaSubmissionFromFirestore(docId: string): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Hasil TKA');
  if (!docId) return false;
  try {
    removePendingTkaSubmission(docId);
    await withTkaFirestoreTimeout(
      deleteDoc(doc(db, TKA_SUBMISSIONS_COLLECTION, docId)).catch(() => undefined),
      4500,
      undefined
    );
    safeSetLocalStorage('sekolahku_tka_submissions_seeded', 'true');
    return true;
  } catch (error) {
    console.error(`Gagal menghapus submission TKA (${docId}) di Firestore:`, error);
    return false;
  }
}

export function subscribeToTkaSubmissionsCollection(
  onUpdate: (submissions: TKASubmissionItem[]) => void,
  onError?: (err: any) => void,
  paketId?: string,
  studentIds?: string | string[]
): () => void {
  try {
    const colRef = collection(db, TKA_SUBMISSIONS_COLLECTION);
    const trimmedPaket = (paketId || '').trim();
    const cleanStudentIds = Array.from(
      new Set(
        (Array.isArray(studentIds) ? studentIds : studentIds ? [studentIds] : [])
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 10);

    let cancelled = false;
    if (isFirestoreQuotaPaused()) {
      return () => {};
    }

    // Prioritaskan filter studentId untuk siswa/wali, atau paketDasar untuk guru/admin
    const targetQuery =
      cleanStudentIds.length === 1
        ? query(colRef, where('studentId', '==', cleanStudentIds[0]))
        : cleanStudentIds.length > 1
        ? query(colRef, where('studentId', 'in', cleanStudentIds))
        : trimmedPaket && trimmedPaket !== 'all'
        ? query(colRef, where('paketDasar', '==', extractBaseTkaPaket(trimmedPaket)))
        : colRef;

    void getDocs(targetQuery)
      .then((snapshot) => {
        if (cancelled) return;
        if (!snapshot.metadata?.fromCache) {
          recordFirestoreReads(snapshot.size || 1);
        }
        const list: TKASubmissionItem[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() as any;
          const hasCompleted =
            Array.isArray(raw?.completedMapels) && raw.completedMapels.length > 0;
          if (raw?.statusPengerjaan === 'sedang_mengerjakan' && !hasCompleted) {
            return;
          }
          const { serverTime: _st, ...rest } = raw || {};
          list.push({
            ...(rest as TKASubmissionItem),
            id: docSnap.id,
            fotoUrl: sanitizeSubmissionFotoUrl(rest?.fotoUrl),
          });
        });
        list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        onUpdate(list);
      })
      .catch((error) => {
        if (cancelled) return;
        if (isQuotaExhaustedError(error)) markFirestoreQuotaPaused(error);
        console.warn('TKA submissions fetch info:', error?.message);
        if (onError) onError(error);
      });

    return () => {
      cancelled = true;
    };
  } catch (error) {
    console.warn('Gagal mengambil tka_submissions:', error);
    return () => {};
  }
}

export interface UpsertTkaSubmissionParams {
  student: {
    id: string;
    nama: string;
    nisn: string;
    kelas: string;
    fotoUrl: string;
  };
  paketName: string;
  mapelScores: Partial<Record<TKAMapelScoreKey, number>>;
  completedMapelKeys: TKAMapelScoreKey[];
  questionAnswers: Record<string, any>;
  durasiMenitUsed: number;
  durasiDetik?: number;
  benarHots?: number;
  totalHots?: number;
  jenjang?: string;
  tahunPelajaran?: string;
  semester?: string;
  sumberNilai?: 'UJIAN_TKA' | 'INPUT_MANUAL';
}

function buildMergedTkaSubmissionState(
  params: UpsertTkaSubmissionParams,
  existingSubs: TKASubmissionItem[],
  remoteSub?: TKASubmissionItem | null
): {
  mergedSub: TKASubmissionItem;
  updatedList: TKASubmissionItem[];
  lockedPracticeOnly: boolean;
  lockedScore?: number;
} {
  const {
    student,
    paketName,
    mapelScores,
    completedMapelKeys,
    questionAnswers,
    durasiMenitUsed,
    durasiDetik,
    benarHots,
    totalHots,
    jenjang,
    tahunPelajaran,
    semester,
    sumberNilai = 'UJIAN_TKA',
  } = params;
  const basePaket = extractBaseTkaPaket(paketName);
  const stableStudentId = student.id || student.nisn || 'siswa_anon';

  const localPrev = existingSubs.find(
    (s) =>
      (s.studentId === stableStudentId || (student.nisn && s.nisn === student.nisn)) &&
      (s.paket === basePaket || s.paketDasar === basePaket || extractBaseTkaPaket(s.paket) === basePaket)
  );

  const prevSub =
    localPrev && remoteSub
      ? mergeTwoTkaSubmissions(remoteSub, localPrev)
      : localPrev || remoteSub || undefined;

  // Kondisi B: Jika semua mapel yang disubmit sudah terkunci resmi oleh UJIAN_TKA,
  // jadikan sesi ini latihan murni dan JANGAN timpa nilai resmi pertama di sistem/Firestore.
  const unlockedSubmittedMapels = completedMapelKeys.filter(
    (key) => !isTkaMapelLocked(prevSub, key)
  );
  if (
    sumberNilai === 'UJIAN_TKA' &&
    prevSub &&
    completedMapelKeys.length > 0 &&
    unlockedSubmittedMapels.length === 0
  ) {
    const firstKey = completedMapelKeys[0];
    const lockedScore =
      completedMapelKeys.length === 1
        ? Number(
            prevSub.lockedMapels?.[firstKey]?.score ??
              prevSub.scoresPerMapel?.[firstKey] ??
              prevSub.skorTotal ??
              0
          )
        : Number(prevSub.skorTotal ?? 0);
    return {
      mergedSub: prevSub,
      updatedList: existingSubs,
      lockedPracticeOnly: true,
      lockedScore,
    };
  }

  const prevCompleted: TKAMapelScoreKey[] = Array.isArray(prevSub?.completedMapels)
    ? (prevSub!.completedMapels as TKAMapelScoreKey[])
    : prevSub?.scoresPerMapel
    ? ALL_TKA_MAPEL_KEYS.filter((k) => Number(prevSub.scoresPerMapel?.[k] || 0) > 0)
    : [];

  const mergedCompleted = Array.from(new Set<TKAMapelScoreKey>([...prevCompleted, ...completedMapelKeys]));

  const nowIso = new Date().toISOString();
  const nextLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {
    ...(prevSub?.lockedMapels || {}),
  };

  // Pastikan lock lama pada mapel yang sudah UJIAN_TKA ikut tercatat eksplisit
  if (prevSub?.sumberNilai === 'UJIAN_TKA' && prevSub?.isLocked) {
    prevCompleted.forEach((k) => {
      if (!nextLockedMapels[k]) {
        nextLockedMapels[k] = {
          score: Number(prevSub.scoresPerMapel?.[k] ?? 0),
          waktuTerkunci: prevSub.waktuTerkunci || prevSub.updatedAt || nowIso,
          sumberNilai: 'UJIAN_TKA',
        };
      }
    });
  }

  const pickVal = (key: TKAMapelScoreKey): number => {
    if (isTkaMapelLocked(prevSub, key)) {
      const lockedVal =
        prevSub?.lockedMapels?.[key]?.score ?? prevSub?.scoresPerMapel?.[key] ?? 0;
      const nLocked = Number(lockedVal);
      return Number.isFinite(nLocked) ? nLocked : 0;
    }
    const raw = mapelScores[key] ?? prevSub?.scoresPerMapel?.[key] ?? 0;
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  };

  const updatedScores: TKASubmissionItem['scoresPerMapel'] = {
    'Bahasa Indonesia': pickVal('Bahasa Indonesia'),
    'Matematika': pickVal('Matematika'),
    'IPAS': pickVal('IPAS'),
    'Bahasa Inggris': pickVal('Bahasa Inggris'),
    'Koding dan Kecerdasan Artifisial (KKA)': pickVal('Koding dan Kecerdasan Artifisial (KKA)'),
  };

  // Kondisi A: Ujian TKA nyata mengunci nilai untuk mapel yang baru diselesaikan
  // (termasuk menimpa nilai INPUT_MANUAL sebelumnya karena belum terkunci).
  if (sumberNilai === 'UJIAN_TKA') {
    unlockedSubmittedMapels.forEach((key) => {
      nextLockedMapels[key] = {
        score: Number(updatedScores[key] ?? 0),
        waktuTerkunci: nowIso,
        sumberNilai: 'UJIAN_TKA',
      };
    });
  }

  const keysForAvg: TKAMapelScoreKey[] =
    mergedCompleted.length > 0 ? mergedCompleted : ALL_TKA_MAPEL_KEYS;

  const sumScores = keysForAvg.reduce((acc, k) => acc + Number(updatedScores[k] || 0), 0);
  const avgTotal = keysForAvg.length > 0 ? Math.round(sumScores / keysForAvg.length) : 0;

  const predikat: 'A' | 'B' | 'C' | 'D' =
    avgTotal >= 88 ? 'A' : avgTotal >= 78 ? 'B' : avgTotal >= 68 ? 'C' : 'D';
  const status: 'Tuntas' | 'Remedial' = avgTotal >= 75 ? 'Tuntas' : 'Remedial';

  const mapelSlotKey = completedMapelKeys.length === 1 ? completedMapelKeys[0] : 'ALL';
  const nextHotsByMapel: Record<string, { benar: number; total: number }> = {
    ...((prevSub as any)?.hotsByMapel || {}),
  };
  const slotIsLocked =
    completedMapelKeys.length === 1 && isTkaMapelLocked(prevSub, completedMapelKeys[0]);
  if (!slotIsLocked && (typeof totalHots === 'number' || typeof benarHots === 'number')) {
    nextHotsByMapel[mapelSlotKey] = {
      benar: Number(benarHots || 0),
      total: Number(totalHots || 0),
    };
  }
  const hasHotsMap = Object.keys(nextHotsByMapel).length > 0;
  const totalBenarHots = hasHotsMap
    ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.benar) || 0), 0)
    : Number(prevSub?.benarHots || 0);
  const totalSoalHots = hasHotsMap
    ? Object.values(nextHotsByMapel).reduce((acc, v) => acc + (Number(v?.total) || 0), 0)
    : Number(prevSub?.totalHots || 0);

  const nextDurasiByMapel: Record<string, number> = {
    ...((prevSub as any)?.durasiDetikByMapel || {}),
  };
  const safeSeconds =
    typeof durasiDetik === 'number' && Number.isFinite(durasiDetik) && durasiDetik > 0
      ? Math.round(durasiDetik)
      : Math.max(1, durasiMenitUsed) * 60;
  if (!slotIsLocked) {
    nextDurasiByMapel[mapelSlotKey] = safeSeconds;
  }
  const totalDurasiDetik = Object.values(nextDurasiByMapel).reduce(
    (acc, v) => acc + (Number(v) || 0),
    0
  );

  // Jaga jawaban mapel yang sudah terkunci agar tidak tertimpa percobaan ulang sebagian
  const mergedAnswers: Record<string, any> =
    unlockedSubmittedMapels.length === completedMapelKeys.length
      ? { ...(prevSub?.answers || {}), ...questionAnswers }
      : { ...questionAnswers, ...(prevSub?.answers || {}) };

  const hasAnyLock = Object.keys(nextLockedMapels).length > 0;
  const docId = makeSubmissionDocId(stableStudentId, basePaket);
  const mergedSub: TKASubmissionItem = {
    id: docId,
    studentId: stableStudentId,
    studentName: student.nama,
    nisn: student.nisn,
    kelas: student.kelas,
    jenjang: jenjang || prevSub?.jenjang || student.kelas || 'Kelas 6',
    fotoUrl: sanitizeSubmissionFotoUrl(student.fotoUrl),
    paket: basePaket,
    paketDasar: basePaket,
    completedMapels: mergedCompleted,
    answers: mergedAnswers,
    scoresPerMapel: updatedScores,
    skorTotal: avgTotal,
    predikat,
    status,
    tanggalUjian: new Date().toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    }),
    durasiDetik: totalDurasiDetik > 0 ? totalDurasiDetik : safeSeconds,
    durasiPengerjaan: formatDurasiDetik(totalDurasiDetik > 0 ? totalDurasiDetik : safeSeconds),
    ...(hasHotsMap ? { hotsByMapel: nextHotsByMapel } : {}),
    durasiDetikByMapel: nextDurasiByMapel,
    ...(totalSoalHots > 0 || totalBenarHots > 0
      ? { benarHots: totalBenarHots, totalHots: totalSoalHots }
      : {}),
    statusPengerjaan: 'selesai',
    sumberNilai: hasAnyLock ? 'UJIAN_TKA' : sumberNilai,
    isLocked: hasAnyLock,
    ...(hasAnyLock
      ? {
          waktuTerkunci: prevSub?.waktuTerkunci || nowIso,
          lockedMapels: nextLockedMapels,
        }
      : {}),
    ...(tahunPelajaran || prevSub?.tahunPelajaran
      ? { tahunPelajaran: tahunPelajaran || prevSub?.tahunPelajaran }
      : {}),
    ...(semester || prevSub?.semester
      ? { semester: semester || prevSub?.semester }
      : {}),
    updatedAt: nowIso,
  } as TKASubmissionItem;

  const otherSubs = existingSubs.filter(
    (s) =>
      !(
        s.id === docId ||
        ((s.studentId === stableStudentId || (student.nisn && s.nisn === student.nisn)) &&
          (s.paket === basePaket || s.paketDasar === basePaket || extractBaseTkaPaket(s.paket) === basePaket))
      )
  );
  const updatedList = [mergedSub, ...otherSubs];
  return { mergedSub, updatedList, lockedPracticeOnly: false };
}

/**
 * Menggabungkan & menyimpan hasil pengerjaan TKA siswa ke localStorage/IDB dan Firestore
 * sehingga langsung masuk ke Menu Analisis TKA maupun Report & Rekapitulasi Hasil TKA.
 */
export function upsertTkaSubmission(params: UpsertTkaSubmissionParams): {
  mergedSub: TKASubmissionItem;
  updatedList: TKASubmissionItem[];
  syncPromise: Promise<boolean>;
  lockedPracticeOnly?: boolean;
  lockedScore?: number;
} {
  const existingSubs = getStoredTKASubmissions();
  const { mergedSub, updatedList, lockedPracticeOnly, lockedScore } = buildMergedTkaSubmissionState(
    params,
    existingSubs
  );
  if (lockedPracticeOnly) {
    return {
      mergedSub,
      updatedList,
      syncPromise: Promise.resolve(true),
      lockedPracticeOnly: true,
      lockedScore,
    };
  }
  enqueuePendingTkaSubmission(mergedSub);
  saveStoredTKASubmissions(updatedList);
  const syncPromise = saveTkaSubmissionToFirestore(mergedSub);
  return { mergedSub, updatedList, syncPromise, lockedPracticeOnly: false };
}

/**
 * Versi async yang menarik data remote doc `tka_submissions/{docId}` lebih dulu bila tersedia
 * lalu menunggu (`await`) penulisan ke Firestore selesai agar siswa tidak kehilangan hasil antar-mapel/perangkat.
 */
export async function upsertTkaSubmissionAsync(params: UpsertTkaSubmissionParams): Promise<{
  mergedSub: TKASubmissionItem;
  updatedList: TKASubmissionItem[];
  cloudSaved: boolean;
  lockedPracticeOnly?: boolean;
  lockedScore?: number;
}> {
  const basePaket = extractBaseTkaPaket(params.paketName);
  const stableStudentId = params.student.id || params.student.nisn || 'siswa_anon';
  const docId = makeSubmissionDocId(stableStudentId, basePaket);

  let remoteSub: TKASubmissionItem | null = null;
  const snap = await withTkaFirestoreTimeout(
    getDoc(doc(db, TKA_SUBMISSIONS_COLLECTION, docId)).catch(() => null),
    4500,
    null
  );
  if (snap && snap.exists()) {
    remoteSub = { ...(snap.data() as TKASubmissionItem), id: snap.id };
  }

  const existingSubs = mergeTkaSubmissionLists(
    getStoredTKASubmissions(),
    getPendingTkaSubmissions()
  );
  const { mergedSub, updatedList, lockedPracticeOnly, lockedScore } = buildMergedTkaSubmissionState(
    params,
    existingSubs,
    remoteSub
  );
  if (lockedPracticeOnly) {
    return {
      mergedSub,
      updatedList,
      cloudSaved: true,
      lockedPracticeOnly: true,
      lockedScore,
    };
  }
  enqueuePendingTkaSubmission(mergedSub);
  saveStoredTKASubmissions(updatedList);
  const cloudSaved = await saveTkaSubmissionToFirestore(mergedSub);
  return { mergedSub, updatedList, cloudSaved, lockedPracticeOnly: false };
}

/**
 * Merekonsiliasi hasil TKA yang tersimpan di `cbt_results` / `tka_results` (misalnya dari perangkat siswa)
 * agar otomatis masuk ke `tka_submissions` apabila sebelumnya gagal terkirim atau belum tersinkron.
 * Tetap mematuhi timestamp pengosongan data (`resetMeta`).
 */
export function reconcileTkaResultsToSubmissions(options: {
  cbtResults: CBTExamResult[];
  tkaResults?: CBTExamResult[];
  existingSubmissions: TKASubmissionItem[];
  students: Student[];
  resetMeta?: ExamResultsResetMeta;
}): {
  mergedSubmissions: TKASubmissionItem[];
  recoveredItems: TKASubmissionItem[];
} {
  const { cbtResults, tkaResults = [], existingSubmissions, students, resetMeta } = options;
  const activeMeta = resetMeta || getStoredExamResultsResetMeta();

  const rawCombined = [...(Array.isArray(cbtResults) ? cbtResults : []), ...(Array.isArray(tkaResults) ? tkaResults : [])];
  const tkaOnly = rawCombined.filter((r) => isTkaResultEntry(r));
  const validTkaResults = filterExamResultsByResetMeta(tkaOnly, 'tka', activeMeta);

  if (validTkaResults.length === 0) {
    return { mergedSubmissions: existingSubmissions, recoveredItems: [] };
  }

  const subMap = new Map<string, TKASubmissionItem>();
  (Array.isArray(existingSubmissions) ? existingSubmissions : []).forEach((s) => {
    const basePaket = s.paketDasar || extractBaseTkaPaket(s.paket);
    const key = makeSubmissionDocId(s.studentId, basePaket, s.id);
    subMap.set(key, s);
  });

  const recoveredMap = new Map<string, TKASubmissionItem>();

  validTkaResults.forEach((res) => {
    const matchedStudent = findLiveStudentForRecord(students, {
      studentId: res.studentId,
      nisn: res.nisn,
      studentName: res.studentName,
    });
    if (
      !matchedStudent &&
      isSyntheticDefaultStudentRecord(
        { studentId: res.studentId, nisn: res.nisn, studentName: res.studentName },
        students
      )
    ) {
      return;
    }

    const sid = matchedStudent?.id || res.studentId;
    if (!sid) return;

    const rawPaket =
      res.paketName ||
      (res.judul && res.judul.includes(' - ') ? res.judul.split(' - ')[0].trim() : '') ||
      'Simulasi 1';
    const basePaket = extractBaseTkaPaket(rawPaket);
    const docId = makeSubmissionDocId(sid, basePaket);
    const deletedTs = Number(activeMeta?.deletedTkaIds?.[docId] || 0);
    const resTs = typeof res.recordedAt === 'number' && Number.isFinite(res.recordedAt) ? res.recordedAt : 0;
    if (deletedTs > 0 && resTs <= deletedTs) {
      return;
    }
    const mapelKey = normalizeTkaMapelKey(res.mapel || res.judul || 'Bahasa Indonesia');
    const numericGrade = Number.isFinite(Number(res.nilai)) ? Math.round(Number(res.nilai)) : 0;

    // Cari existing baik berdasarkan docId baru maupun kecocokan studentId/nama/nisn lama
    let existing = subMap.get(docId);
    if (!existing && matchedStudent) {
      for (const [k, s] of subMap.entries()) {
        const sPaket = s.paketDasar || extractBaseTkaPaket(s.paket);
        if (sPaket !== basePaket) continue;
        const matchedExistingStudent = findLiveStudentForRecord(students, s);
        if (matchedExistingStudent?.id === matchedStudent.id) {
          existing = s;
          if (k !== docId) subMap.delete(k);
          break;
        }
      }
    }

    if (existing) {
      const completed = Array.isArray(existing.completedMapels) ? existing.completedMapels : [];
      const studentMetaChanged = Boolean(
        matchedStudent &&
          (existing.id !== docId ||
            existing.studentId !== matchedStudent.id ||
            existing.studentName !== matchedStudent.nama ||
            (existing.nisn || '') !== (matchedStudent.nisn || '') ||
            existing.kelas !== matchedStudent.kelas)
      );
      if (completed.includes(mapelKey) || isTkaMapelLocked(existing, mapelKey)) {
        if (studentMetaChanged && matchedStudent) {
          const syncedItem: TKASubmissionItem = {
            ...existing,
            id: docId,
            studentId: matchedStudent.id,
            studentName: matchedStudent.nama,
            nisn: matchedStudent.nisn,
            kelas: matchedStudent.kelas,
            fotoUrl: sanitizeSubmissionFotoUrl(matchedStudent.fotoUrl || existing.fotoUrl),
            paket: basePaket,
            paketDasar: basePaket,
          };
          subMap.set(docId, syncedItem);
          recoveredMap.set(docId, syncedItem);
        } else {
          subMap.set(existing.id || docId, existing);
        }
        return;
      }
      // Mapel ini ada di hasil CBT siswa tapi belum masuk di completedMapels submission
      const updatedCompleted = Array.from(new Set([...completed, mapelKey])) as TKAMapelScoreKey[];
      const nextScores = {
        'Bahasa Indonesia': existing.scoresPerMapel?.['Bahasa Indonesia'] ?? 0,
        'Matematika': existing.scoresPerMapel?.['Matematika'] ?? 0,
        'IPAS': existing.scoresPerMapel?.['IPAS'] ?? 0,
        'Bahasa Inggris': existing.scoresPerMapel?.['Bahasa Inggris'] ?? 0,
        'Koding dan Kecerdasan Artifisial (KKA)':
          existing.scoresPerMapel?.['Koding dan Kecerdasan Artifisial (KKA)'] ?? 0,
        [mapelKey]: numericGrade,
      };
      const avg = Math.round(
        updatedCompleted.reduce((acc, k) => acc + Number(nextScores[k] || 0), 0) /
          updatedCompleted.length
      );
      const lockTimeIso = res.recordedAt ? new Date(res.recordedAt).toISOString() : new Date().toISOString();
      const updatedLockedMapels: NonNullable<TKASubmissionItem['lockedMapels']> = {
        ...(existing.lockedMapels || {}),
        [mapelKey]: {
          score: numericGrade,
          waktuTerkunci: lockTimeIso,
          sumberNilai: 'UJIAN_TKA',
        },
      };
      const updatedItem: TKASubmissionItem = {
        ...existing,
        id: docId,
        studentId: matchedStudent?.id || existing.studentId,
        studentName: matchedStudent?.nama || existing.studentName,
        nisn: matchedStudent?.nisn ?? existing.nisn,
        kelas: matchedStudent?.kelas || existing.kelas || res.kelas || '',
        fotoUrl: sanitizeSubmissionFotoUrl(matchedStudent?.fotoUrl || existing.fotoUrl),
        paket: basePaket,
        paketDasar: basePaket,
        completedMapels: updatedCompleted,
        scoresPerMapel: nextScores,
        answers: {
          ...(existing.answers || {}),
          ...(res.jawabanSiswa || {}),
        },
        skorTotal: avg,
        predikat: avg >= 88 ? 'A' : avg >= 78 ? 'B' : avg >= 68 ? 'C' : 'D',
        status: avg >= 75 ? 'Tuntas' : 'Remedial',
        sumberNilai: 'UJIAN_TKA',
        isLocked: true,
        waktuTerkunci: existing.waktuTerkunci || lockTimeIso,
        lockedMapels: updatedLockedMapels,
        ...(res.tahunPelajaran || existing.tahunPelajaran
          ? { tahunPelajaran: res.tahunPelajaran || existing.tahunPelajaran }
          : {}),
        ...(res.semester || existing.semester
          ? { semester: res.semester || existing.semester }
          : {}),
        updatedAt: lockTimeIso,
      };
      subMap.set(docId, updatedItem);
      recoveredMap.set(docId, updatedItem);
      return;
    }

    const newLockIso = res.recordedAt ? new Date(res.recordedAt).toISOString() : new Date().toISOString();
    const newItem: TKASubmissionItem = {
      id: docId,
      studentId: sid,
      studentName: matchedStudent?.nama || res.studentName || 'Siswa',
      nisn: matchedStudent?.nisn || res.nisn || '',
      kelas: matchedStudent?.kelas || res.kelas || '',
      fotoUrl: sanitizeSubmissionFotoUrl(matchedStudent?.fotoUrl),
      paket: basePaket,
      paketDasar: basePaket,
      completedMapels: [mapelKey],
      answers: res.jawabanSiswa || {},
      scoresPerMapel: {
        'Bahasa Indonesia': mapelKey === 'Bahasa Indonesia' ? numericGrade : 0,
        'Matematika': mapelKey === 'Matematika' ? numericGrade : 0,
        'IPAS': mapelKey === 'IPAS' ? numericGrade : 0,
        'Bahasa Inggris': mapelKey === 'Bahasa Inggris' ? numericGrade : 0,
        'Koding dan Kecerdasan Artifisial (KKA)':
          mapelKey === 'Koding dan Kecerdasan Artifisial (KKA)' ? numericGrade : 0,
      },
      skorTotal: numericGrade,
      predikat: numericGrade >= 88 ? 'A' : numericGrade >= 78 ? 'B' : numericGrade >= 68 ? 'C' : 'D',
      status: numericGrade >= 75 ? 'Tuntas' : 'Remedial',
      sumberNilai: 'UJIAN_TKA',
      isLocked: true,
      waktuTerkunci: newLockIso,
      lockedMapels: {
        [mapelKey]: {
          score: numericGrade,
          waktuTerkunci: newLockIso,
          sumberNilai: 'UJIAN_TKA',
        },
      },
      tanggalUjian:
        res.tanggal ||
        new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }),
      durasiPengerjaan: '45 Menit',
      ...(res.tahunPelajaran ? { tahunPelajaran: res.tahunPelajaran } : {}),
      ...(res.semester ? { semester: res.semester } : {}),
      updatedAt: newLockIso,
    };
    subMap.set(docId, newItem);
    recoveredMap.set(docId, newItem);
  });

  const { alignedSubmissions } = alignTkaSubmissionsWithStudents(Array.from(subMap.values()), students);
  const mergedSubmissions = alignedSubmissions.sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
  return {
    mergedSubmissions,
    recoveredItems: Array.from(recoveredMap.values()),
  };
}

export async function reconcileAndSyncLocalTkaSubmissions(
  studentsOverride?: Student[]
): Promise<TKASubmissionItem[]> {
  try {
    const cbtRes = getStoredCBTResults();
    const tkaRes = getStoredTKAResults();
    const existing = getStoredTKASubmissions();
    const studentsList = studentsOverride && studentsOverride.length > 0 ? studentsOverride : getStoredStudents();
    const { mergedSubmissions, recoveredItems } = reconcileTkaResultsToSubmissions({
      cbtResults: cbtRes,
      tkaResults: tkaRes,
      existingSubmissions: existing,
      students: studentsList,
    });
    if (recoveredItems.length === 0) return [];
    recoveredItems.forEach((item) => enqueuePendingTkaSubmission(item));
    runWithoutStorageSync(() => {
      saveStoredTKASubmissions(mergedSubmissions);
    });
    await saveTkaSubmissionsBatchToFirestore(recoveredItems);
    recoveredItems.forEach((item) => removePendingTkaSubmission(item.id));
    return recoveredItems;
  } catch (err) {
    console.warn('Reconcile local TKA submissions warning:', err);
    return [];
  }
}

