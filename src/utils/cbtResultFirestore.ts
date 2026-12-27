import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { CBTExamResult, ExamResultsResetMeta } from '../types';
import {
  db,
  guardReadOnlyFirestore,
  isFirestoreQuotaPaused,
  isPermissionDeniedError,
  isQuotaExhaustedError,
  markFirestoreQuotaPaused,
} from './firebase';
import { recordFirestoreReads, recordFirestoreWrites } from './firestoreQuotaTracker';
import {
  filterExamResultsByResetMeta,
  getStoredCBTResults,
  getStoredExamResultsResetMeta,
  isTkaResultEntry,
  runWithoutStorageSync,
  safeSetLocalStorage,
  saveStoredCBTResults,
  saveStoredExamResultsResetMeta,
} from './storage';

export const CBT_RESULTS_COLLECTION = 'cbt_results';
export const PENDING_CBT_RESULTS_KEY = 'sekolahku_pending_cbt_results_v1';

const RETRY_DELAYS_MS = [500, 1000, 2000]; // 4 attempts total (initial + 3 retries)

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function writeDocWithRetry(
  writeFn: () => Promise<void>,
  timeoutMs: number = 5500
): Promise<boolean> {
  if (isFirestoreQuotaPaused()) return false;
  const maxAttempts = RETRY_DELAYS_MS.length + 1;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (isFirestoreQuotaPaused()) return false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        writeFn(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Firestore write timeout')), timeoutMs);
        }),
      ]);
      return true;
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaPaused(err);
        return false;
      }
      if (isPermissionDeniedError(err)) {
        return false;
      }
      if (attempt >= RETRY_DELAYS_MS.length) {
        console.warn('Firestore write failed after exponential backoff retries:', err);
        return false;
      }
      await sleep(RETRY_DELAYS_MS[attempt]);
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }
  return false;
}

export function buildCbtResultDocId(examId: string, nisnOrStudentId: string): string {
  const cleanExam = String(examId || 'cbt_exam')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanStudent = String(nisnOrStudentId || 'siswa')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${cleanExam}_${cleanStudent}`.slice(0, 150);
}

function sanitizeCbtResultPayload(result: CBTExamResult): CBTExamResult {
  const safeAnswers =
    result.jawabanSiswa && typeof result.jawabanSiswa === 'object' ? result.jawabanSiswa : {};
  return {
    ...result,
    examId: String(result.examId || ''),
    studentId: String(result.studentId || result.nisn || 'siswa'),
    studentName: String(result.studentName || 'Siswa'),
    nisn: result.nisn ? String(result.nisn) : undefined,
    kelas: result.kelas ? String(result.kelas) : undefined,
    skor: Number.isFinite(Number(result.skor)) ? Number(result.skor) : 0,
    nilai: Number.isFinite(Number(result.nilai)) ? Number(result.nilai) : 0,
    waktuSelesai: String(result.waktuSelesai || ''),
    jawabanSiswa: safeAnswers,
    category: result.category || 'cbt',
    recordedAt:
      typeof result.recordedAt === 'number' && Number.isFinite(result.recordedAt)
        ? result.recordedAt
        : Date.now(),
    statusPengerjaan: result.statusPengerjaan || 'selesai',
    updatedAt: result.updatedAt || new Date().toISOString(),
  };
}

export function getPendingCbtResults(): CBTExamResult[] {
  try {
    const raw = localStorage.getItem(PENDING_CBT_RESULTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueuePendingCbtResult(result: CBTExamResult): void {
  try {
    const clean = sanitizeCbtResultPayload(result);
    const key = buildCbtResultDocId(clean.examId, clean.nisn || clean.studentId);
    const current = getPendingCbtResults().filter(
      (r) => buildCbtResultDocId(r.examId, r.nisn || r.studentId) !== key
    );
    safeSetLocalStorage(PENDING_CBT_RESULTS_KEY, JSON.stringify([clean, ...current]));
  } catch {
    // Ignore local storage errors
  }
}

export function removePendingCbtResult(docId: string): void {
  try {
    const current = getPendingCbtResults();
    const filtered = current.filter(
      (r) => buildCbtResultDocId(r.examId, r.nisn || r.studentId) !== docId
    );
    if (filtered.length === 0) {
      localStorage.removeItem(PENDING_CBT_RESULTS_KEY);
    } else if (filtered.length !== current.length) {
      safeSetLocalStorage(PENDING_CBT_RESULTS_KEY, JSON.stringify(filtered));
    }
  } catch {
    // Ignore
  }
}

export function clearPendingCbtResults(): void {
  try {
    localStorage.removeItem(PENDING_CBT_RESULTS_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Menyimpan hasil akhir ujian CBT ke dokumen Firestore terisolasi `cbt_results/{examId}_{nisn}`
 * dengan exponential backoff (4x percobaan) & antrean fallback offline.
 */
export async function saveCbtResultToFirestore(result: CBTExamResult): Promise<boolean> {
  guardReadOnlyFirestore('Simpan Hasil CBT');
  const clean = sanitizeCbtResultPayload({
    ...result,
    statusPengerjaan: 'selesai',
    updatedAt: result.updatedAt || new Date().toISOString(),
  });
  const docId = buildCbtResultDocId(clean.examId, clean.nisn || clean.studentId);

  try {
    const meta = getStoredExamResultsResetMeta();
    if (meta?.deletedCbtKeys) {
      const legacyKey = `${clean.examId}::${clean.studentId}::${clean.recordedAt || 0}`;
      if (legacyKey in meta.deletedCbtKeys || docId in meta.deletedCbtKeys) {
        const nextDeleted = { ...meta.deletedCbtKeys };
        delete nextDeleted[legacyKey];
        delete nextDeleted[docId];
        const nextMeta: ExamResultsResetMeta = { ...meta, deletedCbtKeys: nextDeleted };
        runWithoutStorageSync(() => {
          saveStoredExamResultsResetMeta(nextMeta);
        });
      }
    }
  } catch {
    // Ignore reset meta cleanup warning
  }

  enqueuePendingCbtResult(clean);

  const ok = await writeDocWithRetry(async () => {
    const firestorePayload = Object.fromEntries(
      Object.entries({
        ...clean,
        docId,
        serverTime: serverTimestamp(),
      }).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, CBT_RESULTS_COLLECTION, docId), firestorePayload, { merge: true });
    recordFirestoreWrites(1);
  });

  if (ok) {
    removePendingCbtResult(docId);
  }
  return ok;
}

/**
 * Checkpoint auto-save berkala saat siswa sedang mengerjakan ujian CBT (non-final).
 * Tidak menimpa hasil final jika status sudah 'selesai'.
 */
export async function savePeriodicCbtDraftToFirestore(params: {
  examId: string;
  studentId: string;
  nisn?: string;
  studentName: string;
  kelas?: string;
  mapel?: string;
  judul?: string;
  paketName?: string;
  jawabanSiswa: Record<string, any>;
  timeLeft: number;
  examStartTimestamp?: number;
}): Promise<void> {
  guardReadOnlyFirestore('Simpan Draf CBT');
  if (isFirestoreQuotaPaused()) return;
  if (!params.examId || (!params.studentId && !params.nisn)) return;
  const docId = buildCbtResultDocId(params.examId, params.nisn || params.studentId);
  try {
    const payload = Object.fromEntries(
      Object.entries({
        docId,
        examId: params.examId,
        studentId: params.studentId,
        nisn: params.nisn || params.studentId,
        studentName: params.studentName,
        kelas: params.kelas || '',
        mapel: params.mapel || '',
        judul: params.judul || '',
        paketName: params.paketName || '',
        category: 'cbt',
        jawabanSiswa: params.jawabanSiswa || {},
        timeLeft: params.timeLeft,
        examStartTimestamp: params.examStartTimestamp,
        statusPengerjaan: 'sedang_mengerjakan',
        updatedAt: new Date().toISOString(),
        serverTime: serverTimestamp(),
      }).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, CBT_RESULTS_COLLECTION, docId), payload, { merge: true });
    recordFirestoreWrites(1);
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    // Checkpoint bersifat best-effort agar tidak mengganggu pengerjaan siswa
  }
}

export async function flushPendingCbtResultsToFirestore(): Promise<number> {
  guardReadOnlyFirestore('Sinkronisasi Antrean Hasil CBT');
  if (isFirestoreQuotaPaused()) return 0;
  const pending = getPendingCbtResults();
  if (pending.length === 0) return 0;

  let uploaded = 0;
  for (const item of pending) {
    if (isFirestoreQuotaPaused()) break;
    const ok = await saveCbtResultToFirestore(item);
    if (ok) uploaded += 1;
  }
  return uploaded;
}

const withCbtTimeout = async <T,>(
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

export async function deleteSingleCbtResultFromFirestore(params: {
  examId: string;
  studentId: string;
  nisn?: string;
}): Promise<boolean> {
  guardReadOnlyFirestore('Hapus Hasil CBT');
  if (!params.examId || isFirestoreQuotaPaused()) return false;
  const keysToTry = Array.from(
    new Set(
      [
        params.nisn ? buildCbtResultDocId(params.examId, params.nisn) : '',
        params.studentId ? buildCbtResultDocId(params.examId, params.studentId) : '',
      ].filter(Boolean)
    )
  );
  if (keysToTry.length === 0) return false;

  try {
    await withCbtTimeout(
      Promise.allSettled(
        keysToTry.map(async (docId) => {
          removePendingCbtResult(docId);
          await deleteDoc(doc(db, CBT_RESULTS_COLLECTION, docId));
          recordFirestoreWrites(1);
        })
      ),
      4500,
      undefined
    );
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Gagal menghapus dokumen cbt_results di Firestore:', err);
    return false;
  }
}

export async function clearCbtResultsInFirestore(options?: {
  targetPaket?: string;
  targetMapel?: string;
}): Promise<boolean> {
  guardReadOnlyFirestore('Kosongkan Hasil CBT');
  if (isFirestoreQuotaPaused()) return false;
  try {
    if (!options?.targetPaket && !options?.targetMapel) {
      clearPendingCbtResults();
    }
    const snap = await withCbtTimeout(
      getDocs(collection(db, CBT_RESULTS_COLLECTION)),
      4500,
      null
    );
    if (!snap) return true;
    const idsToDelete: string[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as any;
      if (options?.targetPaket && options.targetPaket !== 'all') {
        if ((data?.paketName || '') !== options.targetPaket) return;
      }
      if (options?.targetMapel && options.targetMapel !== 'all') {
        if ((data?.mapel || '') !== options.targetMapel) return;
      }
      idsToDelete.push(docSnap.id);
    });

    if (idsToDelete.length > 0) {
      const chunks: string[][] = [];
      for (let i = 0; i < idsToDelete.length; i += 250) {
        chunks.push(idsToDelete.slice(i, i + 250));
      }
      for (let i = 0; i < chunks.length; i += 3) {
        if (isFirestoreQuotaPaused()) return false;
        await Promise.all(
          chunks.slice(i, i + 3).map((chunk) => {
            const batch = writeBatch(db);
            chunk.forEach((id) => {
              batch.delete(doc(db, CBT_RESULTS_COLLECTION, id));
            });
            return withCbtTimeout(
              batch
                .commit()
                .then(() => {
                  recordFirestoreWrites(chunk.length);
                })
                .catch((err) => {
                  if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
                  return undefined;
                }),
              4500,
              undefined
            );
          })
        );
      }
    }
    return true;
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
    console.warn('Gagal membersihkan cbt_results di Firestore:', err);
    return false;
  }
}

/**
 * Menggabungkan hasil CBT dari koleksi terisolasi `cbt_results` + antrean pending + cache lokal.
 * Dokumen draft `statusPengerjaan === 'sedang_mengerjakan'` otomatis diabaikan dari rekap nilai akhir.
 */
export function mergeCbtResultsLists(
  baseList: CBTExamResult[],
  incomingList: CBTExamResult[]
): CBTExamResult[] {
  const map = new Map<string, CBTExamResult>();
  const keyOf = (r: CBTExamResult) => {
    if (isTkaResultEntry(r)) {
      return `tka::${r.examId}::${r.studentId}::${r.recordedAt || 0}`;
    }
    return buildCbtResultDocId(r.examId, r.nisn || r.studentId);
  };

  const upsertItem = (item: CBTExamResult) => {
    if (item.statusPengerjaan === 'sedang_mengerjakan') return;
    const key = keyOf(item);
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      return;
    }
    const prevTs = Number(prev.recordedAt || 0);
    const nextTs = Number(item.recordedAt || 0);
    const prevIso = prev.updatedAt || '';
    const nextIso = item.updatedAt || '';
    if (nextTs > prevTs || (nextTs === prevTs && nextIso >= prevIso)) {
      map.set(key, { ...prev, ...item });
    }
  };

  (Array.isArray(baseList) ? baseList : []).forEach(upsertItem);
  (Array.isArray(incomingList) ? incomingList : []).forEach(upsertItem);

  return Array.from(map.values()).sort(
    (a, b) => Number(b.recordedAt || 0) - Number(a.recordedAt || 0)
  );
}

export function subscribeToCbtResultsCollection(
  onUpdate: (results: CBTExamResult[]) => void,
  onError?: (err: any) => void,
  studentIds?: string | string[]
): () => void {
  try {
    const colRef = collection(db, CBT_RESULTS_COLLECTION);
    const cleanStudentIds = Array.from(
      new Set(
        (Array.isArray(studentIds) ? studentIds : studentIds ? [studentIds] : [])
          .map((id) => String(id || '').trim())
          .filter(Boolean)
      )
    ).slice(0, 10);

    let cancelled = false;
    if (isFirestoreQuotaPaused()) return () => {};

    // Batasi query ke dokumen siswa itu sendiri bila akun siswa/wali murid
    const targetQuery =
      cleanStudentIds.length === 1
        ? query(colRef, where('studentId', '==', cleanStudentIds[0]))
        : cleanStudentIds.length > 1
        ? query(colRef, where('studentId', 'in', cleanStudentIds))
        : colRef;

    void getDocs(targetQuery)
      .then((snapshot) => {
        if (cancelled) return;
        if (!snapshot.metadata?.fromCache) {
          recordFirestoreReads(snapshot.size || 1);
        }
        const list: CBTExamResult[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() as any;
          if (!raw || raw.statusPengerjaan === 'sedang_mengerjakan') return;
          const { serverTime: _st, docId: _did, ...rest } = raw;
          list.push(rest as CBTExamResult);
        });
        const filtered = filterExamResultsByResetMeta(list);
        onUpdate(filtered);
      })
      .catch((err) => {
        if (cancelled) return;
        if (isQuotaExhaustedError(err)) markFirestoreQuotaPaused(err);
        console.warn('cbt_results fetch info:', err?.message);
        if (onError) onError(err);
      });

    return () => {
      cancelled = true;
    };
  } catch (err) {
    console.warn('Gagal mengambil cbt_results:', err);
    return () => {};
  }
}

export function applyMergedCbtResultsToLocal(cloudResults: CBTExamResult[]): CBTExamResult[] {
  const resetMeta = getStoredExamResultsResetMeta();
  const localCurrent = getStoredCBTResults();
  const pendingValid = filterExamResultsByResetMeta(getPendingCbtResults(), undefined, resetMeta);
  const cloudValid = filterExamResultsByResetMeta(cloudResults, undefined, resetMeta);
  const merged = mergeCbtResultsLists(
    localCurrent,
    mergeCbtResultsLists(cloudValid, pendingValid)
  );
  runWithoutStorageSync(() => {
    saveStoredCBTResults(merged);
  });
  return merged;
}
